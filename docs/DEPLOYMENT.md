# Deployment boundaries

The portfolio candidate is not deployed. Publication rights for this standalone source edition were confirmed by the owner; deployment remains a separate operation. The local run procedure is in the README and REPRODUCIBILITY.md.

Use one API worker, a dedicated data directory and protected environment file. Keep Ollama and database ports private. Production requires HTTPS, Secure cookies, an exact allowed origin, a reviewed reverse proxy and backups of both metadata and source files. Set demo access deliberately; never substitute real client documents into the public demo.

Compose/PostgreSQL is a supplied template, not a verified deployment. Inference models have their own licenses and resource requirements. Measure the intended host before choosing concurrency, memory limits or service objectives. Do not infer successful migration, restore or ingress isolation from unit tests.

For an isolated workspace, review `config/client.example.json` and use `rag.cli init-client` and the interactive `rag.cli create-admin` command. All example organization names and addresses are synthetic. No credentials ship with the project. Model/service configuration is operator-controlled; the browser cannot select arbitrary model binaries.

The existing API benchmark consumes local demo quota and requires a running model-enabled application. Prefer the offline lexical benchmark for repeatable source checks. Do not use either script against an unapproved deployment.
