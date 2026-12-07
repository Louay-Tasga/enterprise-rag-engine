import io
import zipfile
import pytest
from sqlalchemy import select
from conftest import login
from rag.ingestion import validate_file, extract, chunk_pages, ingest, file_path
from rag.db import DB, Document, Chunk
from rag.retrieval import validate_citations, grounded_line


@pytest.mark.parametrize(
    "name,mime,data",
    [
        ("evil.exe", "application/octet-stream", b"bad"),
        ("fake.pdf", "application/pdf", b"not pdf"),
        ("file.txt", "text/plain", b"\x00binary"),
        ("file.md", "image/png", b"text"),
        ("file.docx", "application/octet-stream", b"PKwrong"),
        ("empty.txt", "text/plain", b""),
    ],
)
def test_reject_invalid_uploads(name, mime, data):
    with pytest.raises(ValueError):
        validate_file(name, mime, data)


def test_office_zip_bomb_and_wrong_office_type():
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("xl/workbook.xml", "x" * 100)
    with pytest.raises(ValueError):
        validate_file("file.docx", "application/octet-stream", b.getvalue())


def test_page_and_section_provenance():
    parts = chunk_pages(
        [(3, "Page 3", "# Pump maintenance\n\nInterval is 400 hours.\n\nKeep this complete procedure.")],
        size=100,
        overlap=20,
    )
    assert all(p[0] == 3 for p in parts)
    assert parts[0][1] == "Pump maintenance"
    assert extract(b"# Test\n\nContent", ".md")[0][0] is None
    with pytest.raises(ValueError):
        chunk_pages([(None, "x", "a")], size=10, overlap=10)


def test_docx_csv_xlsx_parsers():
    from docx import Document as Word
    from openpyxl import Workbook

    d = Word()
    d.add_paragraph("Hydraulic maintenance")
    table = d.add_table(rows=1, cols=2)
    table.cell(0, 0).text = "HX-400"
    table.cell(0, 1).text = "400 hours"
    b = io.BytesIO()
    d.save(b)
    assert "400 hours" in extract(b.getvalue(), ".docx")[0][2]
    w = Workbook()
    w.active.title = "Parts"
    w.active.append(["HX-400", 40])
    b = io.BytesIO()
    w.save(b)
    p = extract(b.getvalue(), ".xlsx")
    assert p[0][1] == "Parts" and "HX-400" in p[0][2] and p[0][0] is None
    assert "HX-400 | 40" in extract(b"equipment,flow\nHX-400,40", ".csv")[0][2]


def test_upload_hash_deduplication_and_path_safety(client):
    h = login(client)
    r = client.post(
        "/api/documents",
        headers=h,
        data={"kb_id": "alpha-kb"},
        files={"file": ("../../escape.txt", b"New text content", "text/plain")},
    )
    assert r.status_code == 201, r.text
    with DB() as db:
        d = db.get(Document, r.json()["id"])
        assert d.filename == "escape.txt"
        assert ".." not in str(file_path(d))
        assert file_path(d).exists()
    assert (
        client.post(
            "/api/documents",
            headers=h,
            data={"kb_id": "alpha-kb"},
            files={"file": ("different.txt", b"New text content", "text/plain")},
        ).status_code
        == 409
    )


def test_ingestion_only_marks_indexed_after_success(client, monkeypatch):
    h = login(client)
    r = client.post(
        "/api/documents",
        headers=h,
        data={"kb_id": "alpha-kb"},
        files={"file": ("manual.md", b"# Test\n\nUseful evidence", "text/markdown")},
    )
    did = r.json()["id"]
    monkeypatch.setattr(
        "rag.ingestion.embed", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("secret internal path"))
    )
    ingest(did)
    with DB() as db:
        d = db.get(Document, did)
        assert d.status == "failed"
        assert "secret" not in d.error
        assert not list(db.scalars(select(Chunk).where(Chunk.document_id == did)))
    monkeypatch.setattr("rag.ingestion.embed", lambda texts, **k: [[1, 0] for t in texts])
    ingest(did)
    with DB() as db:
        assert db.get(Document, did).status == "indexed"


def test_unknown_citations_are_never_streamed():
    sources = [{"id": "S1"}]
    assert validate_citations("Interval 400 hours. [S1]", sources)
    assert not validate_citations("Interval 400 hours. [S999]", sources)
    assert not validate_citations("Uncited invented fact.", sources)
    assert grounded_line("Claim [S1] [S999]", sources) == ""
    assert grounded_line("Do this now.", sources) == ""


def test_real_pdf_page_numbers_and_scanned_rejection():
    from pypdf import PdfWriter
    from pypdf.generic import DictionaryObject, NameObject, DecodedStreamObject

    writer = PdfWriter()
    page = writer.add_blank_page(width=300, height=300)
    font = DictionaryObject(
        {
            NameObject("/Type"): NameObject("/Font"),
            NameObject("/Subtype"): NameObject("/Type1"),
            NameObject("/BaseFont"): NameObject("/Helvetica"),
        }
    )
    page[NameObject("/Resources")] = DictionaryObject(
        {NameObject("/Font"): DictionaryObject({NameObject("/F1"): writer._add_object(font)})}
    )
    stream = DecodedStreamObject()
    stream.set_data(b"BT /F1 12 Tf 20 200 Td (HX-400 interval: 400 hours) Tj ET")
    page[NameObject("/Contents")] = writer._add_object(stream)
    buffer = io.BytesIO()
    writer.write(buffer)
    pages = extract(buffer.getvalue(), ".pdf")
    assert pages[0][0] == 1 and "400 hours" in pages[0][2]
    blank = PdfWriter()
    blank.add_blank_page(width=300, height=300)
    buffer = io.BytesIO()
    blank.write(buffer)
    with pytest.raises(ValueError, match="OCR"):
        extract(buffer.getvalue(), ".pdf")
