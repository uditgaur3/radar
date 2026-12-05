/**
 * ColdMail Radar — Side Panel Controller
 * Smart LinkedIn Feed Reader & AI-Powered Personalised Outreach Generator
 */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const show = (el, on = true) => el?.classList.toggle('hidden', !on);
  const setText = (id, txt) => { const el = $(id); if (el) el.textContent = txt; };
  const setStatus = (el, txt, color) => { if (el) { el.textContent = txt; if (color) el.style.color = color; } };
  const on = (id, ev, fn) => $(id)?.addEventListener(ev, fn);

  const PROFILE_FIELDS = [
    ['name', 'input-user-name'], ['headline', 'input-user-headline'],
    ['location', 'input-user-location'], ['education', 'input-user-education'],
    ['experience', 'input-user-experience'], ['achievements', 'input-user-achievements'],
    ['portfolio', 'input-user-portfolio'], ['projects', 'input-user-projects'],
    ['skills', 'input-user-skills'], ['bio', 'input-user-bio']
  ];
  const STYLE_CHECKS = [
    ['enabled', 'style-enabled'], ['lowercase', 'style-lowercase'],
    ['noDashes', 'style-no-dashes'], ['noOxford', 'style-no-oxford'], ['shortBlunt', 'style-short-blunt']
  ];
  const STYLE_TEXTS = [
    ['verifiedFacts', 'style-verified-facts'], ['bannedWords', 'style-banned-words'], ['customInstructions', 'style-custom-instructions']
  ];
  const INTENT_STYLES = [[/hiring|job/i, 'rgba(16, 185, 129, 0.16)', '#34d399'], [/sales|pitch/i, 'rgba(245, 158, 11, 0.16)', '#fbbf24'], [/announcement/i, 'rgba(167, 139, 250, 0.16)', '#c4b5fd']];

  let boundTabId = null, currentPost = null, analysisRequestId = 0, emailSearchRequestId = 0;
  let allSavedLeads = [], baseResumes = [], lastTailoredResume = null, needsTabRefresh = false, hasAttemptedInjection = false, isModifyingLeads = false;

  init();

  async function init() {
    await loadSettings();
    await loadSavedLeads();
    setupEventListeners();
    document.querySelectorAll('.otab').forEach(btn =>
      btn.addEventListener('click', () => { if (!btn.classList.contains('hidden')) activateOutreachTab(btn.dataset.tab); })
    );
    [['author-avatar', 44], ['reposter-avatar', 32]].forEach(([id, sz]) =>
      on(id, 'error', () => { const el = $(id), fb = blankAvatar(sz); if (el && el.src !== fb) el.src = fb; })
    );
    on('post-image-thumb', 'error', () => show($('post-image-thumb'), false));

    try {
      const [activeTab] = (await chrome.tabs?.query({ active: true, currentWindow: true })) || [];
      if (activeTab?.id && isLinkedInUrl(activeTab.url)) boundTabId = activeTab.id;
    } catch (e) {}

    if (boundTabId != null && chrome.storage?.session) {
      try {
        const { activePostsByTab } = await chrome.storage.session.get(['activePostsByTab']);
        const tabPost = activePostsByTab?.[boundTabId] ?? activePostsByTab?.[String(boundTabId)];
        if (tabPost) renderPost(tabPost);
      } catch (e) {}
    }

    if (boundTabId != null && !currentPost && chrome.runtime?.sendMessage) {
      try {
        const res = await chrome.runtime.sendMessage({ type: 'GET_LATEST_POST', tabId: boundTabId });
        if (res?.success && res.post) renderPost(res.post);
      } catch (e) {}
    }

    queryActiveTabForPost();

    // Auto-sync user's own LinkedIn profile once on first launch
    if (chrome.runtime?.sendMessage) {
      chrome.runtime.sendMessage({ type: 'AUTO_SYNC_PROFILE' }).then((res) => {
        if (res?.success && res.userProfile && !res.alreadySynced) {
          PROFILE_FIELDS.forEach(([k, id]) => { if (res.userProfile[k] && $(id) && !$(id).value) $(id).value = res.userProfile[k]; });
        }
      }).catch(() => {});
    }

    chrome.runtime?.onMessage?.addListener((msg, sender) => {
      if (msg?.type !== 'POST_FOCUSED' || !msg.post) return;
      const msgTabId = msg.tabId ?? sender?.tab?.id;
      if (msgTabId != null && (boundTabId == null || msgTabId !== boundTabId)) return;
      renderPost(msg.post);
    });

    chrome.storage?.onChanged?.addListener((changes, area) => {
      if (area === 'session' && changes.activePostsByTab?.newValue && boundTabId != null) {
        const nextPost = changes.activePostsByTab.newValue[boundTabId] ?? changes.activePostsByTab.newValue[String(boundTabId)];
        const prevPost = (changes.activePostsByTab.oldValue || {})[boundTabId] ?? (changes.activePostsByTab.oldValue || {})[String(boundTabId)];
        if (nextPost && (nextPost.id !== prevPost?.id || nextPost.extractedAt !== prevPost?.extractedAt)) renderPost(nextPost);
      }
      if (area === 'local' && changes.savedLeads) {
        allSavedLeads = Array.isArray(changes.savedLeads.newValue) ? changes.savedLeads.newValue : [];
        updateLeadsBadge();
        if (!$('view-leads')?.classList.contains('hidden')) renderLeadsList();
        else updateLeadsActionButtons();
      }
    });

    chrome.tabs?.onActivated?.addListener(async (info) => {
      if (!info?.tabId) return;
      if (boundTabId == null || info.tabId === boundTabId) {
        queryActiveTabForPost();
        return;
      }
      try {
        const tab = await chrome.tabs.get(info.tabId);
        if (tab && isLinkedInUrl(tab.url)) {
          boundTabId = info.tabId;
          queryActiveTabForPost();
        }
      } catch (e) {}
    });

    chrome.tabs?.onUpdated?.addListener((tabId, changeInfo) => {
      if (boundTabId == null || tabId !== boundTabId) return;
      if (changeInfo.url && !isLinkedInUrl(changeInfo.url)) {
        currentPost = null; show($('active-inspection'), false); show($('empty-state'), true); setEmptyStatePrompt(false);
      } else if (changeInfo.url && isLinkedInUrl(changeInfo.url)) {
        setTimeout(() => queryActiveTabForPost(), 500);
      } else if (changeInfo.status === 'complete') {
        needsTabRefresh = false; hasAttemptedInjection = false; setEmptyStatePrompt(false); queryActiveTabForPost();
      }
    });

    setInterval(() => { if (!currentPost && !needsTabRefresh && boundTabId != null) queryActiveTabForPost(); }, 1500);
  }

  // ── SETTINGS ───────────────────────────────────────────────────────────────
  function getApiKeysRaw() {
    return ($('input-api-keys')?.value ?? $('input-api-key')?.value ?? '').trim();
  }

  function applyStyleToForm(style = {}) {
    STYLE_CHECKS.forEach(([k, id]) => { if ($(id) && typeof style[k] === 'boolean') $(id).checked = style[k]; });
    STYLE_TEXTS.forEach(([k, id]) => { if ($(id) && style[k] != null) $(id).value = style[k]; });
  }

  async function loadSettings() {
    if (!chrome.storage?.local) return;
    try {
      const data = await chrome.storage.local.get([
        'geminiApiKey', 'geminiApiKeys', 'geminiModel', 'userProfile', 'baseResumes', 'writingStyle',
        'digestEnabled', 'digestEmail', 'digestWebhookUrl', 'digestSmartModel', 'digestReviewModel', 'latestDigest'
      ]);
      const keysVal = Array.isArray(data.geminiApiKeys) ? data.geminiApiKeys.join('\n') : (data.geminiApiKeys || data.geminiApiKey || '');
      if (keysVal) {
        if ($('input-api-keys')) $('input-api-keys').value = keysVal;
        if ($('input-api-key')) $('input-api-key').value = keysVal;
      }
      const sel = $('select-model');
      if (data.geminiModel && sel) {
        if (!Array.from(sel.options).some(o => o.value === data.geminiModel)) sel.add(new Option(`${data.geminiModel} (Saved)`, data.geminiModel));
        sel.value = data.geminiModel;
      }
      syncHubModelSelect();
      if (data.userProfile) PROFILE_FIELDS.forEach(([k, id]) => { if (data.userProfile[k] && $(id)) $(id).value = data.userProfile[k]; });
      baseResumes = Array.isArray(data.baseResumes) ? data.baseResumes : [];
      renderUploadedResumes();
      if (data.writingStyle) applyStyleToForm(data.writingStyle);
      if ($('digest-enabled')) $('digest-enabled').checked = Boolean(data.digestEnabled);
      if ($('input-digest-email') && data.digestEmail) $('input-digest-email').value = data.digestEmail;
      if ($('input-digest-webhook') && data.digestWebhookUrl) $('input-digest-webhook').value = data.digestWebhookUrl;
      if ($('select-digest-smart-model') && data.digestSmartModel) $('select-digest-smart-model').value = data.digestSmartModel;
      if ($('select-digest-review-model') && data.digestReviewModel) $('select-digest-review-model').value = data.digestReviewModel;
      renderDigestBanner(data.latestDigest || null);
    } catch (e) { console.warn('[ColdMail] Failed to load settings:', e); }
  }

  async function saveSettings() {
    if (!chrome.storage?.local) return;
    const status = $('settings-status');
    const rawKeys = getApiKeysRaw();
    const keyList = rawKeys.split(/[\s,]+/).map(s => s.trim()).filter(Boolean);
    const userProfile = Object.fromEntries(PROFILE_FIELDS.map(([k, id]) => [k, $(id)?.value.trim() || '']));
    const writingStyle = {
      ...Object.fromEntries(STYLE_CHECKS.map(([k, id]) => [k, $(id) ? !!$(id).checked : true])),
      ...Object.fromEntries(STYLE_TEXTS.map(([k, id]) => [k, $(id)?.value.trim() || '']))
    };
    try {
      await chrome.storage.local.set({
        geminiApiKey: keyList[0] || rawKeys,
        geminiApiKeys: keyList,
        geminiModel: $('select-model')?.value || '',
        userProfile,
        baseResumes,
        writingStyle,
        digestEnabled: Boolean($('digest-enabled')?.checked),
        digestEmail: $('input-digest-email')?.value.trim() || '',
        digestWebhookUrl: $('input-digest-webhook')?.value.trim() || '',
        digestSmartModel: $('select-digest-smart-model')?.value || 'gemini-3.8-flash',
        digestReviewModel: $('select-digest-review-model')?.value || 'gemini-3.5-flash-lite'
      });
      chrome.runtime?.sendMessage?.({ type: 'SYNC_DIGEST_ALARM' }).catch(() => {});
      setStatus(status, 'Saved!', '#059669');
      setTimeout(() => { setText('settings-status', ''); show($('settings-panel'), false); }, 1200);
      if (currentPost && !currentPost.isPromotedAd) triggerAIAnalysis(currentPost, false, false);
    } catch (e) {
      console.warn('[ColdMail] Failed to save settings:', e);
      setStatus(status, 'Failed to save settings.', '#b91c1c');
    }
  }

  // ── LINKEDIN TAB & SCANNER ─────────────────────────────────────────────────
  function isLinkedInUrl(url) {
    if (!url || typeof url !== 'string') return false;
    try { const { hostname } = new URL(url); return hostname === 'linkedin.com' || hostname.endsWith('.linkedin.com'); } catch (e) { return false; }
  }

  async function getLinkedInTab() {
    if (!chrome.tabs) return null;
    try {
      if (boundTabId != null) {
        const tab = await chrome.tabs.get(boundTabId).catch(() => null);
        return (tab?.id && isLinkedInUrl(tab.url)) ? tab : null;
      }
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (activeTab?.id && isLinkedInUrl(activeTab.url)) { boundTabId = activeTab.id; return activeTab; }
    } catch (e) {}
    return null;
  }

  function setEmptyStatePrompt(needsRefresh) {
    if (!$('empty-state-title') || !$('empty-state-desc') || !$('btn-refresh-tab')) return;
    setText('empty-state-title', needsRefresh ? 'Refresh LinkedIn Tab' : 'Scroll Your LinkedIn Feed');
    setText('empty-state-desc', needsRefresh
      ? 'Radar needs a quick page refresh on this LinkedIn tab to reconnect the feed tracker.'
      : 'Radar will automatically latch onto the post in your viewport.');
    show($('btn-refresh-tab'), needsRefresh);
  }

  async function scanLinkedInPostDirectly(isManual = false) {
    const tab = await getLinkedInTab();
    if (!tab?.id) throw Object.assign(new Error('No LinkedIn tab found in this window.'), { code: 'NO_LINKEDIN_TAB' });
    try {
      const res = await chrome.tabs.sendMessage(tab.id, { type: 'FORCE_ANALYZE_CURRENT' });
      if (res?.success) { needsTabRefresh = false; setEmptyStatePrompt(false); return res.post || null; }
    } catch (e) {}
    if (!chrome.scripting) throw Object.assign(new Error('Refresh LinkedIn tab to connect Radar.'), { code: 'NEEDS_REFRESH' });
    if (!hasAttemptedInjection || isManual) {
      hasAttemptedInjection = true;
      try {
        await chrome.scripting.insertCSS({ target: { tabId: tab.id }, files: ['content/feed-observer.css'] }).catch(() => {});
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['shared/utils.js', 'content/feed-observer.js'] });
        const retry = await chrome.tabs.sendMessage(tab.id, { type: 'FORCE_ANALYZE_CURRENT' });
        if (retry?.success) { needsTabRefresh = false; setEmptyStatePrompt(false); return retry.post || null; }
      } catch (e) {}
    }
    needsTabRefresh = true;
    setEmptyStatePrompt(true);
    throw Object.assign(new Error('Refresh LinkedIn tab to connect Radar.'), { code: 'NEEDS_REFRESH' });
  }

  async function queryActiveTabForPost() {
    try {
      const post = await scanLinkedInPostDirectly(false);
      if (post && (post.author || post.postText || post.isPromotedAd) && (!currentPost || currentPost.id !== post.id)) renderPost(post);
    } catch (e) {}
  }

  function activateOutreachTab(tabName) {
    const showEmail = tabName === 'email';
    $('otab-btn-linkedin')?.classList.toggle('active', !showEmail);
    $('otab-btn-email')?.classList.toggle('active', showEmail);
    show($('otab-linkedin'), !showEmail);
    show($('otab-email'), showEmail);
  }

  // ── EVENT LISTENERS ────────────────────────────────────────────────────────
  function setupEventListeners() {
    on('btn-settings', 'click', () => {
      show($('api-hub-panel'), false);
      $('settings-panel')?.classList.toggle('hidden');
    });
    on('btn-close-settings', 'click', () => show($('settings-panel'), false));
    on('btn-close-api-hub', 'click', () => show($('api-hub-panel'), false));
    on('btn-hub-refresh', 'click', refreshApiHubQuota);
    on('btn-hub-open-keys', 'click', () => {
      show($('api-hub-panel'), false);
      show($('settings-panel'), true);
      if ($('settings-api-group')) $('settings-api-group').open = true;
      $('input-api-keys')?.focus();
    });
    on('hub-model-select', 'change', async (e) => {
      const model = e.target.value;
      if ($('select-model')) $('select-model').value = model;
      if (chrome.storage?.local) await chrome.storage.local.set({ geminiModel: model }).catch(() => {});
      await refreshApiHubQuota();
    });
    on('select-model', 'change', () => syncHubModelSelect());
    on('btn-save-settings', 'click', saveSettings);
    on('btn-reset-style', 'click', () => {
      STYLE_CHECKS.forEach(([, id]) => { if ($(id)) $(id).checked = true; });
      STYLE_TEXTS.forEach(([, id]) => { if ($(id)) $(id).value = ''; });
    });

    async function handleScanViewport(btn, defaultHtml) {
      if (!btn) return;
      btn.disabled = true; btn.textContent = 'Scanning...';
      try {
        const post = await scanLinkedInPostDirectly(true);
        if (post && (post.author || post.postText || post.isPromotedAd)) {
          renderPost(post, true); btn.innerHTML = defaultHtml; btn.disabled = false; return;
        }
        btn.textContent = 'No Post in View';
      } catch (err) {
        if (err.code === 'NEEDS_REFRESH') {
          currentPost = null; show($('active-inspection'), false); show($('empty-state'), true);
          setEmptyStatePrompt(true); btn.textContent = 'Refresh Tab';
        } else btn.textContent = 'Open LinkedIn Feed';
      }
      setTimeout(() => { btn.innerHTML = defaultHtml; btn.disabled = false; }, 1800);
    }

    [['btn-force-scan', 'Scan Active Viewport'], ['btn-scan-viewport', 'Scan']].forEach(([id, fb]) => {
      const btn = $(id);
      if (btn) { const def = btn.innerHTML || fb; btn.addEventListener('click', () => handleScanViewport(btn, def)); }
    });

    on('btn-refresh-tab', 'click', async () => {
      const btn = $('btn-refresh-tab'), tab = await getLinkedInTab();
      if (!tab?.id || !chrome.tabs?.reload || !btn) return;
      btn.disabled = true; btn.textContent = 'Refreshing...';
      try { await chrome.tabs.reload(tab.id); } catch (e) {}
      setTimeout(() => { btn.disabled = false; btn.textContent = 'Refresh LinkedIn Tab'; }, 2000);
    });

    on('btn-generate-ai', 'click', () => {
      if (currentPost && !currentPost.isPromotedAd) triggerAIAnalysis(currentPost, true, true);
      else if (!currentPost) $('btn-force-scan')?.click();
    });
    on('quota-pill', 'click', async () => {
      show($('settings-panel'), false);
      const hub = $('api-hub-panel');
      const willOpen = hub ? hub.classList.contains('hidden') : false;
      show(hub, willOpen);
      if (willOpen) await refreshApiHubQuota();
    });
    on('btn-verify-key', 'click', verifyGeminiKey);
    on('btn-sync-profile', 'click', async () => {
      const btn = $('btn-sync-profile'), st = $('sync-profile-status');
      if (btn) { btn.disabled = true; btn.textContent = 'Syncing...'; }
      setStatus(st, 'Reading your LinkedIn profile tab...', '#2563eb');
      try {
        const res = await chrome.runtime.sendMessage({ type: 'SYNC_MY_PROFILE', tabId: boundTabId });
        if (!res?.success || !res.userProfile) throw new Error(res?.error || 'Could not sync profile');
        PROFILE_FIELDS.forEach(([k, id]) => { if (res.userProfile[k] && $(id)) $(id).value = res.userProfile[k]; });
        setStatus(st, 'Synced full LinkedIn profile!', '#059669');
      } catch (err) {
        setStatus(st, err.message, '#b91c1c');
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = 'Sync LinkedIn'; }
      }
    });
    on('input-resume-file', 'change', async (e) => {
      const files = Array.from(e.target?.files || []);
      const st = $('resume-upload-status');
      let addedCount = 0;
      const failedFiles = [];
      for (const file of files) {
        let text = '';
        if (/\.(pdf|docx|doc)$/i.test(file.name)) {
          const buf = new Uint8Array(await file.arrayBuffer());
          if (typeof ColdMailUtils?.extractResumeTextFromFileBytes === 'function') {
            text = await ColdMailUtils.extractResumeTextFromFileBytes(file.name, buf).catch(() => '');
          }
          if (!text && chrome.runtime?.sendMessage) {
            const msgType = /\.pdf$/i.test(file.name) ? 'EXTRACT_PDF_TEXT' : 'EXTRACT_RESUME_TEXT';
            const res = await chrome.runtime.sendMessage({ type: msgType, fileName: file.name, bytes: Array.from(buf) }).catch(() => null);
            text = res?.text || '';
          }
        } else {
          text = await file.text();
        }
        text = String(text || '').trim();
        if (!text) {
          failedFiles.push(file.name);
          continue;
        }
        const idx = baseResumes.findIndex(r => r.name === file.name);
        const entry = { name: file.name, text: text.slice(0, 20000), uploadedAt: new Date().toISOString() };
        if (idx !== -1) baseResumes[idx] = entry;
        else baseResumes.push(entry);
        addedCount++;
      }
      if (e.target) e.target.value = '';
      renderUploadedResumes();
      if (chrome.storage?.local) await chrome.storage.local.set({ baseResumes }).catch(() => {});
      if (st) {
        if (failedFiles.length && !addedCount) {
          setStatus(st, `Could not extract text from: ${failedFiles.join(', ')}`, '#b91c1c');
        } else if (failedFiles.length) {
          setStatus(st, `Saved ${addedCount} resume(s). Skipped unreadable: ${failedFiles.join(', ')}`, '#d97706');
        } else if (addedCount) {
          setStatus(st, `Saved ${addedCount} resume(s) locally (${baseResumes.length} total).`, '#059669');
        }
      }
    });
    on('btn-copy-resume', 'click', (e) => {
      if (lastTailoredResume) copyToClipboard(formatResumePlainText(lastTailoredResume), e.currentTarget);
    });
    on('btn-download-resume', 'click', () => {
      if (lastTailoredResume) downloadTailoredResumeHtml(lastTailoredResume);
    });
    on('btn-run-digest-now', 'click', () => triggerHourlyDigestRun($('btn-run-digest-now'), $('digest-run-status')));
    on('btn-leads-run-digest', 'click', () => triggerHourlyDigestRun($('btn-leads-run-digest'), $('digest-banner-meta')));
    on('btn-export-json', 'click', exportJsonDatabase);
    on('input-import-json', 'change', importJsonDatabase);
    on('nav-radar', 'click', () => switchMainView('radar'));
    on('nav-leads', 'click', () => switchMainView('leads'));
    on('leads-search', 'input', renderLeadsList);
    on('leads-filter-intent', 'change', renderLeadsList);
    on('leads-sort', 'change', renderLeadsList);
    on('btn-export-csv', 'click', exportLeadsCsv);
    on('btn-clear-leads', 'click', clearAllLeads);
    on('outreach-linkedin-text', 'input', () => {
      const box = $('outreach-linkedin-text');
      if (box?.dataset.mode === 'note') updateNoteCharCount(box.value.length);
    });
    on('outreach-email-subject', 'input', syncGmailHref);
    on('outreach-email-body', 'input', syncGmailHref);
    on('btn-send-connect', 'click', sendConnectionRequest);

    document.addEventListener('click', (e) => {
      const anchor = e.target.closest('a[href]');
      if (anchor) {
        e.preventDefault();
        if (anchor.matches('a.disabled-link, a[aria-disabled="true"]')) return;
        const href = anchor.getAttribute('href') || '';
        if (/^https?:\/\//i.test(href)) {
          chrome.tabs?.create
            ? chrome.tabs.create({ url: href, active: true }).catch(() => window.open(href, '_blank', 'noopener,noreferrer'))
            : window.open(href, '_blank', 'noopener,noreferrer');
        }
        return;
      }
      const btn = e.target.closest('[data-copy]');
      const targetEl = btn ? $(btn.dataset.copy) : null;
      if (!targetEl) return;
      const text = (typeof targetEl.value === 'string' ? targetEl.value : (targetEl.textContent || targetEl.innerText || '')).trim();
      if (text) copyToClipboard(text, btn);
    });
  }

  function switchMainView(view) {
    const isLeads = view === 'leads';
    $('nav-radar')?.classList.toggle('active', !isLeads);
    $('nav-leads')?.classList.toggle('active', isLeads);
    show($('view-radar'), !isLeads);
    show($('view-leads'), isLeads);
    if (isLeads) renderLeadsList();
  }

  async function verifyGeminiKey() {
    const btn = $('btn-verify-key'), result = $('verify-models-result'), sel = $('select-model');
    const raw = getApiKeysRaw();
    const key = raw.split(/[\s,]+/).find(Boolean) || '';
    if (!result) return;
    if (!key) { show(result, true); result.innerHTML = '<span style="color:#b91c1c;">Enter an API key first.</span>'; return; }
    const origLabel = btn?.textContent || 'Verify Key';
    if (btn) { btn.disabled = true; btn.textContent = 'Checking...'; }
    show(result, true);
    result.textContent = 'Fetching available models (metadata only)...';
    try {
      const res = await chrome.runtime.sendMessage({ type: 'VERIFY_GEMINI_KEY', apiKey: key });
      if (!res?.success) throw new Error(res?.error || 'Key verification failed');
      const models = res.models || [];
      if (models.length === 0) {
        result.innerHTML = '<span style="color:#b45309;">Key valid, but no generateContent models returned.</span>';
      } else if (sel) {
        const prev = sel.value;
        sel.innerHTML = '';
        models.forEach(m => sel.add(new Option(`${m.displayName} (${m.id})`, m.id)));
        if (models.some(m => m.id === prev)) sel.value = prev;
        syncHubModelSelect();
        result.innerHTML = `<div style="color:#059669; font-weight:600; margin-bottom:4px;">✓ Key valid (${models.length} models available)</div>` +
          models.slice(0, 6).map(m => `<div>• <code>${escapeHtml(m.id)}</code> (in: ${(m.inputTokenLimit / 1000).toFixed(0)}k, out: ${(m.outputTokenLimit / 1000).toFixed(0)}k)</div>`).join('');
      }
    } catch (err) {
      result.innerHTML = `<span style="color:#b91c1c;">✗ ${escapeHtml(err.message)}</span>`;
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = origLabel; }
    }
  }

  async function sendConnectionRequest() {
    const btn = $('btn-send-connect'), liBox = $('outreach-linkedin-text');
    const profileUrl = sanitizeExternalUrl(currentPost?.author?.profileUrl);
    if (!btn || !profileUrl || !/linkedin\.com\/in\//i.test(profileUrl)) return;
    const isDmMode = btn.dataset.action === 'dm' || liBox?.dataset.mode === 'dm';
    const text = (liBox?.value || '').trim();
    btn.disabled = true;
    btn.textContent = isDmMode ? 'Sending DM...' : 'Sending Connect...';
    try {
      const res = await chrome.runtime.sendMessage(
        isDmMode
          ? { type: 'SEND_LINKEDIN_DM', profileUrl, message: text }
          : { type: 'SEND_CONNECTION_REQUEST', profileUrl, note: text.slice(0, 300) }
      );
      if (res?.status === 'already_connected') {
        btn.dataset.action = 'dm';
        if (liBox) { liBox.dataset.mode = 'dm'; liBox.removeAttribute('maxlength'); }
        btn.textContent = 'Connected — Click for DM';
      } else if (res?.status === 'sent') {
        btn.textContent = isDmMode ? '✓ DM Sent' : '✓ Request Sent';
      } else if (res?.status === 'pending') {
        btn.textContent = 'Already Pending';
      } else {
        btn.textContent = 'Opened Profile';
      }
    } catch (e) { btn.textContent = 'Failed — Try Manually'; }
    finally {
      setTimeout(() => {
        btn.disabled = false;
        btn.textContent = btn.dataset.action === 'dm' ? 'Send DM' : 'Send Connect';
      }, 3000);
    }
  }

  function syncGmailHref() {
    const btn = $('btn-open-gmail'), subj = $('outreach-email-subject'), body = $('outreach-email-body');
    if (!btn || !subj || !body) return;
    if (!body.value.trim() && !subj.value.trim()) { btn.href = '#'; show(btn, false); return; }
    const to = currentPost?.emails?.foundInPost?.[0] || '';
    const url = `https://mail.google.com/mail/?view=cm&fs=1&${to ? `to=${encodeURIComponent(to)}&` : ''}su=${encodeURIComponent(subj.value || '')}&body=${encodeURIComponent(body.value || '')}`;
    applyExternalLink(btn, url, { hideWhenInvalid: true });
  }

  // ── PROMOTED AD & INTENT ───────────────────────────────────────────────────
  function showPromotedAdState(postText) {
    emailSearchRequestId++;
    show($('ad-banner'), true);
    ['person-card', 'email-card', 'jobs-card', 'repost-card', 'outreach-card', 'image-context-card', 'image-insight-box', 'job-card-section', 'apply-links-card', 'explicit-emails-section', 'ai-loading', 'ai-results', 'ai-hook-block']
      .forEach(id => show($(id), false));
    if ($('explicit-emails-list')) $('explicit-emails-list').innerHTML = '';
    const pill = $('post-intent-pill');
    if (pill) { pill.textContent = 'Promoted Ad'; pill.style.background = 'rgba(239, 68, 68, 0.16)'; pill.style.color = '#f87171'; show(pill, true); }
    setStatus($('ai-status-indicator'), 'Ad — skipped', '#f87171');
    if (typeof postText === 'string') setText('raw-post-content', postText || '(Ad content)');
  }

  function setIntentPill(intentText) {
    const pill = $('post-intent-pill');
    const label = (intentText || 'General Update').trim();
    setText('bento-intent-value', label);
    if (!pill) return;
    const match = INTENT_STYLES.find(([re]) => re.test(label));
    pill.textContent = label;
    pill.style.background = match ? match[1] : 'var(--surface-2)';
    pill.style.color = match ? match[2] : 'var(--text-secondary)';
    show(pill, true);
  }

  // ── RENDER POST ────────────────────────────────────────────────────────────
  function renderPost(post, force = false) {
    if (!post || typeof post !== 'object' || (!post.author && !post.postText && !post.isPromotedAd)) return;
    const shouldForce = force || !!post._forceRefresh;
    delete post._forceRefresh;
    if (currentPost && currentPost.id === post.id && !shouldForce) return;

    currentPost = post; needsTabRefresh = false;
    setEmptyStatePrompt(false); show($('empty-state'), false); show($('active-inspection'), true);
    if (post.isPromotedAd) { analysisRequestId++; showPromotedAdState(post.postText); return; }

    show($('ad-banner'), false); show($('person-card'), true); show($('email-card'), true); show($('outreach-card'), false);
    clearOutreachLinkedin(); clearOutreachEmail();
    show($('outreach-hiring-links'), false);
    if ($('outreach-hiring-links-list')) $('outreach-hiring-links-list').innerHTML = '';
    setIntentPill('Analyzing...');
    $('ai-card')?.classList.remove('high-fit');
    setText('bento-fit-value', '-/10');
    const bentoFill = $('bento-fit-meter-fill');
    if (bentoFill) { bentoFill.style.width = '0%'; bentoFill.className = 'fit-meter-fill'; }
    const postTimeInfo = formatLeadPostTime({ postedAt: post.postedAt, postAgeText: post.postAgeText });
    setText('bento-post-age', postTimeInfo.elapsedLabel || '--');
    setText('bento-post-date', post.postedAt ? postTimeInfo.dateLabel : (post.postAgeText || post.author?.subDescription || ''));
    if ($('bento-post-age')) $('bento-post-age').title = postTimeInfo.dateLabel || '';

    const author = post.author || {};
    setText('author-name-link', author.name || 'LinkedIn Member');
    applyExternalLink($('author-name-link'), author.profileUrl);
    const deg = (author.connectionDegree || '').trim();
    setText('author-degree-badge', deg); show($('author-degree-badge'), !!deg);
    setText('author-headline', author.headline || '');
    if ($('author-avatar')) $('author-avatar').src = sanitizeMediaUrl(author.avatarUrl) || blankAvatar(44);
    show($('profile-quick-actions'), applyExternalLink($('btn-view-profile'), author.profileUrl, { hideWhenInvalid: true }));
    show($('tag-company'), !!author.parsedCompany);
    if (author.parsedCompany) setText('company-name-text', author.parsedCompany);
    show($('tag-tenure'), !!author.tenureCue);
    if (author.tenureCue) setText('tenure-text', author.tenureCue);

    const collabsEl = $('author-collaborators');
    if (collabsEl) {
      const collabs = Array.isArray(author.collaborators) ? author.collaborators : [];
      collabsEl.innerHTML = collabs.length ? 'With: ' + collabs.map(c => {
        const safe = sanitizeExternalUrl(c.profileUrl);
        return safe ? `<a href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer" class="action-btn-link">${escapeHtml(c.name)}</a>` : `<strong>${escapeHtml(c.name)}</strong>`;
      }).join(', ') : '';
      show(collabsEl, collabs.length > 0);
    }

    if (post.jobCard?.title) {
      show($('job-card-section'), true);
      setText('job-card-title', post.jobCard.title);
      setText('job-card-meta', [post.jobCard.company, post.jobCard.location].filter(Boolean).join(' • ') || '');
      applyExternalLink($('job-card-link'), post.jobCard.url, { hideWhenInvalid: true });
    } else {
      show($('job-card-section'), false);
      applyExternalLink($('job-card-link'), '', { hideWhenInvalid: true });
    }

    const applyLinksList = $('apply-links-list');
    const validApplyLinks = (Array.isArray(post.applyLinks) ? post.applyLinks : [])
      .map(u => sanitizeExternalUrl(u))
      .filter((u, idx, arr) => u && arr.indexOf(u) === idx && u !== sanitizeExternalUrl(post.jobCard?.url));
    if (applyLinksList) {
      applyLinksList.innerHTML = '';
      validApplyLinks.forEach(url => {
        const a = document.createElement('a');
        a.href = url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.className = 'job-role-chip';
        a.innerHTML = `<span class="job-role-chip-title">${escapeHtml(url.replace(/^https?:\/\//i, ''))}</span><span class="job-role-chip-tag">Apply Link ↗</span>`;
        applyLinksList.appendChild(a);
      });
    }
    show($('apply-links-card'), validApplyLinks.length > 0);

    const r = post.repostInfo, eng = post.engagementInfo, badge = $('repost-badge');
    if (r?.isRepost) {
      show($('repost-card'), true);
      if (badge) { badge.textContent = r.isQuoteRepost ? 'QUOTE REPOST (WITH THOUGHTS)' : 'DIRECT REPOST'; badge.className = r.isQuoteRepost ? 'badge badge-quote' : 'badge badge-repost'; }
      setText('reposter-name-link', r.reposterName || 'Reposter'); applyExternalLink($('reposter-name-link'), r.reposterProfileUrl);
      setText('reposter-headline', r.reposterTitle || 'Reposted onto feed');
      if ($('reposter-avatar')) $('reposter-avatar').src = sanitizeMediaUrl(r.reposterAvatarUrl) || blankAvatar(32);
      show($('reposter-comment-box'), !!(r.isQuoteRepost && r.reposterComment));
      if (r.isQuoteRepost && r.reposterComment) setText('reposter-comment-text', `"${r.reposterComment}"`);
    } else if (eng?.actorName) {
      show($('repost-card'), true);
      const labelMap = { like: 'LIKED BY', reaction: 'REACTED BY', comment: 'COMMENTED BY' };
      if (badge) { badge.textContent = labelMap[eng.type] || 'ENGAGEMENT'; badge.className = 'badge badge-repost'; }
      setText('reposter-name-link', eng.actorName); applyExternalLink($('reposter-name-link'), eng.actorProfileUrl);
      setText('reposter-headline', eng.rawLabel || 'Engaged with this post');
      if ($('reposter-avatar')) $('reposter-avatar').src = blankAvatar(32);
      show($('reposter-comment-box'), false);
    } else show($('repost-card'), false);

    const safeImg = post.media?.hasImage ? sanitizeMediaUrl(post.media.imageUrl) : '';
    const thumb = $('post-image-thumb'), imgBadge = $('image-value-badge');
    show($('image-context-card'), !!safeImg);
    if (safeImg) {
      show(thumb, true); if (thumb) thumb.src = safeImg;
      if (imgBadge) { imgBadge.textContent = 'Evaluating...'; imgBadge.className = 'badge'; }
    } else { thumb?.removeAttribute('src'); if (imgBadge) imgBadge.textContent = ''; }
    setText('image-description', ''); setText('image-insight-text', ''); show($('image-insight-box'), false);

    setText('raw-post-content', post.postText || '(No text content)');
    renderEmails(post);
    renderCompanyJobs(post);
    triggerAIAnalysis(post, false, false);
  }

  // ── EMAILS & COMPANY JOBS ──────────────────────────────────────────────────
  function renderEmailChips(list) {
    const box = $('explicit-emails-list');
    if (!box) return;
    box.innerHTML = '';
    show($('explicit-emails-section'), list.length > 0);
    list.forEach(em => {
      const chip = document.createElement('span');
      chip.className = 'email-chip'; chip.textContent = em; chip.title = 'Click to copy';
      chip.addEventListener('click', () => copyToClipboard(em, chip));
      box.appendChild(chip);
    });
  }

  async function renderEmails(post) {
    const reqId = ++emailSearchRequestId, found = post.emails?.foundInPost || [];
    renderEmailChips(found);
    const hasDork = applyExternalLink($('btn-google-dork'), post.links?.googleContactDork, { hideWhenInvalid: true });
    const hasHunter = applyExternalLink($('btn-hunter'), post.links?.hunterSearch, { hideWhenInvalid: true });
    show($('email-actions-row'), hasDork || hasHunter);
    show($('email-search-status'), true);

    if (found.length > 0) {
      setText('email-status-text', `✓ Verified in post (${found.length} found)`);
      setText('bento-email-status', `Found (${found.length})`);
      if ($('outreach-email-body')?.value.trim()) syncGmailHref();
      return;
    }
    setText('email-status-text', '🔍 Searching company website & MX records (no guessing)...');
    setText('bento-email-status', 'Scanning...');
    try {
      const res = await chrome.runtime.sendMessage({ type: 'FIND_VERIFIED_EMAIL', post });
      if (reqId !== emailSearchRequestId || currentPost?.id !== post.id || currentPost?.isPromotedAd) return;
      const discovered = res?.emails || [];
      if (discovered.length > 0) {
        if (!post.emails) post.emails = { foundInPost: [], verified: [], status: 'found', permutations: [] };
        post.emails.foundInPost = discovered;
        renderEmailChips(discovered);
        setText('email-status-text', `✓ Found ${discovered.length} verified email(s) on ${res.domain}${res.mxValid ? ` • MX: ${res.mxProvider || 'Active'}` : ''}`);
        setText('bento-email-status', `Found (${discovered.length})`);
        if ($('outreach-email-body')?.value.trim()) syncGmailHref();
      } else {
        setText('bento-email-status', res?.mxValid ? 'MX Active' : 'None');
        setText('email-status-text', res?.mxValid
          ? `No public email found on ${res.domain} (MX active${res.mxProvider ? `: ${res.mxProvider}` : ''}). Use Google/Hunter below.`
          : 'No verified email found in post or public company site.');
      }
    } catch (e) {
      if (reqId === emailSearchRequestId && currentPost?.id === post.id && !currentPost?.isPromotedAd) {
        setText('email-status-text', 'No verified email found in post.');
        setText('bento-email-status', 'None');
      }
    }
  }

  let companyJobsRequestId = 0;

  async function renderCompanyJobs(post) {
    const reqId = ++companyJobsRequestId;
    const author = post.author || {};
    const companyName = (author.parsedCompany || post.jobCard?.company || (author.isCompanyPage ? author.name : '') || '').trim();
    if (!companyName) { show($('jobs-card'), false); return; }
    show($('jobs-card'), true);
    setText('jobs-company-name', companyName);
    setText('jobs-company-domain', author.resolvedDomain || window.ColdMailUtils?.inferCompanyDomain(companyName) || 'Domain not specified');
    const a = applyExternalLink($('btn-company-jobs-tab'), post.links?.companyJobsTab, { hideWhenInvalid: true });
    const b = applyExternalLink($('btn-linkedin-jobs'), post.links?.linkedinJobs, { hideWhenInvalid: true });
    const c = applyExternalLink($('btn-google-jobs'), post.links?.googleJobs, { hideWhenInvalid: true });
    show($('jobs-cta-box'), true);

    const listEl = $('jobs-discovered-list');
    const feedBadge = $('jobs-company-feed-count');
    show(feedBadge, false);
    if (listEl) { listEl.innerHTML = ''; show(listEl, false); }
    setText('jobs-auto-status', 'Auto-scanning company career pages & feed history...');

    try {
      const res = await chrome.runtime.sendMessage({ type: 'SCAN_COMPANY_JOBS', post });
      if (reqId !== companyJobsRequestId || currentPost?.id !== post.id) return;
      const roles = Array.isArray(res?.discoveredRoles) ? res.discoveredRoles : [];
      const pages = Array.isArray(res?.careerPages) ? res.careerPages : [];
      const postsCount = Number(res?.companyPostsCount) || 0;
      const recentPosts = Array.isArray(res?.recentCompanyPosts) ? res.recentCompanyPosts : [];

      if (feedBadge && postsCount > 1) {
        feedBadge.textContent = `Seen ${postsCount}× in feed`;
        show(feedBadge, true);
      }

      if (listEl) {
        const itemsHtml = [];
        roles.slice(0, 4).forEach(r => {
          const safe = sanitizeExternalUrl(r.url);
          if (safe) itemsHtml.push(`<a href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer" class="job-role-chip"><span class="job-role-chip-title">${escapeHtml(r.title)}</span><span class="job-role-chip-tag">Open Role</span></a>`);
        });
        pages.slice(0, 2).forEach(pUrl => {
          const safe = sanitizeExternalUrl(pUrl);
          if (safe) itemsHtml.push(`<a href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer" class="job-role-chip"><span class="job-role-chip-title">${escapeHtml(pUrl.replace(/^https?:\/\//, ''))}</span><span class="job-role-chip-tag">Careers Page</span></a>`);
        });
        recentPosts.filter(rp => rp.id !== post.id).slice(0, 3).forEach(rp => {
          const safe = sanitizeExternalUrl(rp.postUrl);
          const age = formatLeadPostTime({ postedAt: rp.postedAt }).elapsedLabel;
          const label = `${rp.authorName || 'Post'} (${age})`;
          if (safe) itemsHtml.push(`<a href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer" class="job-role-chip"><span class="job-role-chip-title">${escapeHtml(label)}</span><span class="job-role-chip-tag">Feed Post</span></a>`);
        });
        listEl.innerHTML = itemsHtml.join('');
        show(listEl, itemsHtml.length > 0);
      }

      if (roles.length > 0) {
        setText('jobs-auto-status', `Found ${roles.length} active role(s) on ${res.domain || companyName}${postsCount > 1 ? ` · ${postsCount} posts in feed` : ''}.`);
      } else if (pages.length > 0) {
        setText('jobs-auto-status', `Career page detected on ${res.domain || companyName}${postsCount > 1 ? ` · ${postsCount} posts in feed` : ''}.`);
      } else if (postsCount > 1) {
        setText('jobs-auto-status', `${companyName} appeared ${postsCount} times in your feed.`);
      } else {
        setText('jobs-auto-status', a || b || c ? `No public career page roles detected on ${res?.domain || companyName}; use LinkedIn/Google below.` : 'No career links found.');
      }
    } catch (e) {
      setText('jobs-auto-status', 'Check company openings via LinkedIn or Google:');
    }
  }

  function syncHubModelSelect() {
    const src = $('select-model'), dst = $('hub-model-select');
    if (!src || !dst) return;
    dst.innerHTML = src.innerHTML;
    dst.value = src.value;
  }

  async function refreshApiHubQuota() {
    const btn = $('btn-hub-refresh');
    if (btn) { btn.disabled = true; btn.textContent = 'Refreshing...'; }
    try {
      const res = await chrome.runtime.sendMessage({ type: 'GET_QUOTA_STATUS' });
      if (res?.quota) {
        updateQuotaPill(res.quota);
        renderApiHub(res.quota);
      } else {
        renderApiHub(null);
      }
    } catch (e) {
      renderApiHub(null);
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Refresh Quota'; }
    }
  }

  function renderApiHub(snap) {
    syncHubModelSelect();
    const listEl = $('hub-keys-list');
    if (!snap || !snap.totalKeys) {
      setText('hub-keys-total', '0 keys');
      setText('hub-keys-healthy', 'No Keys');
      setText('hub-current-usage', '-- / --');
      if (listEl) listEl.innerHTML = '<div class="hub-empty">No API keys configured yet. Add one in Settings to enable Gemini AI.</div>';
      return;
    }
    const perKey = Array.isArray(snap.perKey) ? snap.perKey : [];
    const healthyCount = perKey.filter(k => !k.exhausted).length;
    const coolingCount = perKey.length - healthyCount;
    const cur = snap.current || { rpmUsed: 0, rpmLimit: snap.limits?.rpm || 0, rpdUsed: 0, rpdLimit: snap.limits?.rpd || 0 };
    setText('hub-keys-total', `${snap.totalKeys} key${snap.totalKeys === 1 ? '' : 's'}`);
    setText('hub-keys-healthy', coolingCount > 0 ? `${healthyCount} ok · ${coolingCount} cool` : `${healthyCount} healthy`);
    setText('hub-current-usage', `${cur.rpmUsed}/${cur.rpmLimit} · ${cur.rpdUsed}/${cur.rpdLimit}`);
    if (snap.model && $('hub-model-select')) {
      const hubSel = $('hub-model-select');
      if (![...hubSel.options].some(o => o.value === snap.model)) hubSel.add(new Option(snap.model, snap.model));
      hubSel.value = snap.model;
    }
    if (!listEl) return;
    listEl.innerHTML = perKey.map((k) => {
      const isActive = k.index === snap.activeKeyIndex;
      const statusBadge = k.cooldownSeconds > 0
        ? `<span class="badge" style="background:var(--amber-soft);color:#fcd34d;border-color:rgba(245,158,11,0.3);">Cool ${k.cooldownSeconds}s</span>`
        : k.exhausted
          ? '<span class="badge" style="background:var(--red-soft);color:#fca5a5;border-color:rgba(239,68,68,0.3);">Daily Limit</span>'
          : isActive
            ? '<span class="badge badge-useful">Active</span>'
            : '<span class="badge badge-intent">Healthy</span>';
      return `<div class="hub-key-row${isActive ? ' is-active' : ''}">
        <div>
          <span class="hub-key-hint">Key #${k.index + 1} (${escapeHtml(k.keyHint || '••••')})</span>
          <div class="hub-key-metrics">RPM ${k.rpmUsed}/${k.rpmLimit} &middot; RPD ${k.rpdUsed}/${k.rpdLimit}</div>
        </div>
        ${statusBadge}
      </div>`;
    }).join('');
  }

  function updateQuotaPill(snap) {
    const pill = $('quota-pill');
    if (!pill) return;
    if (!snap || !snap.totalKeys) {
      pill.textContent = 'API: No Key';
      pill.style.background = 'rgba(255, 255, 255, 0.05)';
      pill.title = 'Add a Gemini API key in Settings';
      return;
    }
    const cur = snap.current || { rpdUsed: 0, rpdLimit: snap.limits?.rpd || 0, rpmUsed: 0, rpmLimit: snap.limits?.rpm || 0 };
    const shortModel = String(snap.model || '').replace(/^gemini-/, 'g-').replace(/-preview$/, '');
    const allExhausted = Array.isArray(snap.perKey) && snap.perKey.length > 0 && snap.perKey.every(k => k.exhausted);
    pill.textContent = `${shortModel} • ${cur.rpdUsed}/${cur.rpdLimit}`;
    pill.style.background = allExhausted ? 'rgba(239, 68, 68, 0.2)' : 'rgba(99, 102, 241, 0.14)';
    pill.style.borderColor = allExhausted ? 'rgba(248, 113, 113, 0.35)' : 'rgba(99, 102, 241, 0.32)';
    pill.style.color = allExhausted ? '#fca5a5' : '';
    pill.title = `Model: ${snap.model} | Key ${(snap.activeKeyIndex || 0) + 1}/${snap.totalKeys} | RPM: ${cur.rpmUsed}/${cur.rpmLimit} | RPD: ${cur.rpdUsed}/${cur.rpdLimit}${allExhausted ? ' (Cooldown active)' : ''}`;
  }

  // ── AI ANALYSIS ────────────────────────────────────────────────────────────
  async function triggerAIAnalysis(post, force = false, generateAI = false) {
    const reqId = ++analysisRequestId;
    const genBtn = $('btn-generate-ai');
    const setGenBtnLabel = (txt) => {
      if (!genBtn) return;
      const lbl = genBtn.querySelector('.btn-label');
      if (lbl) lbl.textContent = txt;
      else genBtn.textContent = txt;
    };
    if (genBtn && generateAI) { genBtn.disabled = true; setGenBtnLabel('Generating...'); }
    show($('ai-loading'), true); show($('ai-results'), false); show($('outreach-card'), false); show($('ai-hook-block'), false);
    setStatus($('ai-status-indicator'), generateAI ? 'Generating AI...' : 'Loading Radar...', '#60a5fa');
    try {
      const response = await chrome.runtime.sendMessage({ type: 'ANALYZE_POST', post, force, generateAI });
      if (reqId !== analysisRequestId || currentPost?.id !== post.id) return;
      if (response?.quotaSnapshot) {
        updateQuotaPill(response.quotaSnapshot);
        if (response.quotaSnapshot.model && $('select-model')) {
          const sel = $('select-model');
          if ([...sel.options].some(o => o.value === response.quotaSnapshot.model)) sel.value = response.quotaSnapshot.model;
          syncHubModelSelect();
        }
      }
      if (!response?.success || !response.analysis) throw new Error(response?.error || 'AI analysis failed');
      const analysis = response.analysis;
      if (analysis.isAd || response.isAd) { showPromotedAdState(); return; }

      setIntentPill(analysis.intent || 'General Update');
      let summaryHtml = escapeHtml(analysis.summary || 'Summary unavailable.');
      if (response.source === 'heuristic') {
        if (response.geminiError) {
          summaryHtml += `<div style="margin-top:6px; font-size:10px; color:#fca5a5;">Gemini AI error (${escapeHtml(response.geminiError)}) — showing Smart Radar fallback.</div>`;
        } else if (response.hasKey === false) {
          summaryHtml += `<div style="margin-top:6px; font-size:10px; color:#a5b4fc;">Add your Gemini API key in Settings to enable AI generation.</div>`;
        }
      }
      if ($('ai-summary')) {
        $('ai-summary').innerHTML = summaryHtml;
      }

      if (genBtn) {
        genBtn.disabled = false;
        setGenBtnLabel(response.source === 'gemini' ? 'Re-Generate' : 'Generate AI');
        genBtn.title = response.source === 'gemini'
          ? `Saved Gemini AI output (${response.model || 'gemini'}). Click to re-generate.`
          : 'Generate Gemini AI analysis & outreach for this post';
      }

      const ul = $('ai-takeaways');
      if (ul) { ul.innerHTML = ''; (analysis.keyTakeaways || []).forEach(t => { const li = document.createElement('li'); li.textContent = t; ul.appendChild(li); }); }
      show($('ai-hook-block'), !!(analysis.coldOutreachAngle && $('ai-hook-text')));
      if (analysis.coldOutreachAngle) setText('ai-hook-text', analysis.coldOutreachAngle);

      show($('ai-loading'), false); show($('ai-results'), true);
      setStatus($('ai-status-indicator'), response.source === 'gemini' ? `✨ Gemini AI${response.cached ? ' (Saved)' : ''}` : '⚡ Smart Radar', '#34d399');
      renderFitAndSkills(analysis);
      renderTailoredResume(analysis);
      renderOutreach(analysis, post);
      renderAIImageResult(post, analysis.imageAnalysis);
    } catch (err) {
      if (reqId !== analysisRequestId || currentPost?.id !== post.id) return;
      if (genBtn) { genBtn.disabled = false; setGenBtnLabel('Generate AI'); }
      console.warn('[ColdMail] AI analysis error:', err);
      setIntentPill('General Update'); show($('ai-loading'), false); show($('ai-results'), true);
      setStatus($('ai-status-indicator'), 'Error', '#b24020');
      if ($('ai-summary')) $('ai-summary').innerHTML = `<span style="color:#fca5a5;">Analysis error: ${escapeHtml(err.message)}</span><br><small>Configure your Gemini API Key in Settings (⚙) to enable full AI.</small>`;
      if ($('ai-takeaways')) $('ai-takeaways').innerHTML = '';
      renderAIImageResult(post, null, true);

      const senderName = $('input-user-name')?.value?.trim() || '', signOff = senderName ? `Best regards,\n${senderName}` : 'Best regards,';
      const firstName = post.author?.name?.split(' ')[0] || 'there';
      renderOutreach(isCompanyPagePost(post) ? {
        linkedinNote: '', linkedinDM: '',
        emailSubject: post.jobCard?.title ? `Application for ${post.jobCard.title}` : `Re: ${post.author?.name || 'Company'} post`,
        emailBody: (post.emails?.foundInPost?.length || post.jobCard) ? `Hi ${post.author?.name || 'Hiring'} Team,\n\nI came across your recent post on LinkedIn and would love to apply / share my profile.\n\n${signOff}` : '',
        targetForOutreach: { name: post.author?.name || '', reason: 'Company page' }
      } : {
        linkedinNote: `Hi ${firstName}, your recent post caught my attention — would love to connect.`,
        linkedinDM: `Hi ${firstName}, I came across your recent post and found it really relevant. Would love to connect.`,
        emailSubject: 'Your LinkedIn post — wanted to reach out',
        emailBody: `Hi ${firstName},\n\nI came across your recent post on LinkedIn and wanted to reach out.\n\nWould love to connect!\n\n${signOff}`,
        targetForOutreach: { name: post.author?.name || '', reason: 'Post author' }
      }, post);
    }
  }

  function renderAIImageResult(post, img, isError = false) {
    const card = $('image-context-card'), badge = $('image-value-badge'), insightBox = $('image-insight-box');
    if (!card || card.classList.contains('hidden')) return;
    if (isError || !img) {
      if (badge) { badge.textContent = isError ? 'Analysis Unavailable' : 'Image Attached'; badge.className = 'badge badge-decorative'; }
      setText('image-description', isError ? 'Could not analyze attached image.' : 'Visual analysis unavailable for this post.');
      setText('image-insight-text', ''); show(insightBox, false); return;
    }
    if (!post.media?.hasImage) return;
    const desc = (img.description || '').trim(), insight = (img.insight || '').trim();
    if (img.hasImage === false && !desc && !insight) { show(card, false); show(insightBox, false); return; }
    if (badge) { badge.textContent = img.isValuableContext ? 'Valuable Context' : 'Generic / Decorative'; badge.className = img.isValuableContext ? 'badge badge-useful' : 'badge badge-decorative'; }
    setText('image-description', desc); setText('image-insight-text', insight); show(insightBox, !!insight);
  }

  // ── OUTREACH ───────────────────────────────────────────────────────────────
  function isCompanyPagePost(post) {
    const a = post?.author || {}, url = a.profileUrl || '';
    return !!(a.isCompanyPage || ((url.includes('/company/') || url.includes('/showcase/')) && !url.includes('/in/')));
  }

  function updateNoteCharCount(len) {
    setStatus($('note-char-count'), `${len}/300 chars`, len > 280 ? '#f87171' : len > 240 ? '#fbbf24' : '#a1a1aa');
    const fill = $('note-char-meter-fill');
    if (fill) {
      fill.style.width = `${Math.min(100, Math.round((len / 300) * 100))}%`;
      fill.className = `char-meter-fill${len > 280 ? ' char-danger' : len > 240 ? ' char-warn' : ''}`;
    }
  }

  function clearOutreachLinkedin() {
    show($('otab-btn-linkedin'), false); show($('otab-linkedin'), false);
    const box = $('outreach-linkedin-text');
    if (box) { box.value = ''; box.removeAttribute('maxlength'); delete box.dataset.mode; }
    setText('note-char-count', '');
  }

  function clearOutreachEmail() {
    show($('otab-btn-email'), false); show($('otab-email'), false);
    if ($('outreach-email-subject')) $('outreach-email-subject').value = '';
    if ($('outreach-email-body')) $('outreach-email-body').value = '';
    if ($('btn-open-gmail')) { $('btn-open-gmail').href = '#'; show($('btn-open-gmail'), false); }
  }

  function renderOutreach(analysis, post) {
    const isCompanyPage = isCompanyPagePost(post);
    const isFirstDegree = /^1st$/i.test((post.author?.connectionDegree || '').trim());
    const rawNote = (analysis.linkedinNote || '').trim(), rawDM = (analysis.linkedinDM || '').trim(), rawEmailBody = (analysis.emailBody || '').trim();
    const hasLinkedin = !isCompanyPage && (rawNote.length > 5 || rawDM.length > 5), hasEmail = rawEmailBody.length > 5;
    const seen = new Set();
    const hiringLinks = isCompanyPage ? [
      ['View Attached Job on LinkedIn', post.jobCard?.url, 'job-link-btn linkedin-btn'],
      ['View Company Jobs Page', post.links?.companyJobsTab, 'job-link-btn company-jobs-btn'],
      ['Search Latest LinkedIn Jobs', post.links?.linkedinJobs, 'job-link-btn linkedin-btn'],
      ['Google Hiring Radar', post.links?.googleJobs, 'job-link-btn google-btn']
    ].reduce((acc, [label, url, cls]) => {
      const safe = sanitizeExternalUrl(url);
      if (safe && !seen.has(safe)) { seen.add(safe); acc.push({ label, url: safe, cls }); }
      return acc;
    }, []) : [];

    if (!hasLinkedin && !hasEmail && hiringLinks.length === 0) {
      clearOutreachLinkedin(); clearOutreachEmail(); show($('outreach-hiring-links'), false);
      if ($('outreach-hiring-links-list')) $('outreach-hiring-links-list').innerHTML = '';
      show($('outreach-card'), false); return;
    }

    show($('outreach-card'), true);
    const targetName = analysis.targetForOutreach?.name || post.author?.name || '';
    const hasTarget = !!targetName && targetName !== 'LinkedIn Member';
    show($('outreach-target-banner'), hasTarget);
    if (hasTarget) setText('outreach-target-name', targetName);

    const btnLi = $('otab-btn-linkedin'), liBox = $('outreach-linkedin-text'), btnConnect = $('btn-send-connect');
    const setLiTabLabel = (txt) => {
      if (!btnLi) return;
      const lbl = btnLi.querySelector('.otab-label');
      if (lbl) lbl.textContent = txt;
      else btnLi.textContent = txt;
    };
    if (hasLinkedin && btnLi && liBox) {
      show(btnLi, true);
      const hasProfileUrl = !!sanitizeExternalUrl(post.author?.profileUrl) && /linkedin\.com\/in\//i.test(post.author?.profileUrl || '');
      if (isFirstDegree) {
        setLiTabLabel('LI DM (1st)'); liBox.dataset.mode = 'dm'; liBox.removeAttribute('maxlength');
        liBox.value = rawDM || rawNote;
        setStatus($('note-char-count'), '1st connection — no char limit', '#059669');
        if (btnConnect) { btnConnect.dataset.action = 'dm'; btnConnect.textContent = 'Send DM'; show(btnConnect, hasProfileUrl); }
      } else {
        setLiTabLabel('LI Note'); liBox.dataset.mode = 'note'; liBox.setAttribute('maxlength', '300');
        liBox.value = (rawNote || rawDM).substring(0, 300); updateNoteCharCount(liBox.value.length);
        if (btnConnect) { btnConnect.dataset.action = 'connect'; btnConnect.textContent = 'Send Connect'; show(btnConnect, hasProfileUrl); }
      }
    } else clearOutreachLinkedin();

    if (hasEmail) {
      show($('otab-btn-email'), true);
      if ($('outreach-email-subject')) $('outreach-email-subject').value = analysis.emailSubject || 'Reaching out re: your LinkedIn post';
      if ($('outreach-email-body')) $('outreach-email-body').value = rawEmailBody;
      syncGmailHref();
    } else clearOutreachEmail();

    const linksWrap = $('outreach-hiring-links'), linksList = $('outreach-hiring-links-list');
    if (hiringLinks.length > 0 && linksWrap && linksList) {
      linksList.innerHTML = '';
      hiringLinks.forEach(({ label, url, cls }) => {
        const a = document.createElement('a');
        a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.className = cls; a.textContent = label;
        linksList.appendChild(a);
      });
      const descEl = linksWrap.querySelector('.jobs-cta-desc');
      if (descEl) descEl.textContent = isCompanyPage ? 'Company page — apply via Email or official Hiring Links:' : 'Direct Apply & Hiring Links:';
      show(linksWrap, true);
    } else { show(linksWrap, false); if (linksList) linksList.innerHTML = ''; }

    if (!hasLinkedin && !hasEmail) {
      show($('outreach-tabs'), false); show($('otab-linkedin'), false); show($('otab-email'), false);
    } else {
      show($('outreach-tabs'), true);
      const isEmailActive = $('otab-btn-email')?.classList.contains('active');
      activateOutreachTab((isEmailActive && hasEmail) || !hasLinkedin ? 'email' : 'linkedin');
    }
  }

  // ── SAVED LEADS MANAGEMENT ─────────────────────────────────────────────────
  async function loadSavedLeads() {
    if (!chrome.storage?.local) return;
    try {
      const data = await chrome.storage.local.get(['savedLeads']);
      allSavedLeads = Array.isArray(data.savedLeads) ? data.savedLeads : [];
      updateLeadsBadge(); updateLeadsActionButtons();
    } catch (e) { console.warn('[ColdMail] Failed to load saved leads:', e); }
  }

  function updateLeadsBadge() {
    setText('leads-count-badge', String(allSavedLeads.length));
    updateLeadsSummaryBar();
  }

  function updateLeadsSummaryBar() {
    setText('leads-stat-total', String(allSavedLeads.length));
    setText('leads-stat-email', String(allSavedLeads.filter(l => l.verifiedEmails?.length > 0).length));
    setText('leads-stat-highfit', String(allSavedLeads.filter(l => Number(l.fitScore) >= 8).length));
  }

  function updateLeadsActionButtons(filteredCount = null) {
    const count = filteredCount !== null ? filteredCount : getFilteredLeads().length;
    const exportBtn = $('btn-export-csv'), clearBtn = $('btn-clear-leads');
    if (exportBtn) { exportBtn.disabled = count === 0; exportBtn.title = count === 0 ? 'No leads available to export' : 'Export visible leads to CSV'; }
    if (clearBtn) clearBtn.disabled = isModifyingLeads || allSavedLeads.length === 0;
  }

  function getFilteredLeads() {
    const q = ($('leads-search')?.value || '').trim().toLowerCase();
    const filter = $('leads-filter-intent')?.value || 'all', sortBy = $('leads-sort')?.value || 'newest';
    const list = allSavedLeads.filter(l => {
      if (filter === 'hiring' && !/hiring|job/i.test(l.intent || '')) return false;
      if (filter === 'announcement' && !/announcement/i.test(l.intent || '')) return false;
      if (filter === 'has-email' && !(l.verifiedEmails?.length > 0)) return false;
      return !q || [l.authorName, l.authorTitle, l.company, l.intent, ...(l.verifiedEmails || [])].join(' ').toLowerCase().includes(q);
    });
    if (sortBy === 'fit') list.sort((a, b) => (Number(b.fitScore) || 0) - (Number(a.fitScore) || 0) || (new Date(b.savedAt || 0) - new Date(a.savedAt || 0)));
    else if (sortBy === 'company') list.sort((a, b) => (a.company || '').localeCompare(b.company || ''));
    else if (sortBy === 'author') list.sort((a, b) => (a.authorName || '').localeCompare(b.authorName || ''));
    else list.sort((a, b) => new Date(b.savedAt || 0) - new Date(a.savedAt || 0));
    return list;
  }

  function renderUploadedResumes() {
    const heading = $('base-resumes-heading');
    if (heading) heading.textContent = baseResumes.length ? `Base Resumes (${baseResumes.length})` : 'Base Resumes';
    const box = $('uploaded-resumes-list');
    if (!box) return;
    if (!baseResumes.length) {
      box.innerHTML = '<div style="font-size:11px; color:var(--muted);">No base resumes uploaded yet.</div>';
      return;
    }
    box.innerHTML = '';
    baseResumes.forEach((r, idx) => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex; justify-content:space-between; align-items:center; background:var(--bg); border:1px solid var(--border); border-radius:6px; padding:5px 8px; font-size:11px; color:var(--text-secondary);';
      row.innerHTML = `<span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">📄 ${escapeHtml(r.name)} (${Math.round((r.text?.length || 0) / 100) / 10}k chars)</span><button type="button" class="copy-icon-btn" data-del-resume="${idx}">Remove</button>`;
      row.querySelector('[data-del-resume]')?.addEventListener('click', async () => {
        baseResumes.splice(idx, 1);
        renderUploadedResumes();
        if (chrome.storage?.local) await chrome.storage.local.set({ baseResumes }).catch(() => {});
      });
      box.appendChild(row);
    });
  }

  function renderFitAndSkills(analysis) {
    const block = $('ai-fit-block');
    if (!block) return;
    const hasFit = analysis?.fitScore != null || analysis?.directSkills?.length || analysis?.expectedSkills?.length;
    show(block, !!hasFit);
    if (!hasFit) return;
    const score = analysis.fitScore != null ? Number(analysis.fitScore) : null;
    const badge = $('ai-fit-score-badge');
    const tierClass = score == null ? '' : score >= 8 ? 'fit-high' : score >= 5 ? 'fit-mid' : 'fit-low';
    const pct = score != null ? `${Math.max(0, Math.min(100, score * 10))}%` : '0%';
    $('ai-card')?.classList.toggle('high-fit', score != null && score >= 8);
    setText('bento-fit-value', score != null ? `${score}/10` : '-/10');
    const bentoFill = $('bento-fit-meter-fill');
    if (bentoFill) { bentoFill.style.width = pct; bentoFill.className = `fit-meter-fill ${tierClass}`.trim(); }
    const aiFill = $('ai-fit-meter-fill');
    if (aiFill) { aiFill.style.width = pct; aiFill.className = `fit-meter-fill ${tierClass}`.trim(); }
    if (badge) {
      badge.textContent = score != null ? `${score}/10` : '-/10';
      if (score >= 8) { badge.style.background = 'rgba(16, 185, 129, 0.18)'; badge.style.color = '#34d399'; }
      else if (score >= 5) { badge.style.background = 'rgba(245, 158, 11, 0.18)'; badge.style.color = '#fbbf24'; }
      else { badge.style.background = 'rgba(239, 68, 68, 0.18)'; badge.style.color = '#f87171'; }
    }
    setText('ai-fit-reason', (analysis.isLowSignalOrBait ? '⚠️ Possible engagement bait. ' : '') + (analysis.fitReason || ''));
    const gapEl = $('ai-gap-strategy');
    show(gapEl, !!analysis.gapStrategy);
    if (analysis.gapStrategy && gapEl) gapEl.textContent = `Bridge Strategy: ${analysis.gapStrategy}`;
    const chipsEl = $('ai-skills-match');
    if (chipsEl) {
      chipsEl.innerHTML = '';
      const addChip = (label, bg, fg) => {
        const s = document.createElement('span');
        s.className = 'badge';
        s.style.cssText = `background:${bg}; color:${fg}; font-size:10px;`;
        s.textContent = label;
        chipsEl.appendChild(s);
      };
      (analysis.directSkills || []).slice(0, 8).forEach(sk => addChip(`Direct: ${sk}`, 'rgba(99, 102, 241, 0.16)', '#a5b4fc'));
      (analysis.expectedSkills || []).slice(0, 8).forEach(sk => addChip(`Expected: ${sk}`, 'rgba(167, 139, 250, 0.16)', '#c4b5fd'));
    }
  }

  function formatResumePlainText(tr) {
    if (!tr) return '';
    const name = $('input-user-name')?.value?.trim() || 'Candidate';
    const headline = $('input-user-headline')?.value?.trim() || tr.targetRole || '';
    const loc = $('input-user-location')?.value?.trim() || '';
    const portfolio = $('input-user-portfolio')?.value?.trim() || '';
    const lines = [name, [headline, loc, portfolio].filter(Boolean).join(' | '), ''];
    if (tr.summary) lines.push('SUMMARY', tr.summary, '');
    if (tr.highlightedSkills?.length) lines.push('SKILLS', tr.highlightedSkills.join(', '), '');
    if (tr.tailoredExperience?.length) {
      lines.push('EXPERIENCE');
      tr.tailoredExperience.forEach(e => {
        lines.push(`${e.role}${e.company ? ` @ ${e.company}` : ''}${e.duration ? ` (${e.duration})` : ''}`);
        (e.bullets || []).forEach(b => lines.push(`- ${b}`));
        lines.push('');
      });
    }
    if (tr.tailoredProjects?.length) {
      lines.push('PROJECTS');
      tr.tailoredProjects.forEach(p => {
        lines.push(`${p.name}${p.tech ? ` [${p.tech}]` : ''}`);
        (p.bullets || []).forEach(b => lines.push(`- ${b}`));
        lines.push('');
      });
    }
    if (tr.education) lines.push('EDUCATION', tr.education);
    return lines.join('\n').trim();
  }

  function downloadTailoredResumeHtml(tr) {
    const name = escapeHtml($('input-user-name')?.value?.trim() || 'Resume');
    const headline = escapeHtml($('input-user-headline')?.value?.trim() || tr.targetRole || '');
    const loc = escapeHtml($('input-user-location')?.value?.trim() || '');
    const portfolio = escapeHtml($('input-user-portfolio')?.value?.trim() || '');
    const expHtml = (tr.tailoredExperience || []).map(e => `<h3>${escapeHtml(e.role)} ${e.company ? `@ ${escapeHtml(e.company)}` : ''} <small>${escapeHtml(e.duration || '')}</small></h3><ul>${(e.bullets || []).map(b => `<li>${escapeHtml(b)}</li>`).join('')}</ul>`).join('');
    const projHtml = (tr.tailoredProjects || []).map(p => `<h3>${escapeHtml(p.name)} ${p.tech ? `<small>(${escapeHtml(p.tech)})</small>` : ''}</h3><ul>${(p.bullets || []).map(b => `<li>${escapeHtml(b)}</li>`).join('')}</ul>`).join('');
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${name} - ${escapeHtml(tr.targetRole || 'Tailored Resume')}</title><style>body{font-family:system-ui,sans-serif;max-width:780px;margin:32px auto;color:#111;line-height:1.45}h1{margin:0;font-size:22px}h2{font-size:13px;text-transform:uppercase;border-bottom:1px solid #cbd5e1;padding-bottom:3px;margin-top:18px}h3{font-size:13px;margin:10px 0 4px}small{font-weight:400;color:#475569}ul{margin:4px 0 8px 18px;padding:0}li{font-size:12.5px;margin-bottom:3px}@media print{body{margin:16px}}</style></head><body><h1>${name}</h1><div>${[headline, loc, portfolio].filter(Boolean).join(' | ')}</div>${tr.summary ? `<h2>Summary</h2><p>${escapeHtml(tr.summary)}</p>` : ''}${tr.highlightedSkills?.length ? `<h2>Skills</h2><p>${escapeHtml(tr.highlightedSkills.join(', '))}</p>` : ''}${expHtml ? `<h2>Experience</h2>${expHtml}` : ''}${projHtml ? `<h2>Projects</h2>${projHtml}` : ''}${tr.education ? `<h2>Education</h2><p>${escapeHtml(tr.education)}</p>` : ''}</body></html>`;
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8;' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `${(tr.targetRole || 'tailored-resume').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.html` });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function renderTailoredResume(analysis) {
    const card = $('tailored-resume-card'), body = $('tailored-resume-body'), tr = analysis?.tailoredResume;
    const hasContent = tr && (tr.summary || tr.highlightedSkills?.length || tr.tailoredExperience?.length || tr.tailoredProjects?.length);
    lastTailoredResume = hasContent ? tr : null;
    show(card, !!hasContent);
    if (!hasContent || !body) return;
    setText('tailored-resume-base', tr.baseResumeUsed || 'Profile-based');
    const parts = [];
    if (tr.targetRole) parts.push(`<div><strong>Target Role:</strong> ${escapeHtml(tr.targetRole)}</div>`);
    if (tr.summary) parts.push(`<p style="margin:6px 0;">${escapeHtml(tr.summary)}</p>`);
    if (tr.highlightedSkills?.length) parts.push(`<div style="margin:6px 0;"><strong>Skills:</strong> ${escapeHtml(tr.highlightedSkills.join(', '))}</div>`);
    if (tr.skillsAddedFromPost?.length) parts.push(`<div style="margin:6px 0; color:#93c5fd;"><strong>Added from Post:</strong> ${escapeHtml(tr.skillsAddedFromPost.join(', '))}</div>`);
    (tr.tailoredExperience || []).forEach(e => {
      parts.push(`<div style="margin-top:6px;"><strong>${escapeHtml(e.role)}</strong>${e.company ? ` @ ${escapeHtml(e.company)}` : ''}<ul style="margin:3px 0 0 16px; padding:0;">${(e.bullets || []).map(b => `<li>${escapeHtml(b)}</li>`).join('')}</ul></div>`);
    });
    (tr.tailoredProjects || []).forEach(p => {
      parts.push(`<div style="margin-top:6px;"><strong>${escapeHtml(p.name)}</strong>${p.tech ? ` (${escapeHtml(p.tech)})` : ''}<ul style="margin:3px 0 0 16px; padding:0;">${(p.bullets || []).map(b => `<li>${escapeHtml(b)}</li>`).join('')}</ul></div>`);
    });
    body.innerHTML = parts.join('');
  }

  function formatLeadPostTime(lead) {
    const raw = lead?.postedAt || lead?.savedAt;
    if (!raw) {
      if (lead?.postAgeText) return { dateLabel: lead.postAgeText, elapsedLabel: `${lead.postAgeText} ago` };
      return { dateLabel: 'Date unavailable', elapsedLabel: '--' };
    }
    const ts = Date.parse(raw);
    if (!Number.isFinite(ts)) {
      if (lead?.postAgeText) return { dateLabel: lead.postAgeText, elapsedLabel: `${lead.postAgeText} ago` };
      return { dateLabel: 'Date unavailable', elapsedLabel: '--' };
    }
    const d = new Date(ts);
    const datePart = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(d);
    const timePart = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(d);
    const dateLabel = `${datePart} · ${timePart}`;
    const diffMs = Math.max(0, Date.now() - ts);
    const totalMins = Math.floor(diffMs / 60000);
    let elapsedLabel = 'Just now';
    if (totalMins >= 1 && totalMins < 60) {
      elapsedLabel = `${totalMins}m ago`;
    } else if (totalMins >= 60 && totalMins < 1440) {
      const h = Math.floor(totalMins / 60);
      const m = totalMins % 60;
      elapsedLabel = m > 0 ? `${h}h ${m}m ago` : `${h}h ago`;
    } else if (totalMins >= 1440) {
      const days = Math.floor(totalMins / 1440);
      const remH = Math.floor((totalMins % 1440) / 60);
      elapsedLabel = remH > 0 ? `${days}d ${remH}h ago` : `${days}d ago`;
    }
    return { dateLabel, elapsedLabel };
  }

  function renderDigestBanner(digest) {
    const metaEl = $('digest-banner-meta');
    const gmailBtn = $('btn-open-digest-gmail');
    if (!metaEl) return;
    if (!digest || !Array.isArray(digest.items) || digest.items.length === 0) {
      metaEl.textContent = 'Coming soon — automated hourly reminders for unapplied jobs';
      show(gmailBtn, false);
      return;
    }
    const when = formatLeadPostTime({ postedAt: digest.generatedAt });
    const badge = digest.verified ? 'Dual-Model Verified' : 'Generated';
    metaEl.textContent = `${digest.items.length} unapplied job(s) · ${badge} · ${when.elapsedLabel}`;
    if (gmailBtn) {
      const to = encodeURIComponent(digest.toEmail || '');
      const su = encodeURIComponent(digest.subject || 'Radar Hourly Digest');
      const body = encodeURIComponent((digest.plainText || '').slice(0, 1800));
      gmailBtn.href = `https://mail.google.com/mail/?view=cm&fs=1&to=${to}&su=${su}&body=${body}`;
      show(gmailBtn, true);
    }
  }

  async function triggerHourlyDigestRun(btn, statusEl) {
    const orig = btn?.textContent || 'Run Digest';
    if (btn) { btn.disabled = true; btn.textContent = 'Running 2-Stage AI...'; }
    if (statusEl) statusEl.textContent = 'Stage 1 (Smart batch) + Stage 2 (Cross-check)...';
    try {
      const res = await chrome.runtime.sendMessage({ type: 'RUN_HOURLY_DIGEST' });
      if (!res?.success) throw new Error(res?.error || 'Digest run failed');
      if (res.count === 0) {
        if (statusEl) statusEl.textContent = res.message || 'No unapplied jobs pending.';
      } else {
        renderDigestBanner(res.digest);
        if (statusEl) {
          const delivered = res.webhookDelivered ? ' · Auto-sent via webhook' : ' · Ready in Email Digest';
          statusEl.textContent = `${res.count} job(s) compiled (${res.digest?.verified ? 'Cross-checked' : 'Fallback'})${delivered}`;
        }
      }
    } catch (e) {
      if (statusEl) statusEl.textContent = `Digest error: ${e.message}`;
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = orig; }
    }
  }

  async function exportJsonDatabase() {
    if (!chrome.storage?.local) return;
    const data = await chrome.storage.local.get(['savedLeads', 'companyJobsCache', 'digestHistory', 'latestDigest']);
    const payload = { exportedAt: new Date().toISOString(), version: '1.1.0', ...data };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `coldmail-db-${new Date().toISOString().slice(0, 10)}.json` });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function importJsonDatabase(e) {
    const file = e.target?.files?.[0];
    if (!file || !chrome.storage?.local) return;
    try {
      const parsed = JSON.parse(await file.text());
      const updates = {};
      if (Array.isArray(parsed.savedLeads)) {
        allSavedLeads = parsed.savedLeads;
        updates.savedLeads = parsed.savedLeads;
      }
      if (parsed.companyJobsCache && typeof parsed.companyJobsCache === 'object') updates.companyJobsCache = parsed.companyJobsCache;
      if (Array.isArray(parsed.digestHistory)) updates.digestHistory = parsed.digestHistory;
      if (parsed.latestDigest) { updates.latestDigest = parsed.latestDigest; renderDigestBanner(parsed.latestDigest); }
      await chrome.storage.local.set(updates);
      updateLeadsBadge();
      renderLeadsList();
      if ($('digest-run-status')) $('digest-run-status').textContent = `Imported ${allSavedLeads.length} lead(s) from JSON.`;
    } catch (err) {
      if ($('digest-run-status')) $('digest-run-status').textContent = `Import failed: ${err.message}`;
    } finally {
      if (e.target) e.target.value = '';
    }
  }

  function getAuthorInitials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return 'LI';
    return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
  }

  function renderLeadsList() {
    const container = $('leads-list');
    if (!container) return;
    updateLeadsSummaryBar();
    const items = getFilteredLeads();
    updateLeadsActionButtons(items.length);
    if (items.length === 0) {
      container.innerHTML = '<div class="card" style="text-align:center; color:var(--muted); font-size:12px; padding:24px; grid-column:1 / -1;">No matching leads captured yet. Scroll your LinkedIn feed to auto-capture leads.</div>';
      return;
    }
    container.innerHTML = '';
    const companyCounts = {};
    allSavedLeads.forEach(l => {
      const k = (l.company || '').trim().toLowerCase();
      if (k) companyCounts[k] = (companyCounts[k] || 0) + 1;
    });
    items.forEach(lead => {
      const card = document.createElement('div');
      card.className = 'lead-item';
      const safeProfile = sanitizeExternalUrl(lead.profileUrl), safePost = sanitizeExternalUrl(lead.postUrl);
      const hasNote = (lead.linkedinNote || '').trim().length > 0;
      const primaryEmail = lead.verifiedEmails?.[0] || '';
      const emailHtml = primaryEmail ? `<span class="badge badge-email lead-copy-email" title="Click to copy email">✉ ${escapeHtml(primaryEmail)}</span>` : '';
      const compKey = (lead.company || '').trim().toLowerCase();
      const compCount = compKey ? (companyCounts[compKey] || 0) : 0;
      const compCountHtml = compCount > 1 ? `<span class="badge lead-company-count-badge" title="Company appears ${compCount} times in your feed">${compCount}× in feed</span>` : '';
      const engHtml = lead.engagerName ? `<span class="badge badge-repost">${escapeHtml(lead.engagementType || 'engaged')}: ${escapeHtml(lead.engagerName)}</span>` : '';
      const authorHtml = safeProfile
        ? `<a class="lead-name" href="${escapeHtml(safeProfile)}" target="_blank" rel="noopener noreferrer">${escapeHtml(lead.authorName)}</a>`
        : `<span class="lead-name disabled-link">${escapeHtml(lead.authorName)}</span>`;
      const fitHtml = lead.fitScore != null ? `<span class="badge" style="background:${lead.fitScore >= 8 ? 'rgba(16,185,129,0.18)' : lead.fitScore >= 5 ? 'rgba(245,158,11,0.18)' : 'rgba(239,68,68,0.18)'}; color:${lead.fitScore >= 8 ? '#34d399' : lead.fitScore >= 5 ? '#fbbf24' : '#f87171'}; font-weight:700;">${lead.fitScore}/10</span>` : '';
      const timeInfo = formatLeadPostTime(lead);
      const summaryHtml = lead.summary ? `<p class="lead-summary-snippet">${escapeHtml(lead.summary)}</p>` : '';
      const rawPostText = (lead.postText || '').trim();
      const applyLinksHtml = (Array.isArray(lead.applyLinks) ? lead.applyLinks : [])
        .map(u => sanitizeExternalUrl(u))
        .filter(Boolean)
        .slice(0, 3)
        .map(u => `<a href="${escapeHtml(u)}" target="_blank" rel="noopener noreferrer" class="action-btn-link">Apply Link ↗</a>`)
        .join('');
      const expandedPostHtml = rawPostText
        ? `<div class="lead-expanded-body">${escapeHtml(rawPostText)}</div>`
        : `<div class="lead-expanded-body" style="color:var(--muted); font-style:italic;">Original post text was not captured for this older lead.</div>`;
      card.innerHTML = `
        <div class="lead-item-header">
          <div class="lead-author-wrap">
            <div class="lead-avatar" aria-hidden="true">${escapeHtml(getAuthorInitials(lead.authorName))}</div>
            <div class="lead-title-wrap">
              ${authorHtml}
              <div class="lead-meta">${escapeHtml(lead.authorTitle || '')}${lead.company ? ` @ <strong>${escapeHtml(lead.company)}</strong>` : ''}</div>
            </div>
          </div>
          <div class="lead-badges-top">${fitHtml}<span class="badge badge-intent">${escapeHtml(lead.intent || 'Update')}</span></div>
        </div>
        <div class="lead-time-strip">
          <span class="lead-time-date" title="Original Post Date">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
            ${escapeHtml(timeInfo.dateLabel)}
          </span>
          <span class="lead-elapsed-pill">${escapeHtml(timeInfo.elapsedLabel)}</span>
        </div>
        ${summaryHtml}
        <div class="lead-badges">${emailHtml}${compCountHtml}${engHtml}</div>
        <div class="lead-expanded-panel">
          <div class="lead-expanded-head">
            <span>Original LinkedIn Post</span>
            ${rawPostText ? '<button type="button" class="copy-pill-btn lead-copy-post">Copy Post</button>' : ''}
          </div>
          ${expandedPostHtml}
          <div class="lead-expanded-links">
            ${safePost ? `<a href="${escapeHtml(safePost)}" target="_blank" rel="noopener noreferrer" class="action-btn-link">Open Original Post ↗</a>` : ''}
            ${safeProfile ? `<a href="${escapeHtml(safeProfile)}" target="_blank" rel="noopener noreferrer" class="action-btn-link">Author Profile ↗</a>` : ''}
            ${applyLinksHtml}
          </div>
        </div>
        <div class="lead-actions">
          <select class="form-select compact-select lead-status-sel">
            ${['New', 'Applied', 'Connected', 'Replied', 'Interview', 'Skipped'].map(st => `<option value="${st}"${(lead.status || 'New') === st ? ' selected' : ''}>${st}</option>`).join('')}
          </select>
          <button type="button" class="copy-pill-btn lead-toggle-expand" aria-expanded="false">View Post</button>
          ${safePost ? `<a href="${escapeHtml(safePost)}" target="_blank" rel="noopener noreferrer" class="action-btn-link">Open Post</a>` : ''}
          ${hasNote ? '<button type="button" class="copy-pill-btn lead-copy-note">Copy Note</button>' : ''}
          <button type="button" class="copy-icon-btn lead-delete-btn">Delete</button>
        </div>`;
      const toggleExpand = () => {
        const isExpanded = card.classList.toggle('expanded');
        const btn = card.querySelector('.lead-toggle-expand');
        if (btn) {
          btn.textContent = isExpanded ? 'Hide Post' : 'View Post';
          btn.setAttribute('aria-expanded', String(isExpanded));
        }
      };
      card.addEventListener('click', (e) => {
        if (e.target.closest('a, button, select, option, input, .lead-copy-email, .lead-expanded-panel')) return;
        toggleExpand();
      });
      card.querySelector('.lead-toggle-expand')?.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleExpand();
      });
      if (rawPostText) card.querySelector('.lead-copy-post')?.addEventListener('click', (e) => copyToClipboard(rawPostText, e.currentTarget));
      if (primaryEmail) card.querySelector('.lead-copy-email')?.addEventListener('click', (e) => copyToClipboard(primaryEmail, e.currentTarget));
      card.querySelector('.lead-status-sel')?.addEventListener('change', async (e) => {
        const status = e.target.value;
        lead.status = status;
        await chrome.runtime.sendMessage({ type: 'UPDATE_LEAD_STATUS', leadId: lead.id, status }).catch(() => {});
      });
      if (hasNote) card.querySelector('.lead-copy-note')?.addEventListener('click', (e) => copyToClipboard(lead.linkedinNote.trim(), e.currentTarget));
      card.querySelector('.lead-delete-btn')?.addEventListener('click', async (e) => {
        if (isModifyingLeads) return;
        const btn = e.currentTarget; isModifyingLeads = true; btn.disabled = true;
        try {
          const next = allSavedLeads.filter(l => l.id !== lead.id);
          if (chrome.storage?.local) await chrome.storage.local.set({ savedLeads: next });
          allSavedLeads = next; updateLeadsBadge(); renderLeadsList();
        } catch (err) { console.warn('[ColdMail] Failed to delete lead:', err); btn.disabled = false; }
        finally { isModifyingLeads = false; updateLeadsActionButtons(); }
      });
      container.appendChild(card);
    });
  }

  async function clearAllLeads() {
    if (isModifyingLeads || allSavedLeads.length === 0) return;
    if (typeof window.confirm === 'function' && !window.confirm(`Clear all ${allSavedLeads.length} saved lead(s)? This cannot be undone.`)) return;
    isModifyingLeads = true;
    if ($('btn-clear-leads')) $('btn-clear-leads').disabled = true;
    try {
      if (chrome.storage?.local) await chrome.storage.local.set({ savedLeads: [] });
      allSavedLeads = []; updateLeadsBadge(); renderLeadsList();
    } catch (e) { console.warn('[ColdMail] Failed to clear saved leads:', e); }
    finally { isModifyingLeads = false; updateLeadsActionButtons(); }
  }

  function exportLeadsCsv() {
    const items = getFilteredLeads(), btn = $('btn-export-csv');
    if (items.length === 0) {
      if (btn) {
        const orig = btn.textContent; btn.textContent = 'No Leads to Export'; btn.disabled = true;
        setTimeout(() => { btn.textContent = orig; updateLeadsActionButtons(); }, 1500);
      }
      return;
    }
    const headers = ['Saved At', 'Author', 'Title', 'Company', 'Intent', 'Verified Emails', 'Profile URL', 'Post URL', 'Engager', 'LinkedIn Note'];
    const esc = (v) => `"${String(v || '').replace(/"/g, '""')}"`;
    const rows = items.map(l => [l.savedAt, l.authorName, l.authorTitle, l.company, l.intent, (l.verifiedEmails || []).join('; '), l.profileUrl, l.postUrl, l.engagerName, l.linkedinNote].map(esc).join(','));
    const url = URL.createObjectURL(new Blob([[headers.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `coldmail-leads-${new Date().toISOString().slice(0, 10)}.csv` });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // ── HELPERS ────────────────────────────────────────────────────────────────
  function sanitizeExternalUrl(url) {
    if (!url || typeof url !== 'string' || !/^https?:\/\//i.test(url.trim())) return '';
    try { const p = new URL(url.trim()); return (p.protocol === 'http:' || p.protocol === 'https:') ? p.href : ''; } catch (e) { return ''; }
  }

  function sanitizeMediaUrl(url) {
    if (!url || typeof url !== 'string') return '';
    const trimmed = url.trim();
    return /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i.test(trimmed) ? trimmed : sanitizeExternalUrl(trimmed);
  }

  function applyExternalLink(anchorEl, url, { hideWhenInvalid = false } = {}) {
    if (!anchorEl) return false;
    const safe = sanitizeExternalUrl(url);
    if (safe) {
      anchorEl.href = safe; anchorEl.target = '_blank'; anchorEl.rel = 'noopener noreferrer';
      anchorEl.classList.remove('hidden', 'disabled-link'); anchorEl.removeAttribute('aria-disabled'); anchorEl.removeAttribute('tabindex');
      return true;
    }
    anchorEl.href = '#'; anchorEl.removeAttribute('target');
    if (hideWhenInvalid) anchorEl.classList.add('hidden');
    else { anchorEl.classList.add('disabled-link'); anchorEl.setAttribute('aria-disabled', 'true'); anchorEl.setAttribute('tabindex', '-1'); }
    return false;
  }

  function flashButtonLabel(el, label) {
    if (!el) return;
    if (!el.dataset.originalText) el.dataset.originalText = el.textContent;
    if (el._copyResetTimer) clearTimeout(el._copyResetTimer);
    el.textContent = label;
    el._copyResetTimer = setTimeout(() => { el.textContent = el.dataset.originalText || 'Copy'; delete el._copyResetTimer; }, 1800);
  }

  function copyToClipboard(text, el) {
    if (!text || !navigator.clipboard?.writeText) return;
    navigator.clipboard.writeText(text)
      .then(() => flashButtonLabel(el, 'Copied!'))
      .catch((err) => { console.warn('[ColdMail] Clipboard write failed:', err); flashButtonLabel(el, 'Copy failed'); });
  }

  function escapeHtml(str) {
    return str ? String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;') : '';
  }

  function blankAvatar(size) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" fill="#cbd5e1"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}"/></svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }
})();
