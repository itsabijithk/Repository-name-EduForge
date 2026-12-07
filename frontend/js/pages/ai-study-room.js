(function () {
  const api = window.EduForgeApi;
  const ui = window.EduForgeUI;
  const cfg = window.EDUFORGE_CONFIG;
  const root = document.getElementById('page-root');

  const SUGGESTIONS = [
    'Help me plan my week',
    'Explain a difficult topic simply',
    'Summarize my CS304 indexing notes',
    'Quiz me on Data Structures',
  ];

  const SPARKLE_SVG =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/></svg>';
  const SEND_SVG =
    '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>';
  const MSG_SVG =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';

  let conversations = [];
  let subjects = [];
  let activeConversationId = null;
  let messages = [];
  let selectedSubjectId = '';
  let loadingMessages = false;
  let sending = false;
  let chatError = '';
  let showMobileHistory = false;
  let composerDraft = '';

  function openPingSpaceConfigModal() {
    ui.openModal({
      title: 'PingSpace AI Server Connection',
      bodyHtml: `
        <form id="ps-config-form">
          <div class="alert-banner info" style="margin-bottom:1rem;">
            <span>Connect directly to the <strong>PingSpace</strong> backend (<code class="mono">/api/ai/conversations</code>) or keep Mock Mode enabled for offline demo.</span>
          </div>
          <div class="form-group">
            <label class="form-label" for="ps-base-url">PingSpace Server URL</label>
            <input id="ps-base-url" class="form-control mono" value="${ui.escapeHtml(cfg.PINGSPACE_BASE_URL)}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="ps-token">PingSpace Bearer Token (optional)</label>
            <input id="ps-token" class="form-control mono" placeholder="Paste JWT token if PingSpace auth is enabled" value="${ui.escapeHtml(window.EDUFORGE_SESSION.pingSpaceToken || '')}" />
          </div>
          <label class="flex items-center gap-2 text-sm mb-3" style="cursor:pointer;">
            <input type="checkbox" id="ps-use-mock" ${cfg.USE_MOCK_AI ? 'checked' : ''} />
            <span>Use PingSpace Mock AI Mode (in-memory demo)</span>
          </label>
          <div class="modal-footer">
            <button type="button" class="btn btn-ghost" id="ps-cancel-btn">Cancel</button>
            <button type="submit" class="btn btn-primary">Apply Settings</button>
          </div>
        </form>
      `,
      onMount() {
        document.getElementById('ps-cancel-btn').addEventListener('click', ui.closeModal);
        document.getElementById('ps-config-form').addEventListener('submit', (e) => {
          e.preventDefault();
          api.ai.setConfig({
            baseUrl: document.getElementById('ps-base-url').value,
            useMockAi: document.getElementById('ps-use-mock').checked,
            token: document.getElementById('ps-token').value,
          });
          ui.closeModal();
          ui.showToast(
            cfg.USE_MOCK_AI ? 'PingSpace AI set to Mock Mode.' : `PingSpace AI connected to ${cfg.PINGSPACE_BASE_URL}.`,
            'success'
          );
          initStudyRoom();
        });
      },
    });
  }

  function activeConversation() {
    return conversations.find((c) => c._id === activeConversationId) || null;
  }

  function renderWorkspace() {
    const conv = activeConversation();
    const user = (window.EDUFORGE_MOCK_STORE && window.EDUFORGE_MOCK_STORE.data.user) || { fullName: 'You' };

    const historyHtml = conversations.length
      ? conversations
          .map(
            (c) => `
          <button type="button" class="ai-history-item ${c._id === activeConversationId ? 'selected' : ''}" data-conv-id="${ui.escapeHtml(c._id)}">
            ${MSG_SVG}
            <span class="ai-history-meta">
              <b>${ui.escapeHtml(c.title || 'New chat')}</b>
              <small>${ui.escapeHtml(c.preview || 'New conversation')}</small>
            </span>
          </button>`
          )
          .join('')
      : '<p class="text-xs text-muted" style="padding:0.75rem;">Your AI conversations will appear here.</p>';

    const subjectOpts = subjects
      .map(
        (s) =>
          `<option value="${ui.escapeHtml(s.id)}" ${selectedSubjectId === s.id ? 'selected' : ''}>${ui.escapeHtml(s.code)} — ${ui.escapeHtml(s.name)}</option>`
      )
      .join('');

    let chatBodyHtml = '';
    if (loadingMessages) {
      chatBodyHtml = `
        <div class="ai-message-scroll">
          ${ui.renderSkeletonList(3)}
        </div>
      `;
    } else if (!messages.length && !sending) {
      chatBodyHtml = `
        <div class="ai-welcome">
          <div class="ai-welcome-icon">${SPARKLE_SVG}</div>
          <h2>${ui.escapeHtml(conv ? conv.title : 'What can I help with?')}</h2>
          <p class="text-sm text-muted">Powered by <strong>PingSpace AI</strong> inside EduForge. Ask a question, summarize study notes, or generate revision prompts.</p>
          <div class="ai-suggestions">
            ${SUGGESTIONS.map(
              (s) => `<button type="button" class="ai-suggestion-btn" data-prompt="${ui.escapeHtml(s)}">${ui.escapeHtml(s)}</button>`
            ).join('')}
          </div>
        </div>
      `;
    } else {
      chatBodyHtml = `
        <div class="ai-message-scroll" id="ai-message-scroll" aria-live="polite">
          ${messages
            .map(
              (m) => `
            <article class="ai-message-row ${m.role === 'user' ? 'user' : 'assistant'}">
              <div class="ai-message-avatar">${m.role === 'assistant' ? SPARKLE_SVG : ui.escapeHtml((user.initials || 'ST').slice(0, 2))}</div>
              <div class="ai-message-body">
                <strong>${m.role === 'assistant' ? 'PingSpace AI' : ui.escapeHtml(user.fullName || 'You')}</strong>
                <p>${ui.escapeHtml(m.content)}</p>
              </div>
            </article>`
            )
            .join('')}
          ${
            sending
              ? `
            <article class="ai-message-row assistant" role="status" aria-label="PingSpace AI is thinking">
              <div class="ai-message-avatar">${SPARKLE_SVG}</div>
              <div class="ai-message-body">
                <strong>PingSpace AI</strong>
                <div class="ai-thinking"><i></i><i></i><i></i></div>
              </div>
            </article>`
              : ''
          }
        </div>
      `;
    }

    root.innerHTML = `
      <div class="ai-workspace ${showMobileHistory ? 'show-history' : ''}" id="ai-chatbot-mount">
        <aside class="ai-history-panel" aria-label="AI conversations">
          <div class="ai-history-header">
            <span class="ai-history-heading">AI CHATS</span>
            <button type="button" id="ai-sidebar-new-btn" class="btn btn-secondary btn-sm">+ New</button>
          </div>
          <div class="ai-history-list">${historyHtml}</div>
        </aside>

        <section class="ai-chat-panel">
          <header class="ai-chat-topbar">
            <div class="ai-brand-chip">
              <button type="button" id="ai-mobile-back-btn" class="btn btn-secondary btn-sm ai-mobile-back" aria-label="Show AI chat history">Chats</button>
              <span class="ai-sparkle-icon">${SPARKLE_SVG}</span>
              <div>
                <div style="font-weight:700;font-size:0.95rem;">PingSpace AI</div>
                <div class="text-xs text-muted">${cfg.USE_MOCK_AI ? 'Mock Study Assistant' : `Live: ${cfg.PINGSPACE_BASE_URL}`}</div>
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <label class="sr-only" for="ai-subject-context">Subject context</label>
              <select id="ai-subject-context" class="demo-state-select" title="Attach EduForge subject context">
                <option value="">All Subjects Context</option>
                ${subjectOpts}
              </select>
              <button type="button" id="ai-config-btn" class="btn btn-secondary btn-sm">PingSpace API</button>
              <button type="button" id="ai-new-chat-btn" class="btn btn-primary btn-sm" ${sending ? 'disabled' : ''}>+ New chat</button>
            </div>
          </header>

          ${chatError ? `<div class="alert-banner error" style="margin:0.85rem 1.25rem 0;" role="alert"><span>${ui.escapeHtml(chatError)}</span><button type="button" id="ai-dismiss-err" class="btn btn-ghost btn-sm">Dismiss</button></div>` : ''}

          ${chatBodyHtml}

          <div class="ai-input-area">
            <form class="ai-composer" id="ai-composer-form">
              <textarea
                id="ai-prompt-input"
                aria-label="Message PingSpace AI"
                placeholder="Message PingSpace AI... (Enter to send, Shift+Enter for new line)"
                maxlength="4000"
                rows="1"
                ${sending ? 'disabled' : ''}
              >${ui.escapeHtml(composerDraft)}</textarea>
              <div class="ai-composer-footer">
                <span>PingSpace AI integrated • ${selectedSubjectId ? 'Subject context attached' : 'General study mode'}</span>
                <div class="flex items-center gap-2">
                  <small id="ai-char-count">${composerDraft.length}/4000</small>
                  <button type="submit" id="ai-send-btn" class="ai-send-btn" aria-label="Send message" ${sending || !composerDraft.trim() ? 'disabled' : ''}>
                    ${SEND_SVG}
                  </button>
                </div>
              </div>
            </form>
            <small class="ai-disclaimer">PingSpace AI can make mistakes. Verify important formulas and assignment details.</small>
          </div>
        </section>
      </div>
    `;

    bindEvents();
    const scrollEl = document.getElementById('ai-message-scroll');
    if (scrollEl) scrollEl.scrollTop = scrollEl.scrollHeight;
  }

  async function selectConversation(id) {
    activeConversationId = id;
    showMobileHistory = false;
    chatError = '';
    loadingMessages = true;
    renderWorkspace();
    try {
      const res = await api.ai.getMessages(id);
      messages = res.messages || [];
    } catch (err) {
      chatError = err.message || 'Could not load this conversation.';
      messages = [];
    } finally {
      loadingMessages = false;
      renderWorkspace();
    }
  }

  async function startNewConversation() {
    chatError = '';
    try {
      const res = await api.ai.createConversation();
      const created = res.conversation;
      conversations = [created, ...conversations.filter((c) => c._id !== created._id)];
      activeConversationId = created._id;
      messages = [];
      showMobileHistory = false;
      renderWorkspace();
      return created;
    } catch (err) {
      chatError = err.message || 'Could not create a new AI conversation.';
      renderWorkspace();
      return null;
    }
  }

  async function sendMessage(overrideText) {
    const prompt = (typeof overrideText === 'string' ? overrideText : composerDraft).trim();
    if (!prompt || sending) return;

    const tempId = `pending_${Date.now()}`;
    const optimistic = { _id: tempId, role: 'user', content: prompt, createdAt: new Date().toISOString() };
    messages = [...messages, optimistic];
    composerDraft = '';
    chatError = '';
    sending = true;
    renderWorkspace();

    try {
      let targetId = activeConversationId;
      if (!targetId) {
        const created = await api.ai.createConversation();
        conversations = [created.conversation, ...conversations];
        targetId = created.conversation._id;
        activeConversationId = targetId;
      }

      const res = await api.ai.sendMessage(targetId, prompt, { subjectId: selectedSubjectId || null });
      messages = [...messages.filter((m) => m._id !== tempId), res.userMessage, res.assistantMessage];
      conversations = [res.conversation, ...conversations.filter((c) => c._id !== res.conversation._id)];
    } catch (err) {
      messages = messages.filter((m) => m._id !== tempId);
      composerDraft = prompt;
      chatError = err.message || 'PingSpace AI could not respond. Please try again.';
      ui.showToast(chatError, 'error');
    } finally {
      sending = false;
      renderWorkspace();
    }
  }

  function bindEvents() {
    root.querySelectorAll('.ai-history-item').forEach((btn) => {
      btn.addEventListener('click', () => selectConversation(btn.getAttribute('data-conv-id')));
    });

    root.querySelectorAll('.ai-suggestion-btn').forEach((btn) => {
      btn.addEventListener('click', () => sendMessage(btn.getAttribute('data-prompt')));
    });

    const newBtn1 = document.getElementById('ai-sidebar-new-btn');
    const newBtn2 = document.getElementById('ai-new-chat-btn');
    if (newBtn1) newBtn1.addEventListener('click', startNewConversation);
    if (newBtn2) newBtn2.addEventListener('click', startNewConversation);

    const mobileBack = document.getElementById('ai-mobile-back-btn');
    if (mobileBack) {
      mobileBack.addEventListener('click', () => {
        showMobileHistory = !showMobileHistory;
        renderWorkspace();
      });
    }

    const configBtn = document.getElementById('ai-config-btn');
    if (configBtn) configBtn.addEventListener('click', openPingSpaceConfigModal);

    const subjSelect = document.getElementById('ai-subject-context');
    if (subjSelect) {
      subjSelect.addEventListener('change', (e) => {
        selectedSubjectId = e.target.value;
        renderWorkspace();
      });
    }

    const dismissBtn = document.getElementById('ai-dismiss-err');
    if (dismissBtn) {
      dismissBtn.addEventListener('click', () => {
        chatError = '';
        renderWorkspace();
      });
    }

    const inputEl = document.getElementById('ai-prompt-input');
    const countEl = document.getElementById('ai-char-count');
    const sendBtn = document.getElementById('ai-send-btn');
    if (inputEl) {
      inputEl.addEventListener('input', () => {
        composerDraft = inputEl.value;
        if (countEl) countEl.textContent = `${composerDraft.length}/4000`;
        if (sendBtn) sendBtn.disabled = sending || !composerDraft.trim();
      });
      inputEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          sendMessage();
        }
      });
    }

    const form = document.getElementById('ai-composer-form');
    if (form) {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        sendMessage();
      });
    }
  }

  async function initStudyRoom() {
    root.innerHTML = ui.renderSkeletonList(3);
    chatError = '';
    try {
      const [convRes, subList] = await Promise.all([api.ai.listConversations(), api.subjects.list()]);
      conversations = convRes.conversations || [];
      subjects = subList || [];

      if (window.EDUFORGE_SESSION.demoState === 'empty') {
        activeConversationId = null;
        messages = [];
        renderWorkspace();
        return;
      }

      if (conversations.length) {
        await selectConversation(conversations[0]._id);
      } else {
        activeConversationId = null;
        messages = [];
        renderWorkspace();
      }
    } catch (err) {
      root.innerHTML = ui.renderErrorState({
        title: 'Could not load PingSpace AI Study Room',
        message: err.message,
      });
      const retry = document.getElementById('retry-fetch-btn');
      if (retry) retry.addEventListener('click', initStudyRoom);
    }
  }

  ui.renderAppShell({
    activePage: 'ai-study-room',
    title: 'AI Study Room',
    subtitle: 'PingSpace AI study assistant integrated with your EduForge courses',
    onDemoStateChange: initStudyRoom,
  });

  initStudyRoom();
})();
