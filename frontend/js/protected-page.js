/* Verify the Supabase session before showing any private workspace content. */
(function (global) {
  const document = global.document;
  const root = document.documentElement;
  const destination = `${global.location.pathname}${global.location.search}${global.location.hash}`;

  function redirectToLogin() {
    global.EDUFORGE_SESSION.clearSession();
    global.location.replace(`login.html?next=${encodeURIComponent(destination)}`);
  }

  function showVerificationError(error) {
    const main = document.createElement('main');
    main.className = 'auth-page';
    const panel = document.createElement('section');
    panel.className = 'auth-card';
    panel.setAttribute('role', 'alert');

    const heading = document.createElement('h1');
    heading.textContent = 'Could not verify your session';
    const message = document.createElement('p');
    message.className = 'text-sm text-muted mt-2 mb-4';
    message.textContent = error.message || 'EduForge could not confirm your sign-in. Your session has been kept.';
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'btn btn-primary';
    retry.textContent = 'Retry';
    retry.addEventListener('click', verifySession);
    const login = document.createElement('a');
    login.className = 'btn btn-ghost mt-2';
    login.href = `login.html?next=${encodeURIComponent(destination)}`;
    login.textContent = 'Go to sign in';

    panel.append(heading, message, retry, login);
    main.appendChild(panel);
    document.body.replaceChildren(main);
    root.classList.remove('ef-auth-pending');
  }

  async function verifySession() {
    try {
      const user = await global.EduForgeApi.auth.getCurrentUser();
      if (!user || !user.id) {
        const error = new Error('Sign in to access your workspace.');
        error.status = 401;
        throw error;
      }
      root.classList.remove('ef-auth-pending');
    } catch (error) {
      if (error.status === 401) {
        redirectToLogin();
        return;
      }
      showVerificationError(error);
    }
  }

  verifySession();
})(window);
