# EduForge backend API reference

All data routes require `Authorization: Bearer <Supabase access token>`. JWT issuer, audience, signature, expiration, and authenticated role are verified by the backend. Data requests run as the PostgreSQL `authenticated` role with the verified subject set transaction-locally; queries also constrain results to that subject. This release performs no schema changes and expects the existing baseline schema; this document does not verify the current state of the hosted production database.

Interactive OpenAPI documentation is available at `/docs` when the service is running. Responses use JSON except successful deletes and logout, which return `204 No Content`. The existing production database migrations are already applied; this release does not apply or require a new migration. Academic profile schema work is excluded from this release.

For browser-based frontend calls from another origin, configure exact allowed origins in backend `CORS_ALLOWED_ORIGINS`. Credentialed CORS is enabled for those exact origins, with `Authorization` and `Content-Type` headers and the API's required methods. Wildcard origins are rejected. The frontend currently sends bearer tokens and includes credentials on cross-origin requests.

## Authentication

| Method | Path | Behavior |
| --- | --- | --- |
| POST | `/auth/register` | Create a Supabase Auth user from `{ "fullName": "...", "email": "...", "password": "..." }` |
| POST | `/auth/login` | Exchange `{ "email": "...", "password": "..." }` for a Supabase access token |
| POST | `/auth/refresh` | Exchange `{ "refresh_token": "..." }` for rotated access and refresh tokens |
| GET | `/auth/me` | Validate the bearer token and return the authenticated subject ID |
| POST | `/auth/logout` | Revoke the current Supabase session using its bearer token |
| POST | `/auth/password-reset` | Request a reset email; returns a generic response to avoid account enumeration |
| POST | `/auth/password-reset/complete` | Set a new password using `{ "access_token": "...", "password": "..." }` from the recovery link |

`fullName`, `email`, and `password` are required for registration. Registration maps `fullName` to Supabase `user_metadata.display_name`, which the existing signup trigger uses to create `profiles.display_name`; it does not accept or persist academic registration fields. The API requires `SUPABASE_URL` and `SUPABASE_AUTH_API_KEY` (a publishable or legacy anon key); service-role credentials are not used. `AUTH_REDIRECT_URL` is the allowed HTTPS return URL used for signup confirmation and password recovery links. With email confirmation enabled, registration returns HTTP 201 with `email_confirmation_required: true` and no access or refresh token; the user must confirm their email and then sign in. If confirmation is disabled in Supabase, signup returns an authenticated session. Login returns 401 for invalid credentials and tokens on success. The browser retains tokens in tab-scoped `sessionStorage`; refresh rotates both tokens. Confirmation and recovery delivery depend on the existing Supabase email provider; SMTP settings are not changed by this release.

## Profiles

| Method | Path | Behavior |
| --- | --- | --- |
| GET | `/profiles/me` | Read the caller's profile |
| PATCH | `/profiles/me` | Update `display_name` (up to 120 characters) and/or HTTP(S) `avatar_url` |

New profiles are expected to be created by the existing Supabase Auth signup trigger. These routes require the existing `profiles` table and trigger; this release does not install or change them. Students cannot delete profile rows directly, because that would orphan the Supabase Auth identity; account deletion should use the Supabase Auth account-deletion flow.

The frontend settings page uses `/profiles/me`; it updates only `display_name`. Email changes remain in Supabase Auth, and academic preferences or notification settings are not persisted by this release.

## Subjects

| Method | Path | Behavior |
| --- | --- | --- |
| GET | `/subjects` | List caller's subjects; optional `limit` (1–100, default 50) and `offset` |
| POST | `/subjects` | Create `{ "name": "Biology", "description": "...", "color": "#4267A9" }` |
| GET | `/subjects/{subject_id}` | Read one subject |
| PATCH | `/subjects/{subject_id}` | Update `name`, `description`, or `color`; nullable fields can be cleared |
| DELETE | `/subjects/{subject_id}` | Delete a subject with no linked assignments or notes |

Subject names are unique per user. Color must be a six-digit hex value such as `#4267A9`.
Subject descriptions are limited to 20,000 characters.

## Assignments

| Method | Path | Behavior |
| --- | --- | --- |
| GET | `/assignments` | List caller's assignments, due date first; optional `limit` and `offset` |
| POST | `/assignments` | Create title, optional description/subject/due time, status, and priority |
| GET | `/assignments/{assignment_id}` | Read one assignment |
| PATCH | `/assignments/{assignment_id}` | Update provided fields; changing status maintains `completed_at` |
| DELETE | `/assignments/{assignment_id}` | Delete one assignment |

Status values: `pending`, `in_progress`, `completed`. Priority values: `low`, `medium`, `high`. `due_at` must include a timezone. `subject_id` may be null or reference one of the caller's subjects.
Assignment descriptions are limited to 20,000 characters.

## Notes

| Method | Path | Behavior |
| --- | --- | --- |
| GET | `/notes` | List caller's notes, most recently updated first; optional `limit` and `offset` |
| POST | `/notes` | Create title, content, optional subject, and tags |
| GET | `/notes/{note_id}` | Read one note |
| PATCH | `/notes/{note_id}` | Update provided fields; subject can be cleared |
| DELETE | `/notes/{note_id}` | Delete one note |

Titles are limited to 200 characters, content to 200,000 characters, and tags to 50 values of at most 50 characters each.

## Skills and dashboard

| Method | Path | Behavior |
| --- | --- | --- |
| GET/POST | `/skills` | List or create skills; GET accepts optional `limit` and `offset` |
| GET/PATCH/DELETE | `/skills/{skill_id}` | Read, update, or delete a skill |
| GET/POST | `/skills/{skill_id}/progress` | Read progress history (optional `limit`/`offset`) or append a level snapshot from 0 to 100 |
| GET | `/dashboard/summary` | Return subject, assignment status, overdue, skill, and latest-progress counts |

Skill descriptions are limited to 20,000 characters. Progress snapshots are append-only for the authenticated role and are deleted when their parent skill is deleted.

## AI study assistant

| Method | Path | Behavior |
| --- | --- | --- |
| POST | `/ai/chat` | Continue a bounded user/assistant conversation |
| POST | `/ai/summarize` | Summarize study material |
| POST | `/ai/quiz` | Generate practice questions and an answer key |
| POST | `/ai/study-plan` | Create a time-bounded plan from goals and constraints |
| GET | `/ai/history` | List caller's history; optional `task_type`, `limit` (1–100), and `offset` |
| DELETE | `/ai/history/{history_id}` | Delete one caller-owned history entry |

AI content is transmitted to the configured OpenAI-compatible provider and stored in RLS-protected `ai_history`. Configure `AI_API_KEY` and `AI_MODEL` on the backend only. The backend does not return provider error bodies or follow redirects with the key. The V1 frontend does not use these routes and shows an explicit unavailable state until its AI integration is verified.

There is no `/analytics/overview` endpoint in the current API. The V1 frontend does not display generated study-hour charts, streaks, focus distributions, or subject-mastery statistics.

## Error responses

- `401`: missing or invalid access token.
- `404`: record not found within the caller's scope.
- `409`: database uniqueness, foreign-key, or delete-reference conflict.
- `422`: invalid request data.
- `502`: configured AI provider failed or returned an invalid response.
- `503`: Supabase Auth/JWKS, database, or AI configuration is unavailable.
