# EduForge Frontend

The protected Chat page supports private student conversations, groups, message history, unread counts, and Supabase Realtime message notifications. Messaging requires the backend messaging API and the reviewed `202612160001_messaging.sql` migration; local mock mode uses in-memory conversations only.

Responsive HTML/CSS/JavaScript frontend for **EduForge**, with a centralized API layer and Supabase Auth integration.

## Pages Included
- `index.html` — Landing page
- `pages/login.html` — Student sign-in
- `pages/register.html` — Student registration
- `pages/dashboard.html` — Student Dashboard
- `pages/subjects.html` — Subjects & Courses manager
- `pages/assignments.html` — Assignments & Deadlines tracker
- `pages/notes.html` — Study Notes manager
- `pages/ai-study-room.html` — EduForge AI Study Room (authenticated chat, summaries, quizzes, study plans, and saved history through FastAPI)
- `pages/skills.html` — Skill Tracker & milestones
- `pages/analytics.html` — Progress Analytics
- `pages/settings.html` — Profile, theme, and FastAPI backend connector

## Local Preview
Install the pinned dependencies, build the static files and serve the `frontend/` directory over HTTP:

```powershell
cd Repository-name-EduForge\frontend
npm ci
npm run build
python -m http.server 5500 --directory dist
```

Then open `http://127.0.0.1:5500/index.html`.
The local build publishes the Supabase SDK and retains the checked-in local config and mock mode. It does not require production environment variables.

## Vercel deployment

Create a Vercel project with **Root Directory** `frontend`, **Framework Preset** `Other`, **Build Command** `npm run build`, and **Output Directory** `dist`. `vercel.json` records the build command and output directory; set the root directory in Vercel Project Settings.

Add these Vercel environment variables for each deployment environment:

- `EDUFORGE_SUPABASE_URL` — Supabase project URL.
- `EDUFORGE_SUPABASE_PUBLISHABLE_KEY` — Supabase publishable key only.
- `EDUFORGE_API_BASE` — exact HTTPS origin of the FastAPI service.
- `EDUFORGE_TRUSTED_API_ORIGINS` — comma-separated exact HTTPS API origins, including `EDUFORGE_API_BASE`.

The build embeds these public browser settings in `dist/js/supabase-config.js` and sets live API mode. The pinned Supabase browser SDK is copied to `dist/assets/vendor/supabase.js`. Direct `.html` page URLs and their relative assets are served as static files; no SPA rewrite is needed. Preview deployments need their frontend origin added to the backend's exact `CORS_ALLOWED_ORIGINS` setting.

Never add database URLs/passwords, service-role keys, JWT secrets, or AI provider keys to Vercel frontend variables. The generated browser configuration is public by design.

### Supabase Auth setup

1. From `frontend/`, install the pinned browser SDK and test dependencies with `npm ci`.
2. In `js/supabase-config.js`, set `EDUFORGE_SUPABASE_URL` and `EDUFORGE_SUPABASE_PUBLISHABLE_KEY` from Supabase Project Settings → API. Use only the project URL and publishable key in browser code; never use a secret or service-role key.
3. Keep `EDUFORGE_TRUSTED_API_ORIGINS` as exact FastAPI origins. The default permits only `http://127.0.0.1:8000`; production must supply the exact HTTPS API origin(s).
4. In Supabase Auth URL Configuration, set the Site URL and allow the deployed EduForge login URL as a redirect. The frontend requests email confirmation and returns to `pages/login.html`.
5. Set the FastAPI `CORS_ALLOWED_ORIGINS` to the exact frontend origin. The backend development default is `http://127.0.0.1:5500`; production must explicitly set its HTTPS frontend origin(s).

Supabase JS persists the PKCE session in tab-scoped `sessionStorage`, refreshes tokens automatically, and reads the current access token only when making a request to an allowlisted EduForge API origin. EduForge does not copy that JWT into its own session object, and PingSpace receives only its separately configured PingSpace token. The Supabase Auth settings enable confirmation links; tests use a mocked SDK and do not contact Supabase.

## Connecting to FastAPI & PingSpace Backends
All API calls live in `js/api.js` and read endpoints from `js/config.js`:
1. **EduForge FastAPI**: Set `USE_MOCK: false` in `js/config.js` and keep `BASE_URL` within `EDUFORGE_TRUSTED_API_ORIGINS` (or choose a trusted origin in **Settings** for the current session). Requests outside the list are rejected before fetch.
2. **EduForge AI Study Room** uses the authenticated FastAPI routes `/ai/chat`, `/ai/summarize`, `/ai/quiz`, `/ai/study-plan`, and `/ai/history`. Keep `USE_MOCK: true` for local sample responses; set it to `false` to use the FastAPI backend and configured provider. All requests use the existing trusted API origin and Supabase access token handling.
   Configure `AI_API_KEY`, `AI_MODEL`, and provider settings on the backend only. Never place provider credentials or Supabase service-role keys in browser configuration.
3. **PingSpace** remains a separate integration configured by `USE_MOCK_AI` and `PINGSPACE_BASE_URL`; it continues to receive only its separately configured PingSpace token and never the EduForge Supabase token.
4. Ensure CORS is enabled on the FastAPI backend for the exact frontend origin.
4. No permanent local storage (`localStorage` / IndexedDB) or separate frontend database is used.

## Frontend tests

```powershell
cd Repository-name-EduForge\frontend
npm ci
npm test
```

The Vercel build requires the pinned SDK dependency to be installed from `package-lock.json`; the build publishes only its browser UMD asset. No credentials are stored in the npm lockfile.

## Live CRUD field coverage

The live API adapters in `js/api.js` map the UI model onto the current FastAPI schema. Fields outside the API contract are hidden in live forms and are not included in live requests.

| Module | Saved by the current API | Existing UI fields not supported by the current API |
| --- | --- | --- |
| Subjects | Name, description, hex color | Course code, credits, instructor, schedule, grade target, syllabus progress. These need database columns and API fields/endpoints. |
| Assignments | Title, description, subject UUID, due timestamp, status, priority | Estimated hours. Overdue is derived from an unfinished assignment’s due date; it is not stored as a status. Estimated hours need a database field and API support. |
| Notes | Title, content, subject UUID, tags | No current form fields are omitted. |
| Skills | Name, category, description, skill CRUD; append-only progress level (0–100), note, and recorded timestamp | Target hours, logged hours, separate proficiency labels, and milestones. Persisting these needs schema/API additions. Current progress entries are numeric percentages. |

The current skills API supports skill updates and deletion, so the live page exposes those actions too. Every ID used in a live resource path is checked as a UUID before sending.

## Dashboard and profile/settings coverage

The live dashboard uses `GET /dashboard/summary` for subject, assignment, status, overdue, and skill counts, and the existing list endpoints for assignment/subject cards and the notes count. It does not report fabricated weekly hours, focus time, streaks, or subject-progress percentages. Weekly study activity and subject progress are unavailable until the backend exposes those fields and records.

Live Progress Analytics also uses `/dashboard/summary` for supported counts. It does not call a nonexistent `/analytics/overview` route or display sample weekly hours, focus distribution, streaks, or subject mastery as live statistics.

The profile page reads and updates only `display_name` and `avatar_url` through `/profiles/me`. The account email is read and changed through Supabase Auth, never through the profile endpoint. Theme is session-only. The current backend has no storage for academic program/semester, weekly study hours, focus statistics, subject progress, notification preferences, or other user preferences; live settings omit those controls instead of claiming they were saved.
