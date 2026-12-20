/**
 * EduForge Centralized API Service Layer
 * --------------------------------------
 * All pages interact with backend/mock data exclusively through this layer.
 * Switching EDUFORGE_CONFIG.USE_MOCK to false seamlessly routes calls to FastAPI.
 */
(function (global) {
  const cfg = () => global.EDUFORGE_CONFIG;
  const session = () => global.EDUFORGE_SESSION;
  const store = () => global.EDUFORGE_MOCK_STORE;

  class ApiError extends Error {
    constructor(message, status = 500, details = null) {
      super(message);
      this.name = 'ApiError';
      this.status = status;
      this.details = details;
    }
  }

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const COLOR_TO_HEX = { cyan: '#38bdf8', indigo: '#818cf8', emerald: '#34d399', amber: '#fbbf24' };
  const HEX_TO_COLOR = Object.fromEntries(Object.entries(COLOR_TO_HEX).map(([name, hex]) => [hex, name]));

  function requireUuid(id, resource) {
    if (typeof id !== 'string' || !UUID_PATTERN.test(id)) {
      throw new ApiError(`${resource} ID must be a valid UUID.`, 422);
    }
    return encodeURIComponent(id);
  }

  function relatedId(value) {
    if (value === undefined || value === null || value === '') return null;
    if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
      throw new ApiError('Subject ID must be a valid UUID.', 422);
    }
    return value;
  }

  function apiErrorMessage(detail, fallback) {
    if (Array.isArray(detail)) {
      return detail.map((issue) => {
        const field = Array.isArray(issue.loc) ? issue.loc.filter((part) => part !== 'body').join('.') : '';
        return `${field ? `${field}: ` : ''}${issue.msg || 'Invalid value'}`;
      }).join('; ') || fallback;
    }
    if (typeof detail === 'string' && detail) return detail;
    return fallback;
  }

  function normalizeSubject(row) {
    const colorHex = row.color || null;
    return {
      id: row.id,
      name: row.name,
      description: row.description || '',
      colorHex,
      color: HEX_TO_COLOR[(colorHex || '').toLowerCase()] || 'cyan',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function subjectPayload(payload) {
    const body = {};
    if (Object.hasOwn(payload, 'name')) body.name = String(payload.name || '').trim();
    if (Object.hasOwn(payload, 'description')) body.description = payload.description || null;
    if (Object.hasOwn(payload, 'color')) {
      body.color = payload.color ? (COLOR_TO_HEX[payload.color] || payload.color) : null;
    }
    return body;
  }

  function localDate(isoValue) {
    if (!isoValue) return '';
    const parsed = new Date(isoValue);
    if (Number.isNaN(parsed.getTime())) return '';
    const year = parsed.getFullYear();
    const month = String(parsed.getMonth() + 1).padStart(2, '0');
    const day = String(parsed.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function dueAtFromDate(value) {
    if (!value) return null;
    const candidate = new Date(`${value}T23:59:00`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(candidate.getTime())
      || localDate(candidate.toISOString()) !== value) {
      throw new ApiError('Due date must be a valid calendar date.', 422);
    }
    return new Date(`${value}T23:59:00`).toISOString();
  }

  function normalizeAssignment(row) {
    const apiStatus = row.status;
    const dueDate = localDate(row.due_at);
    const overdue = apiStatus !== 'completed' && dueDate && dueDate < localDate(new Date().toISOString());
    return {
      id: row.id,
      subjectId: row.subject_id,
      title: row.title,
      notes: row.description || '',
      description: row.description || '',
      dueAt: row.due_at,
      dueDate,
      priority: row.priority,
      apiStatus,
      status: overdue ? 'overdue' : apiStatus,
      completedAt: row.completed_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function assignmentPayload(payload) {
    const body = {};
    for (const key of ['title', 'priority', 'status']) {
      if (Object.hasOwn(payload, key)) body[key] = payload[key];
    }
    if (Object.hasOwn(payload, 'subjectId')) body.subject_id = relatedId(payload.subjectId);
    if (Object.hasOwn(payload, 'dueDate')) body.due_at = dueAtFromDate(payload.dueDate);
    if (Object.hasOwn(payload, 'description') || Object.hasOwn(payload, 'notes')) {
      body.description = payload.description ?? payload.notes ?? null;
    }
    return body;
  }

  function normalizeNote(row) {
    return {
      id: row.id,
      subjectId: row.subject_id,
      title: row.title,
      content: row.content,
      tags: Array.isArray(row.tags) ? row.tags : [],
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function notePayload(payload) {
    const body = {};
    for (const key of ['title', 'content', 'tags']) {
      if (Object.hasOwn(payload, key)) body[key] = key === 'tags' ? payload.tags : payload[key];
    }
    if (Object.hasOwn(payload, 'subjectId')) body.subject_id = relatedId(payload.subjectId);
    return body;
  }

  function normalizeSkill(row, history = []) {
    const latest = history[0] || null;
    return {
      id: row.id,
      name: row.name,
      category: row.category || '',
      description: row.description || '',
      goal: row.description || '',
      progress: latest ? Number(latest.level) : 0,
      progressNote: latest ? latest.note || '' : '',
      progressAt: latest ? latest.recorded_at : null,
      progressHistory: history.map((item) => ({
        id: item.id,
        skillId: item.skill_id,
        level: Number(item.level),
        note: item.note || '',
        recordedAt: item.recorded_at,
      })),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function skillPayload(payload) {
    return {
      name: String(payload.name || '').trim(),
      category: payload.category || null,
      description: payload.description ?? payload.goal ?? null,
    };
  }

  function skillUpdatePayload(payload) {
    const body = {};
    for (const key of ['name', 'category']) {
      if (Object.hasOwn(payload, key)) body[key] = key === 'name' ? String(payload[key] || '').trim() : payload[key];
    }
    if (Object.hasOwn(payload, 'description') || Object.hasOwn(payload, 'goal')) {
      body.description = payload.description ?? payload.goal ?? null;
    }
    return body;
  }

  function normalizeProfile(row, authUser = null) {
    const metadata = authUser && authUser.user_metadata ? authUser.user_metadata : {};
    const fullName = row.display_name || metadata.display_name || metadata.full_name || (authUser && authUser.fullName) || '';
    return {
      id: row.id,
      fullName,
      email: authUser && authUser.email ? authUser.email : '',
      avatarUrl: row.avatar_url || '',
      initials: fullName.split(/\s+/).filter(Boolean).map((part) => part[0]).join('').slice(0, 2).toUpperCase(),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function profilePayload(patch) {
    const unsupported = ['email', 'program', 'semester', 'dailyStudyGoalHours', 'initials']
      .filter((field) => Object.hasOwn(patch, field));
    if (unsupported.length) {
      throw new ApiError(`These profile fields are not supported by the profile API: ${unsupported.join(', ')}.`, 422);
    }
    const body = {};
    if (Object.hasOwn(patch, 'fullName') || Object.hasOwn(patch, 'displayName')) {
      const name = String(patch.displayName ?? patch.fullName ?? '').trim();
      if (!name || name.length > 120) throw new ApiError('Display name must be between 1 and 120 characters.', 422);
      body.display_name = name;
    }
    if (Object.hasOwn(patch, 'avatarUrl') || Object.hasOwn(patch, 'avatar_url')) {
      const rawUrl = patch.avatarUrl ?? patch.avatar_url ?? '';
      if (!rawUrl) body.avatar_url = null;
      else {
        let parsed;
        try { parsed = new URL(rawUrl); } catch (_) {
          throw new ApiError('Avatar URL must be a valid HTTP(S) URL.', 422);
        }
        if (!['https:', 'http:'].includes(parsed.protocol)) {
          throw new ApiError('Avatar URL must use HTTP or HTTPS.', 422);
        }
        body.avatar_url = parsed.href;
      }
    }
    if (!Object.keys(body).length) throw new ApiError('Provide a display name or avatar URL to update.', 422);
    return body;
  }

  function normalizeDashboard(summary, subjects, assignments, notes) {
    const counts = {
      subjectsCount: Number(summary.subject_count || 0),
      assignmentsCount: Number(summary.assignment_count || 0),
      pendingAssignments: Number(summary.pending_assignment_count || 0)
        + Number(summary.in_progress_assignment_count || 0),
      pendingOnlyCount: Number(summary.pending_assignment_count || 0),
      inProgressCount: Number(summary.in_progress_assignment_count || 0),
      completedAssignments: Number(summary.completed_assignment_count || 0),
      overdueAssignments: Number(summary.overdue_assignment_count || 0),
      notesCount: notes.length,
      skillsCount: Number(summary.skill_count || 0),
      latestSkillProgressCount: Number(summary.latest_skill_progress_count || 0),
    };
    const subjectRows = subjects.map((subject) => ({ ...subject, subjectLabel: subject.name }));
    const subjectLabels = new Map(subjectRows.map((subject) => [subject.id, subject.name]));
    const assignmentRows = assignments.map((assignment) => ({
      ...assignment,
      subjectLabel: subjectLabels.get(assignment.subjectId) || '',
    }));
    return {
      user: {
        fullName: session().user && session().user.fullName ? session().user.fullName : 'Student',
      },
      stats: {
        ...counts,
        completionRate: counts.assignmentsCount
          ? Math.round((counts.completedAssignments / counts.assignmentsCount) * 100)
          : 0,
        weeklyStudyHoursTotal: null,
        avgSkillProgress: null,
      },
      upcomingAssignments: assignmentRows.slice(0, 4),
      subjects: subjectRows.slice(0, 4),
      weeklyStudyHours: [],
      hasWeeklyStudyHours: false,
      hasSubjectProgress: false,
    };
  }

  const AI_TASK_TYPES = new Set(['chat', 'summarize', 'quiz', 'study_plan']);

  function normalizeAIHistory(row) {
    if (!row || !UUID_PATTERN.test(String(row.id || '')) || !AI_TASK_TYPES.has(row.task_type)
      || typeof row.response !== 'string') {
      throw new ApiError('EduForge AI returned an invalid history record.', 502);
    }
    return {
      id: row.id,
      taskType: row.task_type,
      prompt: String(row.prompt || ''),
      response: row.response,
      provider: row.provider || null,
      model: row.model || null,
      createdAt: row.created_at || null,
      inputTokens: row.input_tokens ?? null,
      outputTokens: row.output_tokens ?? null,
    };
  }

  function aiText(value, label, maxLength) {
    const clean = typeof value === 'string' ? value.trim() : '';
    if (!clean || clean.length > maxLength) {
      throw new ApiError(`${label} must be between 1 and ${maxLength} characters.`, 422);
    }
    return clean;
  }

  function validateChatMessages(messages) {
    if (!Array.isArray(messages) || messages.length < 1 || messages.length > 20) {
      throw new ApiError('Chat must contain between 1 and 20 messages.', 422);
    }
    const normalized = messages.map((message) => {
      if (!message || !['user', 'assistant'].includes(message.role)) {
        throw new ApiError('Chat message role must be user or assistant.', 422);
      }
      return { role: message.role, content: aiText(message.content, 'Message', 10_000) };
    });
    if (normalized.at(-1).role !== 'user') {
      throw new ApiError('The final chat message must be from the user.', 422);
    }
    return normalized;
  }

  const studyAI = {
    mockHistory: [],
    createMockRecord(taskType, prompt, response) {
      const id = typeof global.crypto?.randomUUID === 'function'
        ? global.crypto.randomUUID()
        : `00000000-0000-4000-8000-${Math.floor(Math.random() * 1e12).toString().padStart(12, '0')}`;
      const record = normalizeAIHistory({ id, task_type: taskType, prompt, response, created_at: new Date().toISOString() });
      this.mockHistory.unshift(record);
      return record;
    },
    async chat(messages) {
      const body = { messages: validateChatMessages(messages) };
      if (!cfg().USE_MOCK) return normalizeAIHistory(await liveFetch(cfg().ENDPOINTS.ai.chat, { method: 'POST', body: JSON.stringify(body) }));
      return mockCall(() => this.createMockRecord('chat', JSON.stringify(body.messages), `Study response: ${body.messages.at(-1).content}`));
    },
    async summarize(content) {
      const body = { content: aiText(content, 'Content', 100_000) };
      if (!cfg().USE_MOCK) return normalizeAIHistory(await liveFetch(cfg().ENDPOINTS.ai.summarize, { method: 'POST', body: JSON.stringify(body) }));
      return mockCall(() => this.createMockRecord('summarize', body.content, `Summary: ${body.content.slice(0, 240)}`));
    },
    async quiz({ content, questionCount = 5, difficulty = 'intermediate' }) {
      const count = Number(questionCount);
      if (!Number.isInteger(count) || count < 1 || count > 20) throw new ApiError('Question count must be between 1 and 20.', 422);
      if (!['beginner', 'intermediate', 'advanced'].includes(difficulty)) throw new ApiError('Choose a supported quiz difficulty.', 422);
      const body = { content: aiText(content, 'Content', 100_000), question_count: count, difficulty };
      if (!cfg().USE_MOCK) return normalizeAIHistory(await liveFetch(cfg().ENDPOINTS.ai.quiz, { method: 'POST', body: JSON.stringify(body) }));
      return mockCall(() => this.createMockRecord('quiz', body.content, `Quiz (${difficulty}, ${count} questions):\n${body.content.slice(0, 240)}`));
    },
    async studyPlan({ goals, days = 7, minutesPerDay = 60, constraints = null }) {
      const dayCount = Number(days);
      const minutes = Number(minutesPerDay);
      if (!Number.isInteger(dayCount) || dayCount < 1 || dayCount > 30) throw new ApiError('Study plan duration must be between 1 and 30 days.', 422);
      if (!Number.isInteger(minutes) || minutes < 10 || minutes > 600) throw new ApiError('Minutes per day must be between 10 and 600.', 422);
      const cleanConstraints = constraints == null || constraints === '' ? null : aiText(constraints, 'Constraints', 5_000);
      const body = { goals: aiText(goals, 'Goals', 10_000), days: dayCount, minutes_per_day: minutes, constraints: cleanConstraints };
      if (!cfg().USE_MOCK) return normalizeAIHistory(await liveFetch(cfg().ENDPOINTS.ai.studyPlan, { method: 'POST', body: JSON.stringify(body) }));
      return mockCall(() => this.createMockRecord('study_plan', body.goals, `Study plan for ${dayCount} days at ${minutes} minutes per day: ${body.goals}`));
    },
    async listHistory({ taskType, limit = 50, offset = 0 } = {}) {
      if (taskType != null && !AI_TASK_TYPES.has(taskType)) throw new ApiError('Unsupported AI history task type.', 422);
      const pageLimit = Number(limit);
      const pageOffset = Number(offset);
      if (!Number.isInteger(pageLimit) || pageLimit < 1 || pageLimit > 100 || !Number.isInteger(pageOffset) || pageOffset < 0) {
        throw new ApiError('Invalid AI history pagination.', 422);
      }
      if (!cfg().USE_MOCK) {
        const query = new URLSearchParams({ limit: String(pageLimit), offset: String(pageOffset) });
        if (taskType) query.set('task_type', taskType);
        const rows = await liveFetch(`${cfg().ENDPOINTS.ai.history}?${query}`, { method: 'GET' });
        if (!Array.isArray(rows)) throw new ApiError('EduForge AI returned an invalid history list.', 502);
        return rows.map(normalizeAIHistory);
      }
      return mockCall(() => this.mockHistory.filter((item) => !taskType || item.taskType === taskType).slice(pageOffset, pageOffset + pageLimit));
    },
    async deleteHistory(id) {
      const safeId = requireUuid(id, 'AI history');
      if (!cfg().USE_MOCK) return liveFetch(`${cfg().ENDPOINTS.ai.history}/${safeId}`, { method: 'DELETE' });
      return mockCall(() => { this.mockHistory = this.mockHistory.filter((item) => item.id !== id); return null; });
    },
  };

  function checkDemoStateOverride() {
    const mode = session().demoState;
    if (mode === 'error') {
      throw new ApiError('Simulated network/API failure. Switch Demo State back to Normal or click Retry.', 503);
    }
  }

  async function liveFetch(endpoint, options = {}) {
    const apiBase = new URL(cfg().BASE_URL);
    if (apiBase.username || apiBase.password || apiBase.search || apiBase.hash || apiBase.pathname !== '/') {
      throw new ApiError('EduForge API base URL must be an exact trusted origin.', 0);
    }
    const target = new URL(endpoint, `${apiBase.origin}/`);
    const allowedOrigins = cfg().TRUSTED_API_ORIGINS || [];
    const isLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(target.hostname);
    if (!allowedOrigins.includes(target.origin) || (target.protocol !== 'https:' && !isLoopback)) {
      throw new ApiError('EduForge API URL is not in the trusted API origin list.', 0);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), cfg().TIMEOUT_MS);

    const headers = {
      ...(options.headers || {}),
    };
    if (options.body !== undefined && !headers['Content-Type'] && !headers['content-type']) {
      headers['Content-Type'] = 'application/json';
    }

    try {
      const token = await global.EduForgeAuth.getAccessToken();
      if (endpoint !== cfg().ENDPOINTS.health && !token) {
        await global.EduForgeAuth.protectPage();
        throw new ApiError('Please sign in to continue.', 401);
      }
      if (endpoint !== cfg().ENDPOINTS.health) headers.Authorization = `Bearer ${token}`;
      const response = await fetch(target.href, {
        ...options,
        headers,
        signal: controller.signal,
      });

      const isJson = (response.headers.get('content-type') || '').includes('application/json');
      const payload = isJson ? await response.json() : await response.text();

      if (!response.ok) {
        const msg = apiErrorMessage((payload && payload.detail) || (payload && payload.message), `Request failed (${response.status})`);
        if (response.status === 401) await global.EduForgeAuth.handleUnauthorized();
        throw new ApiError(msg, response.status, payload);
      }

      return payload;
    } catch (err) {
      if (err instanceof ApiError) throw err;
      if (err.name === 'AbortError') {
        throw new ApiError('Request timed out while contacting EduForge API.', 408);
      }
      throw new ApiError(
        `Unable to reach FastAPI backend at ${cfg().BASE_URL}. Ensure the server is running with CORS enabled.`,
        0
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async function liveList(endpoint) {
    const pageSize = 100;
    const all = [];
    let offset = 0;
    while (true) {
      const separator = endpoint.includes('?') ? '&' : '?';
      const page = await liveFetch(`${endpoint}${separator}limit=${pageSize}&offset=${offset}`, { method: 'GET' });
      if (!Array.isArray(page)) throw new ApiError('Expected a list response from the EduForge API.', 502);
      all.push(...page);
      if (page.length < pageSize) return all;
      offset += page.length;
    }
  }

  async function mockCall(handler) {
    const mode = session().demoState;
    const delay = mode === 'loading' ? 2200 : cfg().MOCK_DELAY_MS;
    await sleep(delay);
    checkDemoStateOverride();
    const result = handler(store().data, store().clone);
    if (typeof store().save === 'function') {
      store().save();
    }
    return result;
  }

  const healthApi = {
    async check() {
      if (cfg().USE_MOCK) {
        return { status: 'mock', backendReachable: false, mode: 'Mock Data Mode' };
      }
      const data = await liveFetch(cfg().ENDPOINTS.health, { method: 'GET' });
      return { status: 'online', backendReachable: true, data, mode: 'Live FastAPI' };
    },
  };

  const authApi = {
    async login(credentials) {
      if (!credentials.email || !credentials.password) {
        throw new ApiError('Email and password are required.', 422);
      }
      if (!cfg().USE_MOCK) {
        return global.EduForgeAuth.signIn(credentials);
      }
      return mockCall((data, clone) => {
        if (credentials.password.length < 4) {
          throw new ApiError('Invalid credentials. Password must be at least 4 characters.', 401);
        }
        const email = credentials.email.trim();
        if (email.toLowerCase() === 'aarav.sharma@eduforge.edu') {
          store().reset();
          data = store().data;
        } else if (data.user.email.toLowerCase() !== email.toLowerCase()) {
          const derivedName = email
            .split('@')[0]
            .replace(/[._-]+/g, ' ')
            .replace(/\b\w/g, (c) => c.toUpperCase());
          const initials = derivedName
            .split(/\s+/)
            .map((p) => p[0])
            .join('')
            .slice(0, 2)
            .toUpperCase();
          data.user = {
            ...data.user,
            fullName: derivedName || 'Student',
            initials: initials || 'ST',
            email,
          };
        }
        session().user = clone(data.user);
        return {
          access_token: 'mock-jwt-session-token',
          token_type: 'bearer',
          user: clone(data.user),
        };
      });
    },

    async register(payload) {
      if (!payload.fullName || !payload.email || !payload.password) {
        throw new ApiError('Please complete all required registration fields.', 422);
      }
      if (!cfg().USE_MOCK) {
        return global.EduForgeAuth.signUp(payload);
      }
      return mockCall((data, clone) => {
        const cleanName = payload.fullName.trim();
        const initials = cleanName
          .split(/\s+/)
          .map((p) => p[0])
          .join('')
          .slice(0, 2)
          .toUpperCase();

        store().reset();
        data = store().data;

        data.user = {
          ...data.user,
          id: `usr_${Date.now()}`,
          fullName: cleanName,
          initials: initials || 'ST',
          email: payload.email.trim(),
          program: payload.program || data.user.program,
          semester: payload.semester || data.user.semester,
          streakDays: 1,
          currentGpa: 'New',
        };

        if (Array.isArray(payload.selectedSubjects) && payload.selectedSubjects.length) {
          data.subjects = clone(payload.selectedSubjects);
          const selectedIds = new Set(data.subjects.map((s) => s.id));
          data.assignments = data.assignments.filter((a) => selectedIds.has(a.subjectId));
          data.notes = data.notes.filter((n) => selectedIds.has(n.subjectId));
        }

        session().user = clone(data.user);
        return { access_token: 'mock-jwt-session-token', user: clone(data.user), requiresEmailConfirmation: false };
      });
    },

    async getCurrentUser() {
      if (!cfg().USE_MOCK) {
        return global.EduForgeAuth.getUser();
      }
      return mockCall((data, clone) => clone(session().user || data.user));
    },

    async logout() {
      if (!cfg().USE_MOCK) {
        await global.EduForgeAuth.signOut();
      }
      session().clearSession();
      store().reset();
      return { ok: true };
    },
  };

  const dashboardApi = {
    async getSummary() {
      if (!cfg().USE_MOCK) {
        const [summary, subjectRows, assignmentRows, noteRows] = await Promise.all([
          liveFetch(cfg().ENDPOINTS.dashboard.summary, { method: 'GET' }),
          subjectsApi.list(),
          assignmentsApi.list(),
          notesApi.list(),
        ]);
        return normalizeDashboard(summary, subjectRows, assignmentRows, noteRows);
      }
      return mockCall((data, clone) => {
        if (session().demoState === 'empty') {
          return {
            user: clone(data.user),
            stats: { subjectsCount: 0, pendingAssignments: 0, completionRate: 0, notesCount: 0, avgSkillProgress: 0, weeklyStudyHoursTotal: 0 },
            upcomingAssignments: [],
            subjects: [],
            skills: [],
            weeklyStudyHours: [],
          };
        }
        const totalAsg = data.assignments.length;
        const doneAsg = data.assignments.filter((a) => a.status === 'completed').length;
        const pendingAsg = totalAsg - doneAsg;
        const avgSkill = data.skills.length
          ? Math.round(data.skills.reduce((acc, s) => acc + s.progress, 0) / data.skills.length)
          : 0;
        const weeklyTotal = Number(
          data.analytics.weeklyStudyHours.reduce((sum, d) => sum + d.hours, 0).toFixed(1)
        );

        return {
          user: clone(data.user),
          stats: {
            subjectsCount: data.subjects.length,
            assignmentsCount: totalAsg,
            pendingAssignments: pendingAsg,
            pendingOnlyCount: data.assignments.filter((a) => a.status === 'pending').length,
            inProgressCount: data.assignments.filter((a) => a.status === 'in_progress').length,
            completedAssignments: doneAsg,
            overdueAssignments: data.assignments.filter((a) => a.status === 'overdue').length,
            completionRate: totalAsg ? Math.round((doneAsg / totalAsg) * 100) : 0,
            notesCount: data.notes.length,
            skillsCount: data.skills.length,
            latestSkillProgressCount: data.skills.length,
            avgSkillProgress: avgSkill,
            weeklyStudyHoursTotal: weeklyTotal,
          },
          upcomingAssignments: clone(data.assignments.slice(0, 4)),
          subjects: clone(data.subjects.slice(0, 4)),
          skills: clone(data.skills.slice(0, 3)),
          weeklyStudyHours: clone(data.analytics.weeklyStudyHours),
        };
      });
    },
  };

  const subjectsApi = {
    async list() {
      if (!cfg().USE_MOCK) {
        const rows = await liveList(cfg().ENDPOINTS.subjects);
        return rows.map(normalizeSubject);
      }
      return mockCall((data, clone) => (session().demoState === 'empty' ? [] : clone(data.subjects)));
    },
    async get(id) {
      if (!cfg().USE_MOCK) {
        const safeId = requireUuid(id, 'Subject');
        return normalizeSubject(await liveFetch(`${cfg().ENDPOINTS.subjects}/${safeId}`, { method: 'GET' }));
      }
      return mockCall((data, clone) => {
        const row = data.subjects.find((item) => item.id === id);
        if (!row) throw new ApiError('Subject not found.', 404);
        return clone(row);
      });
    },
    async create(payload) {
      if (!payload.name || (cfg().USE_MOCK && !payload.code)) throw new ApiError('Subject name is required.', 422);
      if (!cfg().USE_MOCK) {
        return normalizeSubject(await liveFetch(cfg().ENDPOINTS.subjects, {
          method: 'POST', body: JSON.stringify(subjectPayload(payload)),
        }));
      }
      return mockCall((data, clone) => {
        const created = {
          id: `sub_${Date.now()}`,
          code: payload.code.trim().toUpperCase(),
          name: payload.name.trim(),
          instructor: payload.instructor || 'Faculty TBA',
          credits: Number(payload.credits) || 3,
          schedule: payload.schedule || 'Schedule TBA',
          progress: Number(payload.progress) || 0,
          gradeTarget: payload.gradeTarget || 'A',
          color: payload.color || 'cyan',
          description: payload.description || 'Course syllabus and materials.',
        };
        data.subjects.unshift(created);
        return clone(created);
      });
    },
    async update(id, patch) {
      if (!cfg().USE_MOCK) {
        const safeId = requireUuid(id, 'Subject');
        return normalizeSubject(await liveFetch(`${cfg().ENDPOINTS.subjects}/${safeId}`, {
          method: 'PATCH', body: JSON.stringify(subjectPayload(patch)),
        }));
      }
      return mockCall((data, clone) => {
        const idx = data.subjects.findIndex((s) => s.id === id);
        if (idx === -1) throw new ApiError('Subject not found.', 404);
        data.subjects[idx] = { ...data.subjects[idx], ...patch };
        return clone(data.subjects[idx]);
      });
    },
    async remove(id) {
      if (!cfg().USE_MOCK) {
        const safeId = requireUuid(id, 'Subject');
        await liveFetch(`${cfg().ENDPOINTS.subjects}/${safeId}`, { method: 'DELETE' });
        return { deleted: id };
      }
      return mockCall((data) => {
        data.subjects = data.subjects.filter((s) => s.id !== id);
        return { deleted: id };
      });
    },
  };

  const assignmentsApi = {
    async list() {
      if (!cfg().USE_MOCK) {
        const rows = await liveList(cfg().ENDPOINTS.assignments);
        return rows.map(normalizeAssignment);
      }
      return mockCall((data, clone) => (session().demoState === 'empty' ? [] : clone(data.assignments)));
    },
    async get(id) {
      if (!cfg().USE_MOCK) {
        const safeId = requireUuid(id, 'Assignment');
        return normalizeAssignment(await liveFetch(`${cfg().ENDPOINTS.assignments}/${safeId}`, { method: 'GET' }));
      }
      return mockCall((data, clone) => {
        const row = data.assignments.find((item) => item.id === id);
        if (!row) throw new ApiError('Assignment not found.', 404);
        return clone(row);
      });
    },
    async create(payload) {
      if (!payload.title || (cfg().USE_MOCK && !payload.dueDate)) throw new ApiError('Assignment title is required.', 422);
      if (!cfg().USE_MOCK) {
        return normalizeAssignment(await liveFetch(cfg().ENDPOINTS.assignments, {
          method: 'POST', body: JSON.stringify(assignmentPayload(payload)),
        }));
      }
      return mockCall((data, clone) => {
        const subj = data.subjects.find((s) => s.id === payload.subjectId);
        const created = {
          id: `asg_${Date.now()}`,
          subjectId: payload.subjectId || (subj ? subj.id : 'sub_1'),
          subjectCode: subj ? subj.code : payload.subjectCode || 'GEN',
          title: payload.title.trim(),
          dueDate: payload.dueDate,
          priority: payload.priority || 'medium',
          status: payload.status || 'pending',
          estimatedHours: Number(payload.estimatedHours) || 2,
          notes: payload.notes || '',
        };
        data.assignments.unshift(created);
        return clone(created);
      });
    },
    async update(id, patch) {
      if (!cfg().USE_MOCK) {
        const safeId = requireUuid(id, 'Assignment');
        return normalizeAssignment(await liveFetch(`${cfg().ENDPOINTS.assignments}/${safeId}`, {
          method: 'PATCH', body: JSON.stringify(assignmentPayload(patch)),
        }));
      }
      return mockCall((data, clone) => {
        const idx = data.assignments.findIndex((a) => a.id === id);
        if (idx === -1) throw new ApiError('Assignment not found.', 404);
        data.assignments[idx] = { ...data.assignments[idx], ...patch };
        return clone(data.assignments[idx]);
      });
    },
    async remove(id) {
      if (!cfg().USE_MOCK) {
        const safeId = requireUuid(id, 'Assignment');
        await liveFetch(`${cfg().ENDPOINTS.assignments}/${safeId}`, { method: 'DELETE' });
        return { deleted: id };
      }
      return mockCall((data) => {
        data.assignments = data.assignments.filter((a) => a.id !== id);
        return { deleted: id };
      });
    },
  };

  const notesApi = {
    async list() {
      if (!cfg().USE_MOCK) {
        const rows = await liveList(cfg().ENDPOINTS.notes);
        return rows.map(normalizeNote);
      }
      return mockCall((data, clone) => (session().demoState === 'empty' ? [] : clone(data.notes)));
    },
    async get(id) {
      if (!cfg().USE_MOCK) {
        const safeId = requireUuid(id, 'Note');
        return normalizeNote(await liveFetch(`${cfg().ENDPOINTS.notes}/${safeId}`, { method: 'GET' }));
      }
      return mockCall((data, clone) => {
        const row = data.notes.find((item) => item.id === id);
        if (!row) throw new ApiError('Note not found.', 404);
        return clone(row);
      });
    },
    async create(payload) {
      if (!payload.title) throw new ApiError('Note title is required.', 422);
      if (!cfg().USE_MOCK) {
        return normalizeNote(await liveFetch(cfg().ENDPOINTS.notes, {
          method: 'POST', body: JSON.stringify(notePayload(payload)),
        }));
      }
      return mockCall((data, clone) => {
        const subj = data.subjects.find((s) => s.id === payload.subjectId);
        const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
        const created = {
          id: `note_${Date.now()}`,
          subjectId: payload.subjectId || 'sub_1',
          subjectCode: subj ? subj.code : 'GEN',
          title: payload.title.trim(),
          tags: Array.isArray(payload.tags)
            ? payload.tags
            : String(payload.tags || '')
                .split(',')
                .map((t) => t.trim())
                .filter(Boolean),
          updatedAt: now,
          content: payload.content.trim(),
        };
        data.notes.unshift(created);
        return clone(created);
      });
    },
    async update(id, patch) {
      if (!cfg().USE_MOCK) {
        const safeId = requireUuid(id, 'Note');
        return normalizeNote(await liveFetch(`${cfg().ENDPOINTS.notes}/${safeId}`, {
          method: 'PATCH', body: JSON.stringify(notePayload(patch)),
        }));
      }
      return mockCall((data, clone) => {
        const idx = data.notes.findIndex((n) => n.id === id);
        if (idx === -1) throw new ApiError('Note not found.', 404);
        const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
        data.notes[idx] = { ...data.notes[idx], ...patch, updatedAt: now };
        return clone(data.notes[idx]);
      });
    },
    async remove(id) {
      if (!cfg().USE_MOCK) {
        const safeId = requireUuid(id, 'Note');
        await liveFetch(`${cfg().ENDPOINTS.notes}/${safeId}`, { method: 'DELETE' });
        return { deleted: id };
      }
      return mockCall((data) => {
        data.notes = data.notes.filter((n) => n.id !== id);
        return { deleted: id };
      });
    },
  };

  const skillsApi = {
    async list() {
      if (!cfg().USE_MOCK) {
        const rows = await liveList(cfg().ENDPOINTS.skills);
        return Promise.all(rows.map(async (row) => {
          const history = await skillsApi.listProgress(row.id);
          return normalizeSkill(row, history);
        }));
      }
      return mockCall((data, clone) => (session().demoState === 'empty' ? [] : clone(data.skills)));
    },
    async get(id) {
      if (!cfg().USE_MOCK) {
        const safeId = requireUuid(id, 'Skill');
        const row = await liveFetch(`${cfg().ENDPOINTS.skills}/${safeId}`, { method: 'GET' });
        const history = await skillsApi.listProgress(id);
        return normalizeSkill(row, history);
      }
      return mockCall((data, clone) => {
        const row = data.skills.find((item) => item.id === id);
        if (!row) throw new ApiError('Skill not found.', 404);
        return clone(row);
      });
    },
    async create(payload) {
      if (!payload.name) throw new ApiError('Skill name is required.', 422);
      if (!cfg().USE_MOCK) {
        const row = await liveFetch(cfg().ENDPOINTS.skills, {
          method: 'POST', body: JSON.stringify(skillPayload(payload)),
        });
        return normalizeSkill(row);
      }
      return mockCall((data, clone) => {
        const created = {
          id: `sk_${Date.now()}`,
          name: payload.name.trim(),
          category: payload.category || 'Technical Skill',
          level: payload.level || 'Beginner',
          progress: Number(payload.progress) || 10,
          targetHours: Number(payload.targetHours) || 25,
          loggedHours: Number(payload.loggedHours) || 0,
          goal: payload.goal || 'Practice consistently each week.',
          milestones: [
            { label: 'Core fundamentals', done: false },
            { label: 'Hands-on mini project', done: false },
          ],
        };
        data.skills.unshift(created);
        return clone(created);
      });
    },
    async update(id, patch) {
      if (!cfg().USE_MOCK) {
        const safeId = requireUuid(id, 'Skill');
        const row = await liveFetch(`${cfg().ENDPOINTS.skills}/${safeId}`, {
          method: 'PATCH', body: JSON.stringify(skillUpdatePayload(patch)),
        });
        const history = await skillsApi.listProgress(id);
        return normalizeSkill(row, history);
      }
      return mockCall((data, clone) => {
        const index = data.skills.findIndex((item) => item.id === id);
        if (index < 0) throw new ApiError('Skill not found.', 404);
        data.skills[index] = { ...data.skills[index], ...patch };
        return clone(data.skills[index]);
      });
    },
    async remove(id) {
      if (!cfg().USE_MOCK) {
        const safeId = requireUuid(id, 'Skill');
        await liveFetch(`${cfg().ENDPOINTS.skills}/${safeId}`, { method: 'DELETE' });
        return { deleted: id };
      }
      return mockCall((data) => {
        data.skills = data.skills.filter((item) => item.id !== id);
        return { deleted: id };
      });
    },
    async logHours(id, hours) {
      if (!cfg().USE_MOCK) {
        throw new ApiError('Practice hours are not supported by the current Skills API. Record a progress percentage instead.', 422);
      }
      return mockCall((data, clone) => {
        const skill = data.skills.find((s) => s.id === id);
        if (!skill) throw new ApiError('Skill not found.', 404);
        skill.loggedHours = Number((skill.loggedHours + Number(hours)).toFixed(1));
        skill.progress = Math.min(100, Math.round((skill.loggedHours / skill.targetHours) * 100));
        return clone(skill);
      });
    },
    async toggleMilestone(skillId, milestoneIdx) {
      if (!cfg().USE_MOCK) {
        throw new ApiError('Milestones are not supported by the current Skills API.', 422);
      }
      return mockCall((data, clone) => {
        const skill = data.skills.find((s) => s.id === skillId);
        if (!skill || !skill.milestones[milestoneIdx]) throw new ApiError('Milestone not found.', 404);
        skill.milestones[milestoneIdx].done = !skill.milestones[milestoneIdx].done;
        return clone(skill);
      });
    },
    async listProgress(id) {
      if (!cfg().USE_MOCK) {
        const safeId = requireUuid(id, 'Skill');
        const rows = await liveList(`${cfg().ENDPOINTS.skills}/${safeId}/progress`);
        return rows;
      }
      return mockCall((data) => {
        const skill = data.skills.find((item) => item.id === id);
        if (!skill) throw new ApiError('Skill not found.', 404);
        return [];
      });
    },
    async recordProgress(id, level, note = '') {
      const numericLevel = Number(level);
      if (!Number.isFinite(numericLevel) || numericLevel < 0 || numericLevel > 100
        || !/^\d+(?:\.\d{1,2})?$/.test(String(level).trim())) {
        throw new ApiError('Progress must be a number between 0 and 100.', 422);
      }
      if (!cfg().USE_MOCK) {
        const safeId = requireUuid(id, 'Skill');
        const row = await liveFetch(`${cfg().ENDPOINTS.skills}/${safeId}/progress`, {
          method: 'POST',
          body: JSON.stringify({ level: numericLevel, note: note || null }),
        });
        return {
          id: row.id, skillId: row.skill_id, level: Number(row.level),
          note: row.note || '', recordedAt: row.recorded_at,
        };
      }
      return mockCall((data, clone) => {
        const skill = data.skills.find((item) => item.id === id);
        if (!skill) throw new ApiError('Skill not found.', 404);
        skill.progress = numericLevel;
        skill.progressNote = note;
        return clone(skill);
      });
    },
  };

  const analyticsApi = {
    async getOverview() {
      if (!cfg().USE_MOCK) {
        const summary = await liveFetch(cfg().ENDPOINTS.analytics.summary, { method: 'GET' });
        return {
          live: true,
          subjectCount: Number(summary.subject_count || 0),
          assignmentCount: Number(summary.assignment_count || 0),
          skillCount: Number(summary.skill_count || 0),
          latestSkillProgressCount: Number(summary.latest_skill_progress_count || 0),
          weeklyStudyHours: [],
          focusDistribution: [],
          subjects: [],
          assignmentBreakdown: {
            completed: Number(summary.completed_assignment_count || 0),
            in_progress: Number(summary.in_progress_assignment_count || 0),
            pending: Number(summary.pending_assignment_count || 0),
            overdue: Number(summary.overdue_assignment_count || 0),
          },
          totalWeeklyHours: null,
          streakDays: null,
        };
      }
      return mockCall((data, clone) => {
        if (session().demoState === 'empty') {
          return {
            weeklyStudyHours: [],
            focusDistribution: [],
            subjects: [],
            assignmentBreakdown: { completed: 0, in_progress: 0, pending: 0, overdue: 0 },
            totalWeeklyHours: 0,
          };
        }
        const counts = { completed: 0, in_progress: 0, pending: 0, overdue: 0 };
        data.assignments.forEach((a) => {
          counts[a.status] = (counts[a.status] || 0) + 1;
        });
        const totalWeeklyHours = Number(
          data.analytics.weeklyStudyHours.reduce((sum, d) => sum + d.hours, 0).toFixed(1)
        );
        return {
          weeklyStudyHours: clone(data.analytics.weeklyStudyHours),
          focusDistribution: clone(data.analytics.focusDistribution),
          subjects: clone(data.subjects),
          assignmentBreakdown: counts,
          totalWeeklyHours,
          streakDays: data.user.streakDays,
        };
      });
    },
  };

  const settingsApi = {
    async get() {
      if (!cfg().USE_MOCK) {
        const [row, authUser] = await Promise.all([
          liveFetch(cfg().ENDPOINTS.settings.profile, { method: 'GET' }),
          global.EduForgeAuth.getUser(),
        ]);
        return {
          user: normalizeProfile(row, authUser),
          preferences: {
            theme: session().theme,
            apiBaseUrl: cfg().BASE_URL,
            useMockApi: false,
          },
        };
      }
      return mockCall((data, clone) => ({
        user: clone(data.user),
        preferences: {
          ...clone(data.settings),
          apiBaseUrl: cfg().BASE_URL,
          useMockApi: cfg().USE_MOCK,
        },
      }));
    },
    async updateProfile(patch) {
      if (!cfg().USE_MOCK) {
        const body = profilePayload(patch);
        const row = await liveFetch(cfg().ENDPOINTS.settings.profile, {
          method: 'PATCH', body: JSON.stringify(body),
        });
        const authUser = session().user || null;
        const profile = normalizeProfile(row, authUser);
        session().user = { ...(session().user || {}), fullName: profile.fullName };
        session().saveSession();
        return profile;
      }
      return mockCall((data, clone) => {
        data.user = { ...data.user, ...patch };
        return clone(data.user);
      });
    },
    async updateEmail(email) {
      if (!cfg().USE_MOCK) return global.EduForgeAuth.updateEmail(email);
      const cleanEmail = String(email || '').trim();
      if (!/^\S+@\S+\.\S+$/.test(cleanEmail)) throw new ApiError('Enter a valid email address.', 422);
      return mockCall((data, clone) => {
        data.user.email = cleanEmail;
        if (session().user) session().user.email = cleanEmail;
        return { user: clone(data.user), requiresConfirmation: false };
      });
    },
    async updatePreferences(patch) {
      const unsupportedLivePreferences = ['deadlineReminders', 'emailNotifications']
        .filter((field) => Object.hasOwn(patch, field));
      if (!cfg().USE_MOCK && unsupportedLivePreferences.length && patch.useMockApi !== true) {
        throw new ApiError(`These preferences are not supported by the backend: ${unsupportedLivePreferences.join(', ')}.`, 422);
      }
      let candidateApiUrl = null;
      if (patch.apiBaseUrl) {
        candidateApiUrl = patch.apiBaseUrl.trim().replace(/\/+$/, '');
        const url = new URL(candidateApiUrl);
        const isLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
        if (!(cfg().TRUSTED_API_ORIGINS || []).includes(url.origin) || (url.protocol !== 'https:' && !isLoopback)) {
          throw new ApiError('API URL must match a trusted HTTPS EduForge API origin.', 422);
        }
      }
      if (typeof patch.useMockApi === 'boolean') cfg().USE_MOCK = patch.useMockApi;
      if (candidateApiUrl) cfg().BASE_URL = candidateApiUrl;
      if (patch.theme) {
        session().theme = patch.theme;
        session().saveSession();
        document.documentElement.setAttribute('data-theme', patch.theme);
      }
      if (!cfg().USE_MOCK) {
        return {
          theme: session().theme,
          apiBaseUrl: cfg().BASE_URL,
          useMockApi: false,
          persisted: false,
        };
      }
      return mockCall((data, clone) => {
        data.settings = { ...data.settings, ...patch };
        return clone(data.settings);
      });
    },
  };

  const mockMessaging = {
    conversations: [],
    messages: new Map(),
    students: [
      { id: 'mock-student-ava', display_name: 'Ava Student' },
      { id: 'mock-student-noah', display_name: 'Noah Student' },
      { id: 'mock-student-maya', display_name: 'Maya Student' },
    ],
  };

  function normalizeConversation(row) {
    return {
      id: row.id,
      kind: row.kind,
      name: row.name || null,
      title: row.kind === 'group' ? row.name : (row.peer_name || 'Student'),
      peerName: row.peer_name || null,
      lastMessage: row.last_message || '',
      createdAt: row.created_at,
      lastMessageAt: row.last_message_at || null,
      unreadCount: Number(row.unread_count || 0),
      canAddMembers: Boolean(row.can_add_members),
    };
  }

  function normalizeMessage(row) {
    return {
      id: row.id,
      conversationId: row.conversation_id,
      userId: row.user_id,
      senderName: row.sender_name || 'Student',
      content: row.content,
      createdAt: row.created_at,
    };
  }

  const messagingApi = {
    async searchStudents(query) {
      const clean = String(query || '').trim();
      if (clean.length < 2) return [];
      if (!cfg().USE_MOCK) {
        const params = new URLSearchParams({ q: clean, limit: '20' });
        const rows = await liveFetch(`${cfg().ENDPOINTS.messaging.students}?${params}`, { method: 'GET' });
        return rows.map((row) => ({ id: row.id, displayName: row.display_name }));
      }
      return mockCall((_, clone) => clone(mockMessaging.students
        .filter((student) => student.display_name.toLowerCase().includes(clean.toLowerCase()))));
    },
    async listConversations() {
      if (!cfg().USE_MOCK) {
        const rows = await liveFetch(cfg().ENDPOINTS.messaging.conversations, { method: 'GET' });
        return rows.map(normalizeConversation);
      }
      return mockCall((_, clone) => clone(mockMessaging.conversations
        .slice().sort((a, b) => String(b.lastMessageAt || b.createdAt).localeCompare(String(a.lastMessageAt || a.createdAt)))));
    },
    async createDirect(studentId) {
      if (!cfg().USE_MOCK) {
        const safeId = requireUuid(studentId, 'Student');
        const row = await liveFetch(cfg().ENDPOINTS.messaging.direct, {
          method: 'POST', body: JSON.stringify({ student_id: decodeURIComponent(safeId) }),
        });
        return row.id;
      }
      return mockCall(() => {
        let conversation = mockMessaging.conversations.find((item) => item.kind === 'direct' && item.peerId === studentId);
        if (!conversation) {
          const peer = mockMessaging.students.find((student) => student.id === studentId);
          if (!peer) throw new ApiError('Student not found.', 404);
          conversation = {
            id: `mock-conversation-${Date.now()}`, kind: 'direct', name: null,
            title: peer.display_name, peerName: peer.display_name, peerId: studentId,
            createdAt: new Date().toISOString(), lastMessageAt: null, lastMessage: '', unreadCount: 0,
          };
          mockMessaging.conversations.unshift(conversation);
          mockMessaging.messages.set(conversation.id, []);
        }
        return conversation.id;
      });
    },
    async createGroup(name, memberIds = []) {
      const cleanName = String(name || '').trim();
      if (!cleanName || cleanName.length > 120) throw new ApiError('Enter a group name up to 120 characters.', 422);
      if (!Array.isArray(memberIds) || memberIds.length > 100) throw new ApiError('Choose up to 100 group members.', 422);
      if (!cfg().USE_MOCK) {
        const ids = memberIds.map((id) => decodeURIComponent(requireUuid(id, 'Student')));
        const row = await liveFetch(cfg().ENDPOINTS.messaging.groups, {
          method: 'POST', body: JSON.stringify({ name: cleanName, member_ids: ids }),
        });
        return row.id;
      }
      return mockCall(() => {
        const conversation = {
          id: `mock-group-${Date.now()}`, kind: 'group', name: cleanName,
          title: cleanName, createdAt: new Date().toISOString(), lastMessageAt: null,
          lastMessage: '', unreadCount: 0, memberIds: [...memberIds],
        };
        mockMessaging.conversations.unshift(conversation);
        mockMessaging.messages.set(conversation.id, []);
        return conversation.id;
      });
    },
    async addGroupMembers(conversationId, memberIds) {
      if (!cfg().USE_MOCK) {
        const safeId = requireUuid(conversationId, 'Conversation');
        const ids = memberIds.map((id) => decodeURIComponent(requireUuid(id, 'Student')));
        return liveFetch(`${cfg().ENDPOINTS.messaging.conversations}/${safeId}/members`, {
          method: 'POST', body: JSON.stringify({ member_ids: ids }),
        });
      }
      return mockCall(() => {
        const conversation = mockMessaging.conversations.find((item) => item.id === conversationId);
        if (!conversation || conversation.kind !== 'group') throw new ApiError('Group not found.', 404);
        conversation.memberIds = [...new Set([...(conversation.memberIds || []), ...memberIds])];
        return { added: memberIds.length };
      });
    },
    async listMessages(conversationId, { limit = 100 } = {}) {
      if (!Number.isInteger(Number(limit)) || Number(limit) < 1 || Number(limit) > 100) {
        throw new ApiError('Message limit must be between 1 and 100.', 422);
      }
      if (!cfg().USE_MOCK) {
        const safeId = requireUuid(conversationId, 'Conversation');
        const params = new URLSearchParams({ limit: String(limit) });
        const rows = await liveFetch(`${cfg().ENDPOINTS.messaging.conversations}/${safeId}/messages?${params}`, { method: 'GET' });
        return rows.map(normalizeMessage);
      }
      return mockCall((_, clone) => clone((mockMessaging.messages.get(conversationId) || []).slice(-Number(limit))));
    },
    async sendMessage(conversationId, content) {
      const clean = String(content || '').trim();
      if (!clean || clean.length > 10000) throw new ApiError('Message must contain 1–10,000 characters.', 422);
      if (!cfg().USE_MOCK) {
        const safeId = requireUuid(conversationId, 'Conversation');
        const row = await liveFetch(`${cfg().ENDPOINTS.messaging.conversations}/${safeId}/messages`, {
          method: 'POST', body: JSON.stringify({ content: clean }),
        });
        return normalizeMessage(row);
      }
      return mockCall(() => {
        const conversation = mockMessaging.conversations.find((item) => item.id === conversationId);
        if (!conversation) throw new ApiError('Conversation not found.', 404);
        const message = {
          id: `mock-message-${Date.now()}`, conversationId,
          userId: session().user?.id || 'mock-current-user',
          senderName: session().user?.fullName || 'You', content: clean, createdAt: new Date().toISOString(),
        };
        mockMessaging.messages.get(conversationId).push(message);
        conversation.lastMessage = clean;
        conversation.lastMessageAt = message.createdAt;
        return message;
      });
    },
    async markRead(conversationId) {
      if (!cfg().USE_MOCK) {
        const safeId = requireUuid(conversationId, 'Conversation');
        await liveFetch(`${cfg().ENDPOINTS.messaging.conversations}/${safeId}/read`, { method: 'POST' });
        return { ok: true };
      }
      return mockCall(() => {
        const conversation = mockMessaging.conversations.find((item) => item.id === conversationId);
        if (conversation) conversation.unreadCount = 0;
        return { ok: true };
      });
    },
  };

  function generatePingSpaceStudyReply(prompt, subject, data) {
    const q = prompt.toLowerCase();
    const subjectLine = subject ? `Context: ${subject.code} (${subject.name})\n\n` : '';

    if (q.includes('plan') || q.includes('week') || q.includes('schedule')) {
      const pending = data.assignments.filter((a) => a.status !== 'completed').slice(0, 3);
      const list = pending.map((a, idx) => `${idx + 1}. [${a.subjectCode}] ${a.title} (Due ${a.dueDate})`).join('\n');
      return `${subjectLine}Here is a focused study plan based on your active deadlines:\n${list || 'All assignments are currently complete!'}\n\nTip: Block two 45-minute deep-work sessions before tackling your highest-priority lab.`;
    }

    if (q.includes('quiz') || q.includes('question') || q.includes('test')) {
      return `${subjectLine}Quick 3-Question Revision Check:\n1. What is the time/space trade-off of the core algorithm or structure in ${subject ? subject.code : 'your current module'}?\n2. Describe one common failure mode or edge case and how to prevent it.\n3. Explain the main concept to a teammate in two plain sentences.\n\nReply with your answers and PingSpace AI will review them!`;
    }

    if (q.includes('summar') || q.includes('note')) {
      const matchingNote = data.notes.find((n) => !subject || n.subjectId === subject.id) || data.notes[0];
      if (matchingNote) {
        return `${subjectLine}Summary from your saved note "${matchingNote.title}" (${matchingNote.subjectCode}):\n\n${matchingNote.content}\n\nKey takeaway: Focus on the constraints and trade-offs listed above before your exam.`;
      }
    }

    return `${subjectLine}PingSpace AI Study Breakdown for "${prompt}":\n\n1. Core Idea: Break the topic into input, mechanism, and edge cases.\n2. Study Step: Connect this directly to ${subject ? subject.name : 'your active coursework'} and write a 3-bullet summary in Study Notes.\n3. Next Action: Ask me to "quiz me" or "help me plan my week" to turn this into practice.`;
  }

  async function pingSpaceFetch(endpoint, options = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), cfg().TIMEOUT_MS);
    const headers = {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    };
    const token = session().pingSpaceToken;
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    try {
      const response = await fetch(`${cfg().PINGSPACE_BASE_URL}${endpoint}`, {
        ...options,
        headers,
        signal: controller.signal,
      });
      const isJson = (response.headers.get('content-type') || '').includes('application/json');
      const payload = isJson ? await response.json() : {};
      if (!response.ok) {
        throw new ApiError(payload.message || payload.detail || `PingSpace AI request failed (${response.status})`, response.status, payload);
      }
      return payload;
    } catch (err) {
      if (err instanceof ApiError) throw err;
      if (err.name === 'AbortError') throw new ApiError('PingSpace AI request timed out.', 408);
      throw new ApiError(
        `PingSpace could not reach the server at ${cfg().PINGSPACE_BASE_URL}. Check that the PingSpace backend is running and try again.`,
        0
      );
    } finally {
      clearTimeout(timer);
    }
  }

  const aiApi = {
    study: studyAI,
    async listConversations() {
      if (!cfg().USE_MOCK_AI) {
        return pingSpaceFetch(cfg().ENDPOINTS.ai.conversations, { method: 'GET' });
      }
      return mockCall((data, clone) => ({
        conversations: session().demoState === 'empty' ? [] : clone(data.aiConversations),
      }));
    },

    async createConversation() {
      if (!cfg().USE_MOCK_AI) {
        return pingSpaceFetch(cfg().ENDPOINTS.ai.conversations, { method: 'POST' });
      }
      return mockCall((data, clone) => {
        const now = new Date().toISOString();
        const created = {
          _id: `ai_conv_${Date.now()}`,
          title: 'New chat',
          preview: '',
          createdAt: now,
          updatedAt: now,
        };
        data.aiConversations.unshift(created);
        data.aiMessagesByConversation[created._id] = [];
        return { conversation: clone(created) };
      });
    },

    async getMessages(conversationId) {
      if (!cfg().USE_MOCK_AI) {
        return pingSpaceFetch(cfg().ENDPOINTS.ai.messages(conversationId), { method: 'GET' });
      }
      return mockCall((data, clone) => ({
        messages: session().demoState === 'empty' ? [] : clone(data.aiMessagesByConversation[conversationId] || []),
      }));
    },

    async sendMessage(conversationId, text, context = {}) {
      const cleanText = typeof text === 'string' ? text.trim() : '';
      if (!cleanText || cleanText.length > 4000) {
        throw new ApiError('Message must be 1 to 4000 characters.', 400);
      }
      if (!cfg().USE_MOCK_AI) {
        return pingSpaceFetch(cfg().ENDPOINTS.ai.messages(conversationId), {
          method: 'POST',
          body: JSON.stringify({ text: cleanText }),
        });
      }
      return mockCall((data, clone) => {
        const conv = data.aiConversations.find((c) => c._id === conversationId);
        if (!conv) throw new ApiError('AI conversation not found.', 404);
        const subject = context.subjectId ? data.subjects.find((s) => s.id === context.subjectId) : null;
        const replyText = generatePingSpaceStudyReply(cleanText, subject, data);

        const now = Date.now();
        const userMessage = {
          _id: `ai_msg_${now}_u`,
          role: 'user',
          content: cleanText,
          createdAt: new Date(now).toISOString(),
        };
        const assistantMessage = {
          _id: `ai_msg_${now}_a`,
          role: 'assistant',
          content: replyText,
          createdAt: new Date(now + 1).toISOString(),
        };

        if (!data.aiMessagesByConversation[conversationId]) {
          data.aiMessagesByConversation[conversationId] = [];
        }
        data.aiMessagesByConversation[conversationId].push(userMessage, assistantMessage);

        if (conv.title === 'New chat') {
          conv.title = (subject ? `${subject.code} • ` : '') + cleanText.replace(/\s+/g, ' ').slice(0, 64);
        }
        conv.preview = replyText.replace(/\s+/g, ' ').slice(0, 140);
        conv.updatedAt = new Date(now + 1).toISOString();

        data.aiConversations = [conv, ...data.aiConversations.filter((c) => c._id !== conversationId)];

        return {
          conversation: clone(conv),
          userMessage: clone(userMessage),
          assistantMessage: clone(assistantMessage),
        };
      });
    },

    setConfig({ baseUrl, useMockAi, token }) {
      if (typeof useMockAi === 'boolean') cfg().USE_MOCK_AI = useMockAi;
      if (baseUrl) cfg().PINGSPACE_BASE_URL = baseUrl.trim().replace(/\/+$/, '');
      if (typeof token === 'string') session().pingSpaceToken = token.trim() || null;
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
    analytics: analyticsApi,
    settings: settingsApi,
    messaging: messagingApi,
    ai: aiApi,
  };
})(window);
