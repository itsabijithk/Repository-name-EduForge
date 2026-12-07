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

  // Shared state
  let activeMode = 'ai'; // 'ai' | 'messages'
  let subjects = [];
  let showMobileHistory = false;

  // PingSpace AI state
  let aiConversations = [];
  let activeAiId = null;
  let aiMessages = [];
  let selectedSubjectId = '';
  let loadingAiMessages = false;
  let sendingAi = false;
  let aiError = '';
  let aiDraft = '';

  // PingSpace Group & Member Messages state
  let socialConversations = [];
  let directoryUsers = [];
  let activeSocialId = null;
  let socialMessages = [];
  let socialSearch = '';
  let loadingSocialMessages = false;
  let sendingSocial = false;
  let socialError = '';
  let socialDraft = '';

  const initialsOf = (name) =>
    String(name || 'PS')
      .trim()
      .split(/\s+/)
      .map((p) => p[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();

  function openPingSpaceConfigModal() {
    ui.openModal({
      title: 'PingSpace Server Connection',
      bodyHtml: `
        <form id="ps-config-form">
          <div class="alert-banner info" style="margin-bottom:1rem;">
            <span>Connect directly to your <strong>PingSpace</strong> server (<code class="mono">/api/ai/*</code>, <code class="mono">/api/conversations</code>, <code class="mono">/api/users</code>) or use Mock Mode.</span>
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
            <span>Use PingSpace Mock Mode (in-memory demo)</span>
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
            cfg.USE_MOCK_AI ? 'PingSpace set to Mock Mode.' : `PingSpace connected to ${cfg.PINGSPACE_BASE_URL}.`,
            'success'
          );
          initStudyRoom();
        });
      },
    });
  }

  /**
   * PingSpace "New Conversation / Invite Members" Modal
   * Supports Direct Message, Group Chat (multi-member), and inviting a new member by name & email.
   */
  function openInviteOrNewChatModal(presetTab = 'group', existingGroupId = null) {
    let modalTab = existingGroupId ? 'invite' : presetTab; // 'direct' | 'group' | 'invite'
    let query = '';
    let searchResults = [...directoryUsers];
    const selectedMemberIds = new Set();
    let groupName = '';
    let modalErr = '';

    const renderModalBody = (overlay) => {
      const box = overlay.querySelector('.modal-body');
      if (!box) return;

      const resultsHtml = searchResults.length
        ? searchResults
            .map((p) => {
              const isSel = selectedMemberIds.has(p._id);
              return `
                <button type="button" class="ps-user-row ${modalTab === 'group' && isSel ? 'selected' : ''}" data-uid="${ui.escapeHtml(p._id)}">
                  <div class="flex items-center gap-2">
                    <span class="ps-avatar-badge">${ui.escapeHtml(initialsOf(p.name))}${p.online ? '<i class="ps-online-dot"></i>' : ''}</span>
                    <span>
                      <strong style="display:block;font-size:13px;">${ui.escapeHtml(p.name)}</strong>
                      <small class="text-muted" style="font-size:11px;">${ui.escapeHtml(p.email)} ${p.role ? '· ' + ui.escapeHtml(p.role) : ''}</small>
                    </span>
                  </div>
                  <span class="badge ${modalTab === 'group' && isSel ? 'badge-emerald' : 'badge-cyan'}">
                    ${modalTab === 'direct' ? 'Message' : isSel ? '✓ Selected' : '+ Add'}
                  </span>
                </button>`;
            })
            .join('')
        : '<p class="text-xs text-muted" style="padding:10px 4px;">No people found matching that search. Use "Invite by Email" below to add them!</p>';

      box.innerHTML = `
        <div class="ps-modal-tabs" style="grid-template-columns:repeat(3,1fr);">
          <button type="button" class="ps-modal-tab ${modalTab === 'direct' ? 'active' : ''}" data-tab="direct">Direct Message</button>
          <button type="button" class="ps-modal-tab ${modalTab === 'group' ? 'active' : ''}" data-tab="group">Group Chat</button>
          <button type="button" class="ps-modal-tab ${modalTab === 'invite' ? 'active' : ''}" data-tab="invite">Invite Member</button>
        </div>

        ${modalErr ? `<div class="alert-banner error" role="alert">${ui.escapeHtml(modalErr)}</div>` : ''}

        ${
          modalTab === 'invite'
            ? `
          <form id="ps-invite-member-form">
            <p class="text-xs text-muted mb-3">
              ${existingGroupId ? 'Add/invite a classmate or teammate directly into the current conversation.' : 'Add a new classmate or team member by name and email to your PingSpace directory.'}
            </p>
            <div class="form-group">
              <label class="form-label" for="inv-name">Member Full Name *</label>
              <input id="inv-name" class="form-control" placeholder="e.g. Karthik Verma" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="inv-email">Member Email *</label>
              <input id="inv-email" type="email" class="form-control" placeholder="karthik@eduforge.edu" required />
            </div>
            <div class="modal-footer">
              <button type="button" class="btn btn-ghost" id="ps-modal-cancel">Cancel</button>
              <button type="submit" class="btn btn-primary" id="ps-invite-submit">${existingGroupId ? 'Add to Conversation' : 'Invite & Open Chat'}</button>
            </div>
          </form>
        `
            : `
          ${
            modalTab === 'group'
              ? `
            <div class="form-group" style="margin-bottom:10px;">
              <label class="form-label" for="ps-group-name">Group / Study Room Name *</label>
              <input id="ps-group-name" class="form-control" placeholder="e.g. EduForge Frontend & Backend Sync" value="${ui.escapeHtml(groupName)}" />
            </div>
          `
              : ''
          }
          <div class="form-group" style="margin-bottom:6px;">
            <label class="form-label" for="ps-member-search">Find members by name or email</label>
            <input id="ps-member-search" type="search" class="form-control" placeholder="Search classmates or teammates..." value="${ui.escapeHtml(query)}" />
          </div>
          ${
            modalTab === 'group'
              ? `<div class="text-xs text-muted mb-1">${selectedMemberIds.size} member(s) selected (up to 49).</div>`
              : ''
          }
          <div class="ps-user-results">${resultsHtml}</div>
          <div class="modal-footer">
            <button type="button" class="btn btn-ghost" id="ps-modal-cancel">Cancel</button>
            ${
              modalTab === 'group'
                ? `<button type="button" class="btn btn-primary" id="ps-create-group-btn" ${!groupName.trim() || !selectedMemberIds.size ? 'disabled' : ''}>
                    Create Group (${selectedMemberIds.size})
                   </button>`
                : ''
            }
          </div>
        `
        }
      `;

      box.querySelectorAll('.ps-modal-tab').forEach((btn) => {
        btn.addEventListener('click', () => {
          modalTab = btn.getAttribute('data-tab');
          modalErr = '';
          renderModalBody(overlay);
        });
      });

      const cancelBtn = box.querySelector('#ps-modal-cancel');
      if (cancelBtn) cancelBtn.addEventListener('click', ui.closeModal);

      const searchEl = box.querySelector('#ps-member-search');
      if (searchEl) {
        searchEl.addEventListener('input', async (e) => {
          query = e.target.value;
          if (!query.trim()) {
            searchResults = [...directoryUsers];
            renderModalBody(overlay);
            return;
          }
          try {
            const res = await api.pingSpace.searchUsers(query);
            searchResults = res.users || [];
          } catch (err) {
            modalErr = err.message;
          }
          renderModalBody(overlay);
          const refocused = overlay.querySelector('#ps-member-search');
          if (refocused) {
            refocused.focus();
            refocused.setSelectionRange(query.length, query.length);
          }
        });
      }

      const groupInput = box.querySelector('#ps-group-name');
      if (groupInput) {
        groupInput.addEventListener('input', (e) => {
          groupName = e.target.value;
          const createBtn = box.querySelector('#ps-create-group-btn');
          if (createBtn) createBtn.disabled = !groupName.trim() || !selectedMemberIds.size;
        });
      }

      box.querySelectorAll('.ps-user-row').forEach((row) => {
        row.addEventListener('click', async () => {
          const uid = row.getAttribute('data-uid');
          if (modalTab === 'direct') {
            row.disabled = true;
            try {
              const res = await api.pingSpace.createConversation({ participantId: uid });
              ui.closeModal();
              activeMode = 'messages';
              socialConversations = [res.conversation, ...socialConversations.filter((c) => c._id !== res.conversation._id)];
              await selectSocialConversation(res.conversation._id);
              ui.showToast('Conversation opened!', 'success');
            } catch (err) {
              modalErr = err.message;
              renderModalBody(overlay);
            }
          } else {
            if (selectedMemberIds.has(uid)) selectedMemberIds.delete(uid);
            else selectedMemberIds.add(uid);
            renderModalBody(overlay);
          }
        });
      });

      const createGroupBtn = box.querySelector('#ps-create-group-btn');
      if (createGroupBtn) {
        createGroupBtn.addEventListener('click', async () => {
          createGroupBtn.disabled = true;
          createGroupBtn.textContent = 'Creating...';
          try {
            const res = await api.pingSpace.createConversation({
              name: groupName.trim(),
              participantIds: Array.from(selectedMemberIds),
            });
            ui.closeModal();
            activeMode = 'messages';
            socialConversations = [res.conversation, ...socialConversations];
            await selectSocialConversation(res.conversation._id);
            ui.showToast(`Group "${res.conversation.name}" created!`, 'success');
          } catch (err) {
            modalErr = err.message;
            renderModalBody(overlay);
          }
        });
      }

      const inviteForm = box.querySelector('#ps-invite-member-form');
      if (inviteForm) {
        inviteForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          const submit = box.querySelector('#ps-invite-submit');
          submit.disabled = true;
          submit.textContent = 'Inviting...';
          try {
            const name = box.querySelector('#inv-name').value;
            const email = box.querySelector('#inv-email').value;
            const res = await api.pingSpace.addMemberToDirectoryAndInvite({
              name,
              email,
              conversationId: existingGroupId,
            });
            const dirRes = await api.pingSpace.listAllDirectory();
            directoryUsers = dirRes.users || [];

            if (existingGroupId) {
              const convRes = await api.pingSpace.listConversations();
              socialConversations = convRes.conversations || [];
              ui.closeModal();
              await selectSocialConversation(existingGroupId);
              ui.showToast(`${res.user.name} added to the group!`, 'success');
            } else {
              const convRes = await api.pingSpace.createConversation({ participantId: res.user._id });
              ui.closeModal();
              activeMode = 'messages';
              socialConversations = [convRes.conversation, ...socialConversations.filter((c) => c._id !== convRes.conversation._id)];
              await selectSocialConversation(convRes.conversation._id);
              ui.showToast(`Invited ${res.user.name} and opened chat!`, 'success');
            }
          } catch (err) {
            modalErr = err.message;
            renderModalBody(overlay);
          }
        });
      }
    };

    ui.openModal({
      title: existingGroupId ? 'Add / Invite Member' : 'New Conversation & Member Invite',
      bodyHtml: '<div></div>',
      onMount: renderModalBody,
    });
  }

  function activeAiConv() {
    return aiConversations.find((c) => c._id === activeAiId) || null;
  }

  function activeSocialConv() {
    return socialConversations.find((c) => c._id === activeSocialId) || null;
  }

  function renderWorkspace() {
    const user =
      (window.EDUFORGE_SESSION && window.EDUFORGE_SESSION.user) ||
      (window.EDUFORGE_MOCK_STORE && window.EDUFORGE_MOCK_STORE.data.user) || { fullName: 'You', initials: 'ST' };

    let sidebarListHtml = '';
    if (activeMode === 'ai') {
      sidebarListHtml = aiConversations.length
        ? aiConversations
            .map(
              (c) => `
            <button type="button" class="ai-history-item ${c._id === activeAiId ? 'selected' : ''}" data-ai-id="${ui.escapeHtml(c._id)}">
              ${MSG_SVG}
              <span class="ai-history-meta">
                <b>${ui.escapeHtml(c.title || 'New chat')}</b>
                <small>${ui.escapeHtml(c.preview || 'New conversation')}</small>
              </span>
            </button>`
            )
            .join('')
        : '<p class="text-xs text-muted" style="padding:0.75rem;">Your AI conversations will appear here.</p>';
    } else {
      const q = socialSearch.trim().toLowerCase();
      const filteredSocial = socialConversations.filter((c) => {
        const title = c.isGroup ? c.name : (c.participants[0] && c.participants[0].name) || 'Conversation';
        return !q || title.toLowerCase().includes(q);
      });
      sidebarListHtml = filteredSocial.length
        ? filteredSocial
            .map((c) => {
              const title = c.isGroup ? c.name : (c.participants[0] && c.participants[0].name) || 'Member';
              const preview = (c.lastMessage && c.lastMessage.text) || 'Start a conversation';
              const badge = c.isGroup ? `${c.participants.length} members` : 'Direct';
              return `
                <button type="button" class="ai-history-item ${c._id === activeSocialId ? 'selected' : ''}" data-social-id="${ui.escapeHtml(c._id)}">
                  <span class="ps-avatar-badge">${ui.escapeHtml(initialsOf(title))}</span>
                  <span class="ai-history-meta" style="flex:1;">
                    <b>${ui.escapeHtml(title)}</b>
                    <small>${ui.escapeHtml(preview)}</small>
                    <small style="color:var(--cyan);">${ui.escapeHtml(badge)}</small>
                  </span>
                </button>`;
            })
            .join('')
        : '<p class="text-xs text-muted" style="padding:0.75rem;">No study chats found. Click "+ Invite" to add members.</p>';
    }

    let rightPanelHtml = '';
    if (activeMode === 'ai') {
      const conv = activeAiConv();
      const subjectOpts = subjects
        .map(
          (s) =>
            `<option value="${ui.escapeHtml(s.id)}" ${selectedSubjectId === s.id ? 'selected' : ''}>${ui.escapeHtml(s.code)} — ${ui.escapeHtml(s.name)}</option>`
        )
        .join('');

      let bodyHtml = '';
      if (loadingAiMessages) {
        bodyHtml = `<div class="ai-message-scroll">${ui.renderSkeletonList(3)}</div>`;
      } else if (!aiMessages.length && !sendingAi) {
        bodyHtml = `
          <div class="ai-welcome">
            <div class="ai-welcome-icon">${SPARKLE_SVG}</div>
            <h2>${ui.escapeHtml(conv ? conv.title : 'What can I help with?')}</h2>
            <p class="text-sm text-muted">Powered by <strong>PingSpace AI</strong>. Switch to <em>Study Groups</em> on the left anytime to invite members or chat with your team.</p>
            <div class="ai-suggestions">
              ${SUGGESTIONS.map(
                (s) => `<button type="button" class="ai-suggestion-btn" data-prompt="${ui.escapeHtml(s)}">${ui.escapeHtml(s)}</button>`
              ).join('')}
            </div>
          </div>`;
      } else {
        bodyHtml = `
          <div class="ai-message-scroll" id="ai-message-scroll" aria-live="polite">
            ${aiMessages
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
              sendingAi
                ? `<article class="ai-message-row assistant" role="status"><div class="ai-message-avatar">${SPARKLE_SVG}</div><div class="ai-message-body"><strong>PingSpace AI</strong><div class="ai-thinking"><i></i><i></i><i></i></div></div></article>`
                : ''
            }
          </div>`;
      }

      rightPanelHtml = `
        <header class="ai-chat-topbar">
          <div class="ai-brand-chip">
            <button type="button" id="ai-mobile-back-btn" class="btn btn-secondary btn-sm ai-mobile-back">Chats</button>
            <span class="ai-sparkle-icon">${SPARKLE_SVG}</span>
            <div>
              <div style="font-weight:700;font-size:0.95rem;">PingSpace AI</div>
              <div class="text-xs text-muted">${cfg.USE_MOCK_AI ? 'Mock Study Assistant' : `Live: ${cfg.PINGSPACE_BASE_URL}`}</div>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <select id="ai-subject-context" class="demo-state-select" title="Attach EduForge subject context">
              <option value="">All Subjects Context</option>
              ${subjectOpts}
            </select>
            <button type="button" id="ps-invite-top-btn" class="btn btn-secondary btn-sm">+ Invite Members</button>
            <button type="button" id="ai-config-btn" class="btn btn-secondary btn-sm">PingSpace API</button>
            <button type="button" id="ai-new-chat-btn" class="btn btn-primary btn-sm" ${sendingAi ? 'disabled' : ''}>+ New chat</button>
          </div>
        </header>
        ${aiError ? `<div class="alert-banner error" style="margin:0.85rem 1.25rem 0;" role="alert"><span>${ui.escapeHtml(aiError)}</span><button type="button" id="ai-dismiss-err" class="btn btn-ghost btn-sm">Dismiss</button></div>` : ''}
        ${bodyHtml}
        <div class="ai-input-area">
          <form class="ai-composer" id="ai-composer-form">
            <textarea id="ai-prompt-input" placeholder="Message PingSpace AI... (Enter to send, Shift+Enter for new line)" maxlength="4000" rows="1" ${sendingAi ? 'disabled' : ''}>${ui.escapeHtml(aiDraft)}</textarea>
            <div class="ai-composer-footer">
              <span>PingSpace AI integrated • ${selectedSubjectId ? 'Subject context attached' : 'General study mode'}</span>
              <div class="flex items-center gap-2">
                <small id="ai-char-count">${aiDraft.length}/4000</small>
                <button type="submit" id="ai-send-btn" class="ai-send-btn" aria-label="Send message" ${sendingAi || !aiDraft.trim() ? 'disabled' : ''}>${SEND_SVG}</button>
              </div>
            </div>
          </form>
        </div>`;
    } else {
      const sConv = activeSocialConv();
      const sTitle = sConv
        ? sConv.isGroup
          ? sConv.name
          : (sConv.participants[0] && sConv.participants[0].name) || 'Member'
        : 'Study Groups & Direct Chats';
      const participantsLabel = sConv
        ? sConv.participants.map((p) => p.name).join(', ')
        : 'Invite teammates or classmates to collaborate';

      let sBodyHtml = '';
      if (!sConv) {
        sBodyHtml = `
          <div class="ai-welcome">
            <div class="ai-welcome-icon">👥</div>
            <h2>Collaborate with Classmates</h2>
            <p class="text-sm text-muted">Start a direct message or create a group study chat by inviting members.</p>
            <button type="button" id="social-empty-invite-btn" class="btn btn-primary mt-3">+ New Conversation / Invite Members</button>
          </div>`;
      } else if (loadingSocialMessages) {
        sBodyHtml = `<div class="ai-message-scroll">${ui.renderSkeletonList(3)}</div>`;
      } else if (!socialMessages.length) {
        sBodyHtml = `
          <div class="ai-welcome">
            <div class="ai-welcome-icon">${ui.escapeHtml(initialsOf(sTitle))}</div>
            <h2>${ui.escapeHtml(sTitle)}</h2>
            <p class="text-sm text-muted">Members: ${ui.escapeHtml(participantsLabel)}. Send a message below to get started!</p>
          </div>`;
      } else {
        sBodyHtml = `
          <div class="ai-message-scroll" id="ai-message-scroll" aria-live="polite">
            ${socialMessages
              .map((m) => {
                const isMe = m.sender && m.sender._id === user.id;
                const senderName = (m.sender && m.sender.name) || 'Member';
                return `
                  <article class="ai-message-row ${isMe ? 'user' : 'assistant'}">
                    <div class="ai-message-avatar">${ui.escapeHtml(initialsOf(senderName))}</div>
                    <div class="ai-message-body">
                      <strong>${ui.escapeHtml(senderName)}</strong>
                      <p>${ui.escapeHtml(m.text)}</p>
                    </div>
                  </article>`;
              })
              .join('')}
          </div>`;
      }

      rightPanelHtml = `
        <header class="ai-chat-topbar">
          <div class="ai-brand-chip">
            <button type="button" id="ai-mobile-back-btn" class="btn btn-secondary btn-sm ai-mobile-back">Chats</button>
            <span class="ps-avatar-badge" style="width:36px;height:36px;">${ui.escapeHtml(initialsOf(sTitle))}</span>
            <div>
              <div style="font-weight:700;font-size:0.95rem;">${ui.escapeHtml(sTitle)}</div>
              <div class="text-xs text-muted">${ui.escapeHtml(participantsLabel)}</div>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            ${sConv ? `<button type="button" id="ps-invite-existing-btn" class="btn btn-primary btn-sm">+ Add / Invite Member</button>` : ''}
            <button type="button" id="ps-new-group-btn" class="btn btn-secondary btn-sm">New Group</button>
          </div>
        </header>
        ${socialError ? `<div class="alert-banner error" style="margin:0.85rem 1.25rem 0;" role="alert">${ui.escapeHtml(socialError)}</div>` : ''}
        ${sBodyHtml}
        ${
          sConv
            ? `
          <div class="ai-input-area">
            <form class="ai-composer" id="ps-social-form">
              <textarea id="ps-social-input" placeholder="Message ${ui.escapeHtml(sTitle)}... (Enter to send)" maxlength="4000" rows="1" ${sendingSocial ? 'disabled' : ''}>${ui.escapeHtml(socialDraft)}</textarea>
              <div class="ai-composer-footer">
                <span>PingSpace Study Group • ${sConv.participants.length} participant(s)</span>
                <button type="submit" id="ps-social-send" class="ai-send-btn" aria-label="Send message" ${sendingSocial || !socialDraft.trim() ? 'disabled' : ''}>${SEND_SVG}</button>
              </div>
            </form>
          </div>`
            : ''
        }`;
    }

    root.innerHTML = `
      <div class="ai-workspace ${showMobileHistory ? 'show-history' : ''}" id="ai-chatbot-mount">
        <aside class="ai-history-panel" aria-label="PingSpace Space Sidebar">
          <div class="ai-history-header">
            <span class="ai-history-heading">YOUR SPACE</span>
            <button type="button" id="ps-open-new-modal-btn" class="btn btn-secondary btn-sm" title="New conversation or invite members">+ Invite / Chat</button>
          </div>
          <div class="ps-mode-tabs">
            <button type="button" class="ps-mode-tab ${activeMode === 'ai' ? 'active' : ''}" data-mode="ai">✦ PingSpace AI</button>
            <button type="button" class="ps-mode-tab ${activeMode === 'messages' ? 'active' : ''}" data-mode="messages">💬 Members (${socialConversations.length})</button>
          </div>
          ${
            activeMode === 'messages'
              ? `<div class="ps-search-wrap"><input id="ps-social-search" type="search" class="form-control" style="padding:7px 10px;font-size:12px;" placeholder="Search chats..." value="${ui.escapeHtml(socialSearch)}" /></div>`
              : ''
          }
          <div class="ai-history-list">${sidebarListHtml}</div>
        </aside>

        <section class="ai-chat-panel">${rightPanelHtml}</section>
      </div>
    `;

    bindEvents();
    const scrollEl = document.getElementById('ai-message-scroll');
    if (scrollEl) scrollEl.scrollTop = scrollEl.scrollHeight;
  }

  async function selectAiConversation(id) {
    activeAiId = id;
    showMobileHistory = false;
    aiError = '';
    loadingAiMessages = true;
    renderWorkspace();
    try {
      const res = await api.ai.getMessages(id);
      aiMessages = res.messages || [];
    } catch (err) {
      aiError = err.message;
      aiMessages = [];
    } finally {
      loadingAiMessages = false;
      renderWorkspace();
    }
  }

  async function selectSocialConversation(id) {
    activeSocialId = id;
    showMobileHistory = false;
    socialError = '';
    loadingSocialMessages = true;
    renderWorkspace();
    try {
      const res = await api.pingSpace.getMessages(id);
      socialMessages = res.messages || [];
    } catch (err) {
      socialError = err.message;
      socialMessages = [];
    } finally {
      loadingSocialMessages = false;
      renderWorkspace();
    }
  }

  async function startNewAiConversation() {
    aiError = '';
    try {
      const res = await api.ai.createConversation();
      aiConversations = [res.conversation, ...aiConversations.filter((c) => c._id !== res.conversation._id)];
      activeAiId = res.conversation._id;
      aiMessages = [];
      showMobileHistory = false;
      renderWorkspace();
    } catch (err) {
      aiError = err.message;
      renderWorkspace();
    }
  }

  async function sendAiMessage(overrideText) {
    const prompt = (typeof overrideText === 'string' ? overrideText : aiDraft).trim();
    if (!prompt || sendingAi) return;
    const tempId = `pending_${Date.now()}`;
    aiMessages = [...aiMessages, { _id: tempId, role: 'user', content: prompt }];
    aiDraft = '';
    aiError = '';
    sendingAi = true;
    renderWorkspace();

    try {
      let targetId = activeAiId;
      if (!targetId) {
        const created = await api.ai.createConversation();
        aiConversations = [created.conversation, ...aiConversations];
        targetId = created.conversation._id;
        activeAiId = targetId;
      }
      const res = await api.ai.sendMessage(targetId, prompt, { subjectId: selectedSubjectId || null });
      aiMessages = [...aiMessages.filter((m) => m._id !== tempId), res.userMessage, res.assistantMessage];
      aiConversations = [res.conversation, ...aiConversations.filter((c) => c._id !== res.conversation._id)];
    } catch (err) {
      aiMessages = aiMessages.filter((m) => m._id !== tempId);
      aiDraft = prompt;
      aiError = err.message;
      ui.showToast(aiError, 'error');
    } finally {
      sendingAi = false;
      renderWorkspace();
    }
  }

  async function sendSocialMessage() {
    const text = socialDraft.trim();
    if (!text || !activeSocialId || sendingSocial) return;
    sendingSocial = true;
    socialDraft = '';
    renderWorkspace();
    try {
      const res = await api.pingSpace.sendMessage({ conversationId: activeSocialId, text });
      socialMessages = [...socialMessages, res.message];
      socialConversations = [res.conversation, ...socialConversations.filter((c) => c._id !== res.conversation._id)];
    } catch (err) {
      socialDraft = text;
      socialError = err.message;
      ui.showToast(socialError, 'error');
    } finally {
      sendingSocial = false;
      renderWorkspace();
    }
  }

  function bindEvents() {
    root.querySelectorAll('.ps-mode-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeMode = btn.getAttribute('data-mode');
        renderWorkspace();
      });
    });

    root.querySelectorAll('[data-ai-id]').forEach((btn) => {
      btn.addEventListener('click', () => selectAiConversation(btn.getAttribute('data-ai-id')));
    });

    root.querySelectorAll('[data-social-id]').forEach((btn) => {
      btn.addEventListener('click', () => selectSocialConversation(btn.getAttribute('data-social-id')));
    });

    root.querySelectorAll('.ai-suggestion-btn').forEach((btn) => {
      btn.addEventListener('click', () => sendAiMessage(btn.getAttribute('data-prompt')));
    });

    const openNewModal = document.getElementById('ps-open-new-modal-btn');
    if (openNewModal) openNewModal.addEventListener('click', () => openInviteOrNewChatModal('group'));

    const inviteTopBtn = document.getElementById('ps-invite-top-btn');
    if (inviteTopBtn) inviteTopBtn.addEventListener('click', () => openInviteOrNewChatModal('group'));

    const inviteExistingBtn = document.getElementById('ps-invite-existing-btn');
    if (inviteExistingBtn) inviteExistingBtn.addEventListener('click', () => openInviteOrNewChatModal('invite', activeSocialId));

    const newGroupBtn = document.getElementById('ps-new-group-btn');
    if (newGroupBtn) newGroupBtn.addEventListener('click', () => openInviteOrNewChatModal('group'));

    const emptyInviteBtn = document.getElementById('social-empty-invite-btn');
    if (emptyInviteBtn) emptyInviteBtn.addEventListener('click', () => openInviteOrNewChatModal('group'));

    const searchInput = document.getElementById('ps-social-search');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        socialSearch = e.target.value;
        renderWorkspace();
        const el = document.getElementById('ps-social-search');
        if (el) {
          el.focus();
          el.setSelectionRange(socialSearch.length, socialSearch.length);
        }
      });
    }

    const newAiBtn = document.getElementById('ai-new-chat-btn');
    if (newAiBtn) newAiBtn.addEventListener('click', startNewAiConversation);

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
    if (dismissBtn) dismissBtn.addEventListener('click', () => { aiError = ''; renderWorkspace(); });

    const aiInput = document.getElementById('ai-prompt-input');
    const aiCount = document.getElementById('ai-char-count');
    const aiSend = document.getElementById('ai-send-btn');
    if (aiInput) {
      aiInput.addEventListener('input', () => {
        aiDraft = aiInput.value;
        if (aiCount) aiCount.textContent = `${aiDraft.length}/4000`;
        if (aiSend) aiSend.disabled = sendingAi || !aiDraft.trim();
      });
      aiInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          sendAiMessage();
        }
      });
    }
    const aiForm = document.getElementById('ai-composer-form');
    if (aiForm) aiForm.addEventListener('submit', (e) => { e.preventDefault(); sendAiMessage(); });

    const socialInput = document.getElementById('ps-social-input');
    const socialSend = document.getElementById('ps-social-send');
    if (socialInput) {
      socialInput.addEventListener('input', () => {
        socialDraft = socialInput.value;
        if (socialSend) socialSend.disabled = sendingSocial || !socialDraft.trim();
      });
      socialInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          sendSocialMessage();
        }
      });
    }
    const socialForm = document.getElementById('ps-social-form');
    if (socialForm) socialForm.addEventListener('submit', (e) => { e.preventDefault(); sendSocialMessage(); });
  }

  async function initStudyRoom() {
    root.innerHTML = ui.renderSkeletonList(3);
    aiError = '';
    socialError = '';
    try {
      const [aiConvRes, subList, socialConvRes, dirRes] = await Promise.all([
        api.ai.listConversations(),
        api.subjects.list(),
        api.pingSpace.listConversations(),
        api.pingSpace.listAllDirectory(),
      ]);
      aiConversations = aiConvRes.conversations || [];
      subjects = subList || [];
      socialConversations = socialConvRes.conversations || [];
      directoryUsers = dirRes.users || [];

      if (window.EDUFORGE_SESSION.demoState === 'empty') {
        activeAiId = null;
        aiMessages = [];
        activeSocialId = null;
        socialMessages = [];
        renderWorkspace();
        return;
      }

      if (aiConversations.length) {
        const msgRes = await api.ai.getMessages(aiConversations[0]._id);
        activeAiId = aiConversations[0]._id;
        aiMessages = msgRes.messages || [];
      }
      if (socialConversations.length) {
        const sMsgRes = await api.pingSpace.getMessages(socialConversations[0]._id);
        activeSocialId = socialConversations[0]._id;
        socialMessages = sMsgRes.messages || [];
      }
      renderWorkspace();
    } catch (err) {
      root.innerHTML = ui.renderErrorState({
        title: 'Could not load PingSpace Study Room',
        message: err.message,
      });
      const retry = document.getElementById('retry-fetch-btn');
      if (retry) retry.addEventListener('click', initStudyRoom);
    }
  }

  ui.renderAppShell({
    activePage: 'ai-study-room',
    eyebrow: 'PINGSPACE · STUDY ROOM',
    title: 'AI Study Room & Group Chats',
    subtitle: 'PingSpace AI assistant plus direct & group chats with invited members',
    onDemoStateChange: initStudyRoom,
  });

  initStudyRoom();
})();
