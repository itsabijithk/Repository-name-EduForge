(function () {
  const { auth } = window.EduForgeApi;
  const { showToast } = window.EduForgeUI;

  const alertBox = document.getElementById('auth-alert');
  const showMessage = (message, type = 'error') => {
    if (!alertBox) return;
    alertBox.textContent = message;
    alertBox.classList.remove('hidden', 'error', 'info', 'success');
    alertBox.classList.add(type);
  };
  const clearMessage = () => {
    if (!alertBox) return;
    alertBox.classList.add('hidden');
    alertBox.textContent = '';
  };

  function authDestination() {
    const requested = new URLSearchParams(window.location.search).get('next');
    if (!requested) return 'dashboard.html';
    try {
      const target = new URL(requested, window.location.origin);
      if (
        target.origin === window.location.origin &&
        target.pathname.startsWith('/pages/') &&
        !/\/pages\/(?:login|register)\.html$/.test(target.pathname)
      ) {
        return `${target.pathname}${target.search}${target.hash}`;
      }
    } catch (_) {
      // Fall back to the dashboard for malformed or external redirect targets.
    }
    return 'dashboard.html';
  }

  const nextDestination = new URLSearchParams(window.location.search).get('next');
  if (nextDestination) {
    document.querySelectorAll('[data-auth-next]').forEach((link) => {
      link.href = `${link.getAttribute('href')}?next=${encodeURIComponent(nextDestination)}`;
    });
  }

  document.querySelectorAll('[data-password-toggle]').forEach((button) => {
    button.addEventListener('click', () => {
      const input = document.getElementById(button.dataset.passwordToggle);
      if (!input) return;
      const visible = input.type === 'password';
      input.type = visible ? 'text' : 'password';
      button.textContent = visible ? 'Hide' : 'Show';
      button.setAttribute('aria-pressed', String(visible));
    });
  });

  const loginForm = document.getElementById('login-form');
  if (loginForm) {
    const emailInput = document.getElementById('login-email');
    const passInput = document.getElementById('login-password');
    const submitBtn = document.getElementById('login-submit-btn');
    const forgotBtn = document.getElementById('forgot-password-btn');
    const resetForm = document.getElementById('password-reset-form');
    const resetSubmit = document.getElementById('reset-password-submit-btn');
    let loginPending = false;
    let resetPending = false;
    let recoveryAccessToken = null;

    loginForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (loginPending) return;
      clearMessage();
      const email = emailInput.value.trim();
      const password = passInput.value;
      if (!emailInput.validity.valid || !email) {
        showMessage('Please enter a valid email address.');
        return;
      }
      if (!password || password.length < 6) {
        showMessage('Password must be at least 6 characters.');
        return;
      }

      loginPending = true;
      submitBtn.disabled = true;
      submitBtn.textContent = 'Signing in…';
      try {
        await auth.login({ email, password });
        showToast('Signed in successfully. Opening your dashboard…', 'success');
        window.location.assign(authDestination());
      } catch (error) {
        showMessage(error.message || 'Sign in failed. Please check your credentials.');
      } finally {
        loginPending = false;
        submitBtn.disabled = false;
        submitBtn.textContent = 'Sign In';
      }
    });

    if (forgotBtn) {
      forgotBtn.addEventListener('click', async () => {
        if (forgotBtn.disabled) return;
        clearMessage();
        const email = emailInput.value.trim();
        if (!emailInput.validity.valid || !email) {
          showMessage('Enter your email address first to request a password reset.');
          emailInput.focus();
          return;
        }
        forgotBtn.disabled = true;
        try {
          await auth.requestPasswordReset(email);
          showMessage('If an account exists for that email, a password reset link will be sent.', 'info');
        } catch (error) {
          showMessage(error.message || 'Unable to request a password reset right now.');
        } finally {
          forgotBtn.disabled = false;
        }
      });
    }

    const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const authType = params.get('type');
    const fragmentToken = params.get('access_token');
    if (authType === 'recovery' && fragmentToken) {
      recoveryAccessToken = fragmentToken;
      loginForm.classList.add('hidden');
      if (resetForm) resetForm.classList.remove('hidden');
      showMessage('Choose a new password for your account.', 'info');
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    } else if (authType === 'signup' || authType === 'email') {
      showMessage('If you completed email confirmation, sign in to continue. Otherwise, use the latest confirmation email.', 'info');
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    }

    if (resetForm) {
      resetForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (resetPending) return;
        clearMessage();
        const password = document.getElementById('reset-new-password').value;
        const confirmation = document.getElementById('reset-confirm-password').value;
        if (!recoveryAccessToken) {
          showMessage('This password reset link is invalid or expired. Request a new link.');
          return;
        }
        if (password.length < 6) {
          showMessage('Password must be at least 6 characters.');
          return;
        }
        if (password !== confirmation) {
          showMessage('The passwords do not match.');
          return;
        }

        resetPending = true;
        resetSubmit.disabled = true;
        resetSubmit.textContent = 'Saving…';
        try {
          await auth.completePasswordReset(recoveryAccessToken, password);
          recoveryAccessToken = null;
          resetForm.reset();
          resetForm.classList.add('hidden');
          loginForm.classList.remove('hidden');
          showMessage('Password updated. Sign in with your new password.', 'success');
        } catch (error) {
          showMessage(error.message || 'Unable to update the password. Request a new reset link.');
        } finally {
          resetPending = false;
          resetSubmit.disabled = false;
          resetSubmit.textContent = 'Save new password';
        }
      });
      const cancelReset = document.getElementById('reset-password-cancel-btn');
      if (cancelReset) {
        cancelReset.addEventListener('click', () => {
          recoveryAccessToken = null;
          resetForm.reset();
          resetForm.classList.add('hidden');
          loginForm.classList.remove('hidden');
          clearMessage();
        });
      }
    }
  }

  const registerForm = document.getElementById('register-form');
  if (registerForm) {
    const submitBtn = document.getElementById('register-submit-btn');
    let registrationPending = false;
    let registrationComplete = false;
    registerForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (registrationPending || registrationComplete) return;
      clearMessage();
      const fullName = document.getElementById('reg-name').value.trim();
      const emailInput = document.getElementById('reg-email');
      const email = emailInput.value.trim();
      const password = document.getElementById('reg-password').value;
      const confirmation = document.getElementById('reg-confirm-password').value;

      if (!fullName) return showMessage('Full name is required.');
      if (!emailInput.validity.valid || !email) return showMessage('Please enter a valid email address.');
      if (!password || password.length < 6) return showMessage('Password must be at least 6 characters.');
      if (password !== confirmation) return showMessage('The passwords do not match.');

      registrationPending = true;
      submitBtn.disabled = true;
      submitBtn.textContent = 'Creating account…';
      try {
        const result = await auth.register({ fullName, email, password });
        if (result.email_confirmation_required) {
          registrationComplete = true;
          showMessage('Account created. Check your email to confirm it, then sign in.', 'info');
          submitBtn.textContent = 'Confirmation email requested';
          return;
        }
        showToast(`Welcome, ${fullName}! Opening your dashboard…`, 'success');
        window.location.assign(authDestination());
      } catch (error) {
        showMessage(error.message || 'Registration failed. Please try again later.');
      } finally {
        registrationPending = false;
        submitBtn.disabled = registrationComplete;
        if (!registrationComplete) submitBtn.textContent = 'Create Account';
      }
    });
  }
})();
