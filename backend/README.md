# EduForge backend

## Supabase configuration

1. Create or open the EduForge project in Supabase.
2. In **Project Settings → API**, copy the project URL to `SUPABASE_URL`.
3. Copy the project's publishable key (or legacy anon key) to `SUPABASE_AUTH_API_KEY`. The backend uses it only for Supabase Auth signup and password login; never use a service-role key.
4. In **Connect** or **Project Settings → Database**, copy a PostgreSQL URI to `DATABASE_URL`. Keep it in the backend `.env` only. For a persistent Uvicorn service, choose Direct if its network can reach the endpoint, otherwise choose the shared Session pooler; set `DATABASE_POOL_MODE` to `direct` or `session` to match. Use `transaction` only for a short-lived/serverless deployment; the backend disables prepared statement caches and the local pool for that mode. The backend requires SSL and handles the dashboard's `sslmode=require` URI option.
5. Supabase asymmetric signing keys are verified through the project JWKS endpoint. For a legacy HS256 project only, put its JWT secret in `SUPABASE_JWT_SECRET`. Never put either value in frontend configuration or commit `.env`.
6. Copy `.env.example` to `.env`, replace placeholders locally, and install dependencies:

   ```powershell
   Copy-Item .env.example .env
   # Edit .env and enter project values locally.
   python -m pip install -r requirements-dev.txt
   ```

`core.config` loads this backend-local `.env` when the app starts. Existing process environment variables take precedence, so deployment environment settings override local file values. The file is excluded from Git.

In development, CORS allows the documented static frontend origin `http://127.0.0.1:5500`. For production, set `CORS_ALLOWED_ORIGINS` to the exact comma-separated HTTPS frontend origin(s), such as `https://app.example.edu`. Wildcards are rejected; credentials are disabled, and only the `Authorization` and `Content-Type` headers are allowed. `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, and browser preflight are supported.

The publishable/anon key is used only for the public Supabase Auth endpoints. No service-role key is needed.

## Render deployment

Create a **Web Service** using the **Docker** runtime. Set the repository Root Directory to `backend` and Dockerfile Path to `Dockerfile`. The image uses Python 3.12, installs production dependencies from `requirements.txt`, and starts the Dockerfile command. Leave Render's Docker Command and pre-deploy command unset. The container listens on `0.0.0.0:$PORT`; its default and exposed port are `10000`, and Render's `PORT` value overrides that default. Set the Render health-check path to `/health`. This endpoint is a liveness check and does not require PostgreSQL. Application startup never runs migrations.

Set these environment variable **names** in Render (enter values only in Render's environment settings):

- Required for authenticated database APIs: `SUPABASE_URL`, `DATABASE_URL`, `CORS_ALLOWED_ORIGINS`.
- Recommended: `ENVIRONMENT=production`, `DATABASE_POOL_MODE=session` for the Supabase Session Pooler, and `APP_NAME`/`APP_VERSION` if desired.
- ES256 JWT verification derives JWKS from `SUPABASE_URL`; `SUPABASE_JWKS_URL` may be set explicitly. Keep `SUPABASE_JWT_SECRET` blank for asymmetric signing keys.
- Live AI features require backend-only `AI_API_KEY` and `AI_MODEL`; `AI_PROVIDER` and `AI_API_BASE_URL` are configurable.

Set `CORS_ALLOWED_ORIGINS` to the exact Vercel HTTPS origin, with comma-separated exact origins only if multiple domains are needed. Do not include a wildcard. Keep database URLs, JWT secrets, and AI provider keys in Render only; never place them in frontend configuration. No production migration is run by the image or service startup.

After a successful database login, run `python inspect_database.py` from the backend directory for a read-only inventory of schemas, tables, foreign keys, indexes, triggers, extensions, RLS policies, and selected grants. It places its catalog queries in a PostgreSQL read-only transaction, reports missing or additional MVP tables, and never prints the database URI. It does not run migrations.

## Prepared migration

`migrations/202612070001_initial_schema.sql` creates the seven MVP tables, signup profile trigger, indexes, ownership constraints, and RLS policies. It has not been applied. Review it first, then only after explicit project-lead approval, open **Supabase Dashboard → SQL Editor**, paste the migration, inspect the statements, and run it once. Do not run it against an existing project until checking for name conflicts and backing up any existing data.

The assignment and note subject references include `user_id` in their composite foreign keys. This prevents attaching a record to another student's subject. A subject with linked assignments or notes must be disassociated or have its records removed before the subject can be deleted. Skill progress records are append-only snapshots: the authenticated database role can select or insert them, but cannot update or delete them. They are removed with their parent skill.

The API verifies Supabase access-token issuer, audience, signature, expiry, and UUID subject. Asymmetric keys are checked against the project's JWKS endpoint; legacy HS256 is supported only when `SUPABASE_JWT_SECRET` is explicitly set. Protected database dependencies begin a transaction, set the PostgreSQL role to `authenticated`, and set the verified JWT claims for that transaction so `auth.uid()` and RLS apply. Do not use service-role credentials for API requests.

## Profile API

Authenticated routes provide `GET /profiles/me` and `PATCH /profiles/me`. The API derives the profile ID from the verified bearer token, filters every query by that ID, and also relies on the authenticated PostgreSQL role and RLS. The signup trigger in the prepared migration creates the initial profile row. These database-backed routes require the migration to be applied before use.

`POST /auth/register` creates the Supabase Auth user and sends the submitted full name as `user_metadata.display_name`, which the existing signup trigger copies into `profiles.display_name`. If email confirmation is enabled, the response has `email_confirmation_required: true` and no access token; the student must confirm the email and then use `POST /auth/login`. Program, semester, and selected subject names are retained as Supabase user metadata; they do not add columns or bypass the existing schema. `POST /auth/login` returns the Supabase access token used by protected API routes.

## Academic APIs

The authenticated API exposes CRUD routes for `GET/POST /subjects`, `GET/PATCH/DELETE /subjects/{subject_id}`, `GET/POST /assignments`, `GET/PATCH/DELETE /assignments/{assignment_id}`, and `GET/POST /notes`, `GET/PATCH/DELETE /notes/{note_id}`. Request schemas reject unknown fields such as client-supplied `user_id`; ownership comes from the verified token. Queries also filter by that user ID, and PostgreSQL RLS remains active for every request. Assignments and notes accept an optional subject only when that subject belongs to the caller. Database uniqueness or reference conflicts return HTTP 409; records outside the caller's scope return HTTP 404. These routes require the prepared schema migration.

## Skills and dashboard APIs

The authenticated `GET/POST /skills` and `GET/PATCH/DELETE /skills/{skill_id}` routes manage a student's skills. `GET/POST /skills/{skill_id}/progress` lists or appends level snapshots; progress cannot be updated or deleted through the API, matching the database grants. `GET /dashboard/summary` returns subject, assignment-status, overdue-assignment, skill, and latest-progress counts. All analytics are scoped to the authenticated student.

## AI study tools

Configure `AI_API_KEY` and `AI_MODEL` locally to enable the OpenAI-compatible provider adapter. `AI_API_BASE_URL` defaults to `https://api.openai.com/v1`; the backend rejects non-HTTPS provider URLs except localhost development endpoints and does not follow redirects with the bearer key. Authenticated routes provide `POST /ai/chat`, `/ai/summarize`, `/ai/quiz`, `/ai/study-plan`, `GET /ai/history`, and `DELETE /ai/history/{history_id}`. AI request content is sent to the configured provider and stored in the student's RLS-protected history table. Without a key/model the routes return 503; provider failures return a sanitized 502.

## Local run and tests (PowerShell)

```powershell
Set-Location C:\Users\abhij\EduForge\Repository-name-EduForge\backend
Copy-Item .env.example .env
python -m pip install -r requirements-dev.txt
uvicorn app:app --reload --env-file .env
```

Production dependency versions are pinned in `requirements.txt` for Python 3.12. Test-only dependencies (`pytest` and the pinned Starlette TestClient compatibility package `httpx2`) are in `requirements-dev.txt`. Recheck the full set when updating these pins. With development dependencies installed, run `python -m pytest` from either the repository root or `backend/`; the root `pytest.ini` configures module imports and the backend test path. `/health` is a process liveness check; `/health/database` checks PostgreSQL connectivity and reports 503 if it is unavailable or not configured.

Migration behavioral tests in `tests/test_migration_postgres.py` run only when `EDUFORGE_TEST_DATABASE_URL` points to a disposable loopback PostgreSQL database whose name ends in `_test`. They apply the migration and Supabase Auth stub to that empty database. Never set this variable to the Supabase project or any database containing data. GitHub Actions provisions a fresh PostgreSQL 17 service for these checks. Locally, create a new empty database for each run, then:

```powershell
$env:EDUFORGE_TEST_DATABASE_URL = "postgresql://postgres:postgres@127.0.0.1:5432/eduforge_test"
python -m pytest -q -p no:cacheprovider
Remove-Item Env:EDUFORGE_TEST_DATABASE_URL
```

See [API_REFERENCE.md](API_REFERENCE.md) for endpoint and payload behavior. A backend-only container recipe is provided in `Dockerfile`; inject secrets at runtime and do not copy `.env` into the image. The container includes migration SQL as review material but never runs it automatically. The image has not been built on this host because Docker is not installed.
