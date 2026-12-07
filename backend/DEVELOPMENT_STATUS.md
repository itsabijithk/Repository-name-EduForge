# EduForge backend progress

Updated: 2026-12-08

## Roadmap

| Phase | Scope | Status |
| --- | --- | --- |
| 1 | Existing project audit and backend foundation | Complete |
| 2 | Supabase configuration and database schema | Read-only Supabase PostgreSQL 17.12 connection and schema inventory verified; migration prepared but not approved or applied |
| 3 | Authentication and user profiles | Implemented; JWT tests and profile route tests pass |
| 4 | Subjects, assignments, and notes APIs | Implemented; ownership-scoped fake-session route tests pass |
| 5 | Skill tracking and analytics | Implemented; SQL schema/RLS validated locally and API queries tested with fakes |
| 6 | AI Study Assistant | Implemented; provider transport tested with mocks, no live provider configured |
| 7 | Backend tests and security audit | 50 tests pass locally; repeatable PostgreSQL migration tests are configured for CI |
| 8 | Frontend API integration documentation | Complete in `API_REFERENCE.md`; exact-origin CORS is configurable |
| 9 | Deployment preparation | Non-root Dockerfile, backend CI tests, PostgreSQL migration tests, and Docker health smoke check prepared; hosted workflow has not run yet |

## Remaining blockers

- The production migration has not been run; explicit approval is still required.
- AI provider requests were tested with mocks only; no provider key is configured and no external AI request was made.
- No local Docker runtime is available; the GitHub Actions workflow now builds the image and checks `/health`, but that hosted check has not run yet.
- Database connectivity and catalog inspection were verified against the actual Supabase project. Database-backed API sessions and CRUD/RLS behavior have not yet been exercised against it.

## Latest verification

- Local backend test suite: **50 passed, 1 PostgreSQL integration-test module skipped** because this host has no PostgreSQL test service; `pip check` found no broken requirements.
- Read-only connection loaded `DATABASE_URL` from `backend/.env` and connected to PostgreSQL **17.12**. The inventory found 44 non-system base tables across Supabase-managed schemas, no `public` tables, and all seven EduForge tables absent. No expected migration object-name conflicts were found.
- Catalog inventory reported 30 foreign keys, 147 indexes, 15 triggers, 26 RLS-enabled tables, no visible policies, and five extensions. The expected EduForge table grants are not applicable while those tables are absent.
- The inspection used a `READ ONLY` transaction and did not modify the database or local credentials.
- Mocked AI route tests verify user-owned history persistence happens after provider completion and is skipped on provider errors.
- Fifteen PostgreSQL migration behavior test cases are configured for an ephemeral PostgreSQL 17 service in GitHub Actions, including timestamp-trigger behavior. The workflow parses locally but has not yet run on GitHub.
- Transaction-scoped user-session tests verify local RLS claims, role setup, transaction lifetime, and rollback propagation on request failure using a fake session.
- Isolated PostgreSQL 19 validation with a minimal Supabase Auth stub: migration applied successfully; seven tables, ten foreign keys including three ownership-composite foreign keys, seven RLS-enabled tables, twelve policies, 21 indexes, and six triggers verified.
- Signup trigger created profiles for both synthetic Auth users. RLS returned only the caller's profile and blocked a cross-user insert. Assignment and skill-progress composite foreign keys blocked cross-owner links.
- Grants verified: profiles cannot be deleted by `authenticated`; skill progress allows SELECT/INSERT only; AI history allows SELECT/INSERT/DELETE but not UPDATE.
- Updated-at triggers passed for profiles, subjects, assignments, notes, and skills.
- Python AST syntax check passed for 29 backend files; `pip check` found no broken requirements; `git diff --check` passed.
- `backend/.env` remains Git-ignored and was not modified.
- GitHub Actions now installs the pinned Python 3.12 backend dependencies, checks dependency consistency, and runs the backend suite on backend changes.
