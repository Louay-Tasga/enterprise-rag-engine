from sqlalchemy import select
from conftest import login
from rag.db import DB, Session, Conversation, Message
from rag.security import Identity
from rag.retrieval import retrieve


def test_authentication_required(client):
    for path in [
        "/api/documents",
        "/api/bootstrap",
        "/api/conversations",
        "/api/metrics",
        "/api/users",
        "/api/documents/beta-doc/preview",
    ]:
        assert client.get(path).status_code == 401


def test_cookie_flags_and_csrf(client):
    h = login(client)
    cookie = client.cookies.get("rag_session")
    assert cookie and len(cookie) > 30
    with DB() as db:
        assert db.get(Session, cookie) is None
    assert (
        client.post(
            "/api/knowledge-bases", json={"name": "New"}, headers={"origin": "http://testserver"}
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/knowledge-bases", json={"name": "New"}, headers={**h, "origin": "https://evil.example"}
        ).status_code
        == 403
    )
    assert client.post("/api/knowledge-bases", json={"name": "New"}, headers=h).status_code == 200


def test_invalid_password_and_unknown_account(client):
    for email in ["administrator@example.com", "unknown@example.com"]:
        r = client.post(
            "/api/auth/login",
            headers={"origin": "http://testserver"},
            json={"workspace": "alpha", "email": email, "password": "bad"},
        )
        assert r.status_code == 401


def test_workspace_idor(client):
    h = login(client)
    assert [d["id"] for d in client.get("/api/documents", headers=h).json()] == ["alpha-doc"]
    for method, path in [
        ("get", "/api/documents/beta-doc/file"),
        ("get", "/api/documents/beta-doc/preview"),
        ("delete", "/api/documents/beta-doc"),
        ("post", "/api/documents/beta-doc/reindex"),
    ]:
        assert getattr(client, method)(path, headers=h).status_code == 404
    assert client.patch("/api/documents/alpha-doc", headers=h, json={"kb_id": "beta-kb"}).status_code == 404
    assert client.patch("/api/knowledge-bases/beta-kb", headers=h, json={"name": "Hacked"}).status_code == 404


def test_employee_and_viewer_permissions(client):
    for role in ["employee", "viewer"]:
        h = login(client, role=role)
        assert client.get("/api/metrics", headers=h).status_code == 403
        assert client.get("/api/users", headers=h).status_code == 403
        assert client.post("/api/knowledge-bases", headers=h, json={"name": "No"}).status_code == 403
        assert client.delete("/api/documents/alpha-doc", headers=h).status_code == 403
        assert "restricted" not in [
            k["id"] for k in client.get("/api/bootstrap", headers=h).json()["knowledge_bases"]
        ]
    assert client.post("/api/chat", headers=h, json={"question": "Tell me the pressure"}).status_code == 403


def test_public_demo_cannot_write_or_see_private_workspace(client):
    r = client.post("/api/auth/demo", headers={"origin": "http://testserver"})
    assert r.status_code == 200
    h = {"origin": "http://testserver", "x-csrf-token": r.json()["csrf"], "x-workspace-mode": "demo"}
    assert [d["id"] for d in client.get("/api/documents", headers=h).json()] == ["demo-doc"]
    assert client.get("/api/documents/alpha-doc/preview", headers=h).status_code == 404
    assert client.get("/api/documents", headers={"x-workspace-mode": "private"}).status_code == 401
    assert client.delete("/api/documents/demo-doc", headers=h).status_code == 403
    assert (
        client.post(
            "/api/documents",
            headers=h,
            data={"kb_id": "demo-kb"},
            files={"file": ("a.txt", b"hello", "text/plain")},
        ).status_code
        == 403
    )


def test_conversation_isolation_and_revoked_sources(client):
    h = login(client, role="employee")
    with DB() as db:
        db.add(Conversation(id="other", workspace_id="alpha", owner="alpha-administrator", title="Private"))
        db.add(Conversation(id="mine", workspace_id="alpha", owner="alpha-employee", title="Mine"))
        db.flush()
        db.add(
            Message(
                id="m1",
                conversation_id="mine",
                role="assistant",
                content="Sensitive",
                sources=[{"document_id": "beta-doc"}],
            )
        )
        db.commit()
    assert client.get("/api/conversations/other", headers=h).status_code == 404
    body = client.get("/api/conversations/mine", headers=h).json()
    assert body[0]["content"] != "Sensitive" and body[0]["sources"] == []


def test_retrieval_enforces_workspace_kb_and_document_filters(monkeypatch):
    monkeypatch.setattr("rag.retrieval.embed", lambda *args, **kwargs: [[1, 0]])
    identity = Identity("alpha", "employee", "alpha-employee", "s", False, "csrf", "a@example.com")
    assert {s["document_id"] for s in retrieve(identity, "pressure")} == {"alpha-doc"}
    assert retrieve(identity, "pressure", kb_id="beta-kb") == []
    assert retrieve(identity, "pressure", document_id="beta-doc") == []
    assert retrieve(identity, "pressure", kb_id="restricted") == []


def test_session_logout_revokes_access(client):
    h = login(client)
    assert client.post("/api/auth/logout", headers=h).status_code == 200
    assert client.get("/api/documents", headers=h).status_code == 401


def test_disabling_user_invalidates_session(client):
    login(client, role="employee")
    token = client.cookies.get("rag_session")
    admin = login(client)
    assert (
        client.patch(
            "/api/users/alpha-employee", headers=admin, json={"role": "employee", "active": False}
        ).status_code
        == 200
    )
    client.cookies.set("rag_session", token, domain="testserver.local", path="/")
    assert client.get("/api/documents").status_code == 401


def test_login_rate_limit(client):
    for _ in range(10):
        client.post(
            "/api/auth/login",
            headers={"origin": "http://testserver"},
            json={"workspace": "alpha", "email": "none@example.com", "password": "x"},
        )
    r = client.post(
        "/api/auth/login",
        headers={"origin": "http://testserver"},
        json={"workspace": "alpha", "email": "none@example.com", "password": "x"},
    )
    assert r.status_code == 429


def test_expired_sessions_are_rejected(client):
    h = login(client)
    with DB() as db:
        for s in db.scalars(select(Session)):
            s.expires = 0
        db.commit()
    assert client.get("/api/documents", headers=h).status_code == 401
