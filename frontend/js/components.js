/**
 * EduForge Reusable UI Components, Navigation Shell & Floating AI Assistant
 * -------------------------------------------------------------------------
 * Matches the target EduForge interface with workspace sidebar, companion card,
 * topbar search + avatar, floating PingSpace AI widget, and UI state helpers.
 */
(function (global) {
  const ICONS = {
    dashboard: '▦',
    subjects: '▤',
    assignments: '✓',
    notes: '▧',
    chat: '▤',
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
    { id: 'chat', label: 'Chat', href: 'chat.html', icon: 'chat' },
    { id: 'ai-study-room', label: 'AI Study Room', href: 'ai-study-room.html', icon: 'ai', pill: 'EduForge AI' },
    { id: 'skills', label: 'Skill Tracker', href: 'skills.html', icon: 'skills' },
    { id: 'analytics', label: 'Progress', href: 'analytics.html', icon: 'analytics' },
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

  function ensureFloatingChatWidget(user) {
    if (document.getElementById('ef-floating-chat-launch')) return;

    const firstName = (user.fullName || 'Student').split(' ')[0];
    const launchBtn = document.createElement('button');
    launchBtn.id = 'ef-floating-chat-launch';
    launchBtn.className = 'chat-launch';
    launchBtn.setAttribute('aria-label', 'Open EduForge AI chat');
    launchBtn.textContent = '✦';

    const panel = document.createElement('section');
    panel.id = 'ef-floating-chat-panel';
    panel.className = 'chat-drawer';
    panel.innerHTML = `
      <div class="chat-head">
        <div class="bot-avatar">✦</div>
        <div>
          <strong>EduForge AI · PingSpace</strong>
          <small>Study assistant · Connected to session</small>
        </div>
        <button type="button" class="chat-close" id="ef-floating-chat-close" aria-label="Close AI chat">×</button>
      </div>
      <div class="chat-messages" id="ef-floating-messages">
        <div class="chat-bubble bot">Hey ${escapeHtml(firstName)}! 👋 I'm your PingSpace-powered EduForge assistant. Ask me to explain a topic, summarize notes, or create revision questions.</div>
      </div>
      <form class="chat-form" id="ef-floating-chat-form">
        <input id="ef-floating-chat-input" placeholder="Ask a study question..." autocomplete="off" />
        <button type="submit">Send</button>
      </form>
    `;

    document.body.appendChild(launchBtn);
    document.body.appendChild(panel);

    let floatConvId = null;

    const addBubble = (text, kind) => {
      const box = document.getElementById('ef-floating-messages');
      const div = document.createElement('div');
      div.className = `chat-bubble ${kind}`;
      div.textContent = text;
      box.appendChild(div);
      box.scrollTop = box.scrollHeight;
    };

    const toggleChat = () => {
      panel.classList.toggle('open');
      if (panel.classList.contains('open')) {
        document.getElementById('ef-floating-chat-input').focus();
      }
    };

    launchBtn.addEventListener('click', toggleChat);
    document.getElementById('ef-floating-chat-close').addEventListener('click', () => panel.classList.remove('open'));

    document.getElementById('ef-floating-chat-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = document.getElementById('ef-floating-chat-input');
      const prompt = input.value.trim();
      if (!prompt) return;
      input.value = '';
      addBubble(prompt, 'user');

      try {
        if (!floatConvId) {
          const created = await global.EduForgeApi.ai.createConversation();
          floatConvId = created.conversation._id;
        }
        const res = await global.EduForgeApi.ai.sendMessage(floatConvId, prompt);
        addBubble(res.assistantMessage.content, 'bot');
      } catch (err) {
        addBubble(err.message || 'Unable to reach PingSpace AI right now.', 'bot');
      }
    });

    global.EduForgeOpenFloatingChat = (prefillPrompt = '') => {
      panel.classList.add('open');
      const input = document.getElementById('ef-floating-chat-input');
      if (prefillPrompt) input.value = prefillPrompt;
      input.focus();
    };
  }

  function renderAppShell({ activePage, title, subtitle, eyebrow = 'STUDENT WORKSPACE', actionHtml = '', onDemoStateChange, onGlobalSearch }) {
    const user =
      (global.EDUFORGE_SESSION && global.EDUFORGE_SESSION.user) ||
      (global.EDUFORGE_MOCK_STORE && global.EDUFORGE_MOCK_STORE.data.user) || {
        fullName: 'Aarav Sharma',
        initials: 'AS',
        semester: 'Semester 5',
      };
    const isMock = global.EDUFORGE_CONFIG ? global.EDUFORGE_CONFIG.USE_MOCK : true;
    const currentDemoState = global.EDUFORGE_SESSION ? global.EDUFORGE_SESSION.demoState : 'normal';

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
          <span class="companion-eyebrow">✦ YOUR STUDY COMPANION</span>
          <strong>Make every day count.</strong>
          <p>Small steps today. Bigger goals tomorrow.</p>
          <button type="button" id="companion-ask-ai-btn" class="mini-btn" style="width:100%;">Ask EduForge AI ↗</button>
        </div>
        <div class="sidebar-user-bar">
          <div style="min-width:0;">
            <div style="font-size:12.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(user.fullName)}</div>
            <div style="font-size:11px;color:var(--text-muted);">${escapeHtml(user.semester || 'Student')}</div>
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
          <input type="search" id="workspace-search-input" class="search-input" placeholder="⌕  Search your workspace" />
          <span class="status-chip" id="api-status-chip" title="Centralized API Layer Status">
            <span class="status-dot ${isMock ? 'mock' : 'online'}"></span>
            <span>${isMock ? 'Mock API' : 'FastAPI Live'}</span>
          </span>
          <label class="sr-only" for="demo-state-select">Demo UI State</label>
          <select id="demo-state-select" class="demo-state-select" title="Preview UI States">
            <option value="normal" ${currentDemoState === 'normal' ? 'selected' : ''}>State: Normal</option>
            <option value="loading" ${currentDemoState === 'loading' ? 'selected' : ''}>State: Loading</option>
            <option value="empty" ${currentDemoState === 'empty' ? 'selected' : ''}>State: Empty</option>
            <option value="error" ${currentDemoState === 'error' ? 'selected' : ''}>State: Error</option>
          </select>
          ${actionHtml}
          <a href="settings.html" class="avatar-circle" title="${escapeHtml(user.fullName)}">${escapeHtml(user.initials || 'ST')}</a>
        </div>
      `;
    }

    if (activePage !== 'ai-study-room') {
      ensureFloatingChatWidget(user);
    }

    const companionBtn = document.getElementById('companion-ask-ai-btn');
    if (companionBtn) {
      companionBtn.addEventListener('click', () => {
        if (typeof global.EduForgeOpenFloatingChat === 'function') {
          global.EduForgeOpenFloatingChat();
        } else {
          window.location.href = 'ai-study-room.html';
        }
      });
    }

    const signOutBtn = document.getElementById('sidebar-signout-btn');
    if (signOutBtn) {
      signOutBtn.addEventListener('click', async () => {
        if (global.EduForgeApi && global.EduForgeApi.auth) {
          await global.EduForgeApi.auth.logout();
        }
        window.location.href = 'login.html';
      });
    }

    const stateSelect = document.getElementById('demo-state-select');
    if (stateSelect) {
      stateSelect.addEventListener('change', (e) => {
        if (global.EDUFORGE_SESSION) {
          global.EDUFORGE_SESSION.demoState = e.target.value;
        }
        if (typeof onDemoStateChange === 'function') {
          onDemoStateChange(e.target.value);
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
