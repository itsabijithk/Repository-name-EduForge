# EduForge Frontend

Responsive HTML/CSS/JavaScript frontend for **EduForge**, built on the `frontend-development` branch with a centralized API service layer ready for FastAPI + Supabase integration.

## Pages Included
- `index.html` — Landing page
- `pages/login.html` — Student sign-in
- `pages/register.html` — Student registration
- `pages/dashboard.html` — Student Dashboard
- `pages/subjects.html` — Subjects & Courses manager
- `pages/assignments.html` — Assignments & Deadlines tracker
- `pages/notes.html` — Study Notes manager
- `pages/ai-study-room.html` — PingSpace AI Study Room (integrated chat history, subject context, mock & live PingSpace API)
- `pages/skills.html` — Skill Tracker & milestones
- `pages/analytics.html` — Progress Analytics
- `pages/settings.html` — Profile, theme, and FastAPI backend connector

## Local Preview
Serve the `frontend/` directory over HTTP:

```powershell
cd Repository-name-EduForge\frontend
python -m http.server 5500
```

Then open `http://127.0.0.1:5500/index.html`.

## Connecting to FastAPI & PingSpace Backends
All API calls live in `js/api.js` and read endpoints from `js/config.js`:
1. **EduForge FastAPI**: Set `USE_MOCK: false` and `BASE_URL: 'http://127.0.0.1:8000'` in `js/config.js` (or toggle in **Settings** for the current session).
2. **PingSpace AI**: Set `USE_MOCK_AI: false` and `PINGSPACE_BASE_URL: 'http://127.0.0.1:5000'` in `js/config.js` (or via the **PingSpace API** button inside `AI Study Room`).
3. Ensure CORS is enabled on the backend servers for your frontend origin.
4. No permanent local storage (`localStorage` / IndexedDB) or separate frontend database is used.
