(function () {
  const api = window.EduForgeApi;
  const ui = window.EduForgeUI;
  const root = document.getElementById('page-root');
  let conversations = [];
  let activeId = null;
  let currentUserId = window.EDUFORGE_SESSION?.user?.id || null;
  let channel = null;
  let searchTimer = null;
  let busy = false;

  function safe(value) { return ui.escapeHtml(value || ''); }
  function activeConversation() { return conversations.find((item) => item.id === activeId) || null; }

  function renderShell() {
    ui.renderAppShell({ activePage: 'chat', title: 'Student Chat', subtitle: 'Private conversations for your study community', actionHtml: '<span class="status-chip">Private messaging</span>' });
    root.innerHTML = `
      <section class="messaging-layout" aria-label="Student messaging">
        <aside class="messaging-sidebar" aria-label="Recent conversations">
          <div class="messaging-toolbar">
            <button class="btn btn-primary btn-sm" id="new-chat-btn" type="button">New chat</button>
            <button class="btn btn-secondary btn-sm" id="create-group-btn" type="button">Create group</button>
          </div>
          <div id="conversation-list" class="conversation-list" aria-live="polite"><div class="thread-empty">Loading conversations…</div></div>
        </aside>
        <section class="messaging-thread" aria-label="Conversation">
          <header id="thread-header" class="thread-header"><strong>Select a conversation</strong></header>
          <div id="thread-messages" class="thread-messages"><div class="thread-empty">Choose a student or create a group to start chatting.</div></div>
          <form id="message-form" class="message-form" hidden>
            <label class="sr-only" for="message-input">Message</label>
            <textarea id="message-input" class="form-control" maxlength="10000" placeholder="Write a message…" required></textarea>
            <button class="btn btn-primary" id="send-message-btn" type="submit">Send</button>
          </form>
        </section>
      </section>`;
    document.getElementById('new-chat-btn').addEventListener('click', () => openStudentSearch(false));
    document.getElementById('create-group-btn').addEventListener('click', () => openGroupModal());
    document.getElementById('message-form').addEventListener('submit', sendMessage);
    document.getElementById('conversation-list').addEventListener('click', (event) => {
      const button = event.target.closest('[data-conversation-id]');
      if (button) openConversation(button.dataset.conversationId);
    });
  }

  function renderConversations() {
    const list = document.getElementById('conversation-list');
    if (!list) return;
    if (!conversations.length) {
      list.innerHTML = '<div class="thread-empty">No conversations yet. Start a private chat or create a group.</div>';
      return;
    }
    list.innerHTML = conversations.map((conversation) => `
      <button type="button" class="conversation-item ${conversation.id === activeId ? 'active' : ''}" data-conversation-id="${safe(conversation.id)}">
        <span class="conversation-avatar" aria-hidden="true">${safe((conversation.title || 'S').slice(0, 1).toUpperCase())}</span>
        <span class="conversation-copy"><strong>${safe(conversation.title || 'Student')}</strong><small>${safe(conversation.lastMessage || (conversation.kind === 'group' ? 'Group conversation' : 'Private conversation'))}</small></span>
        ${conversation.unreadCount ? `<span class="unread-indicator" aria-label="${Number(conversation.unreadCount)} unread messages">${Number(conversation.unreadCount)}</span>` : ''}
      </button>`).join('');
  }

  async function loadConversations(refreshActive = true) {
    try {
      conversations = await api.messaging.listConversations();
      renderConversations();
      if (activeId && conversations.some((item) => item.id === activeId)) {
        if (refreshActive) await loadMessages(activeId, false);
      } else if (activeId) { activeId = null; renderActive(); }
    } catch (error) {
      const list = document.getElementById('conversation-list');
      if (list) list.innerHTML = `<div class="state-panel error" role="alert">${safe(error.message || 'Could not load conversations.')}</div>`;
    }
  }

  function renderActive() {
    const conversation = activeConversation();
    const header = document.getElementById('thread-header');
    const form = document.getElementById('message-form');
    if (!conversation) {
      header.innerHTML = '<strong>Select a conversation</strong>';
      form.hidden = true;
      return;
    }
    header.innerHTML = `<strong>${safe(conversation.title || 'Student')}</strong>${conversation.kind === 'group' && conversation.canAddMembers ? '<button class="btn btn-ghost btn-sm" id="add-group-members-btn" type="button">Add members</button>' : ''}`;
    form.hidden = false;
    document.getElementById('add-group-members-btn')?.addEventListener('click', () => openStudentSearch(true));
  }

  async function loadMessages(conversationId, markRead = true) {
    activeId = conversationId;
    renderConversations();
    renderActive();
    const target = document.getElementById('thread-messages');
    target.innerHTML = '<div class="thread-empty">Loading messages…</div>';
    try {
      const messages = await api.messaging.listMessages(conversationId);
      target.innerHTML = messages.length ? messages.map((message) => `
        <article class="message-bubble ${currentUserId && message.userId === currentUserId ? 'mine' : ''}">
          <span class="message-meta">${safe(message.senderName)} · ${safe(new Date(message.createdAt).toLocaleString())}</span>${safe(message.content)}
        </article>`).join('') : '<div class="thread-empty">No messages yet. Say hello to begin.</div>';
      target.scrollTop = target.scrollHeight;
      if (markRead) {
        await api.messaging.markRead(conversationId);
        const conversation = activeConversation();
        if (conversation) conversation.unreadCount = 0;
        renderConversations();
      }
    } catch (error) {
      target.innerHTML = `<div class="state-panel error" role="alert">${safe(error.message || 'Could not load messages.')}</div>`;
    }
  }

  async function openConversation(id) { await loadMessages(id); }

  async function sendMessage(event) {
    event.preventDefault();
    const input = document.getElementById('message-input');
    const button = document.getElementById('send-message-btn');
    const content = input.value.trim();
    if (!activeId || !content || busy) return;
    busy = true; button.disabled = true;
    try {
      await api.messaging.sendMessage(activeId, content);
      input.value = '';
      await loadMessages(activeId);
      await loadConversations(false);
    } catch (error) { ui.showToast(error.message || 'Message could not be sent.', 'error'); }
    finally { busy = false; button.disabled = false; }
  }

  function openStudentSearch(addToGroup) {
    ui.openModal({
      title: addToGroup ? 'Add group members' : 'Start a private chat',
      bodyHtml: `<label class="form-label" for="student-search-input">Search registered students</label><input id="student-search-input" class="form-control" type="search" minlength="2" placeholder="Enter at least 2 characters" autocomplete="off"><div id="student-search-results" class="chat-search-results mt-2" aria-live="polite"></div>`,
      onMount(overlay) {
        const input = overlay.querySelector('#student-search-input');
        const results = overlay.querySelector('#student-search-results');
        input.addEventListener('input', () => {
          clearTimeout(searchTimer);
          const query = input.value.trim();
          if (query.length < 2) { results.innerHTML = ''; return; }
          searchTimer = setTimeout(async () => {
            results.textContent = 'Searching…';
            try {
              const students = await api.messaging.searchStudents(query);
              results.innerHTML = students.length ? students.map((student) => `
                <div class="chat-search-result"><span>${safe(student.displayName)}</span><button type="button" class="btn btn-secondary btn-sm" data-student-id="${safe(student.id)}">${addToGroup ? 'Add' : 'Chat'}</button></div>`).join('') : '<p class="text-sm text-muted">No students found.</p>';
            } catch (error) { results.innerHTML = `<p role="alert">${safe(error.message || 'Search failed.')}</p>`; }
          }, 250);
        });
        results.addEventListener('click', async (event) => {
          const button = event.target.closest('[data-student-id]');
          if (!button || button.disabled) return;
          button.disabled = true;
          try {
            const studentId = button.dataset.studentId;
            if (addToGroup) await api.messaging.addGroupMembers(activeId, [studentId]);
            else activeId = await api.messaging.createDirect(studentId);
            ui.closeModal();
            await loadConversations(false);
            if (activeId) await loadMessages(activeId);
            ui.showToast(addToGroup ? 'Student added to group.' : 'Private conversation ready.', 'success');
          } catch (error) { button.disabled = false; ui.showToast(error.message || 'Action failed.', 'error'); }
        });
      },
    });
  }

  function openGroupModal() {
    ui.openModal({
      title: 'Create a group',
      bodyHtml: `<form id="create-group-form"><div class="form-group"><label class="form-label" for="group-name-input">Group name</label><input id="group-name-input" class="form-control" maxlength="120" required></div><div class="form-group"><label class="form-label" for="group-member-search">Add students (optional)</label><input id="group-member-search" class="form-control" type="search" placeholder="Search by name"><div id="group-member-results" class="chat-search-results mt-2"></div><div id="selected-group-members" class="text-sm text-muted mt-2"></div></div><button class="btn btn-primary" id="save-group-btn" type="submit">Create group</button></form>`,
      onMount(overlay) {
        const selected = new Map();
        const search = overlay.querySelector('#group-member-search');
        const results = overlay.querySelector('#group-member-results');
        const selectedView = overlay.querySelector('#selected-group-members');
        search.addEventListener('input', () => {
          clearTimeout(searchTimer);
          const query = search.value.trim();
          if (query.length < 2) { results.innerHTML = ''; return; }
          searchTimer = setTimeout(async () => {
            try {
              const students = await api.messaging.searchStudents(query);
              results.innerHTML = students.map((student) => `<button type="button" class="chat-search-result" data-member-id="${safe(student.id)}" data-member-name="${safe(student.displayName)}">${safe(student.displayName)} · Add</button>`).join('') || '<p class="text-sm text-muted">No students found.</p>';
            } catch (error) { results.innerHTML = `<p role="alert">${safe(error.message || 'Search failed.')}</p>`; }
          }, 250);
        });
        results.addEventListener('click', (event) => {
          const button = event.target.closest('[data-member-id]');
          if (!button) return;
          selected.set(button.dataset.memberId, button.dataset.memberName);
          selectedView.textContent = `Selected: ${[...selected.values()].join(', ')}`;
        });
        overlay.querySelector('#create-group-form').addEventListener('submit', async (event) => {
          event.preventDefault();
          const button = overlay.querySelector('#save-group-btn');
          if (button.disabled) return;
          button.disabled = true;
          try {
            activeId = await api.messaging.createGroup(overlay.querySelector('#group-name-input').value, [...selected.keys()]);
            ui.closeModal();
            await loadConversations(false);
            await loadMessages(activeId);
          } catch (error) { button.disabled = false; ui.showToast(error.message || 'Group could not be created.', 'error'); }
        });
      },
    });
  }

  async function start() {
    renderShell();
    try {
      await window.EduForgeAuth?.ready?.();
      currentUserId = window.EDUFORGE_SESSION?.user?.id || null;
      await loadConversations();
      const client = window.EduForgeAuth?.client;
      if (client && !window.EDUFORGE_CONFIG.USE_MOCK) {
        channel = client.channel('eduforge-messages')
          .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, async (payload) => {
            const message = payload.new;
            if (!activeId || message.conversation_id === activeId) await loadConversations(false);
            if (activeId && message.conversation_id === activeId) await loadMessages(activeId);
          }).subscribe();
        window.addEventListener('beforeunload', () => { if (channel) client.removeChannel(channel); }, { once: true });
      }
    } catch (error) { ui.showToast(error.message || 'Chat could not be initialized.', 'error'); }
  }
  start();
})();
