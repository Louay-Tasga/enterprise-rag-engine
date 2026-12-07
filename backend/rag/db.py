import time
import uuid
from sqlalchemy import create_engine, String, Text, ForeignKey, UniqueConstraint, event
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker
from sqlalchemy.types import JSON
from .config import settings


class Base(DeclarativeBase):
    pass


def uid():
    return uuid.uuid4().hex


class Workspace(Base):
    __tablename__ = "workspaces"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str]
    config: Mapped[dict] = mapped_column(JSON, default=dict)
    demo: Mapped[bool] = mapped_column(default=False)


class User(Base):
    __tablename__ = "users"
    __table_args__ = (UniqueConstraint("workspace_id", "email"),)
    id: Mapped[str] = mapped_column(primary_key=True, default=uid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    email: Mapped[str]
    password_hash: Mapped[str]
    role: Mapped[str] = mapped_column(default="employee")
    active: Mapped[bool] = mapped_column(default=True)


class Session(Base):
    __tablename__ = "sessions"
    id: Mapped[str] = mapped_column(primary_key=True)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    csrf: Mapped[str]
    expires: Mapped[float]
    questions: Mapped[int] = mapped_column(default=0)


class KnowledgeBase(Base):
    __tablename__ = "knowledge_bases"
    id: Mapped[str] = mapped_column(primary_key=True, default=uid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    name: Mapped[str]
    roles: Mapped[list] = mapped_column(JSON, default=lambda: ["administrator", "employee", "viewer"])
    archived: Mapped[bool] = mapped_column(default=False)


class Document(Base):
    __tablename__ = "documents"
    __table_args__ = (UniqueConstraint("workspace_id", "content_hash"),)
    id: Mapped[str] = mapped_column(primary_key=True, default=uid)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    kb_id: Mapped[str] = mapped_column(ForeignKey("knowledge_bases.id"), index=True)
    title: Mapped[str]
    filename: Mapped[str]
    category: Mapped[str]
    version: Mapped[str] = mapped_column(default="1.0")
    identifier: Mapped[str] = mapped_column(default="")
    content_hash: Mapped[str]
    size: Mapped[int]
    status: Mapped[str] = mapped_column(default="uploaded")
    error: Mapped[str | None] = mapped_column(nullable=True)
    progress: Mapped[int] = mapped_column(default=0)
    created: Mapped[float] = mapped_column(default=time.time)


class Chunk(Base):
    __tablename__ = "chunks"
    id: Mapped[str] = mapped_column(primary_key=True, default=uid)
    workspace_id: Mapped[str] = mapped_column(index=True)
    document_id: Mapped[str] = mapped_column(ForeignKey("documents.id", ondelete="CASCADE"), index=True)
    text: Mapped[str] = mapped_column(Text)
    section: Mapped[str]
    page: Mapped[int | None] = mapped_column(nullable=True)
    embedding: Mapped[list] = mapped_column(JSON)
    model: Mapped[str]


class Conversation(Base):
    __tablename__ = "conversations"
    id: Mapped[str] = mapped_column(primary_key=True, default=uid)
    workspace_id: Mapped[str] = mapped_column(index=True)
    owner: Mapped[str] = mapped_column(index=True)
    title: Mapped[str]
    created: Mapped[float] = mapped_column(default=time.time)


class Message(Base):
    __tablename__ = "messages"
    id: Mapped[str] = mapped_column(primary_key=True, default=uid)
    conversation_id: Mapped[str] = mapped_column(ForeignKey("conversations.id"), index=True)
    role: Mapped[str]
    content: Mapped[str] = mapped_column(Text)
    sources: Mapped[list] = mapped_column(JSON, default=list)
    feedback: Mapped[int | None] = mapped_column(nullable=True)
    created: Mapped[float] = mapped_column(default=time.time)


class Metric(Base):
    __tablename__ = "metrics"
    id: Mapped[str] = mapped_column(primary_key=True, default=uid)
    workspace_id: Mapped[str] = mapped_column(index=True)
    created: Mapped[float] = mapped_column(default=time.time)
    latency: Mapped[float] = mapped_column(default=0)
    retrieval_ms: Mapped[float] = mapped_column(default=0)
    first_token_ms: Mapped[float] = mapped_column(default=0)
    tokens_per_second: Mapped[float] = mapped_column(default=0)
    failed: Mapped[bool] = mapped_column(default=False)


class RateEvent(Base):
    __tablename__ = "rate_events"
    id: Mapped[str] = mapped_column(primary_key=True, default=uid)
    key: Mapped[str] = mapped_column(index=True)
    created: Mapped[float] = mapped_column(default=time.time, index=True)


engine = create_engine(
    settings.database_url,
    connect_args={"check_same_thread": False, "timeout": 30}
    if settings.database_url.startswith("sqlite")
    else {},
    pool_pre_ping=True,
)
if settings.database_url.startswith("sqlite"):

    @event.listens_for(engine, "connect")
    def sqlite_pragmas(conn, _):
        conn.execute("PRAGMA foreign_keys=ON")
        conn.execute("PRAGMA journal_mode=WAL")


DB = sessionmaker(engine, expire_on_commit=False)


def init_db():
    Base.metadata.create_all(engine)
