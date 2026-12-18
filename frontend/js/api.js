/**
 * FastAPI adapter for the EduForge V1 browser client.
 * Endpoint paths and payloads mirror the backend contracts.
 */
(function (global) {
  const cfg = () => global.EDUFORGE_CONFIG;
  const session = () => global.EDUFORGE_SESSION;
  let refreshInFlight = null;

  class ApiError extends Error {
    constructor(message, status = 500, details = null) {
      super(message);
      this.name = 'ApiError';
      this.status = status;
      this.details = details;
    }
  }

  function persistAuthenticatedSession() {
    try {
      session().saveSession();
    } catch (_) {
      session().clearSession();
      throw new ApiError('Browser session storage is unavailable. Sign-in could not be saved in this tab.', 0);
    }
  }

  async function responsePayload(response) {
    if (response.status === 204) return null;
    const text = await response.text();
    if (!text) return null;
    if ((response.headers.get('content-type') || '').includes('application/json')) {
      try {
        return JSON.parse(text);
      } catch (_) {
        throw new ApiError('FastAPI returned an invalid JSON response.', 502);
      }
    }
    return text;
  }

  function errorMessage(payload, status) {
    if (payload && typeof payload === 'object') {
      return payload.detail || payload.message || `Request failed (${status})`;
    }
    return typeof payload === 'string' && payload ? payload : `Request failed (${status})`;
  }

  function requireObject(value, message) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new ApiError(message, 502, value);
    }
    return value;
  }

  async function refreshSession() {
    const refreshToken = session().refreshToken;
    if (!refreshToken) return false;
    if (refreshInFlight) return refreshInFlight;

    refreshInFlight = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), cfg().TIMEOUT_MS);
      try {
        const response = await fetch(`${cfg().BASE_URL}${cfg().ENDPOINTS.auth.refresh}`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refresh_token: refreshToken }),
          signal: controller.signal,
        });
        const payload = await responsePayload(response);
        if (!response.ok) {
          if (response.status === 401) {
            session().clearSession();
            return false;
          }
          throw new ApiError(errorMessage(payload, response.status), response.status, payload);
        }
        if (!payload || !payload.access_token || !payload.refresh_token) {
          throw new ApiError('FastAPI returned an incomplete refreshed session.', 502, payload);
        }
        session().accessToken = payload.access_token;
        session().refreshToken = payload.refresh_token;
        if (payload.user) session().user = payload.user;
        persistAuthenticatedSession();
        return true;
      } catch (error) {
        if (error instanceof ApiError) throw error;
        if (error.name === 'AbortError') {
          throw new ApiError('Session refresh timed out while contacting EduForge API.', 408);
        }
        throw new ApiError(`Unable to refresh the session from ${cfg().BASE_URL}.`, 0);
      } finally {
        clearTimeout(timer);
        refreshInFlight = null;
      }
    })();
    return refreshInFlight;
  }

  async function liveFetch(endpoint, options = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), cfg().TIMEOUT_MS);
    const { _retried = false, authToken, ...requestOptions } = options;
    const headers = {
      ...(requestOptions.body ? { 'Content-Type': 'application/json' } : {}),
      ...(requestOptions.headers || {}),
    };
    const bearerToken = authToken || session().accessToken;
    const unauthenticatedEndpoints = [
      cfg().ENDPOINTS.auth.login,
      cfg().ENDPOINTS.auth.register,
      cfg().ENDPOINTS.auth.passwordReset,
      cfg().ENDPOINTS.auth.passwordResetComplete,
    ];
    const mayRefresh = !authToken && !unauthenticatedEndpoints.includes(endpoint);
    if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;

    try {
      const response = await fetch(`${cfg().BASE_URL}${endpoint}`, {
        ...requestOptions,
        credentials: requestOptions.credentials || 'include',
        headers,
        signal: controller.signal,
      });

      if (response.status === 401 && !_retried && mayRefresh && await refreshSession()) {
        return liveFetch(endpoint, { ...requestOptions, _retried: true });
      }

      const payload = await responsePayload(response);
      if (!response.ok) {
        throw new ApiError(errorMessage(payload, response.status), response.status, payload);
      }
      return payload;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (error.name === 'AbortError') {
        throw new ApiError('Request timed out while contacting EduForge API.', 408);
      }
      throw new ApiError(
        `Unable to reach FastAPI backend at ${cfg().BASE_URL}. Check the service and CORS configuration.`,
        0
      );
    } finally {
      clearTimeout(timer);
    }
  }

  const healthApi = {
    async check() {
      const data = await liveFetch(cfg().ENDPOINTS.health, { method: 'GET' });
      return { status: 'online', backendReachable: true, data, mode: 'FastAPI' };
    },
  };

  const authApi = {
    async login(credentials) {
      const email = String(credentials.email || '').trim().toLowerCase();
      if (!email || !credentials.password) {
        throw new ApiError('Email and password are required.', 422);
      }
      const result = requireObject(await liveFetch(cfg().ENDPOINTS.auth.login, {
        method: 'POST',
        body: JSON.stringify({ email, password: credentials.password }),
      }), 'FastAPI returned an invalid sign-in response.');
      if (!result.user || typeof result.user !== 'object' || Array.isArray(result.user) || !result.user.id) {
        throw new ApiError('FastAPI returned an incomplete sign-in session.', 502, result);
      }
      if (!result.access_token || !result.refresh_token) {
        throw new ApiError('FastAPI returned an incomplete sign-in session.', 502, result);
      }
      session().accessToken = result.access_token;
      session().refreshToken = result.refresh_token;
      session().user = result.user;
      persistAuthenticatedSession();
      return result;
    },

    async register(payload) {
      const fullName = String(payload.fullName || '').trim();
      const email = String(payload.email || '').trim().toLowerCase();
      if (!fullName || !email || !payload.password) {
        throw new ApiError('Please complete all required registration fields.', 422);
      }
      const result = requireObject(await liveFetch(cfg().ENDPOINTS.auth.register, {
        method: 'POST',
        body: JSON.stringify({ fullName, email, password: payload.password }),
      }), 'FastAPI returned an invalid registration response.');
      if (!result.user || typeof result.user !== 'object' || Array.isArray(result.user) || !result.user.id) {
        throw new ApiError('FastAPI returned an incomplete registration response.', 502, result);
      }
      if (result.email_confirmation_required) {
        session().clearSession();
        return result;
      }
      if (!result.access_token || !result.refresh_token || !result.user) {
        throw new ApiError('FastAPI returned an incomplete registration session.', 502, result);
      }
      session().accessToken = result.access_token;
      session().refreshToken = result.refresh_token;
      session().user = result.user;
      persistAuthenticatedSession();
      return result;
    },

    async getCurrentUser() {
      return liveFetch(cfg().ENDPOINTS.auth.me, { method: 'GET' });
    },

    async logout() {
      if (session().accessToken) {
        try {
          await liveFetch(cfg().ENDPOINTS.auth.logout, { method: 'POST' });
        } catch (error) {
          if (error.status !== 401) throw error;
        }
      }
      session().clearSession();
      return { ok: true };
    },

    async requestPasswordReset(email) {
      const normalized = String(email || '').trim().toLowerCase();
      if (!normalized || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
        throw new ApiError('Enter a valid email address first.', 422);
      }
      return liveFetch(cfg().ENDPOINTS.auth.passwordReset, {
        method: 'POST',
        body: JSON.stringify({ email: normalized }),
      });
    },

    async completePasswordReset(accessToken, password) {
      if (typeof accessToken !== 'string' || !accessToken.trim()) {
        throw new ApiError('The password reset link is invalid or expired.', 401);
      }
      if (typeof password !== 'string' || password.length < 6) {
        throw new ApiError('Password must be at least 6 characters.', 422);
      }
      return liveFetch(cfg().ENDPOINTS.auth.passwordResetComplete, {
        method: 'POST',
        authToken: accessToken,
        body: JSON.stringify({ access_token: accessToken, password }),
      });
    },
  };

  const subjectView = (row) => ({ ...row, colorHex: row.color || '#38BDF8' });
  const dateOnly = (value) => {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const pad = (part) => String(part).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  };
  const assignmentView = (row) => ({
    ...row,
    subjectId: row.subject_id,
    dueDate: dateOnly(row.due_at),
    notes: row.description || '',
    isOverdue: row.status !== 'completed' && Boolean(row.due_at) && new Date(row.due_at) < new Date(),
  });
  const noteView = (row) => ({
    ...row,
    subjectId: row.subject_id,
    updatedAt: row.updated_at,
    tags: Array.isArray(row.tags) ? row.tags : [],
  });
  const skillView = (row, progress = []) => ({
    ...row,
    progress: progress.length ? Number(progress[0].level) : null,
    latestProgress: progress[0] || null,
  });
  const subjectColor = (value) => ({
    cyan: '#38BDF8',
    indigo: '#818CF8',
    emerald: '#34D399',
    amber: '#FBBF24',
  }[value] || value || null);
  const optionalId = (value) => value || null;
  const resourceUrl = (base, id) => `${base}/${encodeURIComponent(id)}`;

  async function listAll(endpoint) {
    const pageSize = 100;
    const rows = [];
    for (let offset = 0; ; offset += pageSize) {
      const page = await liveFetch(
        `${endpoint}?limit=${pageSize}&offset=${offset}`,
        { method: 'GET' }
      );
      if (!Array.isArray(page)) throw new ApiError(`FastAPI returned an invalid list for ${endpoint}.`, 502, page);
      rows.push(...page);
      if (page.length < pageSize) return rows;
    }
  }

  const subjectsApi = {
    async list() {
      return (await listAll(cfg().ENDPOINTS.subjects)).map(subjectView);
    },
    async create(payload) {
      if (!String(payload.name || '').trim()) throw new ApiError('Subject name is required.', 422);
      const body = {
        name: payload.name.trim(),
        description: payload.description || null,
        color: subjectColor(payload.color),
      };
      return subjectView(await liveFetch(cfg().ENDPOINTS.subjects, {
        method: 'POST',
        body: JSON.stringify(body),
      }));
    },
    async update(id, patch) {
      const body = {};
      if ('name' in patch) body.name = patch.name;
      if ('description' in patch) body.description = patch.description;
      if ('color' in patch) body.color = subjectColor(patch.color);
      return subjectView(await liveFetch(resourceUrl(cfg().ENDPOINTS.subjects, id), {
        method: 'PATCH',
        body: JSON.stringify(body),
      }));
    },
    async remove(id) {
      return liveFetch(resourceUrl(cfg().ENDPOINTS.subjects, id), { method: 'DELETE' });
    },
  };

  const assignmentsApi = {
    async list() {
      return (await listAll(cfg().ENDPOINTS.assignments)).map(assignmentView);
    },
    async create(payload) {
      if (!String(payload.title || '').trim()) throw new ApiError('Assignment title is required.', 422);
      const body = {
        title: payload.title.trim(),
        subject_id: optionalId(payload.subjectId),
        due_at: payload.dueDate ? new Date(`${payload.dueDate}T23:59:00`).toISOString() : null,
        priority: payload.priority || 'medium',
        description: payload.notes || null,
      };
      return assignmentView(await liveFetch(cfg().ENDPOINTS.assignments, {
        method: 'POST',
        body: JSON.stringify(body),
      }));
    },
    async update(id, patch) {
      const body = {};
      for (const key of ['title', 'status', 'priority']) {
        if (key in patch) body[key] = patch[key];
      }
      if ('subjectId' in patch) body.subject_id = optionalId(patch.subjectId);
      if ('dueDate' in patch) {
        body.due_at = patch.dueDate ? new Date(`${patch.dueDate}T23:59:00`).toISOString() : null;
      }
      if ('notes' in patch) body.description = patch.notes || null;
      return assignmentView(await liveFetch(resourceUrl(cfg().ENDPOINTS.assignments, id), {
        method: 'PATCH',
        body: JSON.stringify(body),
      }));
    },
    async remove(id) {
      return liveFetch(resourceUrl(cfg().ENDPOINTS.assignments, id), { method: 'DELETE' });
    },
  };

  const notesApi = {
    async list() {
      return (await listAll(cfg().ENDPOINTS.notes)).map(noteView);
    },
    async create(payload) {
      if (!String(payload.title || '').trim()) throw new ApiError('Note title is required.', 422);
      const body = {
        title: payload.title.trim(),
        content: payload.content == null ? '' : payload.content,
        subject_id: optionalId(payload.subjectId),
        tags: Array.isArray(payload.tags) ? payload.tags : [],
      };
      return noteView(await liveFetch(cfg().ENDPOINTS.notes, {
        method: 'POST',
        body: JSON.stringify(body),
      }));
    },
    async update(id, patch) {
      const body = {};
      for (const key of ['title', 'content', 'tags']) {
        if (key in patch) body[key] = patch[key];
      }
      if ('subjectId' in patch) body.subject_id = optionalId(patch.subjectId);
      return noteView(await liveFetch(resourceUrl(cfg().ENDPOINTS.notes, id), {
        method: 'PATCH',
        body: JSON.stringify(body),
      }));
    },
    async remove(id) {
      return liveFetch(resourceUrl(cfg().ENDPOINTS.notes, id), { method: 'DELETE' });
    },
  };

  const skillsApi = {
    async list() {
      const rows = await listAll(cfg().ENDPOINTS.skills);
      return Promise.all(rows.map(async (row) => {
        const history = await liveFetch(
          `${resourceUrl(cfg().ENDPOINTS.skills, row.id)}/progress`,
          { method: 'GET' }
        );
        return skillView(row, history);
      }));
    },
    async create(payload) {
      if (!String(payload.name || '').trim()) throw new ApiError('Skill name is required.', 422);
      const body = {
        name: payload.name.trim(),
        category: payload.category || null,
        description: payload.description || null,
      };
      return liveFetch(cfg().ENDPOINTS.skills, {
        method: 'POST',
        body: JSON.stringify(body),
      });
    },
    async logProgress(id, level, note = '') {
      return liveFetch(`${resourceUrl(cfg().ENDPOINTS.skills, id)}/progress`, {
        method: 'POST',
        body: JSON.stringify({ level, note: note || null }),
      });
    },
  };

  const dashboardApi = {
    async getSummary() {
      const [summary, subjects, assignments, notes] = await Promise.all([
        liveFetch(cfg().ENDPOINTS.dashboard.summary, { method: 'GET' }),
        subjectsApi.list(),
        assignmentsApi.list(),
        notesApi.list(),
      ]);
      const skillsCount = summary.skill_count;
      const upcomingAssignments = assignments
        .filter((item) => item.status !== 'completed')
        .sort((a, b) => (a.due_at || '9999').localeCompare(b.due_at || '9999'))
        .slice(0, 5);
      return {
        user: session().user || { fullName: 'Student' },
        stats: {
          subjectsCount: summary.subject_count,
          pendingAssignments: summary.pending_assignment_count + summary.in_progress_assignment_count,
          notesCount: notes.length,
          skillsCount,
          completedAssignments: summary.completed_assignment_count,
          overdueAssignments: summary.overdue_assignment_count,
        },
        upcomingAssignments,
        subjects,
        notes,
      };
    },
  };

  const settingsApi = {
    async get() {
      const profile = requireObject(
        await liveFetch(cfg().ENDPOINTS.settings.profile, { method: 'GET' }),
        'FastAPI returned an invalid profile response.'
      );
      const authUser = session().user || {};
      return {
        user: {
          ...authUser,
          fullName: profile.display_name || authUser.fullName || '',
          email: authUser.email || '',
        },
        preferences: { theme: session().theme || 'dark' },
      };
    },
    async updateProfile(patch) {
      const fullName = String(patch.fullName || '').trim();
      if (!fullName) throw new ApiError('Full name is required.', 422);
      const profile = await liveFetch(cfg().ENDPOINTS.settings.profile, {
        method: 'PATCH',
        body: JSON.stringify({ display_name: fullName }),
      });
      session().user = { ...(session().user || {}), fullName: profile.display_name };
      session().saveSession();
      return profile;
    },
    async updatePreferences(patch) {
      const unsupported = Object.keys(patch).filter((key) => key !== 'theme');
      if (unsupported.length) {
        throw new ApiError(`Unsupported preferences: ${unsupported.join(', ')}.`, 400);
      }
      if (patch.theme !== 'dark' && patch.theme !== 'light') {
        throw new ApiError('Theme must be dark or light.', 422);
      }
      session().theme = patch.theme;
      global.document.documentElement.setAttribute('data-theme', patch.theme);
      session().saveSession();
      return { theme: session().theme };
    },
  };

  global.EduForgeApi = {
    ApiError,
    health: healthApi,
    auth: authApi,
    dashboard: dashboardApi,
    subjects: subjectsApi,
    assignments: assignmentsApi,
    notes: notesApi,
    skills: skillsApi,
    settings: settingsApi,
  };
})(window);
