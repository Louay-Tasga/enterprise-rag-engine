import hashlib
import secrets
import time
import threading
from dataclasses import dataclass
from fastapi import HTTPException, Request
from pwdlib import PasswordHash
from sqlalchemy import select, func, delete
from .db import DB, Session, User, Workspace, KnowledgeBase, RateEvent
from .config import settings

passwords = PasswordHash.recommended()
DUMMY_HASH = passwords.hash("constant-time-missing-user-placeholder")


@dataclass
class Identity:
    workspace: str
    role: str
    owner: str
    session: str
    demo: bool
    csrf: str
    email: str


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def identify(request: Request):
    mode = request.headers.get("x-workspace-mode", "private")
    token = request.cookies.get("rag_demo" if mode == "demo" else "rag_session", "")
    with DB() as db:
        session = db.get(Session, digest(token))
        if not session or session.expires < time.time():
            raise HTTPException(401, "Please sign in to continue.")
        workspace = db.get(Workspace, session.workspace_id)
        if (
            not workspace
            or workspace.demo != (mode == "demo")
            or (workspace.demo and not settings.demo_enabled)
        ):
            raise HTTPException(401, "Session unavailable.")
        user = db.get(User, session.user_id) if session.user_id else None
        if not workspace.demo and (not user or not user.active):
            raise HTTPException(401, "Account unavailable.")
        return Identity(
            workspace.id,
            user.role if user else "viewer",
            user.id if user else session.id,
            session.id,
            workspace.demo,
            session.csrf,
            user.email if user else "Demo visitor",
        )


def require_write(request, identity, admin=False):
    origin = request.headers.get("origin")
    if origin != settings.origin or not secrets.compare_digest(
        request.headers.get("x-csrf-token", ""), identity.csrf
    ):
        raise HTTPException(403, "Request verification failed. Refresh and try again.")
    if admin and (identity.demo or identity.role != "administrator"):
        raise HTTPException(403, "Administrator access is required.")


def allowed_kbs(db, identity):
    rows = db.scalars(
        select(KnowledgeBase).where(
            KnowledgeBase.workspace_id == identity.workspace, KnowledgeBase.archived.is_(False)
        )
    ).all()
    return [r for r in rows if identity.role == "administrator" or identity.role in r.roles]


def check_kb(db, identity, kb_id):
    if kb_id not in {k.id for k in allowed_kbs(db, identity)}:
        raise HTTPException(404, "Knowledge base not found.")


_rate_lock = threading.Lock()


def rate_limit(key, limit, seconds):
    with _rate_lock:
        return _rate_limit(key, limit, seconds)


def _rate_limit(key, limit, seconds):
    with DB() as db:
        count = db.scalar(
            select(func.count())
            .select_from(RateEvent)
            .where(RateEvent.key == key, RateEvent.created > time.time() - seconds)
        )
        if count >= limit:
            raise HTTPException(
                429, "Request limit reached. Please try again later.", headers={"Retry-After": str(seconds)}
            )
        db.add(RateEvent(key=key))
        db.execute(delete(RateEvent).where(RateEvent.created < time.time() - 86400))
        db.commit()


def ip_key(request):
    # Deliberately ignore untrusted X-Forwarded-For. Configure uvicorn trusted proxy IPs at deployment.
    return digest(request.client.host if request.client else "unknown")
