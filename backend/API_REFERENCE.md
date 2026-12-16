# EduForge backend API reference

All data routes require `Authorization: Bearer <Supabase access token>`. JWT issuer, audience, signature, expiration, and authenticated role are verified by the backend. Data requests run as the PostgreSQL `authenticated` role with the verified subject set transaction-locally; queries also constrain results to that subject. The production migration is still pending, so database-backed routes are not ready for deployment against Supabase yet.

Interactive OpenAPI documentation is available at `/docs` when the service is running. Responses use JSON except successful deletes, which return `204 No Content`.

For browser-based frontend calls from another origin, configure exact allowed origins in backend `CORS_ALLOWED_ORIGINS`. The API does not enable wildcard origins or credential cookies.

## Authentication

| Method | Path | Behavior |
| --- | --- | --- |
| POST | `/auth/register` | Create a Supabase Auth user from `{ "fullName": "...", "email": "...", "password": "...", "program": "...", "semester": "...", "selectedSubjects": [{ "code": "...", "name": "..." }] }` |
| POST | `/auth/login` | Exchange `{ "email": "...", "password": "..." }` for a Supabase access token |

`fullName`, `email`, and `password` are required for registration; the other fields are optional. Registration maps `fullName` to Supabase `user_metadata.display_name`, which the existing signup trigger uses to create `profiles.display_name`. Program, semester, and selected subject code/name values remain in Auth user metadata; they do not change the relational schema. The API requires `SUPABASE_URL` and `SUPABASE_AUTH_API_KEY` (a publishable or legacy anon key); service-role credentials are not used. If email confirmation is enabled, registration returns HTTP 201 with `email_confirmation_required: true` and no access token; the user must confirm their email and then sign in. Otherwise the response includes an access token and user summary. Login returns 401 for invalid credentials and a bearer access token on success.

## Profiles

| Method | Path | Behavior |
| --- | --- | --- |
| GET | `/profiles/me` | Read the caller's profile |
| PATCH | `/profiles/me` | Update `display_name` (up to 120 characters) and/or HTTP(S) `avatar_url` |

New profiles are created by the Supabase Auth signup trigger in the migration. Students cannot delete profile rows directly, because that would orphan the Supabase Auth identity; account deletion should use the Supabase Auth account-deletion flow.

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

AI content is transmitted to the configured OpenAI-compatible provider and stored in RLS-protected `ai_history`. Configure `AI_API_KEY` and `AI_MODEL` on the backend only. The backend does not return provider error bodies or follow redirects with the key.

## Student messaging

| Method | Path | Behavior |
| --- | --- | --- |
| GET | `/messaging/students?q=...` | Search registered students by display name; returns only an ID and display name (2–80 character query, up to 20 results) |
| GET | `/messaging/conversations` | List the caller's conversations with latest message preview and unread count |
| POST | `/messaging/direct` | Create or return a private conversation for `{ "student_id": "<uuid>" }` |
| POST | `/messaging/groups` | Create `{ "name": "...", "member_ids": ["<uuid>"] }` |
| POST | `/messaging/conversations/{conversation_id}/members` | Add members to a group; only its creator/owner may do so |
| GET | `/messaging/conversations/{conversation_id}/messages` | Read the latest messages visible to a conversation member (up to 100) |
| POST | `/messaging/conversations/{conversation_id}/messages` | Append `{ "content": "..." }` (1–10,000 characters) |
| POST | `/messaging/conversations/{conversation_id}/read` | Mark the caller's conversation as read |

Every route requires a Supabase Auth bearer token. The `202612160001_messaging.sql` migration creates the messaging tables and RLS policies; apply it only after the initial profiles schema is installed and approved. The migration adds `messages` to `supabase_realtime` when that publication exists. The browser subscribes to message inserts, while PostgreSQL RLS enforces member visibility. Messages are append-only for authenticated users. Membership, database grants, and RLS jointly restrict access.

## Error responses

- `401`: missing or invalid access token.
- `404`: record not found within the caller's scope.
- `409`: database uniqueness, foreign-key, or delete-reference conflict.
- `422`: invalid request data.
- `502`: configured AI provider failed or returned an invalid response.
- `503`: Supabase Auth/JWKS, database, or AI configuration is unavailable.
