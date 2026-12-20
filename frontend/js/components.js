/**
 * EduForge reusable UI components and navigation shell.
 */
(function (global) {
  const ICONS = {
    dashboard: '▦',
    subjects: '▤',
    assignments: '✓',
    notes: '▧',
    ai: '✦',
    skills: '◈',
    analytics: '◷',
    settings: '⚙',
    alert: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>',
    inbox: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/></svg>',
    close: '×',
  };

  const NAV_ITEMS = [
    { id: 'dashboard', label: 'Dashboard', href: 'dashboard.html', icon: 'dashboard' },
    { id: 'subjects', label: 'My Subjects', href: 'subjects.html', icon: 'subjects' },
    { id: 'assignments', label: 'Assignments', href: 'assignments.html', icon: 'assignments' },
    { id: 'notes', label: 'Study Notes', href: 'notes.html', icon: 'notes' },
    { id: 'skills', label: 'Skill Tracker', href: 'skills.html', icon: 'skills' },
    { id: 'settings', label: 'Settings', href: 'settings.html', icon: 'settings' },
  ];

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function ensureToastContainer() {
    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      container.className = 'toast-container';
      container.setAttribute('aria-live', 'polite');
      document.body.appendChild(container);
    }
    return container;
  }

  function showToast(message, type = 'info', durationMs = 3400) {
    const container = ensureToastContainer();
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `
      <span>${escapeHtml(message)}</span>
      <button type="button" class="btn-ghost" aria-label="Dismiss notification" style="padding:2px 6px;border:0;">&times;</button>
    `;
    toast.querySelector('button').addEventListener('click', () => toast.remove());
    container.appendChild(toast);
    setTimeout(() => {
      if (toast.parentNode) toast.remove();
    }, durationMs);
  }

  function openModal({ title, bodyHtml, footerHtml = '', onMount }) {
    closeModal();
    const overlay = document.createElement('div');
    overlay.id = 'eduforge-modal-overlay';
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="ef-modal-title">
        <div class="modal-header">
          <h3 id="ef-modal-title" class="card-title">${escapeHtml(title)}</h3>
          <button type="button" class="btn btn-ghost btn-sm" id="ef-modal-close" aria-label="Close modal">${ICONS.close}</button>
        </div>
        <div class="modal-body">${bodyHtml}</div>
        ${footerHtml ? `<div class="modal-footer">${footerHtml}</div>` : ''}
      </div>
    `;
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeModal();
    });
    document.body.appendChild(overlay);
    document.getElementById('ef-modal-close').addEventListener('click', closeModal);
    if (typeof onMount === 'function') onMount(overlay);
  }

  function closeModal() {
    const existing = document.getElementById('eduforge-modal-overlay');
    if (existing) existing.remove();
  }

  function renderSkeletonCards(count = 4, columnsClass = 'grid-4') {
    const items = Array.from({ length: count })
      .map(
        () => `
        <div class="card">
          <div class="skeleton" style="height:13px;width:45%;margin-bottom:12px;"></div>
          <div class="skeleton" style="height:28px;width:60%;margin-bottom:10px;"></div>
          <div class="skeleton" style="height:11px;width:80%;"></div>
        </div>`
      )
      .join('');
    return `<div class="${columnsClass}">${items}</div>`;
  }

  function renderSkeletonList(count = 3) {
    return Array.from({ length: count })
      .map(
        () => `
        <div class="card mb-3">
          <div class="flex justify-between items-center mb-2">
            <div class="skeleton" style="height:16px;width:42%;"></div>
            <div class="skeleton" style="height:22px;width:72px;border-radius:999px;"></div>
          </div>
          <div class="skeleton" style="height:12px;width:88%;margin-bottom:8px;"></div>
          <div class="skeleton" style="height:12px;width:62%;"></div>
        </div>`
      )
      .join('');
  }

  function renderEmptyState({ title, description, actionLabel = '', actionId = 'empty-action-btn' }) {
    return `
      <div class="state-panel">
        <div class="state-panel-icon">${ICONS.inbox}</div>
        <h3 class="card-title">${escapeHtml(title)}</h3>
        <p class="text-sm text-muted" style="max-width:420px;">${escapeHtml(description)}</p>
        ${
          actionLabel
            ? `<button type="button" id="${escapeHtml(actionId)}" class="btn btn-primary btn-sm mt-1">${escapeHtml(actionLabel)}</button>`
            : ''
        }
      </div>
    `;
  }

  function renderErrorState({ title = 'Unable to load data', message, retryId = 'retry-fetch-btn' }) {
    return `
      <div class="state-panel error" role="alert">
        <div class="state-panel-icon">${ICONS.alert}</div>
        <h3 class="card-title">${escapeHtml(title)}</h3>
        <p class="text-sm text-muted" style="max-width:460px;">${escapeHtml(message)}</p>
        <button type="button" id="${escapeHtml(retryId)}" class="btn btn-secondary btn-sm mt-1">Retry Request</button>
      </div>
    `;
  }

  function renderBadge(label, variant = 'neutral') {
    return `<span class="badge badge-${escapeHtml(variant)}">${escapeHtml(label)}</span>`;
  }

  function renderProgressBar(percent, variant = '') {
    const safe = Math.max(0, Math.min(100, Number(percent) || 0));
    return `
      <div class="progress-track" role="progressbar" aria-valuenow="${safe}" aria-valuemin="0" aria-valuemax="100">
        <span class="progress-fill ${escapeHtml(variant)}" style="width:${safe}%"></span>
      </div>
    `;
  }

  function renderAppShell({ activePage, title, subtitle, eyebrow = 'STUDENT WORKSPACE', actionHtml = '', onGlobalSearch }) {
    const user = (global.EDUFORGE_SESSION && global.EDUFORGE_SESSION.user) || {
      fullName: 'Student',
      initials: 'ST',
      email: '',
    };

    const navHtml = `
      <div>
        <div class="nav-group-label">WORKSPACE</div>
        <ul class="nav-list">
          ${NAV_ITEMS.map(
            (item) => `
            <li>
              <a href="${item.href}" class="nav-item ${item.id === activePage ? 'active' : ''}">
                <span class="nav-ico">${ICONS[item.icon]}</span>
                <span>${escapeHtml(item.label)}</span>
                ${item.pill ? `<span class="nav-pill">${escapeHtml(item.pill)}</span>` : ''}
              </a>
            </li>`
          ).join('')}
        </ul>
      </div>
    `;

    const sidebarEl = document.getElementById('app-sidebar');
    const topbarEl = document.getElementById('app-topbar');

    if (sidebarEl) {
      sidebarEl.innerHTML = `
        <a href="../index.html" class="brand-link">
          <div class="brand-mark">E</div>
          <div>
            <span class="brand-name">EduForge</span>
            <span class="brand-tagline">Learn · Organize · Grow</span>
          </div>
        </a>
        <nav aria-label="Main navigation">${navHtml}</nav>
        <div class="side-companion">
          <span class="companion-eyebrow">YOUR WORKSPACE</span>
          <strong>Learn. Organize. Grow.</strong>
          <p>Keep your subjects, assignments, notes, and skills together.</p>
        </div>
        <div class="sidebar-user-bar">
          <div style="min-width:0;">
            <div style="font-size:12.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(user.fullName)}</div>
            <div style="font-size:11px;color:var(--text-muted);">${escapeHtml(user.email || 'Student account')}</div>
          </div>
          <button type="button" id="sidebar-signout-btn" class="btn btn-ghost btn-sm" style="padding:5px 9px;">Sign out</button>
        </div>
      `;
    }

    if (topbarEl) {
      topbarEl.innerHTML = `
        <div class="topbar-left">
          <div>
            <div class="eyebrow">${escapeHtml(eyebrow)}</div>
            <h1 class="page-title">${escapeHtml(title)}</h1>
            ${subtitle ? `<p class="page-subtitle">${escapeHtml(subtitle)}</p>` : ''}
          </div>
        </div>
        <div class="topbar-actions">
          ${typeof onGlobalSearch === 'function' ? '<input type="search" id="workspace-search-input" class="search-input" placeholder="⌕  Search your workspace" />' : ''}
          <span class="status-chip" id="api-status-chip">FastAPI workspace</span>
          ${actionHtml}
          <a href="settings.html" class="avatar-circle" title="${escapeHtml(user.fullName)}">${escapeHtml(user.initials || 'ST')}</a>
        </div>
      `;
    }

    const signOutBtn = document.getElementById('sidebar-signout-btn');
    if (signOutBtn) {
      signOutBtn.addEventListener('click', async () => {
        signOutBtn.disabled = true;
        if (global.EduForgeApi && global.EduForgeApi.auth) {
          try {
            await global.EduForgeApi.auth.logout();
            window.location.assign('login.html');
          } catch (error) {
            if (error.status === 401) {
              global.EDUFORGE_SESSION.clearSession();
              window.location.assign('login.html');
              return;
            }
            signOutBtn.disabled = false;
            showToast(error.message || 'Sign out failed. Please try again.', 'error');
          }
        }
      });
    }

    const wsSearch = document.getElementById('workspace-search-input');
    if (wsSearch) {
      wsSearch.addEventListener('input', (e) => {
        if (typeof onGlobalSearch === 'function') {
          onGlobalSearch(e.target.value);
        }
      });
    }

    const mainEl = document.querySelector('.main-wrapper');
    if (mainEl && !document.getElementById('ef-app-footer')) {
      const footer = document.createElement('footer');
      footer.id = 'ef-app-footer';
      footer.className = 'app-footer';
      footer.textContent = 'EduForge · Student productivity, powered by your goals';
      mainEl.appendChild(footer);
    }
  }

  global.EduForgeUI = {
    ICONS,
    escapeHtml,
    showToast,
    openModal,
    closeModal,
    renderSkeletonCards,
    renderSkeletonList,
    renderEmptyState,
    renderErrorState,
    renderBadge,
    renderProgressBar,
    renderAppShell,
  };
})(window);
