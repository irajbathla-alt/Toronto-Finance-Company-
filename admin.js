(() => {
  'use strict';

  const cfg = window.TFC_CONFIG || {};
  const minimumStatements = Number(cfg.minimumStatements || 6);
  const DEFAULT_TIMEOUT = Number(cfg.requestTimeout || 30000);
  const $ = selector => document.querySelector(selector);
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const isTrue = value => value === true || ['true','1','yes'].includes(String(value || '').trim().toLowerCase());
  const adminToken = () => String(sessionStorage.getItem('tfc-admin-stage-token') || '').trim();
  let applications = [];
  let selected = null;
  let loadInFlight = null;
  let applicationRevision = 0;
  let renderedRows = '';
  let documentRequest = 0;
  const updateFields = ['business', 'status', 'advisor', 'approvedAmount', 'quote', 'term',
    'paymentFrequency', 'paymentAmount', 'numberPayments', 'totalRepayment', 'documentsRequested',
    'notes', 'additionalDocsEnabled'];
  const dirtyFields = new Set();
  const fieldValue = field => field.type === 'checkbox' ? String(field.checked) : field.value;

  // One-click administrator-only SMTP test. No borrower email is sent.
  const smtpTestButton=document.getElementById('tfcSmtpTest');
  if(smtpTestButton)smtpTestButton.addEventListener('click',async()=>{
    if(smtpTestButton.disabled)return;
    smtpTestButton.disabled=true;
    const original=smtpTestButton.textContent;
    smtpTestButton.textContent='Testing SMTP…';
    try{
      const result=await window.TFC_STAGE_API('adminSmtpTest',{adminToken:adminToken()});
      if(!result?.ok||!result.accepted)throw Error(result?.error||'Test not accepted.');
      toast('SMTP accepted test email. Check info@torontofinancecompany.com.');
      smtpTestButton.textContent='Test Accepted';
    }catch(error){
      toast(error.message||'SMTP test failed.');
      smtpTestButton.textContent='Test Failed';
    }finally{
      smtpTestButton.disabled=false;
      setTimeout(()=>{if(smtpTestButton.isConnected)smtpTestButton.textContent=original},7000);
    }
  });
  function toast(message) {
    const el = $('#toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('show');
    setTimeout(() => el.classList.remove('show'), 2400);
  }

  function jsonp(action,payload={}) {
    return window.TFC_STAGE_API(action,payload);
  }

  const RETRYABLE_READ_ACTIONS = new Set([
    'adminList',
    'getDocuments',
    'adminGetAudit',
    'adminListLenders',
    'adminGetSubmissionDocuments',
    'health'
  ]);

  async function readApi(action, payload = {}, timeout = DEFAULT_TIMEOUT) {
    const retryable = RETRYABLE_READ_ACTIONS.has(action);
    const attempts = retryable ? 2 : 1;
    let lastError;

    for (let attempt = 0; attempt < attempts; attempt++) {
      if (attempt) await sleep(900 * attempt);

      for (const mode of retryable ? ['direct', 'payload'] : ['direct']) {
        try {
          const result = await jsonp(action, payload, mode, timeout);
          if (result) return result;
        } catch (error) {
          lastError = error;
        }
      }
    }

    throw lastError || new Error('CRM endpoint could not be reached.');
  }

  function statusClass(status = '') {
    if (['Approved', 'Funded', 'Conditional Approval'].includes(status)) return 'approved';
    if (status === 'Declined') return 'declined';
    if (status === 'Under Review') return 'review';
    if (['Ready for Review', 'Statements Required', 'Additional Documents Required'].includes(status)) return 'ready';
    return '';
  }

  function formatDate(value) {
    if (!value) return '—';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('en-CA', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
      '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
    }[character]));
  }

  function render() {
    const query = $('#search').value.trim().toLowerCase();
    const filter = $('#filter').value;
    // New signups first, independent of status updates or incoming messages.
    const data = applications.filter(app => {
      const text = [app.applicationId, app.name, app.email, app.business, app.advisor, app.clientDecision].join(' ').toLowerCase();
      return (!filter || app.status === filter) && (!query || text.includes(query));
    }).sort((a,b)=>new Date(b.created||0).getTime()-new Date(a.created||0).getTime());

    const rows = data.map(app => {
      const appId = escapeHtml(app.applicationId || '—');
      const name = escapeHtml(app.name || 'Unnamed client');
      const email = escapeHtml(app.email || '');
      const business = app.business ? escapeHtml(app.business) : '<span class="subtle">Not provided</span>';
      const status = escapeHtml(app.status || 'Account Created');
      const decision = app.clientDecision ? `<div class="subtle" style="margin-top:5px">Client: ${escapeHtml(app.clientDecision)}</div>` : '';
      const advisor = app.advisor ? escapeHtml(app.advisor) : '<span class="subtle">Unassigned</span>';
      return `
      <tr>
        <td><strong>${appId}</strong><div class="subtle">${escapeHtml(formatDate(app.created))}</div></td>
        <td><strong>${name}</strong><div class="subtle">${email}</div></td>
        <td>${business}</td>
        <td><span class="status ${statusClass(app.status)}">${status}</span>${decision}</td>
        <td>${Number(app.statements || 0)}/${minimumStatements}</td>
        <td>${advisor}</td>
        <td>${escapeHtml(formatDate(app.updated))}</td>
        <td><button class="quick" data-open="${escapeHtml(app.applicationId || '')}">Open File</button></td>
      </tr>`;
    }).join('');

    if (rows !== renderedRows) {
      $('#rows').innerHTML = rows;
      renderedRows = rows;
    }
    $('#empty').classList.toggle('hidden', Boolean(data.length));
    $('#mAll').textContent = applications.length;
    $('#mAction').textContent = applications.filter(app => Number(app.statements || 0) < minimumStatements || ['Account Created', 'Statements Required', 'Additional Documents Required'].includes(app.status)).length;
    $('#mReady').textContent = applications.filter(app => app.status === 'Ready for Review').length;
    $('#mReview').textContent = applications.filter(app => app.status === 'Under Review').length;
    $('#mDecision').textContent = applications.filter(app => ['Conditional Approval', 'Approved', 'Funded', 'Declined'].includes(app.status)).length;
  }

  async function load(showToast = false, background = false) {
    if (loadInFlight) {
      if (background) return loadInFlight;
      await loadInFlight;
      return adminToken() ? load(showToast) : false;
    }
    const token = adminToken();
    if (!token) return false;
    const revision = applicationRevision;

    loadInFlight = (async () => {
      if (!background) $('#refresh').disabled = true;
      try {
        const result = await (background ? jsonp('adminList', { adminToken:token }) : readApi('adminList', { adminToken:token }));
        if (adminToken() !== token || revision !== applicationRevision) return false;
        if (!result?.ok || !Array.isArray(result.data)) throw new Error(result?.error || 'Could not load applications.');
        applications = result.data || [];
        render();
        updateClientNotifications();
        $('#adminNotifications').hidden = false;

        const selectedId = selected?.applicationId;
        if (selectedId) {
          const freshSelected = applications.find(app => String(app.applicationId) === String(selectedId));
          if (freshSelected) {
            if (background) {
              const previousHistory = JSON.stringify(conversation(selected));
              const latestHistory = JSON.stringify(conversation(freshSelected));
              if (previousHistory !== latestHistory) {
                const chatBox = $('#adminConversation');
                const nearBottom = chatBox && chatBox.scrollHeight-chatBox.scrollTop-chatBox.clientHeight < 45;
                const previousScroll = chatBox?.scrollTop || 0;
                renderAdminConversation(freshSelected);
                if (chatBox) chatBox.scrollTop = nearBottom ? chatBox.scrollHeight : previousScroll;
              }
              renderClientResponse(freshSelected);
              selected = freshSelected;
              updateDriveButton();
            } else openFile(selectedId, false);
          } else closeDrawer();
        }

        $('#lastSync').textContent = `Last refreshed ${new Date().toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' })}`;
        if (showToast) toast('Applications refreshed');
        return true;
      } catch (error) {
        const message = error?.message || 'Could not load applications.';
        if (adminToken() === token && !background) {
          toast(message);
        }
        return false;
      } finally {
        if (!background) $('#refresh').disabled = false;
        loadInFlight = null;
      }
    })();

    return loadInFlight;
  }

  // Private, per-client document browser. Every file URL is obtained only after
  // the admin has authenticated, via the existing short-lived Supabase API.
  const TFC_DOC_FOLDERS = ['Bank Statements','Identification',
    'Financial Statements','Other Documents','Signed Applications','Business Registration',
    'Tax Documents','Property Documents','Applications'];
  let currentDocFolder = '';
  let currentDocRows = [];
  let activePreviewDocument = null;
  let previousPreviewFocus = null;

  function canonicalDocFolder(value) {
    const name=String(value||'').trim().toLowerCase();
    const matching=TFC_DOC_FOLDERS.find(folder=>folder.toLowerCase()===name);
    if(matching)return matching;
    if(name==='statement')return 'Bank Statements';
    if(name==='financial')return 'Financial Statements';
    if(name==='document'||name==='other')return 'Other Documents';
    return 'Other Documents';
  }

  function safeDocumentLink(url) {
    const value=new URL(String(url||''));
    if(value.protocol!=='https:' || value.hostname!=='rhevzapnzfceecfwvicp.supabase.co')
      throw new Error('The secure document link is invalid.');
    return value.href;
  }

  async function documentLink(doc,preview) {
    const result=await window.TFC_STAGE_API('adminGetDocumentLink',{
      documentId:doc.id,preview:!!preview
    });
    if(!result?.ok)throw Error(result?.error||'Document link could not be created.');
    return safeDocumentLink(result.url);
  }

  function closeAdminDocPreview() {
    const dialog=$('#tfcAdminDocPreview');
    if(!dialog || dialog.hidden)return;
    dialog.hidden=true;
    $('#tfcDocPreviewContent').replaceChildren();
    activePreviewDocument=null;
    if(previousPreviewFocus?.isConnected)previousPreviewFocus.focus();
    previousPreviewFocus=null;
  }

  async function downloadAdminDoc(doc,button) {
    if(!doc)return;
    const original=button?.textContent;
    if(button){button.disabled=true;button.textContent='Preparing…'}
    try{
      const signed=await documentLink(doc,false);
      const anchor=document.createElement('a');
      anchor.href=signed;
      anchor.target='_blank';
      anchor.rel='noopener noreferrer';
      anchor.download=doc.fileName||doc.name||'document';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    }catch(error){toast(error.message||'Document download failed')}
    finally{if(button){button.disabled=false;button.textContent=original||'Download'}}
  }

  async function previewAdminDoc(doc,button) {
    const type=String(doc.mimeType||'').toLowerCase();
    const file=String(doc.fileName||doc.name||'');
    const isImage=type.startsWith('image/')||/\.(png|jpe?g|heic|heif)$/i.test(file);
    const isPdf=type==='application/pdf'||/\.pdf$/i.test(file);
    if(!isPdf&&!isImage){
      toast('Preview is available for PDFs and images. Use Download for this file.');
      return;
    }
    const original=button?.textContent;
    if(button){button.disabled=true;button.textContent='Opening…'}
    try{
      const signed=await documentLink(doc,true);
      const content=$('#tfcDocPreviewContent');
      const modal=$('#tfcAdminDocPreview');
      if(!modal||!content)throw Error('Preview panel unavailable.');
      content.replaceChildren();
      const viewer=document.createElement(isImage?'img':'iframe');
      viewer.src=signed;
      viewer.referrerPolicy='no-referrer';
      if(isImage)viewer.alt=file||'Document image';
      else viewer.title='Private PDF preview';
      content.appendChild(viewer);
      $('#tfcDocPreviewTitle').textContent=file||'Document';
      previousPreviewFocus=button||document.activeElement;
      activePreviewDocument=doc;
      modal.hidden=false;
      $('#tfcDocPreviewClose').focus();
    }catch(error){toast(error.message||'Document preview failed')}
    finally{if(button){button.disabled=false;button.textContent=original||'Preview'}}
  }

  $('#tfcDocPreviewClose')?.addEventListener('click',closeAdminDocPreview);
  $('#tfcAdminDocPreview')?.addEventListener('click',event=>{
    if(event.target===event.currentTarget)closeAdminDocPreview();
  });
  $('#tfcDocPreviewDownload')?.addEventListener('click',event=>{
    if(activePreviewDocument)downloadAdminDoc(activePreviewDocument,event.currentTarget);
  });
  document.addEventListener('keydown',event=>{
    const preview=$('#tfcAdminDocPreview');
    if(!preview||preview.hidden)return;
    if(event.key==='Escape'){event.preventDefault();closeAdminDocPreview()}
    if(event.key==='Tab'){
      const controls=[...preview.querySelectorAll('button:not([disabled])')];
      if(!controls.length)return;
      const first=controls[0],last=controls[controls.length-1];
      if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus()}
      else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus()}
    }
  });

  let previousFolderFocus=null;
  function closeAdminFolder(){
    const modal=$('#tfcFolderModal');
    if(!modal||modal.hidden)return;
    closeAdminDocPreview();
    modal.hidden=true;
    modal.setAttribute('aria-hidden','true');
    if(previousFolderFocus?.isConnected)previousFolderFocus.focus({preventScroll:true});
    previousFolderFocus=null;
  }
  function openAdminFolder(folder,trigger){
    const modal=$('#tfcFolderModal');
    if(!modal||!selected)return;
    currentDocFolder=folder;
    renderDocs();
    // renderDocs recreates folder tiles; retain a live return-focus target.
    previousFolderFocus=[...document.querySelectorAll('#tfcAdminDocTabs .tfc-doc-tab')]
      .find(button=>button.dataset.folder===folder)||$('#tfcAdminDocTabs');
    modal.hidden=false;
    modal.setAttribute('aria-hidden','false');
    $('#tfcFolderClose')?.focus({preventScroll:true});
  }
  $('#tfcFolderClose')?.addEventListener('click',closeAdminFolder);
  $('#tfcFolderModal')?.addEventListener('click',e=>{
    if(e.target===e.currentTarget)closeAdminFolder();
  });
  document.addEventListener('keydown',event=>{
    const modal=$('#tfcFolderModal');
    if(!modal||modal.hidden||!$('#tfcAdminDocPreview')?.hidden)return;
    if(event.key==='Escape'){
      event.preventDefault();closeAdminFolder();
    }else if(event.key==='Tab'){
      const controls=[...modal.querySelectorAll('button:not([disabled])')];
      if(!controls.length)return;
      if(event.shiftKey&&document.activeElement===controls[0]){
        event.preventDefault();controls[controls.length-1].focus();
      }else if(!event.shiftKey&&document.activeElement===controls[controls.length-1]){
        event.preventDefault();controls[0].focus();
      }
    }
  });

  function renderDocs(docs = currentDocRows) {
    currentDocRows=Array.isArray(docs)?docs:[];
    const host=$('#documents');
    const tabs=$('#tfcAdminDocTabs');
    if(!host||!tabs)return;
    const totals=Object.fromEntries(TFC_DOC_FOLDERS.map(folder=>[folder,0]));
    for(const doc of currentDocRows){
      totals[canonicalDocFolder(doc.category||doc.type)]++;
    }
    $('#documentCount').textContent=currentDocRows.length+
      (currentDocRows.length===1?' file':' files');
    const root=selected?.applicationId?
      selected.applicationId+' - '+(selected.name||'Client'):'Select a client file';
    $('#tfcAdminDocRoot').textContent=root;
    if(!TFC_DOC_FOLDERS.includes(currentDocFolder))
      currentDocFolder=TFC_DOC_FOLDERS.find(folder=>totals[folder]>0)||TFC_DOC_FOLDERS[0];
    tabs.replaceChildren();
    TFC_DOC_FOLDERS.forEach(folder=>{
      const button=document.createElement('button');
      button.type='button';button.className='tfc-doc-tab';
      button.dataset.folder=folder;
      button.setAttribute('aria-label','Open '+folder+', '+totals[folder]+' files');
      button.setAttribute('aria-haspopup','dialog');
      const symbol=document.createElement('span');
      symbol.className='tfc-folder-symbol';
      symbol.setAttribute('aria-hidden','true');
      symbol.innerHTML='<svg viewBox="0 0 24 24"><path d="M3 7V5.5A2.5 2.5 0 0 1 5.5 3H10l2.4 2.5h6.1A2.5 2.5 0 0 1 21 8v10a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 18V7Z"/><path d="M3 9h18"/></svg>';
      const label=document.createElement('span');
      const name=document.createElement('strong');name.className='tfc-folder-title';
      name.textContent=folder;
      const caption=document.createElement('small');caption.className='tfc-folder-subtitle';
      caption.textContent=totals[folder]===1?'1 document':totals[folder]+' documents';
      label.append(name,caption);
      const count=document.createElement('span');count.className='tfc-doc-tab-count';
      count.textContent=String(totals[folder]);
      button.append(symbol,label,count);
      button.addEventListener('click',()=>openAdminFolder(folder,button));
      tabs.appendChild(button);
    });
    const showing=currentDocRows.filter(doc=>canonicalDocFolder(doc.category||doc.type)===currentDocFolder);
    $('#tfcAdminDocFolderTitle').textContent=currentDocFolder;
    $('#tfcAdminDocFolderCount').textContent=showing.length+
      (showing.length===1?' file':' files');
    host.replaceChildren();
    if(!showing.length){
      const li=document.createElement('li');
      const label=document.createElement('span');label.className='subtle';
      label.textContent=currentDocRows.length?'No files in this folder yet.':'No documents uploaded yet.';
      li.appendChild(label);host.appendChild(li);return;
    }
    for(const doc of showing){
      const li=document.createElement('li');
      const main=document.createElement('div');main.className='tfc-doc-file-main';
      const name=document.createElement('span');name.className='tfc-doc-file-name';
      name.textContent=doc.fileName||doc.name||'Document';
      const when=document.createElement('span');when.className='tfc-doc-file-meta';
      when.textContent=formatDate(doc.date||doc.created)+
        '';
      main.append(name,when);
      const actions=document.createElement('div');actions.className='tfc-doc-file-actions';
      const preview=document.createElement('button');preview.type='button';
      preview.className='tfc-doc-action';preview.textContent='Preview';
      preview.addEventListener('click',()=>previewAdminDoc(doc,preview));
      const download=document.createElement('button');download.type='button';
      download.className='tfc-doc-action';download.textContent='Download';
      download.addEventListener('click',()=>downloadAdminDoc(doc,download));
      actions.append(preview,download);
      li.append(main,actions);host.appendChild(li);
    }
  }

  async function loadDocuments(applicationId) {
    const requestApplicationId=String(applicationId||'');
    const token=adminToken(),request=++documentRequest;
    const isCurrent=()=>request===documentRequest&&adminToken()===token&&
      String(selected?.applicationId||'')===requestApplicationId;
    $('#documentCount').textContent='Loading…';
    try{
      const result=await readApi('getDocuments',{applicationId:requestApplicationId,adminToken:token});
      if(!isCurrent())return;
      if(!result?.ok)throw Error(result?.error||'Document folder could not be opened.');
      renderDocs(result.data||[]);
    }catch(error){
      if(isCurrent()){
        renderDocs([]);
        $('#tfcAdminDocFolderTitle').textContent='Documents unavailable';
        $('#tfcAdminDocFolderCount').textContent=error.message||'Please refresh.';
      }
    }
  }

  function restoreClientUpdateActions() {
    const save = $('#save');
    const email = $('#saveEmailUpdate');
    if (save) save.textContent = 'Save Client Update';
    if (email) email.textContent = 'Save & Send Email Update';
    updateDriveButton();
  }

  function updateDriveButton() {
    $('#drive').textContent = selected?.driveUrl ? 'Open Drive Folder' : 'Create & Open Drive Folder';
  }

  function parseChatHistoryValue(value) {
    if (Array.isArray(value)) return value.filter(entry => entry && typeof entry === 'object');
    const raw = String(value || '').trim();
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parseChatHistoryValue(parsed) : [];
    } catch (_) {
      return [];
    }
  }

  function conversation(record) {
    const history = parseChatHistoryValue(record?.chatHistory);
    if (history.length) return history;
    if (record?.messageBody || record?.messageTitle) history.push({ sender:'ADVISOR', message:record.messageBody || record.messageTitle });
    if (record?.clientDecisionNote) history.push({ sender:'CLIENT', message:record.clientDecisionNote, at:record.clientDecisionAt });
    return history;
  }

  function renderAdminConversation(record) {
    const box = $('#adminConversation');
    if (!box) return;
    box.replaceChildren();

    const history = conversation(record);

    if (!history.length) {
      const empty = document.createElement('div');
      empty.className = 'admin-chat-empty';
      empty.textContent = 'No conversation yet.';
      box.appendChild(empty);
      return;
    }

    history.forEach(entry => {
      const row = document.createElement('div');
      const sender = String(entry.sender || 'ADVISOR').toUpperCase();
      row.className = 'admin-chat-row' + (sender === 'CLIENT' ? ' client' : '');
      const meta = document.createElement('small');
      meta.textContent = sender === 'CLIENT' ? 'Client' : 'Advisor';
      const message = document.createElement('div');
      message.textContent = entry.message || '';
      row.append(meta,message);
      box.appendChild(row);
    });
  }


  // Cross-application inbox; only read cursors are stored in this browser.
  const NOTIFY_STORAGE_KEY = 'tfc-admin-client-chat-seen-v2';
  const readCursors = new Map();
  let notificationPoll = null;
  let renderedNotifications = '';
  try {
    Object.entries(JSON.parse(localStorage.getItem(NOTIFY_STORAGE_KEY) || '{}'))
      .forEach(([id, cursor]) => readCursors.set(id, cursor));
  } catch (_) {}
  const clientMessages = app => conversation(app).filter(entry =>
    String(entry?.sender || '').trim().toUpperCase() === 'CLIENT' && String(entry?.message || '').trim()
  );

  function messageCursor(message) {
    const date = message.at || message.created || message.timestamp || '';
    // Store only an ID or timestamp, never the message text.
    return { id:String(message.id || ''), time:Date.parse(date) || 0 };
  }

  function markClientMessagesRead(record) {
    const latest = clientMessages(record).at(-1);
    if (!latest) return;
    readCursors.set(String(record.applicationId), messageCursor(latest));
    try {
      // Merge other files read in another tab since this tab loaded.
      const stored = JSON.parse(localStorage.getItem(NOTIFY_STORAGE_KEY) || '{}') || {};
      const id = String(record.applicationId);
      localStorage.setItem(NOTIFY_STORAGE_KEY, JSON.stringify({ ...stored, [id]:readCursors.get(id) }));
    } catch (_) {}
    updateClientNotifications();
  }

  function updateClientNotifications() {
    // Keep one notification per client. Reading a file removes its unread
    // badge, but does not remove the client from the recent notifications list.
    const recent = applications.flatMap((app,appIndex) => {
      const applicationId = String(app.applicationId || '');
      const messages = clientMessages(app);
      if (!applicationId || !messages.length) return [];
      const latest = messageCursor(messages.at(-1));
      const seen = readCursors.get(applicationId);
      const unread = !seen || (latest.id !== seen.id && latest.time >= seen.time) ||
        (!latest.id && latest.time > seen.time);
      return [{
        applicationId,
        name:String(app.name || app.business || 'Unnamed client'),
        unread,
        timestamp:latest.time,
        order:appIndex
      }];
    }).sort((a,b) => Number(b.unread)-Number(a.unread) || b.timestamp-a.timestamp || b.order-a.order);
    const unread = recent.filter(item => item.unread).length;
    const displayed = recent.slice(0,10);
    const badge = $('#adminNotifyCount');
    badge.hidden = unread === 0;
    badge.textContent = String(unread);
    const unreadLabel = `${unread} unread client${unread === 1 ? '' : 's'}`;
    $('#adminNotifyHeadingCount').textContent = unreadLabel;
    $('#adminNotifyBell').setAttribute('aria-label', `Client message notifications, ${unreadLabel}`);
    const signature = JSON.stringify(displayed);
    if (signature === renderedNotifications) return;
    renderedNotifications = signature;
    const items = $('#adminNotifyItems');
    const focusedId = items.contains(document.activeElement) ? document.activeElement.dataset.applicationId : '';
    items.replaceChildren();
    if (!displayed.length) {
      const empty = document.createElement('div');
      empty.className = 'admin-notify-empty';
      empty.textContent = 'No client messages yet.';
      items.appendChild(empty);
      if (focusedId) $('#adminNotifyBell').focus();
      return;
    }
    displayed.forEach(item => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.applicationId = item.applicationId;
      button.className = 'admin-notify-entry' + (item.unread ? ' unread' : '');
      const title = document.createElement('strong');
      title.textContent = item.name;
      const id = document.createElement('small');
      id.textContent = item.applicationId;
      const message = document.createElement('span');
      message.className = 'admin-notify-status';
      message.textContent = item.unread ? 'New message' : 'Message received';
      button.append(title,id,message);
      button.addEventListener('click',() => {
        toggleNotificationPanel(false);
        openFile(item.applicationId);
        $('#close').focus();
      });
      items.appendChild(button);
    });
    if (focusedId) {
      const replacement = Array.from(items.children).find(button => button.dataset.applicationId === focusedId);
      (replacement || $('#adminNotifyBell')).focus({ preventScroll:true });
    }
  }
  function toggleNotificationPanel(show) {
    const panel = $('#adminNotifyPanel');
    const expanded = Boolean(show);
    panel.classList.toggle('open', expanded);
    $('#adminNotifyBell').setAttribute('aria-expanded',String(expanded));
  }
  function startNotificationPolling() {
    if (notificationPoll) return;
    notificationPoll = setInterval(() => {
      if (document.visibilityState === 'visible' && adminToken() && !loadInFlight) void load(false,true);
      // Refresh the currently open client's private document folders from the
      // same Supabase records used by the applicant portal. No duplicate storage.
      if (document.visibilityState === 'visible' && adminToken() &&
          selected?.applicationId && $('#drawer')?.classList.contains('show') &&
          $('#tfcAdminDocPreview')?.hidden) void loadDocuments(selected.applicationId);
    },25000);
  }
  document.addEventListener('tfc:admin-session-expired', event => expireAdminSession(event.detail));
  window.addEventListener('storage', event => {
    if (event.key !== NOTIFY_STORAGE_KEY) return;
    try {
      const entries = Object.entries(JSON.parse(event.newValue || '{}'));
      readCursors.clear();
      entries.forEach(([id, cursor]) => readCursors.set(id, cursor));
      if (adminToken()) updateClientNotifications();
    } catch (_) {}
  });
  function expireAdminSession(token) {
    if (adminToken() !== token) return;
    sessionStorage.removeItem('tfc-admin-stage-token');
    clearInterval(notificationPoll);
    notificationPoll = null;
    closeDrawer();
    applications = [];
    render();
    updateClientNotifications();
    toggleNotificationPanel(false);
    $('#adminNotifications').hidden = true;
    $('#admin').classList.add('hidden');
    $('#login').classList.remove('hidden');
    $('#logoutBtn').classList.add('hidden');
    $('#lastSync').textContent = 'Not refreshed yet';
    $('#loginMsg').className = 'notice error';
    $('#loginMsg').textContent = 'Your admin session expired. Please log in again.';
  }
  $('#adminNotifyBell').addEventListener('click',event => {
    event.stopPropagation();
    toggleNotificationPanel(!$('#adminNotifyPanel').classList.contains('open'));
  });
  document.addEventListener('click',event => {
    if (!event.target.closest?.('#adminNotifications')) toggleNotificationPanel(false);
  });
  document.addEventListener('keydown',event => {
    if (event.key === 'Escape' && $('#adminNotifyPanel').classList.contains('open')) {
      toggleNotificationPanel(false);
      $('#adminNotifyBell').focus();
    }
  });
  document.addEventListener('visibilitychange',() => {
    if (document.visibilityState === 'visible' && adminToken() && !loadInFlight) void load(false,true);
  });

  function renderClientResponse(record) {
    const box = $('#clientResponse');
    if (!box) return;
    box.replaceChildren();
    const heading = document.createElement('strong');
    const note = document.createElement('p');
    if (!record?.clientDecision) {
      box.className = 'client-response';
      heading.textContent = 'Awaiting Response';
      note.textContent = 'When the client chooses Proceed or Request More Information, the response will appear here.';
      box.append(heading, note);
      return;
    }
    box.className = 'client-response has-response';
    heading.textContent = record.clientDecision;
    note.textContent = record.clientDecisionNote || 'No additional note from the client.';
    box.append(heading, note);
    if (record.clientDecisionAt) {
      const received = document.createElement('p');
      received.textContent = `Received ${formatDate(record.clientDecisionAt)}`;
      box.append(received);
    }
  }

  function openFile(id, markRead = true) {
    const previousApplicationId = selected?.applicationId || '';
    const record = applications.find(app => String(app.applicationId) === String(id));
    if (!record) return;
    selected = record;
    const switchedApplication = String(previousApplicationId) !== String(selected.applicationId);
    if(switchedApplication){closeAdminFolder();currentDocFolder='';closeAdminDocPreview();currentDocRows=[];}
    if (switchedApplication) dirtyFields.clear();
    const businessDraft = dirtyFields.has('business') ? $('#business').value : selected.business;
    $('#drawer').inert = false;
    $('#drawer').classList.add('show');
    $('#backdrop').classList.add('show');
    $('#dTitle').dataset.applicationId = selected.applicationId;
    $('#dTitle').textContent = `${selected.applicationId || 'Application'} · ${selected.business || selected.name || 'Client'}`;
    $('#summaryStatus').textContent = selected.status || 'Account Created';
    $('#summaryStatements').textContent = `${Number(selected.statements || 0)} / ${minimumStatements}`;
    $('#summaryAdvisor').textContent = selected.advisor || 'Unassigned';
    $('#details').innerHTML = [
      ['Client', selected.name],
      ['Email', selected.email],
      ['Phone', selected.phone]
    ].map(([key, value]) => `<div class="kv"><b>${escapeHtml(key)}</b><span>${escapeHtml(value || '—')}</span></div>`).join('') +
    `<div class="kv business-kv">
      <b>Business</b>
      <span>
        <span class="business-inline">
          <input id="business" maxlength="180" value="${escapeHtml(businessDraft || '')}" placeholder="Enter business name">
          <button class="quick" id="saveBusiness" type="button">Save</button>
        </span>
        <small id="businessSaveMsg" class="business-save-msg">Used on lender submissions.</small>
      </span>
    </div>` +
    [
      ['Requested Amount', selected.requested ? `CA${Number(selected.requested).toLocaleString()}` : '—'],
      ['Created', formatDate(selected.created)],
      ['Updated', formatDate(selected.updated)]
    ].map(([key, value]) => `<div class="kv"><b>${escapeHtml(key)}</b><span>${escapeHtml(value || '—')}</span></div>`).join('');

    updateFields.forEach(key => {
      const field = $('#' + key);
      if (!field || dirtyFields.has(key)) return;
      if (field.type === 'checkbox') field.checked = isTrue(selected[key]);
      else field.value = selected[key] ?? '';
    });
    if (switchedApplication) {
      const messageBody = $('#messageBody');
      if (messageBody) {
        messageBody.value = '';
        delete messageBody.dataset.messageId;
      }
      if ($('#messageSendMsg')) {
        $('#messageSendMsg').className = 'notice';
        $('#messageSendMsg').textContent = '';
      }
    }
    const businessInput = $('#business');
    const businessSave = $('#saveBusiness');
    if (businessSave) businessSave.onclick = saveBusinessName;
    if (businessInput) businessInput.addEventListener('keydown', event => {
      if (event.key === 'Enter') {
        event.preventDefault();
        saveBusinessName();
      }
    });
    renderAdminConversation(selected);
    if (markRead) markClientMessagesRead(selected);
    renderClientResponse(selected);
    updateDriveButton();
    loadDocuments(selected.applicationId);
  }

  function closeDrawer() {
    closeAdminFolder();
    closeAdminDocPreview();
    const focusedInside = $('#drawer').contains(document.activeElement);
    $('#drawer').classList.remove('show');
    $('#drawer').inert = true;
    $('#backdrop').classList.remove('show');
    delete $('#dTitle').dataset.applicationId;
    selected = null;
    documentRequest++;
    if (focusedInside) $('#refresh').focus();
  }

  function applySavedRecord(record, token) {
    if (adminToken() !== token) return false;
    applicationRevision++;
    const index = applications.findIndex(app => app.applicationId === record.applicationId);
    if (index >= 0) applications[index] = record;
    render();
    updateClientNotifications();
    if (selected?.applicationId !== record.applicationId) return false;
    selected = record;
    return true;
  }

  async function saveBusinessName() {
    if (!selected) return;
    const record = selected;
    const token = adminToken();
    const business = $('#business')?.value.trim() || '';
    const button = $('#saveBusiness');
    const message = $('#businessSaveMsg');

    if (!business) {
      if (message) {
        message.className = 'business-save-msg error';
        message.textContent = 'Please enter the business name.';
      }
      return;
    }

    if (button) {
      button.disabled = true;
      button.textContent = 'Saving…';
    }
    if (message) {
      message.className = 'business-save-msg';
      message.textContent = 'Saving business name…';
    }

    try {
      const result = await readApi('adminUpdate', {
        applicationId:record.applicationId,
        business,
        adminToken:token
      },35000);
      if (!result?.ok) throw new Error(result?.error || 'Business name could not be saved.');

      if (!applySavedRecord(result.data || { ...record,business,updated:new Date().toISOString() }, token)) return;
      if ($('#business').value.trim() === business) dirtyFields.delete('business');
      openFile(record.applicationId, false);

      const savedMessage = $('#businessSaveMsg');
      savedMessage.className = 'business-save-msg success';
      savedMessage.textContent = 'Business name saved. Lender emails will use this company name.';
      toast('Business name saved');
    } catch (error) {
      if (message) {
        message.className = 'business-save-msg error';
        message.textContent = error.message || 'Business name could not be saved.';
      }
    } finally {
      if (button) {
        button.disabled = false;
        button.textContent = 'Save';
      }
    }
  }

  async function saveUpdate(notifyClient = false) {
    if (!selected) return;
    const record = selected;

    const update = {
      applicationId:selected.applicationId,
      adminToken:adminToken(),
      notifyClient:notifyClient ? 'true' : 'false'
    };

    updateFields.forEach(key => {
      const field = $('#' + key);
      if (field) update[key] = fieldValue(field);
    });

    const saveButton = $('#save');
    const emailButton = $('#saveEmailUpdate');
    if (saveButton) saveButton.disabled = true;
    if (emailButton) emailButton.disabled = true;

    if (notifyClient) {
      if (emailButton) emailButton.textContent = 'Saving & Sending…';
      $('#saveMsg').textContent = 'Saving the client update and sending an email notification…';
    } else {
      if (saveButton) saveButton.textContent = 'Saving…';
      $('#saveMsg').textContent = 'Saving the client update without sending an email…';
    }
    $('#saveMsg').className = 'notice client-update-save-msg';

    try {
      const action = notifyClient ? 'adminUpdateAndNotify' : 'adminUpdate';
      const result = await readApi(action, update, 35000);
      if (!result?.ok) throw new Error(result?.error || 'The client update could not be saved.');

      const savedFields = { ...update };
      delete savedFields.adminToken;
      delete savedFields.notifyClient;
      const saved = { ...record, ...savedFields, updated:new Date().toISOString() };
      if (!applySavedRecord(result.data || saved, update.adminToken)) return;
      for (const key of dirtyFields) {
        if (fieldValue($('#' + key)) === update[key]) dirtyFields.delete(key);
      }
      openFile(record.applicationId, false);

      if (notifyClient) {
        if (result.notification?.sent) {
          $('#saveMsg').className = 'notice success client-update-save-msg';
          $('#saveMsg').textContent = 'Saved successfully. Email accepted for delivery to the client.';
          toast('Client update saved & emailed');
        } else if (result.notification?.attempted) {
          $('#saveMsg').className = 'notice error client-update-save-msg';
          $('#saveMsg').textContent = 'Saved successfully, but the email could not be sent: ' +
            (result.notification.error || 'email service unavailable.');
          toast('Saved — email could not be sent');
        } else {
          $('#saveMsg').className = 'notice error client-update-save-msg';
          $('#saveMsg').textContent = 'Saved successfully, but no email was sent. Please try Save & Send Email again.';
          toast('Saved — email not sent');
        }
      } else {
        $('#saveMsg').className = 'notice success client-update-save-msg';
        $('#saveMsg').textContent = 'Saved successfully. No email was sent.';
        toast('Client update saved');
      }
    } catch (error) {
      if (selected?.applicationId === record.applicationId && adminToken() === update.adminToken) {
        $('#saveMsg').className = 'notice error client-update-save-msg';
        $('#saveMsg').textContent = error.message || 'Could not save the client update.';
      }
    } finally {
      if (saveButton) saveButton.disabled = false;
      if (emailButton) emailButton.disabled = false;
      restoreClientUpdateActions();
    }
  }

  async function openDrive() {
    if (!selected) return;
    if (selected.driveUrl) return window.open(selected.driveUrl, '_blank', 'noopener');
    const applicationId = selected.applicationId;
    const token = adminToken();
    $('#drive').disabled = true;
    $('#drive').textContent = 'Creating Folder…';
    try {
      const result = await readApi('adminEnsureDrive', { applicationId, adminToken:token }, 35000);
      if (!result?.ok || !result.data?.driveUrl) throw new Error(result?.error || 'Drive folder could not be created.');
      if (!applySavedRecord(result.data, token)) return;
      updateDriveButton();
      window.open(selected.driveUrl, '_blank', 'noopener');
    } catch (error) {
      toast(error.message);
    } finally {
      $('#drive').disabled = false;
      updateDriveButton();
    }
  }

  async function login() {
    if ($('#adminLogin').disabled) return;
    const email = $('#adminEmail').value.trim();
    const password = $('#adminPassword').value;
    $('#adminLogin').disabled = true;
    $('#loginMsg').className = 'notice';
    $('#loginMsg').textContent = 'Connecting to CRM…';
    try {
      const result = await readApi('adminLogin', { email, password });
      if (!result?.ok || !String(result.adminToken || '').trim()) throw new Error(result?.error || 'Login failed.');
      sessionStorage.setItem('tfc-admin-stage-token', result.adminToken);
      $('#adminPassword').value = '';
      $('#login').classList.add('hidden');
      $('#admin').classList.remove('hidden');
      $('#logoutBtn').classList.remove('hidden');
      $('#loginMsg').textContent = '';
      startNotificationPolling();
      await load();
    } catch (error) {
      $('#loginMsg').className = 'notice error';
      $('#loginMsg').textContent = error.message;
    } finally {
      $('#adminLogin').disabled = false;
    }
  }

  $('#adminLogin').onclick = login;
  $('#adminPassword').addEventListener('keydown', event => { if (event.key === 'Enter') login(); });
  $('#save').onclick = () => saveUpdate(false);
  $('#saveEmailUpdate').onclick = () => saveUpdate(true);
  $('#drive').onclick = openDrive;
  $('#refresh').onclick = () => load(true);
  $('#drawer').addEventListener('input', event => {
    if (updateFields.includes(event.target.id)) dirtyFields.add(event.target.id);
  });
  document.addEventListener('tfc:admin-message-saved', async () => {
    applicationRevision++;
    if (loadInFlight) await loadInFlight;
    if (adminToken()) void load(false, true);
  });
  $('#rows').addEventListener('click', event => {
    const button = event.target.closest('[data-open]');
    if (button) openFile(button.dataset.open);
  });
  $('#search').oninput = render;
  $('#filter').onchange = render;
  $('#clearFilters').onclick = () => { $('#search').value = ''; $('#filter').value = ''; render(); };
  $('#copyId').onclick = () => selected?.applicationId && navigator.clipboard?.writeText(selected.applicationId).then(() => toast('Application ID copied'));
  $('#close').onclick = closeDrawer;
  $('#backdrop').onclick = closeDrawer;
  $('#websiteLink').onclick = () => location.href = 'index.html';
  $('#portalLink').onclick = () => location.href = 'login.html';
  $('#logoutBtn').onclick = async () => {
    try { await window.TFC_STAGE_SIGNOUT(); } catch(_) {}
    sessionStorage.removeItem('tfc-admin-stage-token');
    clearInterval(notificationPoll);
    location.reload();
  };

  async function resumeAdminSession() {
    try {
      // A verified Firebase administrator arriving from the TFC Login
      // can enter without a second password prompt. The token in session
      // storage is only a local UI flag: Supabase re-verifies every request.
      const allowed=await window.TFC_STAGE_CHECK();
      if(!allowed){
        sessionStorage.removeItem('tfc-admin-stage-token');
        return;
      }
      sessionStorage.setItem('tfc-admin-stage-token','tfc-firebase-stage');
    } catch (_) {
      sessionStorage.removeItem('tfc-admin-stage-token');
      return;
    }
    $('#login').classList.add('hidden');
    $('#admin').classList.remove('hidden');
    $('#logoutBtn').classList.remove('hidden');
    $('#loginMsg').textContent = '';
    startNotificationPolling();
    await load(false);
  }

  resumeAdminSession();
})();
