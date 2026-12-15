(() => {
  'use strict';

  const cfg = window.TFC_CONFIG || {};
  const $ = selector => document.querySelector(selector);
  const applicationId = () => $('#dTitle')?.dataset.applicationId || '';

  function jsonp(action,payload={}) {
    return window.TFC_STAGE_API(action,payload);
  }

  async function sendClientMessage() {
    const button = $('#saveNotify');
    const textarea = $('#messageBody');
    const status = $('#messageSendMsg');
    const messageBody = String(textarea?.value || '').trim();
    const messageId = textarea?.dataset.messageId ||
      (crypto.randomUUID ? crypto.randomUUID() : 'MSG-' + Date.now() + '-' + Math.random().toString(36).slice(2));
    if (textarea) textarea.dataset.messageId = messageId;

    const update = {
      applicationId: applicationId(),
      message: messageBody,
      messageId,
      adminToken: String(sessionStorage.getItem('tfc-admin-stage-token') || '').trim()
    };

    if (!update.applicationId) {
      if (status) {
        status.className = 'notice error';
        status.textContent = 'Open a client file before sending a message.';
      }
      return;
    }

    if (!messageBody) {
      if (status) {
        status.className = 'notice error';
        status.textContent = 'Write a message to the client first.';
      }
      textarea?.focus();
      return;
    }

    if (button) {
      button.disabled = true;
      button.textContent = 'Sending…';
    }
    if (status) {
      status.className = 'notice';
      status.textContent = 'Sending message…';
    }

    try {
      let result = await jsonp('adminChatSend', update);

      // Compatibility with the currently deployed backend until the updated
      // Apps Script version containing adminChatSend is redeployed.
      if (!result?.ok && /unknown action/i.test(String(result?.error || ''))) {
        result = await jsonp('adminUpdate', {
          applicationId:update.applicationId,
          messageBody,
          messageId,
          notifyClient:'true',
          adminToken:update.adminToken
        });
      }

      if (!result?.ok) throw new Error(result?.error || 'The message could not be sent.');

      if (update.adminToken === String(sessionStorage.getItem('tfc-admin-stage-token') || '').trim()) {
        document.dispatchEvent(new Event('tfc:admin-message-saved'));
      }
      if (applicationId() !== update.applicationId) return;
      const notification = result.notification || {};
      if (textarea && textarea.value.trim() === messageBody) {
        textarea.value = '';
      }
      if (textarea?.dataset.messageId === messageId) {
        delete textarea.dataset.messageId;
      }

      if (status) {
        if (notification.sent) {
          status.className = 'notice success';
          status.textContent = 'Message saved to the client portal. Email accepted for delivery.';
        } else {
          status.className = 'notice error';
          status.textContent = 'Message saved to the client portal, but the email could not be sent' +
            (notification.error ? ': ' + notification.error : '.');
        }
      }

    } catch (error) {
      if (status && applicationId() === update.applicationId) {
        status.className = 'notice error';
        status.textContent = error.message || 'The message could not be sent.';
      }
    } finally {
      if (button) {
        button.disabled = false;
        button.textContent = 'Send Message to Client';
      }
    }
  }

  const notifyButton = $('#saveNotify');
  if (notifyButton) notifyButton.onclick = sendClientMessage;
  $('#messageBody')?.addEventListener('input', event => {
    delete event.target.dataset.messageId;
  });
  const messageTextarea = $('#messageBody');
  if (messageTextarea) messageTextarea.addEventListener('input',() => {
    delete messageTextarea.dataset.messageId;
  });
})();

(() => {
  'use strict';

  const cfg = window.TFC_CONFIG || {};
  const REFRESH_MS = 25000;
  let currentApplicationId = '';
  let refreshTimer = null;
  let requestRunning = false;
  let refreshPending = false;

  const $ = selector => document.querySelector(selector);

  function ensureUi() {
    if ($('#docActivityCard')) return;

    const style = document.createElement('style');
    style.id = 'docActivityStyles';
    style.textContent = `
      .doc-activity-card{margin-top:16px}
      .doc-activity-head{display:flex;align-items:center;justify-content:space-between;gap:14px;margin-bottom:14px}
      .doc-activity-head h3{margin:0}
      .doc-activity-refresh{border:1px solid var(--line,rgba(23,19,15,.13));background:#fbf7f0;border-radius:999px;padding:8px 12px;text-transform:uppercase;letter-spacing:.08em;font-size:9px;cursor:pointer;white-space:nowrap}
      .doc-activity-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
      .doc-segment{min-height:88px;border:1px solid rgba(23,19,15,.12);background:#fbf7f0;border-radius:10px;padding:13px 14px;transition:.2s ease;display:flex;flex-direction:column;justify-content:space-between}
      .doc-segment span{font-size:9px;letter-spacing:.08em;text-transform:uppercase;color:#786f65;line-height:1.35}
      .doc-segment strong{font-family:'Cormorant Garamond',serif;font-size:25px;font-weight:400;line-height:1}
      .doc-segment small{font-size:9px;color:#8a8177}
      .doc-segment.received{background:#edf6f0;border-color:rgba(47,133,90,.36);box-shadow:inset 0 0 0 1px rgba(47,133,90,.06)}
      .doc-segment.received span,.doc-segment.received strong,.doc-segment.received small{color:#2f855a}
      .doc-activity-sync{margin-top:9px;font-size:10px;color:#786f65}
      @media(max-width:760px){.doc-activity-grid{grid-template-columns:1fr 1fr}.doc-activity-head{align-items:flex-start}}
    `;
    document.head.appendChild(style);

    const summary = $('.summary-grid');
    if (!summary) return;

    const card = document.createElement('section');
    card.id = 'docActivityCard';
    card.className = 'section card doc-activity-card';
    card.innerHTML = `
      <div class="doc-activity-head">
        <div><div class="eyebrow">Secure Client Storage</div><h3>Document Activity</h3></div>
        <button class="doc-activity-refresh" id="docActivityRefresh">Refresh Documents</button>
      </div>
      <div class="doc-activity-grid">
        <div class="doc-segment" id="docSegBank"><span>Bank Statements</span><strong id="docCountBank">0</strong><small id="docStateBank">Waiting</small></div>
        <div class="doc-segment" id="docSegId"><span>Identification</span><strong id="docCountId">0</strong><small id="docStateId">Waiting</small></div>
        <div class="doc-segment" id="docSegFinancial"><span>Financial Statements</span><strong id="docCountFinancial">0</strong><small id="docStateFinancial">Waiting</small></div>
        <div class="doc-segment" id="docSegOther"><span>Other Documents</span><strong id="docCountOther">0</strong><small id="docStateOther">Waiting</small></div>
      </div>
      <div class="doc-activity-sync" id="docActivitySync">Open a client file to view documents.</div>
    `;
    summary.insertAdjacentElement('afterend', card);
    $('#docActivityRefresh').onclick = () => refreshDocuments(true);
  }

  function jsonp(action,payload={}) {
    return window.TFC_STAGE_API(action,payload);
  }

  function bucketDocuments(docs = []) {
    return docs.reduce((counts, doc) => {
      const type = String(doc?.type || doc?.category || '').trim().toLowerCase();
      if (type === 'statement' || type === 'bank statements') counts.bank += 1;
      else if (type === 'identification') counts.id += 1;
      else if (type === 'financial' || type === 'financial statements') counts.financial += 1;
      else counts.other += 1;
      return counts;
    }, { bank: 0, id: 0, financial: 0, other: 0 });
  }

  function setSegment(key, count) {
    const map = {
      bank: ['#docSegBank', '#docCountBank', '#docStateBank'],
      id: ['#docSegId', '#docCountId', '#docStateId'],
      financial: ['#docSegFinancial', '#docCountFinancial', '#docStateFinancial'],
      other: ['#docSegOther', '#docCountOther', '#docStateOther']
    };
    const [segmentSelector, countSelector, stateSelector] = map[key];
    const segment = $(segmentSelector);
    if (!segment) return;
    segment.classList.toggle('received', count > 0);
    $(countSelector).textContent = String(count);
    $(stateSelector).textContent = count > 0 ? 'Received' : 'Waiting';
  }

  function renderDocuments(docs = []) {
    const counts = bucketDocuments(docs);
    Object.entries(counts).forEach(([key, count]) => setSegment(key, count));
    const total = docs.length;
    const sync = $('#docActivitySync');
    if (sync) sync.textContent = `${total} document${total === 1 ? '' : 's'} in secure storage · checked ${new Date().toLocaleTimeString('en-CA', { hour:'numeric', minute:'2-digit' })}`;
  }

  async function refreshDocuments(showFeedback = false) {
    ensureUi();
    if (!currentApplicationId || !$('#drawer')?.classList.contains('show')) return;

    if (requestRunning) {
      refreshPending = true;
      return;
    }

    const requestApplicationId = currentApplicationId;
    requestRunning = true;
    const button = $('#docActivityRefresh');

    if (button) {
      button.disabled = true;
      button.textContent = 'Checking…';
    }
    if (showFeedback && $('#docActivitySync')) $('#docActivitySync').textContent = 'Checking the client’s secure document folders…';

    try {
      const result = await jsonp('getDocuments', {
        applicationId:requestApplicationId,
        adminToken:String(sessionStorage.getItem('tfc-admin-stage-token') || '').trim()
      });
      if (!result?.ok) throw new Error(result?.error || 'Client documents could not be loaded.');
      if (currentApplicationId !== requestApplicationId) return;
      renderDocuments(result.data || []);
    } catch (error) {
      if (currentApplicationId === requestApplicationId && $('#docActivitySync')) {
        $('#docActivitySync').textContent = error.message || 'Document refresh could not be completed.';
      }
    } finally {
      requestRunning = false;
      if (button) {
        button.disabled = false;
        button.textContent = 'Refresh Documents';
      }
      if (refreshPending) {
        refreshPending = false;
        setTimeout(() => refreshDocuments(false),0);
      }
    }
  }

  function selectApplication(id) {
    const clean = String(id || '').trim();
    if (!/^TFC-/i.test(clean)) return;
    const changed = clean !== currentApplicationId;
    currentApplicationId = clean;
    ensureUi();
    if (changed) {
      ['bank','id','financial','other'].forEach(key => setSegment(key, 0));
      if ($('#docActivitySync')) $('#docActivitySync').textContent = 'Checking the client’s secure document folders…';
    }
    setTimeout(() => refreshDocuments(false), 250);
    if (refreshTimer) clearInterval(refreshTimer);
    refreshTimer = setInterval(() => {
      const drawer = $('#drawer');
      if (drawer?.classList.contains('show') && !document.hidden) refreshDocuments(false);
    }, REFRESH_MS);
  }

  document.addEventListener('click', event => {
    if (event.target.closest?.('#close') || event.target.closest?.('#backdrop')) {
      if (refreshTimer) clearInterval(refreshTimer);
      refreshTimer = null;
    }
  }, true);

  const titleObserver = new MutationObserver(() => {
    const match = String($('#dTitle')?.textContent || '').match(/TFC-[A-Z0-9-]+/i);
    if (match) selectApplication(match[0]);
  });

  function install() {
    ensureUi();
    if(!$('#lenderSend'))console.error('Lender submission controls failed to mount.');
    const title = $('#dTitle');
    if (title) titleObserver.observe(title, { childList:true, subtree:true, characterData:true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install, { once:true });
  else install();
})();

(() => {
  'use strict';

  if (window.__TFC_AUDIT_TRAIL__) return;
  window.__TFC_AUDIT_TRAIL__ = true;

  const cfg = window.TFC_CONFIG || {};
  const $ = selector => document.querySelector(selector);
  let currentApplicationId = '';
  let events = [];
  let loading = false;
  let auditPending = false;

  function jsonp(action,payload={}) {
    return window.TFC_STAGE_API(action,payload);
  }

  function formatDate(value) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleString('en-CA', {
      month:'short',
      day:'numeric',
      year:'numeric',
      hour:'numeric',
      minute:'2-digit'
    });
  }

  function short(value, limit = 150) {
    const text = String(value ?? '').trim();
    return text.length > limit ? text.slice(0, limit - 1) + '…' : text;
  }

  function matchesFilter(event, filter) {
    if (!filter || filter === 'all') return true;
    const actor = String(event.actorType || '').toLowerCase();
    const action = String(event.action || '').toUpperCase();

    if (['admin','client','agent','system'].includes(filter)) return actor === filter;
    if (filter === 'documents') return action.includes('DOCUMENT') || action.includes('DRIVE');
    if (filter === 'status') return action === 'STATUS_CHANGED';
    if (filter === 'financing') return action.includes('FINANCING') || action === 'CLIENT_DECISION';
    if (filter === 'notifications') return action.includes('NOTIFICATION');
    return true;
  }

  function detailFor(event) {
    const field = String(event.field || '');
    const hiddenFields = ['notes','messageBody'];
    if (hiddenFields.includes(field)) return '';

    const oldValue = String(event.oldValue ?? '').trim();
    const newValue = String(event.newValue ?? '').trim();

    if (event.action === 'DOCUMENT_UPLOADED' && newValue) {
      return 'File: ' + short(newValue, 180);
    }

    if (field && (oldValue || newValue)) {
      const from = oldValue || 'Not set';
      const to = newValue || 'Not set';
      return short(from, 100) + ' → ' + short(to, 100);
    }

    if (event.action === 'CLIENT_NOTIFICATION_FAILED' && event.metadata) {
      try {
        const metadata = JSON.parse(event.metadata);
        if (metadata?.error) return short(metadata.error, 180);
      } catch (_) {}
    }

    return '';
  }

  function actorLabel(event) {
    const type = String(event.actorType || 'SYSTEM').toUpperCase();
    const id = String(event.actorId || '').trim();
    if (type === 'ADMIN') return id ? 'Admin · ' + id : 'Admin';
    if (type === 'CLIENT') return id ? 'Client · ' + id : 'Client';
    if (type === 'AGENT') return id ? 'Agent · ' + id : 'Agent';
    return id ? 'System · ' + id : 'System';
  }

  function render() {
    const trail = $('#auditTrail');
    const count = $('#auditCount');
    if (!trail || !count) return;

    const filter = $('#auditFilter')?.value || 'all';
    const visible = events.filter(event => matchesFilter(event, filter));
    count.textContent = `${events.length} event${events.length === 1 ? '' : 's'}`;
    trail.replaceChildren();

    if (!visible.length) {
      const empty = document.createElement('div');
      empty.className = 'audit-empty';
      empty.textContent = events.length
        ? 'No activity matches this filter.'
        : 'No audit activity has been recorded for this application yet.';
      trail.appendChild(empty);
      return;
    }

    visible.forEach(event => {
      const item = document.createElement('div');
      const actorType = String(event.actorType || 'system').toLowerCase();
      item.className = 'audit-event ' + actorType;

      const dot = document.createElement('span');
      dot.className = 'audit-dot';

      const body = document.createElement('div');
      const line = document.createElement('div');
      line.className = 'audit-line';

      const summary = document.createElement('div');
      summary.className = 'audit-summary';
      summary.textContent = event.summary || String(event.action || 'Activity').replace(/_/g,' ');

      const time = document.createElement('time');
      time.className = 'audit-time';
      time.textContent = formatDate(event.timestamp);

      line.append(summary, time);
      body.appendChild(line);

      const detail = detailFor(event);
      if (detail) {
        const meta = document.createElement('div');
        meta.className = 'audit-meta';
        meta.textContent = detail;
        body.appendChild(meta);
      }

      const actor = document.createElement('span');
      actor.className = 'audit-actor';
      actor.textContent = actorLabel(event);
      body.appendChild(actor);

      item.append(dot, body);
      trail.appendChild(item);
    });
  }

  async function loadAudit(showLoading = true) {
    if (!currentApplicationId) return;

    if (loading) {
      auditPending = true;
      return;
    }

    const requestApplicationId = currentApplicationId;
    loading = true;

    const trail = $('#auditTrail');
    const refresh = $('#auditRefresh');
    if (showLoading && trail) {
      trail.innerHTML = '<div class="audit-empty">Loading application activity…</div>';
    }
    if (refresh) {
      refresh.disabled = true;
      refresh.textContent = 'Refreshing…';
    }

    try {
      const result = await jsonp('adminGetAudit', {
        applicationId:requestApplicationId,
        adminToken:String(sessionStorage.getItem('tfc-admin-stage-token') || '').trim()
      });
      if (!result?.ok) throw new Error(result?.error || 'Audit history could not be loaded.');
      if (currentApplicationId !== requestApplicationId) return;
      events = Array.isArray(result.data) ? result.data : [];
      render();
    } catch (error) {
      if (currentApplicationId !== requestApplicationId) return;
      events = [];
      if (trail) {
        trail.replaceChildren();
        const empty = document.createElement('div');
        empty.className = 'audit-empty';
        empty.textContent = /Unknown action/i.test(error.message || '')
          ? 'Deploy the updated Apps Script to activate the audit trail.'
          : (error.message || 'Audit history could not be loaded.');
        trail.appendChild(empty);
      }
      if ($('#auditCount')) $('#auditCount').textContent = '0 events';
    } finally {
      loading = false;
      if (refresh) {
        refresh.disabled = false;
        refresh.textContent = 'Refresh Activity';
      }
      if (auditPending) {
        auditPending = false;
        setTimeout(() => loadAudit(false),0);
      }
    }
  }

  function setAuditOpen(open) {
    const card = $('#auditCard');
    const body = $('#auditBody');
    const toggle = $('#auditToggle');
    if (!card || !body || !toggle) return;

    card.classList.toggle('open',open);
    body.classList.toggle('hidden',!open);
    toggle.setAttribute('aria-expanded',String(open));

    if (open && currentApplicationId && !events.length && !loading) {
      loadAudit(true);
    }
  }

  function selectApplication(id) {
    const clean = String(id || '').trim();
    if (!/^TFC-/i.test(clean)) return;
    const changed = clean !== currentApplicationId;
    currentApplicationId = clean;
    if (changed) {
      events = [];
      render();
      setAuditOpen(false);
    }
    setTimeout(() => loadAudit(false), 180);
  }

  const auditToggle = $('#auditToggle');
  if (auditToggle) {
    auditToggle.onclick = () => {
      const isOpen = $('#auditToggle')?.getAttribute('aria-expanded') === 'true';
      setAuditOpen(!isOpen);
    };
  }

  const auditRefresh = $('#auditRefresh');
  if (auditRefresh) auditRefresh.onclick = () => loadAudit(true);

  const auditFilter = $('#auditFilter');
  if (auditFilter) auditFilter.onchange = render;

  const title = $('#dTitle');
  if (title) {
    const titleObserver = new MutationObserver(() => {
      const match = String(title.textContent || '').match(/TFC-[A-Z0-9-]+/i);
      if (match) selectApplication(match[0]);
    });
    titleObserver.observe(title, { childList:true, subtree:true, characterData:true });
  }

  setAuditOpen(false);

  const saveMessage = $('#saveMsg');
  if (saveMessage) {
    const saveObserver = new MutationObserver(() => {
      if (/Saved successfully/i.test(String(saveMessage.textContent || ''))) {
        setTimeout(() => loadAudit(false), 500);
      }
    });
    saveObserver.observe(saveMessage, { childList:true, subtree:true, characterData:true, attributes:true, attributeFilter:['class'] });
  }
})();


(() => {
  'use strict';

  if (window.__TFC_LENDER_SUBMISSIONS__) return;
  window.__TFC_LENDER_SUBMISSIONS__ = true;

  const cfg = window.TFC_CONFIG || {};
  const $ = selector => document.querySelector(selector);
  const MAX_PACKAGE_BYTES = 15 * 1000 * 1000;
  let currentApplicationId = '';
  let lenders = [];
  let documents = [];
  let editingLenderId = '';
  let documentLoadSequence = 0;
  let lendersLoadedAt = 0;
  let lendersLoadInFlight = null;
  let submissionHistory = [];
  let historyRequestSequence = 0;
  let documentSelectionInitialized = false;
  let selectedDocumentIds = new Set();

  function adminToken() {
    return String(sessionStorage.getItem('tfc-admin-stage-token') || '').trim();
  }

  function jsonp(action,payload={}) {
    return window.TFC_STAGE_API(action,payload);
  }

  let lenderUiWired=false;
  function ensureUi() {
    if (lenderUiWired) return;

    const style = document.createElement('style');
    style.id = 'lenderSubmissionStyles';
    style.textContent = `
      .lender-submit-card{margin-top:16px}
      .lender-submit-head{display:flex;align-items:flex-start;justify-content:space-between;gap:14px}
      .lender-submit-head h3{margin:2px 0 0}
      .lender-manage{margin-top:14px;padding:14px;border:1px solid rgba(23,19,15,.12);border-radius:10px;background:#fbf7f0}
      .lender-manage.hidden{display:none}
      .lender-manage-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}
      .lender-manage-grid .full{grid-column:1/-1}
      .lender-manage-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}
      .lender-block{margin-top:16px}
      .lender-block-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px}
      .lender-block-head strong{font-size:10px;letter-spacing:.09em;text-transform:uppercase}
      .lender-checklist,.lender-docs{display:grid;gap:7px}
      .lender-picker,.document-picker{position:relative}
      .lender-picker-toggle,.document-picker-toggle{width:100%;min-height:42px;display:flex;align-items:center;justify-content:space-between;gap:12px;border:1px solid #d9cdbf;border-radius:9px;background:#fff;padding:10px 12px;color:var(--ink);font-size:11px;text-align:left;cursor:pointer;transition:border-color .18s ease,box-shadow .18s ease}
      .lender-picker-toggle:hover,.lender-picker.open .lender-picker-toggle,.document-picker-toggle:hover,.document-picker.open .document-picker-toggle{border-color:rgba(198,150,78,.58);box-shadow:0 0 0 3px rgba(198,150,78,.07)}
      .lender-picker-chevron,.document-picker-chevron{font-size:13px;color:#786f65;transition:transform .18s ease}
      .lender-picker.open .lender-picker-chevron,.document-picker.open .document-picker-chevron{transform:rotate(180deg)}
      .lender-picker-panel,.document-picker-panel{position:relative;margin-top:6px;max-height:320px;overflow:auto;border:1px solid #ded4c8;border-radius:10px;background:#fff;padding:7px;box-shadow:0 10px 24px rgba(35,29,23,.09)}
      .lender-picker-panel.hidden,.document-picker-panel.hidden{display:none}
      /* Multi-lender selection stays open until Done is chosen. */
      .lender-picker-panel .lender-multi-footer{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 4px 2px;position:sticky;bottom:0;background:#fff;border-top:1px solid #efe8dd}
      .lender-multi-footer small{font-size:10px;color:#786f65}
      .lender-multi-done{padding:8px 16px;border-radius:999px;background:#b8893f;color:#1e1710;border:0;font-size:10px;font-weight:700;cursor:pointer}
      .lender-option:has(input:checked),.lender-doc-row:has(input:checked){border-color:rgba(184,137,63,.58);background:#fcf5e9}
      .lender-option input,.lender-doc-row input{accent-color:#b8893f;flex-shrink:0}
      .lender-folder-heading{display:flex;align-items:center;justify-content:space-between;padding:9px 7px 5px;color:#87683e;background:#fff;font-size:9px;letter-spacing:.09em;text-transform:uppercase;font-weight:700}
      .lender-folder-heading span{color:#877c70;letter-spacing:0;font-size:10px}
      .lender-doc-row{cursor:pointer}
      .document-picker-toolbar{display:flex;justify-content:space-between;align-items:center;gap:8px;position:sticky;top:0;z-index:2;background:#fff;border-bottom:1px solid #eee4d6;padding:8px 7px}
      .document-picker-panel{max-height:min(365px,50dvh);overflow-y:auto;overscroll-behavior:contain}
      .lender-document-helper{font-size:10px;color:#786f65;line-height:1.5;margin-top:6px}
      .lender-selected-summary{font-weight:600;color:#876036}
      @media(max-width:760px){.document-picker-panel{max-height:min(320px,45dvh)}}

      /* The lender choices float above the page rather than pushing the send form down. */
      .lender-picker{z-index:2}
      .lender-picker.open{z-index:30}
      .lender-picker-panel{position:absolute;left:0;right:0;top:100%;max-height:min(280px,44vh);overflow-y:auto;overscroll-behavior:contain;z-index:31;box-shadow:0 14px 32px rgba(35,29,23,.18)}
      .lender-picker .lender-option{grid-template-columns:auto minmax(0,1fr);padding:9px 11px}
      .lender-picker .lender-row-actions{display:none}
      .lender-picker .lender-option-main small{font-size:9px}
      .lender-selected-list{display:flex;flex-wrap:wrap;gap:6px;margin-top:9px}
      .lender-selected-chip{display:inline-flex;gap:7px;align-items:center;border:1px solid #d8cbb7;background:#faf5eb;padding:6px 9px;border-radius:999px;font-size:10px;color:#463a2e}
      .lender-selected-chip button{border:0;background:transparent;color:#7d6550;font-size:15px;line-height:1;cursor:pointer;padding:0 2px}
      .lender-submission-history{margin-top:17px;border-top:1px solid rgba(23,19,15,.12);padding-top:14px}
      .lender-history-heading{display:flex;align-items:center;justify-content:space-between;gap:9px;margin-bottom:9px}
      .lender-history-heading strong{font-size:10px;text-transform:uppercase;letter-spacing:.09em}
      .lender-history-list{display:grid;gap:8px}
      .lender-history-row{display:flex;align-items:center;justify-content:space-between;gap:9px;border:1px solid #e4dacf;border-radius:10px;padding:11px;background:#fff}
      .lender-history-row strong{display:block;font-size:11px}
      .lender-history-row small{display:block;color:#786f65;font-size:9px;margin-top:3px}
      .lender-history-state{border-radius:999px;padding:6px 9px;font-size:9px;white-space:nowrap;background:#f7efe5;color:#6e533a}
      .lender-history-state.sent{background:#e8f5ed;color:#28684c}
      .lender-history-state.failed{background:#fff1ec;color:#ad4535}
      @media(max-width:760px){.lender-picker-panel{max-height:min(265px,42vh)}}
      .document-picker-toolbar{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:4px 4px 9px;border-bottom:1px solid #eee;margin-bottom:7px}
      .document-picker-toolbar span{font-size:9px;color:#786f65}
      .lender-option,.lender-doc-row{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:10px;align-items:center;border:1px solid rgba(23,19,15,.11);border-radius:9px;padding:10px 11px;background:#fff}
      .lender-option input,.lender-doc-row input{width:16px;height:16px}
      .lender-option-main,.lender-doc-main{min-width:0}
      .lender-option-main strong,.lender-doc-main strong{display:block;font-size:11px;line-height:1.35}
      .lender-option-main small,.lender-doc-main small{display:block;color:#786f65;font-size:9px;line-height:1.45;margin-top:2px;overflow-wrap:anywhere}
      .lender-row-actions{display:flex;gap:5px}
      .lender-mini{border:1px solid #d9cdbf;background:#fbf7f0;border-radius:999px;padding:6px 9px;font-size:8px;text-transform:uppercase;letter-spacing:.06em;cursor:pointer}
      .lender-empty{padding:12px 0;color:#786f65;font-size:11px;line-height:1.5}
      .lender-compose{margin-top:16px;display:grid;gap:10px}
      .lender-compose label{display:block;font-size:9px;letter-spacing:.09em;text-transform:uppercase;margin-bottom:6px}
      .lender-compose input,.lender-compose textarea,.lender-manage input,.lender-manage textarea{width:100%;border:1px solid #d9cdbf;border-radius:8px;background:#fff;padding:11px;font-size:12px}
      .lender-compose textarea{min-height:150px;resize:vertical}
      .lender-package-meta{font-size:10px;color:#786f65}
      .lender-send-actions{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:12px}
      .lender-send-actions .btn{margin:0}
      .lender-status{font-size:11px;line-height:1.55;margin-top:10px;color:#786f65}
      .lender-status.success{color:#2f855a}
      .lender-status.error{color:#a13f33}
      @media(max-width:760px){.lender-manage-grid{grid-template-columns:1fr}.lender-manage-grid .full{grid-column:auto}.lender-option,.lender-doc-row{grid-template-columns:auto minmax(0,1fr)}.lender-row-actions{grid-column:2}}
    `;
    document.head.appendChild(style);

    // Dedicated mount is always present in admin.html. Folder documents now live
    // in a dialog and must never control whether the lender panel is rendered.
    const mount=$('#lenderSubmissionMount');
    const documentsSection=$('#adminDocumentFoldersCard');
    if (!mount && !documentsSection) {
      console.error('Lender submission workspace not found in admin layout.');
      return;
    }

    const card = $('#lenderSubmissionCard') || document.createElement('section');
    card.id = 'lenderSubmissionCard';
    card.className = 'section card lender-submit-card';
    card.innerHTML = `
      <div class="lender-submit-head">
        <div><div class="eyebrow">Lender Submission</div><h3>Send Client Package</h3></div>
        <button class="quick" id="lenderManageToggle" type="button">Manage Lenders</button>
      </div>

      <div class="lender-manage hidden" id="lenderManagePanel">
        <div class="lender-manage-grid">
          <div class="field"><label>Lender Name</label><input id="lenderName" maxlength="120" placeholder="Lender name"></div>
          <div class="field"><label>Submission Email</label><input id="lenderEmail" type="email" maxlength="180" placeholder="submissions@lender.com"></div>
          <div class="field"><label>Contact Name</label><input id="lenderContact" maxlength="120" placeholder="Optional"></div>
          <div class="field"><label>Notes</label><input id="lenderNotes" maxlength="240" placeholder="Optional internal note"></div>
        </div>
        <div class="lender-manage-actions">
          <button class="quick" id="lenderSave" type="button">Save Lender</button>
          <button class="quick hidden" id="lenderCancelEdit" type="button">Cancel Edit</button>
        </div>
        <div class="lender-status" id="lenderManageStatus"></div>
      </div>

      <div class="lender-block">
        <div class="lender-block-head"><strong>Select Lender(s)</strong><span class="subtle" id="lenderCount">0 saved</span></div>
        <div class="lender-picker" id="lenderPicker">
          <button class="lender-picker-toggle" id="lenderPickerToggle" type="button" aria-expanded="false">
            <span id="lenderPickerLabel">Select lender(s)</span>
            <span class="lender-picker-chevron">⌄</span>
          </button>
          <div class="lender-picker-panel hidden" id="lenderPickerPanel">
            <div class="lender-checklist" id="lenderList"><div class="lender-empty">Loading lenders…</div></div>
          </div>
        </div>
        <div class="lender-selected-list" id="lenderSelectedList" aria-live="polite"></div>
      </div>

      <div class="lender-block">
        <div class="lender-block-head">
          <strong>Select Documents</strong>
          <span class="subtle" id="lenderDocumentCount">0 available</span>
        </div>
        <div class="document-picker" id="documentPicker">
          <button class="document-picker-toggle" id="documentPickerToggle" type="button" aria-expanded="false">
            <span id="documentPickerLabel">Select documents</span>
            <span class="document-picker-chevron">⌄</span>
          </button>
          <div class="document-picker-panel hidden" id="documentPickerPanel">
            <div class="document-picker-toolbar">
              <span>Client Documents</span>
              <button class="lender-mini" id="lenderSelectAll" type="button">Select All</button>
            </div>
            <div class="lender-docs" id="lenderDocs"><div class="lender-empty">Open a client file to load secure documents.</div></div>
          </div>
        </div>
        <div class="lender-package-meta" id="lenderPackageMeta">0 documents selected</div>
      </div>

      <div class="lender-compose">
        <div><label>Email Subject</label><input id="lenderSubject" maxlength="180"></div>
        <div><label>Email Message</label><textarea id="lenderBody" maxlength="2000"></textarea></div>
        <div class="lender-package-meta">Use {Lender Name} and {Company Name}; they are personalized automatically for each lender.</div>
      </div>

      <div class="lender-send-actions">
        <button class="btn gold" id="lenderSend" type="button">Send Package</button>
        <span class="subtle">Each lender receives a separate email.</span>
      </div>
      <div class="lender-status" id="lenderSendStatus"></div>
      <div class="lender-submission-history" id="lenderSubmissionHistory">
        <div class="lender-history-heading">
          <strong>Previously Submitted Lenders</strong>
          <button class="lender-mini" id="lenderHistoryRefresh" type="button">Refresh History</button>
        </div>
        <div class="lender-history-list" id="lenderHistoryList">
          <div class="lender-empty">Open a client file to view lender submissions.</div>
        </div>
      </div>
    `;
    // Mount the real lender workspace independently of folder DOM or popup.
    if(mount){
      mount.replaceChildren(card);
    }else{
      const activitySection=$('#auditCard');
      if(activitySection?.parentElement===documentsSection.parentElement)
        activitySection.insertAdjacentElement('beforebegin',card);
      else documentsSection.insertAdjacentElement('afterend',card);
    }
    $('#lenderLoadingCard')?.remove();

    $('#lenderManageToggle').onclick = () => {
      $('#lenderManagePanel').classList.toggle('hidden');
    };
    $('#lenderPickerToggle').onclick = event => {
      event.stopPropagation();
      const picker = $('#lenderPicker');
      const panel = $('#lenderPickerPanel');
      const open = panel.classList.contains('hidden');
      if (open) closeDocumentPicker();
      panel.classList.toggle('hidden',!open);
      picker.classList.toggle('open',open);
      $('#lenderPickerToggle').setAttribute('aria-expanded',String(open));
    };
    $('#lenderPickerPanel').onclick = event => event.stopPropagation();
    $('#documentPickerToggle').onclick = event => {
      event.stopPropagation();
      const picker = $('#documentPicker');
      const panel = $('#documentPickerPanel');
      const open = panel.classList.contains('hidden');
      if (open) closeLenderPicker();
      panel.classList.toggle('hidden',!open);
      picker.classList.toggle('open',open);
      $('#documentPickerToggle').setAttribute('aria-expanded',String(open));
    };
    $('#documentPickerPanel').onclick = event => event.stopPropagation();
    $('#lenderSave').onclick = saveLender;
    $('#lenderCancelEdit').onclick = resetLenderForm;
    $('#lenderSelectAll').onclick = toggleAllDocuments;
    $('#lenderSend').onclick = sendPackage;
    $('#lenderHistoryRefresh').onclick = () => loadSubmissionHistory();
    // Explicit Done action makes selecting multiple lenders natural on mobile.
    const lenderPanel=$('#lenderPickerPanel');
    if(lenderPanel&&!lenderPanel.querySelector('.lender-multi-footer')){
      const footer=document.createElement('div');
      footer.className='lender-multi-footer';
      const hint=document.createElement('small');hint.id='lenderMultiCount';hint.textContent='Choose up to 4 lenders';
      const done=document.createElement('button');done.type='button';done.className='lender-multi-done';
      done.textContent='Done';done.onclick=closeLenderPicker;
      footer.append(hint,done);lenderPanel.appendChild(footer);
    }
    const docPicker=$('#documentPicker');
    if(docPicker&&!docPicker.querySelector('.lender-document-helper')){
      const helper=document.createElement('p');helper.className='lender-document-helper';
      helper.textContent='Only checked documents are included. Each lender receives its own separate email and attachments.';
      docPicker.insertAdjacentElement('afterend',helper);
    }
    lenderUiWired=true;
  }

  function formatBytes(bytes) {
    const n = Number(bytes || 0);
    if (!Number.isFinite(n) || n <= 0) return '0 KB';
    if (n < 1024 * 1024) return Math.max(1,Math.round(n / 1024)) + ' KB';
    return (n / (1024 * 1024)).toFixed(1) + ' MB';
  }

  function typeLabel(type) {
    const value = String(type || 'document').trim().toLowerCase();
    if (value === 'statement' || value === 'bank statements') return 'Bank Statement';
    if (value === 'identification') return 'Identification';
    if (value === 'financial' || value === 'financial statements') return 'Financial Statement';
    return 'Other Document';
  }

  function setStatus(selector,message,type='') {
    const el = $(selector);
    if (!el) return;
    el.className = 'lender-status' + (type ? ' ' + type : '');
    el.textContent = message || '';
  }

  function resetLenderForm() {
    editingLenderId = '';
    ['#lenderName','#lenderEmail','#lenderContact','#lenderNotes'].forEach(selector => {
      if ($(selector)) $(selector).value = '';
    });
    $('#lenderSave').textContent = 'Save Lender';
    $('#lenderCancelEdit').classList.add('hidden');
    setStatus('#lenderManageStatus','');
  }

  function editLender(id) {
    const lender = lenders.find(item => String(item.lenderId) === String(id));
    if (!lender) return;
    editingLenderId = lender.lenderId;
    $('#lenderName').value = lender.name || '';
    $('#lenderEmail').value = lender.email || '';
    $('#lenderContact').value = lender.contactName || '';
    $('#lenderNotes').value = lender.notes || '';
    $('#lenderSave').textContent = 'Update Lender';
    $('#lenderCancelEdit').classList.remove('hidden');
    $('#lenderManagePanel').classList.remove('hidden');
    $('#lenderName').focus();
  }

  function updateLenderPickerLabel() {
    const selectedIds=[...document.querySelectorAll('[data-lender-choice]:checked')].map(input=>input.value);
    const names=selectedIds.map(id=>lenders.find(item=>String(item.lenderId)===String(id))?.name).filter(Boolean);
    const label=$('#lenderPickerLabel');
    if(label)label.textContent=names.length===0?'Select lender(s)':
      names.length===1?names[0]:names.length+' lenders selected';
    const multiCount=$('#lenderMultiCount');
    if(multiCount)multiCount.textContent=names.length+' of 4 selected · individual emails';
    const chips=$('#lenderSelectedList');
    if(!chips)return;
    chips.replaceChildren();
    for(const id of selectedIds){
      const lender=lenders.find(item=>String(item.lenderId)===String(id));
      if(!lender)continue;
      const chip=document.createElement('span');
      chip.className='lender-selected-chip';
      const name=document.createElement('span');name.textContent=lender.name;
      const remove=document.createElement('button');
      remove.type='button';remove.textContent='×';
      remove.setAttribute('aria-label','Deselect '+lender.name);
      remove.onclick=()=>{
        const input=[...document.querySelectorAll('[data-lender-choice]')].find(item=>item.value===id);
        if(input)input.checked=false;
        updateLenderPickerLabel();
      };
      chip.append(name,remove);chips.appendChild(chip);
    }
  }
  function renderSubmissionHistory(){
    const host=$('#lenderHistoryList');
    if(!host)return;
    host.replaceChildren();
    if(!submissionHistory.length){
      const empty=document.createElement('div');
      empty.className='lender-empty';
      empty.textContent='No lender submissions recorded for this application.';
      host.appendChild(empty);return;
    }
    for(const item of submissionHistory){
      const row=document.createElement('div');row.className='lender-history-row';
      const info=document.createElement('div');
      const title=document.createElement('strong');title.textContent=item.lenderName||'Lender';
      const meta=document.createElement('small');
      const time=item.createdAt?new Date(item.createdAt):null;
      const date=time&&!Number.isNaN(time.getTime())?
        time.toLocaleString('en-CA',{dateStyle:'medium',timeStyle:'short'}):'Date unavailable';
      meta.textContent=date+' · '+Number(item.documentCount||0)+' document(s)';
      info.append(title,meta);
      const status=String(item.status||'unknown').toLowerCase();
      const pill=document.createElement('span');
      pill.className='lender-history-state '+(status==='sent'?'sent':status==='failed'?'failed':'');
      pill.textContent=status==='sent'?'Sent ✓':status==='failed'?'Failed':
        status==='pending'||status==='queued'?'Pending':status==='sending'?'Sending':status.replace(/_/g,' ');
      row.append(info,pill);host.appendChild(row);
    }
  }
  async function loadSubmissionHistory(){
    if(!currentApplicationId||!adminToken())return;
    const ref=currentApplicationId,sequence=++historyRequestSequence;
    const host=$('#lenderHistoryList');
    if(host)host.textContent='Loading submission history…';
    try{
      const result=await jsonp('adminLenderSubmissionHistory',{adminToken:adminToken(),applicationId:ref});
      if(sequence!==historyRequestSequence||ref!==currentApplicationId)return;
      if(!result?.ok)throw Error(result?.error||'Could not load submission history.');
      submissionHistory=Array.isArray(result.data)?result.data:[];
      renderSubmissionHistory();
      renderLenders();
    }catch(error){
      if(sequence!==historyRequestSequence||ref!==currentApplicationId)return;
      if(host)host.textContent=error.message||'Could not load submission history.';
    }
  }

  function closeLenderPicker() {
    const picker = $('#lenderPicker');
    const panel = $('#lenderPickerPanel');
    const toggle = $('#lenderPickerToggle');
    if (!picker || !panel || !toggle) return;
    panel.classList.add('hidden');
    picker.classList.remove('open');
    toggle.setAttribute('aria-expanded','false');
  }

  function closeDocumentPicker() {
    const picker = $('#documentPicker');
    const panel = $('#documentPickerPanel');
    const toggle = $('#documentPickerToggle');
    if (!picker || !panel || !toggle) return;
    panel.classList.add('hidden');
    picker.classList.remove('open');
    toggle.setAttribute('aria-expanded','false');
  }

  function renderLenders() {
    const list = $('#lenderList');
    const chosen=new Set([...document.querySelectorAll('[data-lender-choice]:checked')].map(input=>input.value));
    if (!list) return;
    list.replaceChildren();
    $('#lenderCount').textContent = lenders.length + ' saved';

    if (!lenders.length) {
      const empty = document.createElement('div');
      empty.className = 'lender-empty';
      empty.textContent = 'No lenders saved yet. Use Manage Lenders to add your first lender.';
      list.appendChild(empty);
      return;
    }

    lenders.forEach(lender => {
      const row = document.createElement('label');
      row.className = 'lender-option';

      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.value = lender.lenderId;
      checkbox.checked=chosen.has(String(lender.lenderId));
      checkbox.dataset.lenderChoice = 'true';
      checkbox.onchange = () => {
        const selected=[...document.querySelectorAll('[data-lender-choice]:checked')];
        if(selected.length>4){
          checkbox.checked=false;
          setStatus('#lenderSendStatus','Choose up to four lenders in one send. Each will receive its own package.','error');
        }else{
          setStatus('#lenderSendStatus','');
        }
        updateLenderPickerLabel();
      };

      const main = document.createElement('span');
      main.className = 'lender-option-main';
      const name = document.createElement('strong');
      name.textContent = lender.name || 'Lender';
      const detail = document.createElement('small');
      detail.textContent = [lender.contactName,lender.email].filter(Boolean).join(' · ');
      main.append(name,detail);
      if(submissionHistory.some(entry=>
        String(entry.lenderId)===String(lender.lenderId) &&
        String(entry.status).toLowerCase()==='sent')){
        const sent=document.createElement('small');
        sent.className='lender-previously-sent';
        sent.textContent='✓ Previously submitted for this application';
        main.appendChild(sent);
      }

      const actions = document.createElement('span');
      actions.className = 'lender-row-actions';

      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'lender-mini';
      edit.textContent = 'Edit';
      edit.onclick = event => {
        event.preventDefault();
        event.stopPropagation();
        editLender(lender.lenderId);
      };

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'lender-mini';
      remove.textContent = 'Remove';
      remove.onclick = event => {
        event.preventDefault();
        event.stopPropagation();
        deleteLender(lender.lenderId,lender.name);
      };

      actions.append(edit,remove);
      row.append(checkbox,main,actions);
      list.appendChild(row);
    });

    updateLenderPickerLabel();
  }

  function renderDocuments() {
    const list=$('#lenderDocs');
    if(!list)return;
    list.replaceChildren();
    const count=$('#lenderDocumentCount');
    if(count)count.textContent=documents.length+' available';
    if(!documents.length){
      const empty=document.createElement('div');empty.className='lender-empty';
      empty.textContent='No client documents are available in secure storage.';
      list.appendChild(empty);
      updatePackageMeta();return;
    }
    if(!documentSelectionInitialized){
      selectedDocumentIds=new Set(documents.map(doc=>String(doc.id)));
      documentSelectionInitialized=true;
    }else{
      const valid=new Set(documents.map(doc=>String(doc.id)));
      selectedDocumentIds=new Set([...selectedDocumentIds].filter(id=>valid.has(id)));
    }
    const order=['Bank Statements','Identification','Signed Applications','Financial Statements',
      'Business Registration','Tax Documents','Property Documents','Applications','Other Documents'];
    const groups=new Map();
    for(const doc of documents){
      const group=String(doc.category||doc.type||'Other Documents').trim()||'Other Documents';
      if(!groups.has(group))groups.set(group,[]);
      groups.get(group).push(doc);
    }
    const groupNames=[...groups.keys()].sort((a,b)=>{
      const ia=order.findIndex(v=>v.toLowerCase()===a.toLowerCase());
      const ib=order.findIndex(v=>v.toLowerCase()===b.toLowerCase());
      return (ia<0?99:ia)-(ib<0?99:ib)||a.localeCompare(b);
    });
    for(const group of groupNames){
      const docs=groups.get(group);
      const heading=document.createElement('div');heading.className='lender-folder-heading';
      const title=document.createElement('strong');title.textContent=group;
      const quantity=document.createElement('span');quantity.textContent=docs.length+' file'+(docs.length===1?'':'s');
      heading.append(title,quantity);list.appendChild(heading);
      for(const doc of docs){
        const row=document.createElement('label');row.className='lender-doc-row';
        const checkbox=document.createElement('input');checkbox.type='checkbox';
        checkbox.value=String(doc.id);checkbox.dataset.lenderDocument='true';
        checkbox.checked=selectedDocumentIds.has(String(doc.id));
        checkbox.onchange=()=>{
          if(checkbox.checked)selectedDocumentIds.add(checkbox.value);
          else selectedDocumentIds.delete(checkbox.value);
          updatePackageMeta();
        };
        const main=document.createElement('span');main.className='lender-doc-main';
        const name=document.createElement('strong');name.textContent=doc.name||doc.fileName||'Document';
        const detail=document.createElement('small');detail.textContent=typeLabel(doc.type)+' · '+formatBytes(doc.size);
        main.append(name,detail);
        const badge=document.createElement('small');badge.textContent=checkbox.checked?'Selected':'Choose';
        checkbox.addEventListener('change',()=>{badge.textContent=checkbox.checked?'Selected':'Choose';});
        row.append(checkbox,main,badge);list.appendChild(row);
      }
    }
    updatePackageMeta();
  }

  function updatePackageMeta() {
    const selected = [...document.querySelectorAll('[data-lender-document]:checked')];
    const selectedIds = new Set(selected.map(input => input.value));
    const chosenDocs = documents.filter(doc => selectedIds.has(String(doc.id)));
    const bytes = chosenDocs.reduce((sum,doc) => sum + Number(doc.size || 0),0);
    const tooLarge = bytes > MAX_PACKAGE_BYTES;

    const summary =
      chosenDocs.length + ' document' + (chosenDocs.length === 1 ? '' : 's') +
      ' selected · ' + formatBytes(bytes);

    $('#lenderPackageMeta').textContent =
      summary + (tooLarge ? ' · package too large for email' : '');
    $('#lenderPackageMeta').classList.toggle('lender-selected-summary',chosenDocs.length>0&&!tooLarge);

    $('#lenderPackageMeta').style.color = tooLarge ? '#a13f33' : '';
    if ($('#documentPickerLabel')) {
      $('#documentPickerLabel').textContent = chosenDocs.length ? summary : 'Select documents';
    }
    $('#lenderSelectAll').textContent =
      documents.length && chosenDocs.length === documents.length ? 'Clear All' : 'Select All';
  }

  function toggleAllDocuments() {
    const inputs = [...document.querySelectorAll('[data-lender-document]')];
    if (!inputs.length) return;
    const allSelected = inputs.every(input => input.checked);
    inputs.forEach(input => {
      input.checked=!allSelected;
      const badge=input.closest('.lender-doc-row')?.querySelector('small:last-child');
      if(badge)badge.textContent=input.checked?'Selected':'Choose';
    });
    selectedDocumentIds=new Set(inputs.filter(input=>input.checked).map(input=>input.value));
    documentSelectionInitialized=true;
    updatePackageMeta();
  }

  function defaultCompose() {
    $('#lenderSubject').value = '{Lender Name} LOC_{Company Name}';
    $('#lenderBody').value = [
      'Hi {Lender Name} Team',
      '',
      'Hope you are well.',
      '',
      'The client, {Company Name}, would like to apply for Small Business Financing.',
      '',
      'Please see the attached:',
      '1. Client Information',
      '2. Bank Statements',
      '',
      'Warm Regards,',
      'Toronto Finance Company',
      'info@torontofinancecompany.com'
    ].join('\n');
  }

  async function loadLenders(force = false) {
    ensureUi();
    const token = adminToken();
    if (!token) {
      lenders = [];
      renderLenders();
      setStatus('#lenderSendStatus','Log out and log back in once to activate lender submissions.','error');
      return;
    }

    if (!force && lenders.length && Date.now() - lendersLoadedAt < 30000) {
      renderLenders();
      return;
    }

    if (lendersLoadInFlight) return lendersLoadInFlight;

    lendersLoadInFlight = (async () => {
      try {
        const result = await jsonp('adminListLenders',{ adminToken:token },30000);
        if (!result?.ok) throw new Error(result?.error || 'Lenders could not be loaded.');
        lenders = Array.isArray(result.data) ? result.data : [];
        lendersLoadedAt = Date.now();
        renderLenders();
        setStatus('#lenderSendStatus','');
      } catch (error) {
        if (!lenders.length) renderLenders();
        const message = /Unknown action/i.test(error.message || '')
          ? 'Deploy the updated Code_SIMPLE.gs Apps Script version to activate lender submissions.'
          : (error.message || 'Lenders could not be loaded.');
        setStatus('#lenderSendStatus',message,'error');
      } finally {
        lendersLoadInFlight = null;
      }
    })();

    return lendersLoadInFlight;
  }

  async function loadDocuments() {
    ensureUi();
    if (!currentApplicationId) return;
    const token = adminToken();
    if (!token) return;

    const requestApplicationId = currentApplicationId;
    const requestSequence = ++documentLoadSequence;
    $('#lenderDocs').innerHTML = '<div class="lender-empty">Loading documents from secure Supabase Storage…</div>';

    try {
      const result = await jsonp('adminGetSubmissionDocuments',{
        adminToken:token,
        applicationId:requestApplicationId
      },30000);
      if (!result?.ok) throw new Error(result?.error || 'Client documents could not be loaded.');
      if (requestSequence !== documentLoadSequence || currentApplicationId !== requestApplicationId) return;
      documents = Array.isArray(result.data) ? result.data : [];
      renderDocuments();
    } catch (error) {
      if (requestSequence !== documentLoadSequence || currentApplicationId !== requestApplicationId) return;
      documents = [];
      renderDocuments();
      setStatus('#lenderSendStatus',error.message || 'Client documents could not be loaded.','error');
    }
  }

  async function saveLender() {
    const token = adminToken();
    if (!token) return setStatus('#lenderManageStatus','Please log out and log back in first.','error');

    const name = $('#lenderName').value.trim();
    const email = $('#lenderEmail').value.trim();
    const contactName = $('#lenderContact').value.trim();
    const notes = $('#lenderNotes').value.trim();

    if (!name) return setStatus('#lenderManageStatus','Enter the lender name.','error');
    if (!/^\S+@\S+\.\S+$/.test(email)) return setStatus('#lenderManageStatus','Enter a valid submission email.','error');

    const button = $('#lenderSave');
    button.disabled = true;
    setStatus('#lenderManageStatus',editingLenderId ? 'Updating lender…' : 'Saving lender…');

    try {
      const result = await jsonp('adminSaveLender',{
        adminToken:token,
        lenderId:editingLenderId,
        name,
        email,
        contactName,
        notes
      },30000);
      if (!result?.ok) throw new Error(result?.error || 'Lender could not be saved.');
      resetLenderForm();
      await loadLenders(true);
      $('#lenderManagePanel').classList.remove('hidden');
      setStatus('#lenderManageStatus','Lender saved.','success');
    } catch (error) {
      setStatus('#lenderManageStatus',error.message || 'Lender could not be saved.','error');
    } finally {
      button.disabled = false;
    }
  }

  async function deleteLender(id,name) {
    if (!confirm(`Remove ${name || 'this lender'} from the saved lender list?`)) return;
    const token = adminToken();
    if (!token) return setStatus('#lenderManageStatus','Please log out and log back in first.','error');

    try {
      const result = await jsonp('adminDeleteLender',{
        adminToken:token,
        lenderId:id
      },30000);
      if (!result?.ok) throw new Error(result?.error || 'Lender could not be removed.');
      if (editingLenderId === id) resetLenderForm();
      await loadLenders(true);
      setStatus('#lenderManageStatus','Lender removed.','success');
    } catch (error) {
      setStatus('#lenderManageStatus',error.message || 'Lender could not be removed.','error');
    }
  }

  async function sendPackage() {
    const token = adminToken();
    if (!token) return setStatus('#lenderSendStatus','Please log out and log back in first.','error');
    if (!currentApplicationId) return setStatus('#lenderSendStatus','Open a client file first.','error');

    const lenderIds = [...document.querySelectorAll('[data-lender-choice]:checked')].map(input => input.value);
    const fileIds = [...document.querySelectorAll('[data-lender-document]:checked')].map(input => input.value);
    const businessName = String($('#business')?.value || '').trim();
    const subjectTemplate = $('#lenderSubject').value.trim();
    const bodyTemplate = $('#lenderBody').value.trim();

    if (!businessName) return setStatus('#lenderSendStatus','Enter and save the Business name in Client & Application before sending to a lender.','error');
    if (!lenderIds.length) return setStatus('#lenderSendStatus','Select at least one lender.','error');
    if (lenderIds.length>4) return setStatus('#lenderSendStatus','Choose no more than four lenders per send.','error');
    if (fileIds.length>12) return setStatus('#lenderSendStatus','Choose up to twelve documents for the package.','error');
    if (!fileIds.length) return setStatus('#lenderSendStatus','Select at least one document.','error');
    if (!subjectTemplate) return setStatus('#lenderSendStatus','Enter an email subject.','error');
    if (!bodyTemplate) return setStatus('#lenderSendStatus','Enter an email message.','error');

    const subject = subjectTemplate.replace(/\{Company Name\}/gi,businessName);
    const body = bodyTemplate.replace(/\{Company Name\}/gi,businessName);

    const selectedIds = new Set(fileIds);
    const totalBytes = documents.filter(doc => selectedIds.has(String(doc.id)))
      .reduce((sum,doc) => sum + Number(doc.size || 0),0);
    if (totalBytes > MAX_PACKAGE_BYTES) {
      return setStatus('#lenderSendStatus','Package is too large to email safely. Keep the selected documents under 15 MB and try again.','error');
    }

    const button = $('#lenderSend');
    button.disabled = true;
    button.textContent = 'Sending…';
    setStatus('#lenderSendStatus',`Sending ${fileIds.length} document(s) to ${lenderIds.length} lender(s)…`);

    try {
      const result = await jsonp('adminSendLenderPackage',{
        adminToken:token,
        applicationId:currentApplicationId,
        companyName:businessName,
        lenderIds:JSON.stringify(lenderIds),
        fileIds:JSON.stringify(fileIds),
        subject,
        body
      },60000);

      if (!result?.ok) throw new Error(result?.error || 'The lender package could not be sent.');

      const sent = Array.isArray(result.sent) ? result.sent : [];
      const failed = Array.isArray(result.failed) ? result.failed : [];

      if (sent.length) {
        const names = sent.map(item => item.name || item.email).join(', ');
        const failureNote = failed.length ? ` ${failed.length} send(s) failed.` : '';
        const attachmentNames = Array.isArray(result.attachments)
          ? result.attachments.map(item => item.outgoingName || item.originalName).filter(Boolean)
          : [];
        const attachmentNote = attachmentNames.length
          ? ' Files: ' + attachmentNames.join(', ')
          : '';
        setStatus(
          '#lenderSendStatus',
          `Sent successfully to ${names} with ${Number(result.lenderDocumentCount || fileIds.length)} attachment(s).${failureNote}${attachmentNote}`,
          failed.length ? '' : 'success'
        );
        const successfulIds = new Set(sent.map(item => String(item.id || '')));
        await loadSubmissionHistory();
        document.querySelectorAll('[data-lender-choice]:checked').forEach(input => {
          if (successfulIds.has(String(input.value))) input.checked = false;
        });
        updateLenderPickerLabel();
        if (!failed.length) {
          closeLenderPicker();
          closeDocumentPicker();
        }
        const auditRefresh = $('#auditRefresh');
        if (auditRefresh && !auditRefresh.disabled) setTimeout(() => auditRefresh.click(),500);
      } else {
        const firstError = failed[0]?.error || 'No lender emails were sent.';
        setStatus('#lenderSendStatus',firstError,'error');
      }
    } catch (error) {
      setStatus('#lenderSendStatus',error.message || 'The lender package could not be sent.','error');
    } finally {
      button.disabled = false;
      button.textContent = 'Send Package';
    }
  }

  function selectApplication(id) {
    const clean = String(id || '').trim();
    if (!/^TFC-/i.test(clean)) return;
    const changed = clean !== currentApplicationId;
    currentApplicationId = clean;
    ensureUi();
    if (changed) {
      documents = [];
      selectedDocumentIds=new Set();
      documentSelectionInitialized=false;
      submissionHistory = [];
      ++historyRequestSequence;
      renderDocuments();
      renderSubmissionHistory();
      closeLenderPicker();
      closeDocumentPicker();
      defaultCompose();
    }
    loadLenders();
    loadDocuments();
    if(changed)loadSubmissionHistory();
  }

  document.addEventListener('click',event => {
    if (!event.target.closest?.('#lenderPicker')) closeLenderPicker();
    if (!event.target.closest?.('#documentPicker')) closeDocumentPicker();
  },true);

  function install() {
    ensureUi();
    const title = $('#dTitle');
    if (!title) return;
    const observer = new MutationObserver(() => {
      const match = String(title.textContent || '').match(/TFC-[A-Z0-9-]+/i);
      if (match) selectApplication(match[0]);
    });
    observer.observe(title,{ childList:true,subtree:true,characterData:true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',install,{ once:true });
  else install();
})();
