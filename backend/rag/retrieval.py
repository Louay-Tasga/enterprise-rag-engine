import math
import re
from collections import Counter
from sqlalchemy import select
from .db import DB, Chunk, Document
from .config import settings
from .security import allowed_kbs
from .ingestion import embed

STOP = set(
    "what is the a an for of to and in which are how between with from should new latest currently".split()
)


def words(text):
    return [w for w in re.findall(r"[a-z0-9]+(?:-[a-z0-9]+)*", text.lower()) if w not in STOP]


def cosine(a, b):
    if len(a) != len(b):
        return -1
    den = math.sqrt(sum(v * v for v in a) * sum(v * v for v in b))
    return sum(x * y for x, y in zip(a, b)) / den if den else 0


def retrieve(identity, question, kb_id=None, document_id=None, mode=None):
    mode = mode or settings.retrieval_mode
    with DB() as db:
        permitted = [k.id for k in allowed_kbs(db, identity)]
        if kb_id:
            permitted = [kb_id] if kb_id in permitted else []
        stmt = (
            select(Chunk, Document)
            .join(Document, Chunk.document_id == Document.id)
            .where(
                Chunk.workspace_id == identity.workspace,
                Document.workspace_id == identity.workspace,
                Document.kb_id.in_(permitted),
                Document.status == "indexed",
                Chunk.model == settings.embedding_model,
            )
        )
        if document_id:
            stmt = stmt.where(Document.id == document_id)
        rows = db.execute(stmt).all()
    if not rows:
        return []
    vector = embed([question], query=True)[0] if mode != "keyword" else None
    tokens = words(question)
    counters = [Counter(words(d.title + " " + c.text)) for c, d in rows]
    average = sum(sum(c.values()) for c in counters) / len(counters)
    dfs = {t: sum(t in c for c in counters) for t in set(tokens)}
    scores = []
    for i, ((chunk, doc), counts) in enumerate(zip(rows, counters)):
        bm25 = sum(
            math.log(1 + (len(rows) - dfs[t] + 0.5) / (dfs[t] + 0.5))
            * (counts[t] * 2.2)
            / (counts[t] + 1.2 * (0.25 + 0.75 * sum(counts.values()) / max(average, 1)))
            for t in tokens
            if counts[t]
        )
        semantic = cosine(vector, chunk.embedding) if vector else 0
        scores.append((i, semantic, bm25))
    if mode == "hybrid":
        vr = {s[0]: r for r, s in enumerate(sorted(scores, key=lambda x: x[1], reverse=True))}
        kr = {s[0]: r for r, s in enumerate(sorted(scores, key=lambda x: x[2], reverse=True))}
        ordered = sorted(scores, key=lambda x: 1 / (60 + vr[x[0]]) + 1 / (60 + kr[x[0]]), reverse=True)
    else:
        ordered = sorted(scores, key=lambda x: x[2] if mode == "keyword" else x[1], reverse=True)
    result, seen = [], set()
    for i, semantic, lexical in ordered:
        chunk, doc = rows[i]
        if chunk.text in seen or (mode == "keyword" and lexical <= 0):
            continue
        seen.add(chunk.text)
        result.append(
            {
                "id": f"S{len(result) + 1}",
                "chunk_id": chunk.id,
                "document_id": doc.id,
                "title": doc.title,
                "filename": doc.filename,
                "page": chunk.page,
                "section": chunk.section,
                "excerpt": chunk.text,
                "category": doc.category,
                "version": doc.version,
                "identifier": doc.identifier,
                "score": round(semantic if mode != "keyword" else lexical, 4),
            }
        )
        if len(result) >= settings.top_k:
            break
    return result


def validate_citations(text, sources):
    allowed = {s["id"] for s in sources}
    cited = re.findall(r"\[(S\d+)\]", text)
    return bool(cited) and set(cited).issubset(allowed)


def grounded_line(line, sources):
    """Only stream model paragraphs with valid source IDs; headings may pass with citations."""
    if not line.strip():
        return line
    return line if validate_citations(line, sources) else ""
