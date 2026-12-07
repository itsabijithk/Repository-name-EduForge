/**
 * EduForge Centralized API & Runtime Configuration
 * --------------------------------------------------
 * Switch USE_MOCK to false to send live fetch() requests to the FastAPI backend.
 * Switch USE_MOCK_AI to false to connect directly to the PingSpace AI server.
 * Uses ephemeral tab-only sessionStorage (automatically cleared when tab closes);
 * no permanent local database or localStorage persistence is used.
 */
(function (global) {
  const SESSION_KEY = 'eduforge_ephemeral_tab_session_v1';

  const API_CONFIG = {
    BASE_URL: global.EDUFORGE_API_BASE || 'http://127.0.0.1:8000',
    PINGSPACE_BASE_URL: global.EDUFORGE_PINGSPACE_BASE || 'http://127.0.0.1:5000',
    USE_MOCK: true,
    USE_MOCK_AI: true,
    MOCK_DELAY_MS: 280,
    TIMEOUT_MS: 8000,
    ENDPOINTS: {
      health: '/health',
      auth: {
        login: '/auth/login',
        register: '/auth/register',
        logout: '/auth/logout',
        me: '/auth/me',
      },
      dashboard: {
        summary: '/dashboard/summary',
      },
      subjects: '/subjects',
      assignments: '/assignments',
      notes: '/notes',
      skills: '/skills',
      analytics: {
        overview: '/analytics/overview',
      },
      settings: {
        profile: '/settings/profile',
        preferences: '/settings/preferences',
      },
      ai: {
        conversations: '/api/ai/conversations',
        messages: (conversationId) => `/api/ai/conversations/${conversationId}/messages`,
      },
      pingSpace: {
        users: '/api/users',
        conversations: '/api/conversations',
        messages: '/api/messages',
        conversationMessages: (conversationId) => `/api/messages/${conversationId}`,
      },
    },
  };

  const SESSION_STATE = {
    accessToken: null,
    pingSpaceToken: null,
    demoState: 'normal', // 'normal' | 'loading' | 'empty' | 'error'
    theme: 'dark',
    user: null,
    saveSession(dataSnapshot) {
      try {
        global.sessionStorage.setItem(
          SESSION_KEY,
          JSON.stringify({
            accessToken: this.accessToken,
            pingSpaceToken: this.pingSpaceToken,
            theme: this.theme,
            user: this.user,
            data: dataSnapshot || null,
          })
        );
      } catch (_) {
        // Ignore if sessionStorage is restricted
      }
    },
    loadSession() {
      try {
        const raw = global.sessionStorage.getItem(SESSION_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (parsed.accessToken) this.accessToken = parsed.accessToken;
        if (parsed.pingSpaceToken) this.pingSpaceToken = parsed.pingSpaceToken;
        if (parsed.theme) this.theme = parsed.theme;
        if (parsed.user) this.user = parsed.user;
        return parsed.data || null;
      } catch (_) {
        return null;
      }
    },
    clearSession() {
      this.accessToken = null;
      this.pingSpaceToken = null;
      this.user = null;
      try {
        global.sessionStorage.removeItem(SESSION_KEY);
      } catch (_) {
        // Ignore
      }
    },
  };

  global.EDUFORGE_CONFIG = API_CONFIG;
  global.EDUFORGE_SESSION = SESSION_STATE;
})(window);
