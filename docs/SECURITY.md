# Security model and release gate

This is a functional foundation, not an independently certified or penetration-tested enterprise product. No SOC 2, HIPAA, GDPR or other compliance claim is made. Do not expose it publicly until the owner explicitly approves deployment after the checks below.

## Implemented controls

- Server-side workspace, knowledge-base, role and conversation-owner checks; separate public demo cookie and dataset.
- Argon2 password hashing, random opaque HttpOnly/SameSite=Strict sessions, hashed session storage, expiry and revocation. Set Secure cookies in HTTPS deployments.
- Exact origin and per-session CSRF checks for authenticated writes. Login/session creation also requires the configured origin. There is no permissive CORS policy.
- Declared body-size bounds, file limits and content validation, path-independent storage names, Office archive expansion checks, parser process deadlines, no macro execution, no document-driven tools.
- Validated citation IDs before streaming each paragraph; instructions in retrieved text are explicitly untrusted.
- Per-IP and per-session question limits, persisted demo attempt limits, global daily demo attempts, finite model output, total generation deadline and two inference slots. Full slots return 503 with Retry-After. There is no unbounded waiting queue.
- Safe error messages omit exception internals and filesystem paths; Uvicorn access logging is disabled by the supplied scripts to avoid incidental query logging. Auth secrets are not logged by application code.
- No published database or Ollama ports in Compose; local development binds only 127.0.0.1. Security headers include nosniff, same-origin referrers and denied camera/microphone/geolocation permissions. The frontend remains the same-origin proxy.
- Original documents require authenticated fetches. PDF viewer receives a blob, never an arbitrary filesystem URL. Markdown does not render raw HTML or external images, and generated links are not executable.

## Remaining limitations and deployment requirements

1. Run ONE API worker. Inference concurrency and ingestion scheduling are process-local. Rate event checks are serialized within this process but are not a distributed token bucket. A reverse proxy must enforce connection/body/rate limits and a hard daily budget before public release. Do not trust arbitrary X-Forwarded-For; configure only known proxy addresses. Through the Next.js rewrite proxy, per-IP accounting may collapse clients into the proxy IP, which is conservative but can penalize all users together. Validate the real ingress path before launch.
2. Dedicated deployments are preferred. Application-level scoping has automated tests but has not undergone independent multi-tenant review or database row-level-security enforcement. Administrators are trusted within their own workspace.
3. No SSO, MFA, invitation email, self-service password recovery, enterprise audit log or formal retention policy is implemented. Admin provisioning is local CLI/UI. Add an identity provider before deployments that require it. Passwords must be shared through an approved secure channel; no passwords ship with this repository.
4. Parse subprocesses have resource bounds, but native macOS is not a complete network/filesystem sandbox. The application has no parser network operations; a parser-library exploit remains a risk. For hostile inputs, use a separate hardened no-network parser container, malware scanning and stronger file validation. Anonymous demo uploads are forbidden.
5. Citations are checked structurally, not with a claim-entailment model. A model can cite a real passage incorrectly, miss conflicts, or follow malicious document content despite instructions. Never use demo documents for real equipment work. Human review remains essential.
6. SQLite files and source files are not application-encrypted. Use FileVault/encrypted disks, TLS, encrypted backups and OS access controls. Backup and restore must include metadata and files together. Secure cookie settings and origin must match the final domain.
7. Only source-file bytes are counted in the dashboard; this is not full database/vector/log disk usage. There is a 20,000-chunk ceiling but no commercial per-customer storage quota. Apply filesystem capacity alerts and a tested retention policy.
8. Native and SQLite paths are tested here. PostgreSQL/Compose, Mac mini resource behavior, external TLS ingress and public abuse controls still require target-environment validation. Docker was unavailable on the development host.
9. The Next.js proxy timeout is explicitly 150 seconds to outlast the API's 120-second generation deadline. Configure any upstream reverse proxy similarly and disable SSE buffering. Validate cancellation propagation and simultaneous requests on the actual hosting path.
10. Dependency audits are snapshots, not guarantees. Re-run `npm audit` and `pip-audit` before release, and patch affected dependencies. Avoid publishing development servers.

## Release checklist

- Review model licenses and actual client document permissions.
- Use a unique dedicated database, data volume, server port allocation and workspace config.
- Confirm login, logout, expired sessions, role revocation, cross-workspace IDOR and demo quotas against production ingress.
- Confirm restore from a fresh encrypted backup and recovery of interrupted ingestion.
- Benchmark the chosen model on the intended isolated host with an approved resource budget.
- Test realistic client documents and adversarial instructions; inspect citations and superseded versions.
- Obtain explicit owner deployment approval. No deployment has been performed by this build.

## Phase 2 verification

48 backend tests pass, including authorization before query embedding in all three modes, archived/cross-workspace access, current-role enforcement, CSRF/origin rejection, Secure/HttpOnly/SameSite cookie flags and malformed embedding responses. Two frontend transport tests pass. This is a targeted regression suite, not a penetration test. No model service, hostile native-parser exploit, distributed deployment or production ingress was exercised.
