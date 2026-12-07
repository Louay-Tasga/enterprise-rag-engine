from sqlalchemy import select
from conftest import login
from rag.db import DB, Metric, Message


def demo_headers(client):
    r = client.post("/api/auth/demo", headers={"origin": "http://testserver"})
    return {"origin": "http://testserver", "x-workspace-mode": "demo", "x-csrf-token": r.json()["csrf"]}


def test_empty_retrieval_is_honest_and_persists(client, monkeypatch):
    monkeypatch.setattr("rag.main.retrieve", lambda *a, **k: [])
    h = demo_headers(client)
    r = client.post("/api/chat", headers=h, json={"question": "What is the interval?"})
    assert r.status_code == 200 and "could not find indexed sources" in r.text and "event: done" in r.text
    with DB() as db:
        assert db.scalar(select(Metric)).failed is False
        assert len(list(db.scalars(select(Message)))) == 2


def test_demo_session_quota_cannot_be_reset_by_starting_again(client, monkeypatch):
    monkeypatch.setattr("rag.main.retrieve", lambda *a, **k: [])
    h = demo_headers(client)
    for _ in range(5):
        assert (
            client.post("/api/chat", headers=h, json={"question": "Question about docs"}).status_code == 200
        )
    again = demo_headers(client)
    assert again["x-csrf-token"] == h["x-csrf-token"]
    assert client.post("/api/chat", headers=h, json={"question": "Sixth question"}).status_code == 429


def test_chat_rejects_cross_workspace_conversation_and_kb(client):
    h = login(client, role="employee")
    assert (
        client.post("/api/chat", headers=h, json={"question": "Question", "kb_id": "beta-kb"}).status_code
        == 404
    )
    assert (
        client.post(
            "/api/chat", headers=h, json={"question": "Question", "conversation_id": "unknown"}
        ).status_code
        == 404
    )
    assert (
        client.post(
            "/api/chat", headers=h, json={"question": "Question", "document_id": "beta-doc"}
        ).status_code
        == 404
    )


def test_generation_failure_returns_safe_error_and_records_failure(client, monkeypatch):
    monkeypatch.setattr(
        "rag.main.retrieve", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("SECRET /local/path"))
    )
    h = demo_headers(client)
    r = client.post("/api/chat", headers=h, json={"question": "Question about docs"})
    assert "event: error" in r.text and "SECRET" not in r.text and "/local/path" not in r.text
    with DB() as db:
        assert db.scalar(select(Metric)).failed is True


def test_overload_fails_fast_without_saving_question(client, monkeypatch):
    class Busy:
        def locked(self):
            return True

    monkeypatch.setattr("rag.main.generation_slots", Busy())
    h = demo_headers(client)
    r = client.post("/api/chat", headers=h, json={"question": "Question about docs"})
    assert r.status_code == 503 and r.headers["retry-after"] == "10"
    with DB() as db:
        assert not list(db.scalars(select(Message)))


def test_existing_demo_session_does_not_consume_creation_quota(client):
    first = demo_headers(client)
    for _ in range(12):
        assert demo_headers(client) == first
