# EduForge backend quality audit

Audit date: 2026-12-08

## Summary

The backend implements Supabase JWT verification, transaction-scoped RLS sessions, profiles, academic CRUD, skills/progress, dashboard analytics, and configurable OpenAI-compatible study tools. The complete local test suite passed. The migration also passed execution and behavioral checks in an isolated PostgreSQL 19 cluster with a minimal Supabase Auth stub. A read-only connection and schema inventory against the actual Supabase PostgreSQL 17.12 project have now succeeded; no production objects were changed.

The live Supabase schema inventory found no EduForge tables in `public`; all seven expected tables are absent, and no expected migration object-name conflicts were found. The production migration remains unapplied and requires explicit approval. AI provider behavior was tested with mocks only. The Docker image was not built because Docker is unavailable.

## Findings and fixes

### Authentication and authorization

- JWT verification checked issuer, audience, signature, and the `authenticated` role, but did not require `exp`. Tokens without expiry are now rejected; `sub` is required and token size is capped at 8 KiB.
- Unsupported token algorithms previously fell through to JWKS lookup. The verifier now accepts only HS256 when the legacy secret is configured, or ES256/RS256 through JWKS, and rejects other algorithms before network lookup.
- JWKS requests now use a five-second timeout. Supabase signing-key documentation lists ES256, RS256, and legacy HS256 as supported algorithms; EdDSA is marked as not yet generally available in the [Supabase signing-key guide](https://supabase.com/docs/guides/auth/signing-keys).
- User database sessions set the authenticated PostgreSQL role and verified JWT claims transaction-locally. Resource queries also filter by the token subject; RLS adds a second isolation layer.
- Database exceptions now return a generic 503 body rather than driver or SQL details.

### CRUD, validation, and status codes

- Profile, subject, assignment, note, skill, progress, dashboard, and AI-history routes were reviewed. Create/update models reject unknown fields such as client-supplied `user_id`; resource queries constrain both identifier and owner.
- Subject references on assignments and notes are checked against the caller and are also protected by composite `(subject_id, user_id)` foreign keys.
- Assignment completion timestamps now remain stable if a completed assignment is updated while staying completed; timestamps are set on transition and cleared when reopened.
- Lists use bounded pagination. Foreign or missing records return 404; uniqueness, FK, and delete-reference conflicts return a sanitized 409; invalid request data returns 422.
- Subject, assignment, and skill description inputs now have a 20,000-character cap; tests cover both accepted and rejected boundary lengths.
- Profile deletion was found to be available through direct database grants even though no API supported it. Since deleting a profile cascades student data but leaves the Supabase Auth identity, the migration now denies profile deletion to `authenticated`; account deletion should go through Supabase Auth.
- Progress snapshots and AI history are protected from direct rewrites. Skill progress permits SELECT/INSERT only. AI history permits SELECT/INSERT/DELETE but not UPDATE.

### Database schema and migration

- The migration defines the seven required tables and their indexes, foreign keys, update triggers, signup profile trigger, RLS policies, and grants.
- Local PostgreSQL 19 validation succeeded with a Supabase Auth stub: seven tables, ten FKs, three ownership-composite FKs, seven RLS-enabled tables, twelve policies, 21 indexes, and six triggers.
- Behavioral checks confirmed signup profile creation, caller-only profile visibility under RLS, blocked cross-user writes, blocked cross-owner subject/skill links, append-only grants, profile-delete denial, and all five `updated_at` triggers.
- These results apply only to the temporary local database. They do not prove compatibility with the actual Supabase project's existing objects or configuration.

### AI service and history

- The provider URL is configurable; non-HTTPS endpoints are rejected except exact localhost development hosts. Provider URLs with embedded credentials, query strings, or fragments are rejected, and redirects are disabled so the bearer key is not forwarded.
- HTTP calls run outside the event loop with a timeout. Provider error bodies are not returned to callers.
- Provider responses are now limited to 2 MiB before JSON parsing to avoid unbounded response reads; an oversized-response test covers this case.
- AI request schemas bound content and output size, constrain chat roles, and require a final user message. History is stored per user and can be listed or deleted only by that user.
- The database connection is checked and released before the external provider call; it is reopened only to persist the result. This avoids holding a DB connection for the provider's potentially long response time.
- Rate limiting and provider spend quotas are not implemented; configure deployment-level limits before public exposure.

### Analytics, docs, environment, and container

- Dashboard counts separate pending, in-progress, completed, and overdue assignments; latest progress is counted once per skill.
- `API_REFERENCE.md` lists routes, auth, validation, and error responses. CORS accepts exact configured HTTP(S) origins only, with credentials disabled.
- Settings load the backend-local `.env` as a fallback while process environment values take precedence. `.env` is Git-ignored; `.dockerignore` excludes environment files. No service-role key is used by the backend.
- The Dockerfile runs as a non-root user, includes the read-only inspector, exposes `/health`, and does not apply migrations automatically. CI is configured to build the image and smoke-test `/health`; the hosted workflow has not run yet because Docker is unavailable locally.
- Persistence uses SQLAlchemy async sessions and parameterized SQL text; there are no ORM mapped classes. The migration remains the schema source of truth, so ORM/schema drift is not currently applicable, though database model definitions are not represented as Python classes.
- `inspect_database.py` provided the read-only live catalog inventory. It sets the transaction read-only before metadata queries, never prints the URI, handles grants for tables that do not yet exist, and does not apply migrations.

## Test results

- Local pytest suite: **50 passed, 1 PostgreSQL integration-test module skipped** because this host has no PostgreSQL service. Database helper coverage includes transaction-scoped role and JWT claim setup plus rollback propagation, tested with a fake session.
- Database-inspector focused tests: **2 passed** after fixing grant inspection for absent EduForge tables. The live read-only inventory succeeded on PostgreSQL 17.12.
- AI route tests confirm history is persisted for the verified user only after successful provider completion; configuration/provider failures do not write history.
- Fifteen repeatable migration behavior test cases cover schema objects, RLS ownership isolation across all seven tables, signup profile creation, cross-owner foreign keys, grants, profile-delete denial, append-only progress, and timestamp triggers on a disposable local database. They run in the new PostgreSQL-backed GitHub Actions job; that remote workflow has not yet been executed.
- Targeted auth, migration-structure, config, and mocked AI transport tests: **16 passed**.
- Syntax: AST parse passed for 29 backend Python files.
- Dependency check: no broken requirements.
- `git diff --check`: passed.

Tests prove local code behavior with fakes and the isolated PostgreSQL stub. They do not prove live Supabase connectivity, actual project schema compatibility, external AI provider behavior, or a built Docker image.

## Exact next steps

1. Review the prepared migration against the verified live inventory; the public schema is empty and expected name conflicts were not found.
2. Prepare and present the exact migration execution plan. Do not apply it without explicit approval.
3. After approval and migration, verify tables, RLS, ownership isolation, foreign keys, grants, and backend sessions against Supabase.
4. In an environment with Docker, build and run the backend image with secrets supplied at runtime.
5. Configure the AI provider key/model and run an authorized provider smoke test before claiming live AI integration.
