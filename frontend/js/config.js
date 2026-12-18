/**
 * EduForge Centralized API & Runtime Configuration
 * --------------------------------------------------
 * EduForge V1 always calls the authenticated FastAPI backend.
 * Tokens and preferences are limited to the current browser tab.
 */
(function (global) {
  const SESSION_KEY = 'eduforge_ephemeral_tab_session_v1';
  const isLocalDevelopment = ['localhost', '127.0.0.1', '::1'].includes(
    global.location && global.location.hostname
  );
  const defaultApiBase = isLocalDevelopment
    ? 'http://127.0.0.1:8000'
    : 'https://repository-name-eduforge.onrender.com';
  const apiBase = global.EDUFORGE_API_BASE || defaultApiBase;
  if (!isLocalDevelopment) {
    let parsedApiBase;
    try {
      parsedApiBase = new URL(apiBase);
    } catch (_) {
      throw new Error('Production API base URL must be an absolute HTTPS URL.');
    }
    const hostname = parsedApiBase.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    const isLoopback = hostname === 'localhost'
      || hostname.endsWith('.localhost')
      || hostname === '::1'
      || /^127(?:\.\d{1,3}){3}$/.test(hostname);
    if (parsedApiBase.protocol !== 'https:' || isLoopback) {
      throw new Error('Production API base URL must use HTTPS and cannot point to localhost.');
    }
  }
  const API_CONFIG = {
    BASE_URL: apiBase,
    TIMEOUT_MS: 8000,
    ENDPOINTS: {
      health: '/health',
      auth: {
        login: '/auth/login',
        register: '/auth/register',
        refresh: '/auth/refresh',
        logout: '/auth/logout',
        me: '/auth/me',
        passwordReset: '/auth/password-reset',
        passwordResetComplete: '/auth/password-reset/complete',
      },
      dashboard: {
        summary: '/dashboard/summary',
      },
      subjects: '/subjects',
      assignments: '/assignments',
      notes: '/notes',
      skills: '/skills',
      settings: {
        profile: '/profiles/me',
      },
    },
  };

  const SESSION_STATE = {
    accessToken: null,
    refreshToken: null,
    theme: 'dark',
    user: null,
    saveSession() {
      global.sessionStorage.setItem(
        SESSION_KEY,
        JSON.stringify({
          accessToken: this.accessToken,
          refreshToken: this.refreshToken,
          theme: this.theme,
          user: this.user,
        })
      );
    },
    loadSession() {
      try {
        const raw = global.sessionStorage.getItem(SESSION_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (parsed.accessToken) this.accessToken = parsed.accessToken;
        if (parsed.refreshToken) this.refreshToken = parsed.refreshToken;
        if (parsed.theme === 'dark' || parsed.theme === 'light') this.theme = parsed.theme;
        if (parsed.user) this.user = parsed.user;
        if (this.theme === 'light') {
          global.document.documentElement.setAttribute('data-theme', this.theme);
        }
        return null;
      } catch (_) {
        return null;
      }
    },
    clearSession() {
      this.accessToken = null;
      this.refreshToken = null;
      this.user = null;
      try {
        global.sessionStorage.removeItem(SESSION_KEY);
      } catch (_) {
        // Ignore
      }
    },
  };

  SESSION_STATE.loadSession();
  global.EDUFORGE_CONFIG = API_CONFIG;
  global.EDUFORGE_SESSION = SESSION_STATE;
})(window);
