# Architecture and RAG pipeline

Status: implemented source inspected and automated checks executed; local-model inference was not reproduced in this audit. The owner has confirmed publication rights for this standalone portfolio edition.

## Components and ownership

| Component | Responsibility | Durable state |
| --- | --- | --- |
| Next.js client / same-origin proxy | Authentication UI, uploads, source views, SSE rendering | None authoritative |
| FastAPI | Identity, role/workspace/KB checks, endpoints, orchestration | SQLAlchemy models |
| One ingestion worker | Recover uploaded/interrupted jobs; bounded parsing and indexing | Document status and chunk rows |
| Parser subprocess | Extract supported file text with provenance | Temporary process only |
| Ollama endpoint | Embedding and generation requests | Operator-managed model files |
| SQLite / optional PostgreSQL | Users, hashed sessions, documents, chunks, conversations, usage | Database and separate source volume |

The supported orchestration is one API worker. Process-local locks/semaphores do not provide distributed coordination. SQLite is the tested backend; PostgreSQL/Compose remain unexecuted deployment templates.

```mermaid
flowchart TB
  Browser[Browser: untrusted input] --> Proxy[Next.js same-origin proxy]
  Proxy --> API[FastAPI identity + authorization]
  API --> DB[(Scoped SQL records)]
  API --> Files[(Generated-ID source files)]
  API --> Worker[Single ingestion worker]
  Worker --> Parser[Disposable bounded parser]
  Parser --> Chunks[Text + page/section + provenance]
  Chunks --> Embeddings[Configured Ollama embedding service]
  Embeddings --> DB
  API --> Retrieval[Authorized chunk scan and ranking]
  DB --> Retrieval
  Retrieval --> LLM[Configured Ollama generation service]
  LLM --> Filter[Citation-ID paragraph filter]
  Filter --> Browser
```

## 1. Admission and parsing

Uploads pass extension, MIME and content checks. Supported formats are PDF, DOCX, text/Markdown, CSV and XLSX. Office archive expansion and macro checks reduce parser exposure; text must decode as UTF-8. PDF extraction has a page bound and does not perform OCR. Spreadsheet provenance uses sheet/row text, not invented PDF pages. Files use generated identifiers; deduplication is scoped to a workspace.

The worker persists lifecycle state: uploaded → processing → indexed, or failed with an explicit retry path. Interrupted processing is recovered on startup. Parsing runs with a 30-second parent deadline, a CPU bound, and an additional address-space bound on Linux. This is resource containment, not a complete OS network/filesystem sandbox.

## 2. Chunking, embedding and commit

`backend/rag/ingestion.py` preserves headings, paragraphs and source page/section metadata. Default size is 1,600 characters with 180-character overlap; these are character counts, not tokenizer counts. Long paragraphs split at a nearby boundary. Phase 2 guarantees forward progress even when overlap exceeds the chosen word-boundary offset.

The embedding function submits batches of eight to the configured Ollama embedding API. Phase 2 rejects missing/excess vectors, empty/mismatched dimensions, booleans/non-numeric values, non-finite values and all-zero vectors. Successful vectors can be reused for matching cached chunks. The new chunk set is committed after embedding completes; failed documents do not enter retrieval. A model change requires re-indexing. No model weights or client documents are shipped.

## 3. Retrieval and authorization

`backend/rag/retrieval.py` first obtains allowed knowledge bases and joins chunks/documents constrained by workspace, allowed KB, indexed status and embedding model. Optional KB/document filters cannot widen that scope. If no authorized rows remain, it returns before any query embedding call. Tests cover keyword, semantic and hybrid modes under this condition.

- **Keyword:** BM25-style term scoring on title plus chunk text; k1=1.2, b=0.75, corpus statistics computed over authorized rows. Nonpositive lexical matches are discarded.
- **Semantic:** exact cosine similarity on stored vectors; no ANN index or external vector database.
- **Hybrid:** reciprocal-rank fusion, `1/(60+r_semantic) + 1/(60+r_keyword)` with zero-based ranks in this implementation.

Identical chunk text is deduplicated; multiple distinct chunks from the same document can remain. Default top-k is six. Ranking is a linear authorized-corpus scan with Python vector scoring: approximately O(Nd) for N vectors of dimension d, plus lexical processing and sorting. Vectors are JSON database values; this design is suited to bounded corpora, not millions of vectors. The configured 20,000-chunk workspace ceiling is not a load-test result.

## 4. Generation and persistence

```mermaid
sequenceDiagram
  participant C as Client
  participant A as FastAPI
  participant D as SQL store
  participant O as Ollama
  C->>A: Question + session + CSRF/origin
  A->>D: Resolve current identity and allowed KBs
  A->>D: Read only authorized indexed chunks
  opt Semantic or hybrid and authorized rows exist
    A->>O: Embed question
    O-->>A: Validated vector
  end
  A->>A: Rank / deduplicate / assign source IDs
  A-->>C: SSE source records
  A->>O: System rules + untrusted passages + question
  O-->>A: Generated text stream
  A->>A: Filter paragraphs by known citation IDs
  A-->>C: Accepted paragraphs and completion
```

The model receives selected passages as untrusted evidence and has no application tool-execution capability. Generation is bounded by configured concurrency, deadline and output cap; overload returns 503 with Retry-After. Citation checking verifies referenced IDs exist; it cannot prove entailment, completeness or truth. Prompt injection remains possible despite instruction separation. Conversation access is owner-scoped; source availability and permissions constrain historical content.

## Decisions and tradeoffs

Keeping vectors beside relational records simplifies consistency and deployment but increases scoring cost. One worker simplifies ingestion recovery but constrains scale and availability. Filtering before embedding/ranking avoids cross-workspace candidates, while application-level isolation still needs independent adversarial review. Citation filtering makes omissions visible but may suppress useful uncited text without preventing misleading cited text.

See [reproduction](REPRODUCIBILITY.md), [measured benchmark](BENCHMARKS.md) and [security boundaries](SECURITY.md). No historical host benchmark or installed-model claim is reused as a new measurement.
