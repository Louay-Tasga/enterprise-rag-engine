# Reproducible lexical retrieval benchmark

Executed on the prepared source: **44 synthetic documents, 176 chunks, 12 development questions**, top-k=6, 20 timed repetitions per query after one warm-up each (240 timed requests).

| Metric | Measured |
| --- | ---: |
| Hit rate: at least one expected document in top-k chunks | 1.000 |
| Mean recall of expected supporting document IDs | 0.8611 |
| Mean reciprocal rank of first expected document | 0.8542 |
| Warm local latency median | 10.10 ms |
| Warm local latency p95 | 11.99 ms |

These are keyword/BM25 measurements including SQL reads and ranking. Placeholder vectors exist only to satisfy the chunk schema; an assertion prevents use of the embedding function. This measures neither semantic retrieval nor a complete RAG response. Hit rate 1.0 does **not** mean every supporting document was found: one question retrieves only one of three expected supporting documents, and multiple chunks from a document can consume top-k slots.

The questions and corpus were developed together; this is a regression fixture, not a held-out quality estimate. Warm single-process timing on one host is not a throughput or p95 production SLA. Timing varies with machine load. No LLM token rate, memory peak, hallucination rate or model comparison was measured.

Run the command in [reproduction](REPRODUCIBILITY.md). Aggregate and per-question results, protocol settings and input SHA-256 fingerprints are in `benchmarks/retrieval.json`. A future semantic comparison must freeze model digests, use independent questions, record hardware/concurrency and report failures as well as successful answers.
