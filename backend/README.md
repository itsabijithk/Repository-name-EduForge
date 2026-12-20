# EduForge backend

EduForge's backend is a FastAPI service using Supabase Auth and the existing PostgreSQL schema. The service does not run schema migrations at startup. V1 makes no database schema changes and does not depend on the pending academic-registration migration.

## Configuration

Copy `.env.example` to `.env` for local work, then set the required variables:

- `SUPABASE_URL` — Supabase project URL.
- `SUPABASE_AUTH_API_KEY` — Supabase publishable key (or legacy anon key), used server-side for public Auth calls. Do not use a service-role key.
- `AUTH_REDIRECT_URL` — HTTPS URL allowed by Supabase Auth, used for email confirmation and password recovery links.
- `DATABASE_URL` — PostgreSQL connection URI; keep it private and configure SSL.
- `DATABASE_POOL_MODE` — `direct`, `session`, or `transaction`, matching the selected database endpoint.
- `CORS_ALLOWED_ORIGINS` — comma-separated exact browser origins. For production, include `https://project-wl108.vercel.app`; for the documented local preview, include `http://127.0.0.1:5500`. Wildcards are rejected. Credentialed CORS is enabled for these origins, with `Authorization` and `Content-Type` headers.

`SUPABASE_JWKS_URL` is an optional JWKS endpoint override. Set `SUPABASE_JWT_SECRET` only for a legacy HS256 project. Optional AI provider variables (`AI_PROVIDER`, `AI_API_BASE_URL`, `AI_API_KEY`, `AI_MODEL`) configure the existing backend AI routes; provider keys must remain on the backend. The V1 frontend does not currently use those routes.

The backend `.env` is excluded from Git. Existing process environment variables override values in the local file. Never put database credentials, JWT secrets, or AI provider keys in frontend code or documentation.

## Existing database compatibility

The V1 API expects the existing baseline tables and signup-profile trigger for profiles, subjects, assignments, notes, skills, skill progress, and AI history. This release adds no schema dependency and does not apply or require migrations. Local tests do not establish the state of the hosted production database; verify the deployed schema using an authorized read-only check before deployment. Do not run migration SQL against production as part of this release.

Authenticated database requests use the PostgreSQL `authenticated` role with verified Supabase JWT claims set for the transaction. Queries are scoped to the token subject, and existing RLS policies remain enabled. Do not use service-role credentials for application requests.

## Authentication behavior

`POST /auth/register` accepts full name, email, and password and sends the name as Supabase `user_metadata.display_name`. When email confirmation is enabled, signup returns `email_confirmation_required: true` without a session; the user must confirm the email before signing in. Keep email confirmation enabled.

`POST /auth/login` returns an access token and refresh token. The frontend stores these only in tab-scoped `sessionStorage`; `/auth/refresh` rotates the token pair and `/auth/logout` revokes the active Supabase session. `/auth/password-reset` returns a generic response and `/auth/password-reset/complete` accepts the recovery access token with the new password. No phone/password or SMS authentication is implemented.

Set Supabase Auth's site URL and allowed redirect URLs to include the deployed frontend and the `AUTH_REDIRECT_URL` value. The application does not change Supabase Auth, SMTP, or email-confirmation settings.
Email confirmation and password recovery require a functioning Supabase email provider. Keep the existing SMTP configuration and verify delivery separately; this release does not change it.

## API surface

The authenticated V1 frontend uses:

- Auth: `/auth/register`, `/auth/login`, `/auth/me`, `/auth/refresh`, `/auth/logout`, `/auth/password-reset`, `/auth/password-reset/complete`
- Profile: `/profiles/me`
- Workspace: `/subjects`, `/assignments`, `/notes`, `/skills`, `/skills/{skill_id}/progress`
- Dashboard counts: `/dashboard/summary`
- Health: `/health`

OpenAPI documentation is available at `/docs` when the service is running. The backend also has AI routes, but the V1 frontend does not connect to a verified AI workflow and displays an unavailable state. There is no `/analytics/overview`, PingSpace conversation API, notification preference API, or persisted program/semester profile field in this release.

## Local run and tests (PowerShell)

```powershell
Set-Location .\backend
Copy-Item .env.example .env
python -m pip install -r requirements.txt
uvicorn app:app --reload --env-file .env
```

Run the backend test suite from the repository root or `backend/`:

```powershell
python -m pytest
```

The optional PostgreSQL migration tests require `EDUFORGE_TEST_DATABASE_URL` to point to a disposable local test database whose name ends in `_test`. Never set it to the Supabase production database. See [API_REFERENCE.md](API_REFERENCE.md) for request and response contracts.
