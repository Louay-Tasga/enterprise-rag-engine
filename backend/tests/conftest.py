import os
import tempfile
from pathlib import Path
import pytest

TEST_DIR = Path(tempfile.mkdtemp(prefix="meridian-tests-"))
os.environ["RAG_DATA_DIR"] = str(TEST_DIR)
os.environ["RAG_DATABASE_URL"] = "sqlite:///" + str(TEST_DIR / "test.db")
os.environ["RAG_ORIGIN"] = "http://testserver"
from rag.db import Base, engine, DB, Workspace, KnowledgeBase, User, Document, Chunk
from rag.security import passwords
from rag.main import app
from fastapi.testclient import TestClient


@pytest.fixture(autouse=True)
def database():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    with DB() as db:
        db.add_all(
            [
                Workspace(id="demo", name="Demo", demo=True),
                Workspace(id="alpha", name="Alpha"),
                Workspace(id="beta", name="Beta"),
            ]
        )
        db.flush()
        for wid in ["demo", "alpha", "beta"]:
            db.add(KnowledgeBase(id=wid + "-kb", workspace_id=wid, name="General"))
        db.add(
            KnowledgeBase(id="restricted", workspace_id="alpha", name="Admin only", roles=["administrator"])
        )
        for wid in ["alpha", "beta"]:
            for role in ["administrator", "employee", "viewer"]:
                db.add(
                    User(
                        id=wid + "-" + role,
                        workspace_id=wid,
                        email=role + "@example.com",
                        password_hash=passwords.hash("test-passphrase-123"),
                        role=role,
                    )
                )
        db.flush()
        for wid in ["demo", "alpha", "beta"]:
            db.add(
                Document(
                    id=wid + "-doc",
                    workspace_id=wid,
                    kb_id=wid + "-kb",
                    title=wid + " private manual",
                    filename="manual.md",
                    category="General",
                    size=20,
                    content_hash=wid,
                    status="indexed",
                )
            )
        db.flush()
        from rag.config import settings

        for wid in ["demo", "alpha", "beta"]:
            db.add(
                Chunk(
                    id=wid + "-chunk",
                    workspace_id=wid,
                    document_id=wid + "-doc",
                    text=wid + " confidential pressure record",
                    section="Record",
                    page=None,
                    embedding=[1, 0],
                    model=settings.embedding_model,
                )
            )
        db.commit()
    yield


@pytest.fixture
def client():
    # No lifespan thread: ingestion is exercised explicitly and deterministically.
    return TestClient(app)


def login(client, workspace="alpha", role="administrator"):
    r = client.post(
        "/api/auth/login",
        headers={"origin": "http://testserver"},
        json={"workspace": workspace, "email": role + "@example.com", "password": "test-passphrase-123"},
    )
    assert r.status_code == 200, r.text
    return {"origin": "http://testserver", "x-csrf-token": r.json()["csrf"], "x-workspace-mode": "private"}
