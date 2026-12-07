"""Bounded, local-only parsers. PDF pages are real; other formats use section labels."""

import math
import csv
import hashlib
import io
import json
import subprocess
import sys
import re
import zipfile
from pathlib import Path
import httpx
from sqlalchemy import select, delete, func
from pypdf import PdfReader
from docx import Document as WordDocument
from openpyxl import load_workbook
from .config import settings
from .db import DB, Document, Chunk

MIMES = {
    ".pdf": {"application/pdf"},
    ".docx": {"application/vnd.openxmlformats-officedocument.wordprocessingml.document"},
    ".xlsx": {"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"},
    ".txt": {"text/plain"},
    ".md": {"text/markdown", "text/plain"},
    ".csv": {"text/csv", "text/plain", "application/vnd.ms-excel"},
}


def validate_file(filename, content_type, data):
    ext = Path(filename).suffix.lower()
    if ext not in MIMES:
        raise ValueError("Supported formats: PDF, DOCX, TXT, Markdown, CSV, XLSX.")
    if not data or len(data) > settings.max_file_mb * 1024 * 1024:
        raise ValueError(f"File must contain data and be at most {settings.max_file_mb} MB.")
    if content_type.split(";")[0] not in MIMES[ext] | {"application/octet-stream"}:
        raise ValueError("The file type does not match its extension.")
    if ext == ".pdf" and not data.startswith(b"%PDF-"):
        raise ValueError("This is not a valid PDF file.")
    if ext in {".docx", ".xlsx"}:
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                entries = z.infolist()
                if len(entries) > 2000 or sum(e.file_size for e in entries) > 60 * 1024 * 1024:
                    raise ValueError("Expanded document is too large.")
                expected = "word/document.xml" if ext == ".docx" else "xl/workbook.xml"
                if expected not in z.namelist() or any("vbaProject" in e.filename for e in entries):
                    raise ValueError("Invalid or macro-enabled Office document.")
        except zipfile.BadZipFile:
            raise ValueError("Invalid Office document.") from None
    elif ext != ".pdf":
        try:
            text = data.decode("utf-8-sig")
            if "\x00" in text:
                raise ValueError("Binary data is not supported in text files.")
        except UnicodeDecodeError:
            raise ValueError("Text files must use UTF-8 encoding.") from None
    return ext


def extract(data, ext):
    if ext == ".pdf":
        pdf = PdfReader(io.BytesIO(data), strict=True)
        if pdf.is_encrypted or len(pdf.pages) > 500:
            raise ValueError("Encrypted PDFs or PDFs over 500 pages are not supported.")
        pages = [(i + 1, f"Page {i + 1}", p.extract_text() or "") for i, p in enumerate(pdf.pages)]
    elif ext == ".docx":
        doc = WordDocument(io.BytesIO(data))
        text = "\n\n".join(p.text for p in doc.paragraphs)
        for table in doc.tables:
            text += "\n\n" + "\n".join(" | ".join(c.text for c in r.cells) for r in table.rows)
        pages = [(None, "Document", text)]
    elif ext == ".xlsx":
        book = load_workbook(io.BytesIO(data), read_only=True, data_only=True, keep_links=False)
        pages = []
        total = 0
        try:
            for sheet in book:
                rows = []
                for row in sheet.iter_rows(values_only=True):
                    total += len(row)
                    if total > 100000:
                        raise ValueError("Workbook exceeds 100,000 cells.")
                    rows.append(" | ".join("" if v is None else str(v) for v in row))
                pages.append((None, sheet.title, "\n".join(rows)))
        finally:
            book.close()
    elif ext == ".csv":
        rows = csv.reader(io.StringIO(data.decode("utf-8-sig")))
        pages = [(None, "CSV rows", "\n".join(" | ".join(row) for row in rows))]
    else:
        pages = [(None, "Document", data.decode("utf-8-sig"))]
    if not any(t.strip() for _, _, t in pages):
        raise ValueError("No readable text found. Scanned documents require OCR before upload.")
    if sum(len(t) for _, _, t in pages) > 2_000_000:
        raise ValueError("Extracted text exceeds the two-million-character limit.")
    return pages


def chunk_pages(pages, size=None, overlap=None):
    size = size or settings.chunk_size
    overlap = settings.chunk_overlap if overlap is None else overlap
    if overlap >= size:
        raise ValueError("Chunk overlap must be smaller than chunk size.")
    result = []
    for page, label, text in pages:
        section, current = label, ""
        for paragraph in re.split(r"\n\s*\n", text.replace("\r\n", "\n").strip()):
            paragraph = paragraph.strip()
            if not paragraph:
                continue
            if paragraph.startswith("#"):
                if current:
                    result.append((page, section, current.strip()))
                    current = ""
                section = paragraph.split("\n")[0].lstrip("# ").strip()
            if current and len(current) + len(paragraph) > size:
                result.append((page, section, current.strip()))
                # Retain complete final lines only, without breaking procedural steps.
                tail = current.split("\n")[-1]
                current = tail + "\n\n" if len(tail) <= overlap else ""
            while len(paragraph) > size:
                cut = paragraph.rfind("\n", 0, size)
                if cut < size // 2:
                    cut = paragraph.rfind(" ", 0, size)
                cut = cut if cut > 0 else size
                result.append((page, section, (current + paragraph[:cut]).strip()))
                current, paragraph = "", paragraph[max(1, cut - overlap) :].lstrip()
            current += paragraph + "\n\n"
        if current.strip():
            result.append((page, section, current.strip()))
    return result


def file_path(document):
    return (
        settings.data_dir
        / "files"
        / document.workspace_id
        / (document.id + Path(document.filename).suffix.lower())
    )


def embed(texts, query=False):
    prefix = "search_query: " if query else "search_document: "
    with httpx.Client(timeout=90) as client:
        response = client.post(
            settings.ollama_url + "/api/embed",
            json={
                "model": settings.embedding_model,
                "input": [prefix + t for t in texts],
                "truncate": False,
                "keep_alive": "5m",
                "options": {"num_thread": 2},
            },
        )
        response.raise_for_status()
        vectors = response.json()["embeddings"]
    validate_embeddings(vectors, len(texts))
    return vectors


def validate_embeddings(vectors, expected_count):
    """Reject malformed provider output before persisting partial/invalid embeddings."""
    if not isinstance(vectors, list) or len(vectors) != expected_count:
        raise ValueError("Embedding service returned incomplete results.")
    dimensions = None
    for vector in vectors:
        if not isinstance(vector, list) or not vector:
            raise ValueError("Embedding service returned an invalid vector.")
        if any(isinstance(x, bool) or not isinstance(x, (int, float)) or not math.isfinite(x) for x in vector):
            raise ValueError("Embedding service returned non-finite or non-numeric values.")
        dimensions = len(vector) if dimensions is None else dimensions
        if len(vector) != dimensions or not any(x != 0 for x in vector):
            raise ValueError("Embedding service returned inconsistent or zero vectors.")


def ingest(document_id):
    with DB() as db:
        doc = db.get(Document, document_id)
        if not doc:
            return
        doc.status, doc.progress, doc.error = "processing", 5, None
        db.commit()
        try:
            parsed = subprocess.run(
                [sys.executable, "-m", "rag.parse_worker", str(file_path(doc))],
                capture_output=True,
                text=True,
                timeout=30,
            )
            if not parsed.stdout:
                raise ValueError("Parsing exceeded resource limits or the document is invalid.")
            payload = json.loads(parsed.stdout)
            if parsed.returncode or "error" in payload:
                raise ValueError(payload.get("error", "Document parsing failed."))
            parts = chunk_pages(payload["pages"])
            count = db.scalar(
                select(func.count())
                .select_from(Chunk)
                .where(Chunk.workspace_id == doc.workspace_id, Chunk.document_id != doc.id)
            )
            if count + len(parts) > settings.max_chunks:
                raise ValueError("Workspace chunk limit reached. Contact your administrator.")
            old = {
                c.text: c.embedding
                for c in db.scalars(
                    select(Chunk).where(Chunk.document_id == doc.id, Chunk.model == settings.embedding_model)
                )
            }
            vectors = []
            for offset in range(0, len(parts), 8):
                batch = parts[offset : offset + 8]
                missing = [p[2] for p in batch if p[2] not in old]
                fresh = dict(zip(missing, embed(missing))) if missing else {}
                vectors.extend(old[p[2]] if p[2] in old else fresh[p[2]] for p in batch)
                doc.progress = min(95, 10 + int(85 * (offset + len(batch)) / len(parts)))
                db.commit()
            db.execute(delete(Chunk).where(Chunk.document_id == doc.id))
            for (page, section, text), vector in zip(parts, vectors):
                db.add(
                    Chunk(
                        workspace_id=doc.workspace_id,
                        document_id=doc.id,
                        text=text,
                        section=section,
                        page=page,
                        embedding=vector,
                        model=settings.embedding_model,
                    )
                )
            doc.status, doc.progress = "indexed", 100
            db.commit()
        except Exception as exc:
            db.rollback()
            doc = db.get(Document, document_id)
            if doc:
                doc.status, doc.progress = "failed", 0
                doc.error = (
                    str(exc)[:240]
                    if isinstance(exc, ValueError)
                    else "Parsing or embedding failed. Verify the file and local embedding model, then retry."
                )
                db.commit()


def content_hash(data):
    return hashlib.sha256(data).hexdigest()
