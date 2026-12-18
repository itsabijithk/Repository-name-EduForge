# EduForge frontend

EduForge's frontend is a static HTML, CSS, and JavaScript application served directly by Vercel. It has no bundler or frontend package manifest. All API requests go through `js/api.js` to the existing FastAPI service; there is no mock-data fallback.

## V1 pages

- `index.html` — public landing page
- `pages/login.html` and `pages/register.html` — email/password authentication
- `pages/dashboard.html` — account-backed counts, assignments, and subjects
- `pages/subjects.html` — subject CRUD
- `pages/assignments.html` — assignment CRUD and status updates
- `pages/notes.html` — note CRUD
- `pages/skills.html` — skill records and append-only progress snapshots
- `pages/settings.html` — profile display name, tab-scoped theme, and API health check
- `pages/ai-study-room.html` — explicit unavailable state until the frontend has a verified integration with the existing AI API
- `pages/analytics.html` — explicit unavailable state; the current API has no analytics overview endpoint

## Local preview

From the repository root, serve the frontend directory:

```powershell
Set-Location .\frontend
python -m http.server 5500
```

Open `http://127.0.0.1:5500/index.html`. Run the FastAPI service separately at `http://127.0.0.1:8000`. Configure that exact frontend origin in backend `CORS_ALLOWED_ORIGINS`.

The default API base is localhost during local development and the EduForge Render service on the hosted frontend. `window.EDUFORGE_API_BASE` can override the default if a script sets it before `js/config.js` loads. Hosted overrides must use HTTPS and cannot target localhost or a loopback address; invalid production overrides fail during configuration instead of silently sending requests to a developer machine. Vercel does not inject runtime environment variables into this static application; there is no Vercel environment variable currently consumed by the frontend.

## Authentication and browser state

Registration and login use email/password. Email confirmation remains enabled: after registration, users confirm the email and then sign in. The backend returns rotated refresh tokens from `/auth/refresh`; the browser keeps access and refresh tokens in tab-scoped `sessionStorage` and clears them after a successful `/auth/logout`. Passwords are sent only to the backend Auth routes and are not persisted by the frontend.

Because browser JavaScript can read `sessionStorage`, protect the application against cross-site scripting and serve it only over HTTPS in production. No token is stored in `localStorage` or embedded in frontend source.

## Tests and checks

Run the frontend's dependency-free tests from the repository root:

```powershell
node --test frontend/tests/*.test.cjs
```

The static site is served as-is; do not add a build system to deploy it.
