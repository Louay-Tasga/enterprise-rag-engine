import argparse
import getpass
import json
import re
from pathlib import Path
from sqlalchemy import select
from .db import DB, Workspace, KnowledgeBase, Document, User
from .config import ROOT
from .security import passwords
from .ingestion import content_hash, file_path, ingest

SUGGESTIONS = [
    "What is the recommended maintenance interval for the HX-400 hydraulic pump?",
    "Compare the specifications of the HX-400 and HX-600 pumps.",
    "What changed between versions 2.1 and 3.0 of the maintenance policy?",
    "Which projects are currently behind schedule?",
    "What training is required for new maintenance technicians?",
    "Which supplier offers the shortest lead time for replacement components?",
]


def seed(index=False):
    manifest = json.loads((ROOT / "demo/manifest.json").read_text())
    with DB() as db:
        w = db.get(Workspace, "demo")
        if not w:
            w = Workspace(
                id="demo",
                name="Meridian Industrial Systems",
                demo=True,
                config={
                    "assistant_name": "Meridian assistant",
                    "welcome_message": "Your team's knowledge, within reach.",
                    "accent_color": "#26735c",
                    "suggested_questions": SUGGESTIONS,
                    "features": {"feedback": True, "roi_calculator": True},
                },
            )
            db.add(w)
            db.flush()
        kbs = {
            k.name: k.id
            for k in db.scalars(select(KnowledgeBase).where(KnowledgeBase.workspace_id == "demo"))
        }
        for name in sorted({d["category"] for d in manifest}):
            if name not in kbs:
                k = KnowledgeBase(workspace_id="demo", name=name)
                db.add(k)
                db.flush()
                kbs[name] = k.id
        for item in manifest:
            data = (ROOT / "demo/documents" / item["file"]).read_bytes()
            hashed = content_hash(data)
            if db.scalar(
                select(Document.id).where(Document.workspace_id == "demo", Document.content_hash == hashed)
            ):
                continue
            d = Document(
                workspace_id="demo",
                kb_id=kbs[item["category"]],
                title=item["title"],
                filename=item["file"],
                category=item["category"],
                version=item["version"],
                identifier=item["identifier"],
                content_hash=hashed,
                size=len(data),
            )
            db.add(d)
            db.flush()
            p = file_path(d)
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(data)
        db.commit()
        ids = list(
            db.scalars(
                select(Document.id).where(Document.workspace_id == "demo", Document.status != "indexed")
            )
        )
    if index:
        for i, doc_id in enumerate(ids, 1):
            ingest(doc_id)
            with DB() as db:
                doc = db.get(Document, doc_id)
                print(f"{i}/{len(ids)} {doc.title}: {doc.status}", flush=True)
    print("Demo initialized. Documents become indexed only after successful embedding.")


def client(path):
    config = json.loads(Path(path).read_text())
    wid = config.pop("id")
    name = config.pop("name")
    categories = config.pop("knowledge_bases")
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{1,50}", wid) or wid == "demo":
        raise SystemExit("Use a lowercase workspace slug, not demo.")
    with DB() as db:
        if db.get(Workspace, wid):
            raise SystemExit("Workspace already exists.")
        db.add(Workspace(id=wid, name=name, config=config))
        db.flush()
        for category in categories:
            db.add(KnowledgeBase(workspace_id=wid, name=category))
        db.commit()
    print(f"Workspace {wid} initialized. Run create-admin next.")


def admin(workspace, email):
    password = getpass.getpass("Administrator password (12+ characters): ")
    if len(password) < 12:
        raise SystemExit("Password is too short.")
    if password != getpass.getpass("Confirm password: "):
        raise SystemExit("Passwords do not match.")
    with DB() as db:
        w = db.get(Workspace, workspace)
        if not w or w.demo:
            raise SystemExit("A private workspace is required.")
        if db.scalar(select(User.id).where(User.workspace_id == workspace, User.email == email.lower())):
            raise SystemExit("User already exists.")
        db.add(
            User(
                workspace_id=workspace,
                email=email.lower(),
                role="administrator",
                password_hash=passwords.hash(password),
            )
        )
        db.commit()
    print("Administrator created. No credentials were stored in source files.")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="command", required=True)
    s = sub.add_parser("seed-demo")
    s.add_argument("--index", action="store_true")
    c = sub.add_parser("init-client")
    c.add_argument("config")
    a = sub.add_parser("create-admin")
    a.add_argument("workspace")
    a.add_argument("email")
    args = p.parse_args()
    if args.command == "seed-demo":
        seed(args.index)
    elif args.command == "init-client":
        client(args.config)
    else:
        admin(args.workspace, args.email)
