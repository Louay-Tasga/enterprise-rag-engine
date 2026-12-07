# Enterprise RAG Engine

A local document-question-answering application built with FastAPI, Next.js and Ollama. The application retains its internal Meridian name. It combines document ingestion, scoped retrieval, cited answers and workspace access controls.

## Problem and approach

Teams need to search heterogeneous technical documents without placing their document corpus in a hosted model API. This implementation parses documents locally, stores chunks with source information, retrieves within the signed-in user's allowed knowledge bases, and sends selected passages to a locally configured Ollama model.

The included industrial corpus is synthetic. It is demonstration material, not operating or safety guidance. No customer data or deployment database is included.

## Implemented features

- PDF, DOCX, TXT, Markdown, CSV and XLSX ingestion with file checks, deduplication, chunking, parser subprocess limits and retries.
- Ollama embeddings and text generation; semantic, keyword and hybrid retrieval modes.
- Source identifiers, document sections/pages and citation-ID checks in streamed answers.
- Administrator, employee and viewer roles, knowledge-base permissions and owner-scoped conversation history.
- Argon2 password hashes, opaque sessions, CSRF/origin checks and request limits.
- A separate demonstration workspace, document management and basic usage metrics.

## Architecture

```mermaid
flowchart LR
    U[Next.js client] --> A[FastAPI]
    A --> P[Workspace and knowledge-base permissions]
    A --> I[Bounded parser / ingestion worker]
    I --> E[Ollama embeddings]
    I --> D[SQLAlchemy chunks and metadata]
    P --> R[Scoped retrieval]
    D --> R
    R --> G[Ollama generation]
    G --> C[Citation-ID filtering / SSE]
    C --> U
```

SQLite is the default store; a PostgreSQL deployment template is provided but was not validated here. Embeddings are stored with chunk records. The implementation scans permitted chunks and computes cosine similarity in Python; it does not use a dedicated vector database or approximate-nearest-neighbour index. Keyword ranking uses BM25, and hybrid ranking combines semantic and keyword ranks with reciprocal-rank fusion.

## Setup

Prerequisites: Python 3.12, uv, Node.js 22.13 or newer, and a separately installed Ollama service. Review scripts before running them in a shared environment.

```sh
cp .env.example .env
./scripts/setup.sh
# Install models separately if needed:
ollama pull nomic-embed-text:v1.5
ollama pull llama3.2:3b
./scripts/dev.sh
```

The setup uses locked Python and JavaScript dependencies, migrations and a synthetic demo corpus. Generation and embedding require the configured models to be available and the indexing worker to finish. The UI binds to `127.0.0.1:3210`; the backend binds to `127.0.0.1:8210`. The demo is `/demo`, and private workspace sign-in is `/app`.

`RAG_OLLAMA_URL`, `RAG_GENERATION_MODEL`, `RAG_EMBEDDING_MODEL`, `RAG_RETRIEVAL_MODE`, limits and cookie settings are listed in `.env.example`. Keep databases, uploads, actual workspace configuration and `.env` files outside version control. There are no default administrator credentials; `rag.cli create-admin` prompts for a password.

## Tests and measurement

```sh
cd backend
uv sync --frozen --python 3.12
uv run pytest -q
cd ../frontend
npm ci --ignore-scripts
npm test
npm run typecheck
npm run build
```

The build script uses Next.js’s supported Webpack option; the default Turbopack build could not bind its internal local port in the audit environment.

Tests exercise ingestion, authentication, workspace isolation, permissions, chat controls and SSE transport. See [validation](docs/VALIDATION.md) for executed checks and limits.

`scripts/benchmark.py` is an existing sequential API smoke benchmark against a running synthetic demo. It measures time to the first validated paragraph and total request time. It is not a general local-model benchmark suite, a memory profiler or a tokens-per-second benchmark. No new model-inference results are claimed in this portfolio preparation. Earlier local measurement files were excluded because their runtime conditions were not reproduced here.

## Limits

- Citation-ID validity does not establish factual grounding or engineering correctness.
- Linear scanning and Python scoring limit retrieval scalability.
- Local generation still depends on model behaviour and available memory/compute.
- Docker/PostgreSQL, TLS ingress and production load are not validated by the unit tests.
- Tenant isolation tests do not substitute for an independent security review.
- No compliance certification, production SLA or customer deployment success is claimed.

Phase 2 adds a reproducible lexical benchmark: 44 synthetic documents, 12 development questions, support recall@6 0.8611 and MRR 0.8542. It does not evaluate generation. See [architecture](docs/ARCHITECTURE.md), [reproduction](docs/REPRODUCIBILITY.md) and [benchmark protocol](docs/BENCHMARKS.md).

Next priorities: independent held-out questions, model/host benchmark runs, concurrency/load tests, and an indexed retrieval backend when corpus size warrants it.

This standalone portfolio edition excludes private client data and operational configuration. The owner has confirmed the rights to publish this edition. No code licence has been applied.
