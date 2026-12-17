/* Supabase Auth adapter. The SDK alone stores and refreshes browser sessions. */
(function (global) {
  const config = global.EDUFORGE_CONFIG;
  let client = null;
  let currentSession = null;
  let authEventVersion = 0;
  let readyPromise = Promise.resolve(null);
  const configured = Boolean(config.SUPABASE_URL && config.SUPABASE_PUBLISHABLE_KEY);

  function syncUser(session) {
    const user = session && session.user;
    global.EDUFORGE_SESSION.user = user ? {
      id: user.id,
      email: user.email,
      fullName: user.user_metadata && (user.user_metadata.display_name || user.user_metadata.full_name),
    } : null;
  }

  if (configured) {
    if (!global.supabase || typeof global.supabase.createClient !== 'function') {
      throw new Error('Supabase JS SDK did not load. Run npm ci and serve the frontend.');
    }
    client = global.supabase.createClient(config.SUPABASE_URL, config.SUPABASE_PUBLISHABLE_KEY, {
      auth: {
        storage: global.sessionStorage,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
      },
    });
    readyPromise = client.auth.getSession().then(({ data, error }) => {
      if (error) throw error;
      // Do not let an older startup read replace a newer refresh/sign-in event.
      if (authEventVersion === 0) {
        currentSession = data.session;
        syncUser(currentSession);
      }
      return currentSession;
    });
    client.auth.onAuthStateChange((event, session) => {
      authEventVersion += 1;
      currentSession = session || null;
      syncUser(currentSession);
      if (event === 'SIGNED_OUT' || event === 'USER_DELETED') global.EDUFORGE_SESSION.clearSession();
    });
  }

  const auth = {
    configured,
    client,
    ready: () => readyPromise,
    async signUp({ fullName, email, password }) {
      if (!client) throw new Error('Supabase Auth is not configured.');
      const { data, error } = await client.auth.signUp({
        email,
        password,
        options: {
          data: { display_name: fullName.trim() },
          emailRedirectTo: new URL('login.html', global.location.href).href,
        },
      });
      if (error) throw error;
      currentSession = data.session || null;
      syncUser(currentSession);
      return { user: data.user, session: data.session, requiresEmailConfirmation: !data.session };
    },
    async signIn({ email, password }) {
      if (!client) throw new Error('Supabase Auth is not configured.');
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw error;
      currentSession = data.session;
      syncUser(currentSession);
      return { user: data.user, session: data.session };
    },
    async signOut() {
      if (!client) return;
      try {
        let result;
        try {
          result = await client.auth.signOut();
        } catch (_) {
          result = { error: true };
        }
        if (result && result.error) {
          // A network failure must not keep a locally usable session alive.
          await client.auth.signOut({ scope: 'local' }).catch(() => {});
        }
      } finally {
        currentSession = null;
        global.EDUFORGE_SESSION.clearSession();
      }
    },
    async getSession() {
      if (!client) return null;
      await readyPromise;
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      currentSession = data.session;
      syncUser(currentSession);
      return currentSession;
    },
    async getAccessToken() {
      const session = await auth.getSession();
      return session && session.access_token ? session.access_token : null;
    },
    async getUser() {
      if (!client) return null;
      const { data, error } = await client.auth.getUser();
      if (error) throw error;
      return data.user;
    },
    async updateEmail(email) {
      if (!client) throw new Error('Supabase Auth is not configured.');
      const cleanEmail = String(email || '').trim();
      if (!/^\S+@\S+\.\S+$/.test(cleanEmail)) throw new Error('Enter a valid email address.');
      const { data, error } = await client.auth.updateUser({ email: cleanEmail });
      if (error) throw error;
      return {
        user: data.user,
        requiresConfirmation: Boolean(data.user && (data.user.new_email || data.user.email !== cleanEmail)),
      };
    },
    async protectPage() {
      if (config.USE_MOCK) return true;
      const session = await auth.getSession();
      if (session) return true;
      const target = new URL('login.html', global.location.href);
      global.location.replace(target.href);
      return false;
    },
    async handleUnauthorized() {
      if (client) await client.auth.signOut({ scope: 'local' }).catch(() => {});
      currentSession = null;
      global.EDUFORGE_SESSION.clearSession();
      const target = new URL('login.html', global.location.href);
      target.searchParams.set('reason', 'session-expired');
      global.location.replace(target.href);
    },
  };

  global.EduForgeAuth = auth;
})(window);
