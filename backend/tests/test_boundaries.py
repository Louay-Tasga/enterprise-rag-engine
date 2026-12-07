import pytest
from conftest import login
from rag.ingestion import validate_embeddings
from rag.retrieval import retrieve
from rag.security import Identity
from rag.db import DB, KnowledgeBase, User

@pytest.mark.parametrize('vectors', [None, [], [[]], [[True]], [['bad']], [[float('nan')]], [[float('inf')]], [[0,0]], [[1,0],[1]]])
def test_malformed_embedding_response_rejected(vectors):
    with pytest.raises(ValueError):
        validate_embeddings(vectors, 2 if isinstance(vectors,list) and len(vectors)==2 else 1)

def test_embedding_count_and_valid_vectors():
    with pytest.raises(ValueError): validate_embeddings([[1,0]],2)
    validate_embeddings([[1,0],[-1,2]],2)

@pytest.mark.parametrize('mode',['keyword','semantic','hybrid'])
def test_revoked_and_cross_workspace_retrieval_never_calls_embedding(monkeypatch, mode):
    def forbidden(*a,**k): raise AssertionError('Embedding should not run without authorized rows')
    monkeypatch.setattr('rag.retrieval.embed',forbidden)
    identity=Identity('alpha','employee','alpha-employee','session',False,'csrf','example')
    assert retrieve(identity,'pressure',kb_id='beta-kb',mode=mode)==[]
    with DB() as db:
        db.get(KnowledgeBase,'alpha-kb').archived=True
        db.commit()
    assert retrieve(identity,'pressure',mode=mode)==[]

def test_role_downgrade_applies_to_existing_session(client):
    headers=login(client)
    with DB() as db:
        db.get(User,'alpha-administrator').role='viewer';db.commit()
    assert client.post('/api/knowledge-bases',json={'name':'Forbidden'},headers=headers).status_code==403

def test_session_cookie_security_flags(client, monkeypatch):
    from rag.config import settings
    monkeypatch.setattr(settings,'secure_cookies',True)
    response=client.post('/api/auth/demo',headers={'origin':'http://testserver'})
    cookie=response.headers['set-cookie'].lower()
    assert 'httponly' in cookie and 'samesite=strict' in cookie and 'secure' in cookie

def test_bad_csrf_and_origin_rejected_independently(client):
    headers=login(client)
    for patch in [{'x-csrf-token':'invalid'}, {'origin':'https://untrusted.example'}]:
        response=client.post('/api/knowledge-bases',json={'name':'Forbidden'},headers={**headers,**patch})
        assert response.status_code==403


def test_large_overlap_still_makes_forward_progress():
    from rag.ingestion import chunk_pages
    text=('word '*80).strip()
    parts=chunk_pages([(None,'Section',text)],size=40,overlap=39)
    assert parts and len(parts)<len(text)
    assert all(part[2] for part in parts)
