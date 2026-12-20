(function () {
  const { auth } = window.EduForgeApi;
  const { showToast, escapeHtml } = window.EduForgeUI;

  const alertBox = document.getElementById('auth-alert');
  const showError = (msg) => {
    if (!alertBox) return;
    alertBox.textContent = msg;
    alertBox.classList.remove('info');
    alertBox.classList.add('error');
    alertBox.classList.remove('hidden');
  };
  const clearError = () => {
    if (!alertBox) return;
    alertBox.classList.add('hidden');
    alertBox.textContent = '';
  };

  if (!window.EDUFORGE_CONFIG.USE_MOCK && window.EduForgeAuth) {
    window.EduForgeAuth.ready().then((session) => {
      if (session && /login\.html$/.test(window.location.pathname)) window.location.replace('dashboard.html');
    }).catch(() => showError('Unable to restore your sign-in session. Please sign in again.'));
    if (new URLSearchParams(window.location.search).get('reason') === 'session-expired') {
      showError('Your session expired. Please sign in again.');
    }
  }

  const loginForm = document.getElementById('login-form');
  if (loginForm) {
    const emailInput = document.getElementById('login-email');
    const passInput = document.getElementById('login-password');
    const fillBtn = document.getElementById('fill-demo-btn');
    const submitBtn = document.getElementById('login-submit-btn');

    if (fillBtn) {
      fillBtn.addEventListener('click', () => {
        emailInput.value = 'aarav.sharma@eduforge.edu';
        passInput.value = 'eduforge2026';
        clearError();
        showToast('Demo student credentials filled.', 'info');
      });
    }

    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearError();
      const email = emailInput.value.trim();
      const password = passInput.value;

      if (!email || !email.includes('@')) {
        showError('Please enter a valid student email address.');
        return;
      }
      if (!password || password.length < 6) {
        showError('Password must be at least 6 characters.');
        return;
      }

      submitBtn.disabled = true;
      submitBtn.innerHTML = '<span class="spinner"></span> Signing in...';

      try {
        await auth.login({ email, password });
        showToast('Signed in successfully! Redirecting to dashboard...', 'success');
        setTimeout(() => {
          window.location.href = 'dashboard.html';
        }, 450);
      } catch (err) {
        showError(err.message || 'Sign in failed. Please check your credentials.');
        submitBtn.disabled = false;
        submitBtn.textContent = 'Sign In';
      }
    });
  }

  const registerForm = document.getElementById('register-form');
  if (registerForm) {
    const submitBtn = document.getElementById('register-submit-btn');
    const pickerEl = document.getElementById('reg-subject-picker');
    const countEl = document.getElementById('reg-subject-count');
    const customInput = document.getElementById('reg-custom-subject');
    const addSubjectBtn = document.getElementById('reg-add-subject-btn');

    const catalog = Array.isArray(window.EDUFORGE_SUBJECT_CATALOG)
      ? window.EDUFORGE_SUBJECT_CATALOG.map((s) => ({ ...s }))
      : [];
    const selectedIds = new Set(catalog.slice(0, 3).map((s) => s.id));

    function renderSubjectPicker() {
      if (!pickerEl) return;
      pickerEl.innerHTML = catalog
        .map((s) => {
          const checked = selectedIds.has(s.id);
          return `
            <label class="subject-chip-option ${checked ? 'selected' : ''}">
              <input type="checkbox" value="${escapeHtml(s.id)}" ${checked ? 'checked' : ''} />
              <span>
                <strong>${escapeHtml(s.code)}</strong><br/>
                <span class="text-xs text-muted">${escapeHtml(s.name)}</span>
              </span>
            </label>`;
        })
        .join('');

      if (countEl) countEl.textContent = `${selectedIds.size} selected`;

      pickerEl.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
        cb.addEventListener('change', () => {
          if (cb.checked) selectedIds.add(cb.value);
          else selectedIds.delete(cb.value);
          renderSubjectPicker();
        });
      });
    }

    if (addSubjectBtn && customInput) {
      addSubjectBtn.addEventListener('click', () => {
        const raw = customInput.value.trim();
        if (!raw) return;
        const parts = raw.split(/\s+/);
        const hasCode = parts.length > 1 && /^[A-Za-z]{2,5}\d{2,4}$/.test(parts[0]);
        const code = hasCode ? parts[0].toUpperCase() : `SUB${catalog.length + 1}`;
        const name = hasCode ? parts.slice(1).join(' ') : raw;
        const newSubject = {
          id: `sub_custom_${Date.now()}`,
          code,
          name,
          instructor: 'Faculty TBA',
          credits: 3,
          schedule: 'Schedule TBA',
          progress: 0,
          gradeTarget: 'A',
          color: 'cyan',
          description: 'Added during student registration.',
        };
        catalog.push(newSubject);
        selectedIds.add(newSubject.id);
        customInput.value = '';
        renderSubjectPicker();
      });
    }

    renderSubjectPicker();

    registerForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearError();
      const fullName = document.getElementById('reg-name').value.trim();
      const email = document.getElementById('reg-email').value.trim();
      const program = document.getElementById('reg-program').value.trim();
      const semester = document.getElementById('reg-semester').value;
      const password = document.getElementById('reg-password').value;
      const selectedSubjects = catalog.filter((s) => selectedIds.has(s.id));

      if (!fullName) {
        showError('Full name is required.');
        return;
      }
      if (!email || !email.includes('@')) {
        showError('Please enter a valid email address.');
        return;
      }
      if (!selectedSubjects.length) {
        showError('Please select at least one subject to set up your dashboard.');
        return;
      }
      if (!password || password.length < 6) {
        showError('Password must be at least 6 characters.');
        return;
      }

      submitBtn.disabled = true;
      submitBtn.innerHTML = '<span class="spinner"></span> Creating account...';

      try {
        const result = await auth.register({ fullName, email, program, semester, password, selectedSubjects });
        if (result.requiresEmailConfirmation) {
          showError('Account created. Check your email and confirm your address before signing in.');
          if (alertBox) alertBox.classList.remove('hidden');
          alertBox?.classList.remove('error');
          alertBox?.classList.add('info');
          submitBtn.disabled = false;
          submitBtn.textContent = 'Create Account';
          return;
        }
        showToast(`Welcome, ${fullName}! Opening your dashboard...`, 'success');
        setTimeout(() => {
          window.location.href = 'dashboard.html';
        }, 450);
      } catch (err) {
        showError(err.message || 'Registration failed.');
        alertBox.classList.remove('info');
        alertBox.classList.add('error');
        submitBtn.disabled = false;
        submitBtn.textContent = 'Create Account';
      }
    });
  }
})();
