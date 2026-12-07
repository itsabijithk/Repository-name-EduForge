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

  function checkDemoStateOverride() {
    const mode = session().demoState;
    if (mode === 'error') {
      throw new ApiError('Simulated network/API failure. Switch Demo State back to Normal or click Retry.', 503);
    }
  }

  async function liveFetch(endpoint, options = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), cfg().TIMEOUT_MS);

    const headers = {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    };

    if (session().accessToken) {
      headers.Authorization = `Bearer ${session().accessToken}`;
    }

    try {
      const response = await fetch(`${cfg().BASE_URL}${endpoint}`, {
        ...options,
        headers,
        signal: controller.signal,
      });

      const isJson = (response.headers.get('content-type') || '').includes('application/json');
      const payload = isJson ? await response.json() : await response.text();

      if (!response.ok) {
        const msg = (payload && payload.detail) || (payload && payload.message) || `Request failed (${response.status})`;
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
        const res = await liveFetch(cfg().ENDPOINTS.auth.login, {
          method: 'POST',
          body: JSON.stringify(credentials),
        });
        session().accessToken = res.access_token || null;
        session().user = res.user || null;
        return res;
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
        session().accessToken = 'mock-jwt-session-token';
        session().user = clone(data.user);
        return {
          access_token: session().accessToken,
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
        const res = await liveFetch(cfg().ENDPOINTS.auth.register, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        session().accessToken = res.access_token || null;
        session().user = res.user || null;
        return res;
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

        session().accessToken = 'mock-jwt-session-token';
        session().user = clone(data.user);
        return { access_token: session().accessToken, user: clone(data.user) };
      });
    },

    async getCurrentUser() {
      if (!cfg().USE_MOCK) {
        return liveFetch(cfg().ENDPOINTS.auth.me, { method: 'GET' });
      }
      return mockCall((data, clone) => clone(session().user || data.user));
    },

    async logout() {
      if (!cfg().USE_MOCK) {
        try {
          await liveFetch(cfg().ENDPOINTS.auth.logout, { method: 'POST' });
        } catch (_) {
          // Best-effort server logout
        }
      }
      session().clearSession();
      store().reset();
      return { ok: true };
    },
  };

  const dashboardApi = {
    async getSummary() {
      if (!cfg().USE_MOCK) {
        return liveFetch(cfg().ENDPOINTS.dashboard.summary, { method: 'GET' });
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
            pendingAssignments: pendingAsg,
            completionRate: totalAsg ? Math.round((doneAsg / totalAsg) * 100) : 0,
            notesCount: data.notes.length,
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
      if (!cfg().USE_MOCK) return liveFetch(cfg().ENDPOINTS.subjects, { method: 'GET' });
      return mockCall((data, clone) => (session().demoState === 'empty' ? [] : clone(data.subjects)));
    },
    async create(payload) {
      if (!payload.code || !payload.name) throw new ApiError('Subject code and name are required.', 422);
      if (!cfg().USE_MOCK) {
        return liveFetch(cfg().ENDPOINTS.subjects, { method: 'POST', body: JSON.stringify(payload) });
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
        return liveFetch(`${cfg().ENDPOINTS.subjects}/${id}`, { method: 'PUT', body: JSON.stringify(patch) });
      }
      return mockCall((data, clone) => {
        const idx = data.subjects.findIndex((s) => s.id === id);
        if (idx === -1) throw new ApiError('Subject not found.', 404);
        data.subjects[idx] = { ...data.subjects[idx], ...patch };
        return clone(data.subjects[idx]);
      });
    },
    async remove(id) {
      if (!cfg().USE_MOCK) return liveFetch(`${cfg().ENDPOINTS.subjects}/${id}`, { method: 'DELETE' });
      return mockCall((data) => {
        data.subjects = data.subjects.filter((s) => s.id !== id);
        return { deleted: id };
      });
    },
  };

  const assignmentsApi = {
    async list() {
      if (!cfg().USE_MOCK) return liveFetch(cfg().ENDPOINTS.assignments, { method: 'GET' });
      return mockCall((data, clone) => (session().demoState === 'empty' ? [] : clone(data.assignments)));
    },
    async create(payload) {
      if (!payload.title || !payload.dueDate) throw new ApiError('Title and due date are required.', 422);
      if (!cfg().USE_MOCK) {
        return liveFetch(cfg().ENDPOINTS.assignments, { method: 'POST', body: JSON.stringify(payload) });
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
        return liveFetch(`${cfg().ENDPOINTS.assignments}/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
      }
      return mockCall((data, clone) => {
        const idx = data.assignments.findIndex((a) => a.id === id);
        if (idx === -1) throw new ApiError('Assignment not found.', 404);
        data.assignments[idx] = { ...data.assignments[idx], ...patch };
        return clone(data.assignments[idx]);
      });
    },
    async remove(id) {
      if (!cfg().USE_MOCK) return liveFetch(`${cfg().ENDPOINTS.assignments}/${id}`, { method: 'DELETE' });
      return mockCall((data) => {
        data.assignments = data.assignments.filter((a) => a.id !== id);
        return { deleted: id };
      });
    },
  };

  const notesApi = {
    async list() {
      if (!cfg().USE_MOCK) return liveFetch(cfg().ENDPOINTS.notes, { method: 'GET' });
      return mockCall((data, clone) => (session().demoState === 'empty' ? [] : clone(data.notes)));
    },
    async create(payload) {
      if (!payload.title || !payload.content) throw new ApiError('Note title and content are required.', 422);
      if (!cfg().USE_MOCK) {
        return liveFetch(cfg().ENDPOINTS.notes, { method: 'POST', body: JSON.stringify(payload) });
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
        return liveFetch(`${cfg().ENDPOINTS.notes}/${id}`, { method: 'PUT', body: JSON.stringify(patch) });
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
      if (!cfg().USE_MOCK) return liveFetch(`${cfg().ENDPOINTS.notes}/${id}`, { method: 'DELETE' });
      return mockCall((data) => {
        data.notes = data.notes.filter((n) => n.id !== id);
        return { deleted: id };
      });
    },
  };

  const skillsApi = {
    async list() {
      if (!cfg().USE_MOCK) return liveFetch(cfg().ENDPOINTS.skills, { method: 'GET' });
      return mockCall((data, clone) => (session().demoState === 'empty' ? [] : clone(data.skills)));
    },
    async create(payload) {
      if (!payload.name) throw new ApiError('Skill name is required.', 422);
      if (!cfg().USE_MOCK) {
        return liveFetch(cfg().ENDPOINTS.skills, { method: 'POST', body: JSON.stringify(payload) });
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
    async logHours(id, hours) {
      if (!cfg().USE_MOCK) {
        return liveFetch(`${cfg().ENDPOINTS.skills}/${id}/progress`, {
          method: 'POST',
          body: JSON.stringify({ hours }),
        });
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
        return liveFetch(`${cfg().ENDPOINTS.skills}/${skillId}/milestones/${milestoneIdx}`, { method: 'PATCH' });
      }
      return mockCall((data, clone) => {
        const skill = data.skills.find((s) => s.id === skillId);
        if (!skill || !skill.milestones[milestoneIdx]) throw new ApiError('Milestone not found.', 404);
        skill.milestones[milestoneIdx].done = !skill.milestones[milestoneIdx].done;
        return clone(skill);
      });
    },
  };

  const analyticsApi = {
    async getOverview() {
      if (!cfg().USE_MOCK) return liveFetch(cfg().ENDPOINTS.analytics.overview, { method: 'GET' });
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
      if (!cfg().USE_MOCK) return liveFetch(cfg().ENDPOINTS.settings.profile, { method: 'GET' });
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
        return liveFetch(cfg().ENDPOINTS.settings.profile, { method: 'PUT', body: JSON.stringify(patch) });
      }
      return mockCall((data, clone) => {
        data.user = { ...data.user, ...patch };
        return clone(data.user);
      });
    },
    async updatePreferences(patch) {
      if (typeof patch.useMockApi === 'boolean') cfg().USE_MOCK = patch.useMockApi;
      if (patch.apiBaseUrl) cfg().BASE_URL = patch.apiBaseUrl.trim().replace(/\/+$/, '');
      if (patch.theme) {
        session().theme = patch.theme;
        document.documentElement.setAttribute('data-theme', patch.theme);
      }
      if (!cfg().USE_MOCK) {
        return liveFetch(cfg().ENDPOINTS.settings.preferences, { method: 'PUT', body: JSON.stringify(patch) });
      }
      return mockCall((data, clone) => {
        data.settings = { ...data.settings, ...patch };
        return clone(data.settings);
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
    const token = session().pingSpaceToken || session().accessToken;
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

  const pingSpaceApi = {
    async searchUsers(query) {
      const q = String(query || '').trim();
      if (q.length < 1) return { users: [] };
      if (!cfg().USE_MOCK_AI) {
        return pingSpaceFetch(`${cfg().ENDPOINTS.pingSpace.users}?search=${encodeURIComponent(q)}`, { method: 'GET' });
      }
      return mockCall((data, clone) => {
        const lower = q.toLowerCase();
        const matches = data.pingSpaceDirectory.filter(
          (u) => u.name.toLowerCase().includes(lower) || u.email.toLowerCase().includes(lower)
        );
        return { users: clone(matches) };
      });
    },

    async listAllDirectory() {
      if (!cfg().USE_MOCK_AI) {
        return pingSpaceFetch(`${cfg().ENDPOINTS.pingSpace.users}?search=`, { method: 'GET' });
      }
      return mockCall((data, clone) => ({
        users: session().demoState === 'empty' ? [] : clone(data.pingSpaceDirectory),
      }));
    },

    async listConversations() {
      if (!cfg().USE_MOCK_AI) {
        return pingSpaceFetch(cfg().ENDPOINTS.pingSpace.conversations, { method: 'GET' });
      }
      return mockCall((data, clone) => ({
        conversations: session().demoState === 'empty' ? [] : clone(data.pingSpaceConversations),
      }));
    },

    async createConversation(payload) {
      if (!cfg().USE_MOCK_AI) {
        return pingSpaceFetch(cfg().ENDPOINTS.pingSpace.conversations, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      return mockCall((data, clone) => {
        if (payload.participantId) {
          const person = data.pingSpaceDirectory.find((u) => u._id === payload.participantId);
          if (!person) throw new ApiError('Member not found.', 404);
          let conv = data.pingSpaceConversations.find(
            (c) => !c.isGroup && c.participants.some((p) => p._id === person._id)
          );
          if (!conv) {
            conv = {
              _id: `ps_conv_${Date.now()}`,
              isGroup: false,
              name: null,
              participants: [{ _id: person._id, name: person.name, email: person.email }],
              lastMessage: null,
              updatedAt: new Date().toISOString(),
            };
            data.pingSpaceConversations.unshift(conv);
            data.pingSpaceMessages[conv._id] = [];
          }
          return { conversation: clone(conv) };
        }

        const name = String(payload.name || '').trim();
        const ids = Array.isArray(payload.participantIds) ? payload.participantIds : [];
        if (name.length < 2 || name.length > 60) {
          throw new ApiError('Group name must be 2 to 60 characters.', 400);
        }
        if (ids.length < 1) {
          throw new ApiError('Select or invite at least one member to create a group.', 400);
        }
        const members = data.pingSpaceDirectory
          .filter((u) => ids.includes(u._id))
          .map((u) => ({ _id: u._id, name: u.name, email: u.email }));

        const conv = {
          _id: `ps_conv_${Date.now()}`,
          isGroup: true,
          name,
          participants: members,
          lastMessage: null,
          updatedAt: new Date().toISOString(),
        };
        data.pingSpaceConversations.unshift(conv);
        data.pingSpaceMessages[conv._id] = [];
        return { conversation: clone(conv) };
      });
    },

    async addMemberToDirectoryAndInvite({ name, email, conversationId = null }) {
      const cleanName = String(name || '').trim();
      const cleanEmail = String(email || '').trim().toLowerCase();
      if (!cleanName || !cleanEmail || !cleanEmail.includes('@')) {
        throw new ApiError('Valid member name and email are required.', 422);
      }
      return mockCall((data, clone) => {
        let person = data.pingSpaceDirectory.find((u) => u.email.toLowerCase() === cleanEmail);
        if (!person) {
          person = {
            _id: `ps_u_${Date.now()}`,
            name: cleanName,
            email: cleanEmail,
            role: 'Invited Member',
            online: true,
          };
          data.pingSpaceDirectory.unshift(person);
        }
        if (conversationId) {
          const conv = data.pingSpaceConversations.find((c) => c._id === conversationId);
          if (conv && !conv.participants.some((p) => p._id === person._id)) {
            conv.participants.push({ _id: person._id, name: person.name, email: person.email });
            conv.isGroup = true;
            if (!conv.name) conv.name = `Study Group with ${person.name}`;
            const sysMsg = {
              _id: `ps_m_${Date.now()}`,
              sender: { _id: 'system', name: 'PingSpace' },
              text: `${person.name} (${person.email}) was added to the conversation.`,
              createdAt: new Date().toISOString(),
            };
            if (!data.pingSpaceMessages[conv._id]) data.pingSpaceMessages[conv._id] = [];
            data.pingSpaceMessages[conv._id].push(sysMsg);
            conv.lastMessage = sysMsg;
            conv.updatedAt = sysMsg.createdAt;
          }
        }
        return { user: clone(person) };
      });
    },

    async getMessages(conversationId) {
      if (!cfg().USE_MOCK_AI) {
        return pingSpaceFetch(cfg().ENDPOINTS.pingSpace.conversationMessages(conversationId), { method: 'GET' });
      }
      return mockCall((data, clone) => ({
        messages: session().demoState === 'empty' ? [] : clone(data.pingSpaceMessages[conversationId] || []),
      }));
    },

    async sendMessage({ conversationId, text }) {
      const clean = String(text || '').trim();
      if (!clean) throw new ApiError('Message cannot be empty.', 422);
      if (!cfg().USE_MOCK_AI) {
        return pingSpaceFetch(cfg().ENDPOINTS.pingSpace.messages, {
          method: 'POST',
          body: JSON.stringify({ conversationId, text: clean }),
        });
      }
      return mockCall((data, clone) => {
        const conv = data.pingSpaceConversations.find((c) => c._id === conversationId);
        if (!conv) throw new ApiError('Conversation not found.', 404);
        const me = session().user || data.user;
        const msg = {
          _id: `ps_m_${Date.now()}`,
          sender: { _id: me.id, name: me.fullName },
          text: clean,
          createdAt: new Date().toISOString(),
        };
        if (!data.pingSpaceMessages[conversationId]) data.pingSpaceMessages[conversationId] = [];
        data.pingSpaceMessages[conversationId].push(msg);
        conv.lastMessage = msg;
        conv.updatedAt = msg.createdAt;
        data.pingSpaceConversations = [conv, ...data.pingSpaceConversations.filter((c) => c._id !== conversationId)];
        return { message: clone(msg), conversation: clone(conv) };
      });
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
    ai: aiApi,
    pingSpace: pingSpaceApi,
  };
})(window);
