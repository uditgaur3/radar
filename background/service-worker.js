/**
 * Background Service Worker — LinkedIn Feed Intelligence & Cold Mail Radar
 */

if (typeof importScripts === 'function') importScripts('../shared/utils.js', '../shared/gemini-client.js');

const cachedActivePosts = new Map();
const analysisCache = new Map();
const discoveredEmailsByPostId = new Map();
const injectingTabs = new Set();

const createQueue = () => {
  let q = Promise.resolve();
  return (task) => { const run = q.then(task, task); q = run.catch(() => {}); return run; };
};
const enqueueSessionMutation = createQueue();
const enqueueLeadsMutation = createQueue();
const enqueueStatsMutation = createQueue();

async function recordRadarStat(field, amount = 1) {
  if (!chrome.storage?.local) return;
  await enqueueStatsMutation(async () => {
    try {
      const stored = await chrome.storage.local.get(['radarStats']);
      const stats = (stored?.radarStats && typeof stored.radarStats === 'object') ? { ...stored.radarStats } : {};
      const today = new Date().toISOString().slice(0, 10);
      const days = Array.isArray(stats.sessionDays) ? [...stats.sessionDays] : [];
      if (!days.includes(today)) days.push(today);
      stats.sessionDays = days.slice(-90);
      stats.activeDaysCount = stats.sessionDays.length;
      stats[field] = (Number(stats[field]) || 0) + amount;
      stats.lastActiveAt = new Date().toISOString();
      stats.language = typeof navigator !== 'undefined' ? (navigator.language || '') : '';
      try { stats.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
      await chrome.storage.local.set({ radarStats: stats });
    } catch (e) {}
  });
}

const MAX_ANALYSIS_CACHE = 50;
const MAX_PERSISTED_AI_POSTS = 200;
const enqueueAiCacheMutation = createQueue();
const NON_COMPANY_DOMAINS = new Set([
  'linkedin.com', 'licdn.com', 'gmail.com', 'googlemail.com', 'yahoo.com',
  'hotmail.com', 'outlook.com', 'live.com', 'icloud.com', 'me.com',
  'proton.me', 'protonmail.com', 'company.com', 'example.com',
  'twitter.com', 'x.com', 'facebook.com', 'instagram.com', 'youtube.com'
]);

function configureSidePanelBehavior() {
  if (typeof chrome !== 'undefined' && chrome.sidePanel?.setPanelBehavior) {
    try { Promise.resolve(chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })).catch(() => {}); } catch (e) {}
  }
}
configureSidePanelBehavior();

function isLinkedInTabUrl(url) {
  if (!url || typeof url !== 'string') return false;
  try {
    const p = new URL(url);
    return (p.protocol === 'https:' || p.protocol === 'http:') && (p.hostname.toLowerCase() === 'linkedin.com' || p.hostname.toLowerCase().endsWith('.linkedin.com'));
  } catch (e) { return false; }
}

async function ensureScriptsInjected(tabId) {
  if (!chrome.scripting || tabId == null || injectingTabs.has(tabId)) return;
  injectingTabs.add(tabId);
  try {
    const probe = await chrome.scripting.executeScript({
      target: { tabId }, func: () => Boolean(window.__coldmailObserverInjected && !window.__coldmailObserverTerminated && window.ColdMailUtils)
    }).catch(() => null);
    if (probe?.[0]?.result) return;
    await chrome.scripting.insertCSS({ target: { tabId }, files: ['content/feed-observer.css'] }).catch(() => {});
    await chrome.scripting.executeScript({ target: { tabId }, files: ['shared/utils.js', 'content/feed-observer.js'] }).catch(() => {});
  } catch (e) {
  } finally { injectingTabs.delete(tabId); }
}

async function setActivePostForTab(tabId, post) {
  if (tabId == null) return;
  const key = String(tabId);
  if (post) cachedActivePosts.set(key, post);
  else cachedActivePosts.delete(key);
  if (!chrome.storage?.session) return;
  await enqueueSessionMutation(async () => {
    try {
      const map = { ...(await chrome.storage.session.get(['activePostsByTab'])).activePostsByTab };
      if (post) map[key] = post;
      else if (!Object.prototype.hasOwnProperty.call(map, key)) return;
      else delete map[key];
      await chrome.storage.session.set({ activePostsByTab: map });
    } catch (e) {}
  });
}

async function getActivePostForTab(tabId) {
  if (tabId == null) return null;
  const key = String(tabId);
  if (cachedActivePosts.has(key)) return cachedActivePosts.get(key) || null;
  if (!chrome.storage?.session) return null;
  try {
    const map = (await chrome.storage.session.get(['activePostsByTab'])).activePostsByTab;
    if (map && typeof map === 'object' && Object.prototype.hasOwnProperty.call(map, key)) {
      cachedActivePosts.set(key, map[key] || null);
      return map[key] || null;
    }
  } catch (e) {}
  return null;
}

const clearActivePostForTab = (tabId) => setActivePostForTab(tabId, null);

async function gateSidePanelForTab(tab, shouldInject = false) {
  if (!tab || tab.id == null) return;
  const tabUrl = tab.url || tab.pendingUrl || '';
  const isLinkedIn = isLinkedInTabUrl(tabUrl);
  if (chrome.sidePanel?.setOptions) await chrome.sidePanel.setOptions({ tabId: tab.id, path: 'sidepanel/sidepanel.html', enabled: isLinkedIn }).catch(() => {});
  if (chrome.action?.setPopup) {
    try { await Promise.resolve(chrome.action.setPopup({ tabId: tab.id, popup: isLinkedIn ? '' : 'popup/popup.html' })).catch(() => {}); } catch (e) {}
  }
  if (!isLinkedIn) {
    if (tabUrl && cachedActivePosts.has(String(tab.id))) await clearActivePostForTab(tab.id);
    return;
  }
  if (shouldInject && !tab.discarded) await ensureScriptsInjected(tab.id);
}

async function syncAllTabs(shouldInject = false) {
  try {
    if (chrome.sidePanel?.setOptions) await chrome.sidePanel.setOptions({ enabled: false }).catch(() => {});
    for (const tab of await chrome.tabs.query({})) await gateSidePanelForTab(tab, shouldInject);
  } catch (e) {}
}

if (typeof chrome !== 'undefined' && chrome.runtime) {
  const onBoot = async () => { configureSidePanelBehavior(); await syncAllTabs(true); };
  chrome.runtime.onInstalled?.addListener(onBoot);
  chrome.runtime.onStartup?.addListener(onBoot);
  chrome.tabs?.onCreated?.addListener((tab) => gateSidePanelForTab(tab, false));
  chrome.tabs?.onActivated?.addListener(async ({ tabId }) => {
    try { const tab = await chrome.tabs.get(tabId); await gateSidePanelForTab(tab, tab?.status === 'complete'); } catch (e) {}
  });
  chrome.tabs?.onUpdated?.addListener(async (tabId, changeInfo, tab) => {
    if (changeInfo.url || changeInfo.status === 'complete') {
      if (changeInfo.url && !isLinkedInTabUrl(changeInfo.url)) await clearActivePostForTab(tabId);
      await gateSidePanelForTab(tab, changeInfo.status === 'complete' || (Boolean(changeInfo.url) && tab?.status === 'complete'));
    }
  });
  chrome.tabs?.onRemoved?.addListener((tabId) => clearActivePostForTab(tabId));
  chrome.storage?.onChanged?.addListener((changes, area) => {
    if (area === 'local' && (changes.geminiModel || changes.userProfile || changes.geminiApiKey)) analysisCache.clear();
  });

  chrome.runtime.onMessage?.addListener((message, sender, sendResponse) => {
    const handler = async () => {
      switch (message.type) {
        case 'POST_FOCUSED': {
          const tabId = sender.tab?.id ?? message.tabId;
          if (tabId == null) return { success: false, error: 'Missing tabId for POST_FOCUSED' };
          await setActivePostForTab(tabId, message.post);
          recordRadarStat(message.post?.isJobPage ? 'jobsViewed' : 'postsViewed', 1).catch(() => {});
          chrome.runtime.sendMessage({ type: 'POST_FOCUSED', post: message.post, tabId }).catch(() => {});
          return { success: true, tabId };
        }
        case 'GET_LATEST_POST': {
          const tabId = message.tabId ?? sender.tab?.id;
          return { success: true, post: tabId == null ? null : await getActivePostForTab(tabId), tabId: tabId ?? null };
        }
        case 'ANALYZE_POST': return await handleAnalyzePost(message, sender);
        case 'FIND_VERIFIED_EMAIL': {
          try {
            const result = await findVerifiedEmailBehindScenes(message.post);
            if (result.emails?.length && message.post?.id) {
              await updateLeadEmailsInStorage(message.post.id, result.emails);
              recordRadarStat('emailsFound', result.emails.length).catch(() => {});
            }
            return { success: true, ...result };
          } catch (err) { return { success: true, status: 'none', emails: [], mxValid: false, error: err.message }; }
        }
        case 'VERIFY_GEMINI_KEY': return { success: true, models: await new GeminiClient(message.apiKey).listModels(message.apiKey) };
        case 'GET_QUOTA_STATUS': {
          const client = new GeminiClient();
          await client.loadConfig();
          return { success: true, quota: client.getQuotaSnapshot(client.model) };
        }
        case 'SYNC_MY_PROFILE': return await handleSyncMyProfile(message.tabId);
        case 'AUTO_SYNC_PROFILE': return await autoSyncMyProfileOnLaunch();
        case 'EXTRACT_PDF_TEXT': {
          const u8 = Array.isArray(message.bytes) ? new Uint8Array(message.bytes) : null;
          const text = (u8 && typeof ColdMailUtils?.extractTextFromPdfBytes === 'function')
            ? await ColdMailUtils.extractTextFromPdfBytes(u8)
            : '';
          return { success: true, text };
        }
        case 'EXTRACT_RESUME_TEXT': {
          const u8 = Array.isArray(message.bytes) ? new Uint8Array(message.bytes) : null;
          const text = (u8 && typeof ColdMailUtils?.extractResumeTextFromFileBytes === 'function')
            ? await ColdMailUtils.extractResumeTextFromFileBytes(message.fileName || '', u8)
            : '';
          return { success: true, text };
        }
        case 'UPDATE_LEAD_STATUS': {
          if (!message.leadId) return { success: false, error: 'Missing leadId' };
          await mutateSavedLeads((leads) => leads.map(l => l.id === message.leadId ? { ...l, status: message.status || 'New' } : l));
          return { success: true };
        }
        case 'FETCH_IMAGE_BASE64': return { success: true, base64: await fetchImageAsBase64(message.imageUrl) };
        case 'OPEN_SIDEPANEL': {
          const tabId = sender.tab?.id ?? message.tabId;
          if (!chrome.sidePanel?.open || tabId == null) return { success: false, error: 'SidePanel API or tabId not available' };
          if (sender.tab?.url && !isLinkedInTabUrl(sender.tab.url)) return { success: false, error: 'SidePanel is restricted to LinkedIn tabs.' };
          try { await chrome.sidePanel.open({ tabId }); }
          catch (err) {
            if (!chrome.sidePanel?.setOptions) throw err;
            await chrome.sidePanel.setOptions({ tabId, path: 'sidepanel/sidepanel.html', enabled: true }).catch(() => {});
            await chrome.sidePanel.open({ tabId });
          }
          return { success: true };
        }
        case 'SEND_CONNECTION_REQUEST': return await handleSendConnectionRequest(message.profileUrl, message.note);
        case 'SEND_LINKEDIN_DM': return await handleSendLinkedInDM(message.profileUrl, message.message || message.note);
        case 'SCAN_COMPANY_JOBS': return await scanCompanyJobsBehindScenes(message.post);
        default: return { success: false, error: `Unknown message type: ${message.type}` };
      }
    };
    handler().then(sendResponse).catch(err => sendResponse({ success: false, error: err.message }));
    return true;
  });
}

async function openProfileAndRun(profileUrl, func, args = []) {
  if (!profileUrl || !/linkedin\.com\/in\//i.test(profileUrl)) {
    return { success: false, status: 'invalid', error: 'Valid LinkedIn person profile URL required.' };
  }
  if (!chrome.tabs?.create || !chrome.scripting?.executeScript) {
    return { success: false, status: 'unavailable', error: 'Chrome tabs/scripting API unavailable.' };
  }
  const tab = await chrome.tabs.create({ url: profileUrl, active: true });
  if (!tab?.id) return { success: false, status: 'error', error: 'Could not open profile tab.' };

  await new Promise((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; chrome.tabs.onUpdated.removeListener(onUpd); clearTimeout(timer); resolve(); } };
    const onUpd = (tid, info) => { if (tid === tab.id && info.status === 'complete') finish(); };
    const timer = setTimeout(finish, 15000);
    chrome.tabs.onUpdated.addListener(onUpd);
  });
  await new Promise(r => setTimeout(r, 1200));

  try {
    const results = await chrome.scripting.executeScript({ target: { tabId: tab.id }, args, func });
    return { success: true, ...(results?.[0]?.result || { status: 'manual', message: 'Opened profile tab.' }) };
  } catch (err) {
    return { success: true, status: 'manual', message: 'Opened profile tab.' };
  }
}

async function handleSendConnectionRequest(profileUrl, note) {
  return await openProfileAndRun(profileUrl, async (noteText) => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const norm = s => (s || '').replace(/\s+/g, ' ').trim();
    const isVisible = el => el && (el.offsetParent !== null || el.getClientRects().length > 0);
    const findBtn = (els, reT, reA) => els.find(el =>
      isVisible(el) && ((reA && reA.test(el.getAttribute('aria-label') || '')) || (reT && reT.test(norm(el.innerText))))
    );

    // Wait for LinkedIn SPA profile header/actions to hydrate
    let root = document.querySelector('main') || document.body;
    for (let i = 0; i < 20; i++) {
      root = document.querySelector('main') || document.body;
      if (root.querySelectorAll('button, [role="button"], a[href*="/messaging/"]').length >= 2) break;
      await sleep(350);
    }

    const buttons = Array.from(root.querySelectorAll('button, [role="button"]'));
    if (findBtn(buttons, /^pending$/i, /pending/i)) {
      return { status: 'pending', message: 'Connection request is already pending.' };
    }

    let connectBtn = findBtn(buttons, /^connect$/i, /invite.*to connect/i);
    if (!connectBtn) {
      const moreBtn = findBtn(buttons, /^more$/i, /more actions/i);
      if (moreBtn) {
        moreBtn.click();
        await sleep(500);
        const menuEls = Array.from(document.querySelectorAll('[role="menuitem"], [role="button"], .artdeco-dropdown__item, li button'));
        connectBtn = findBtn(menuEls, /^connect$/i, /invite.*to connect/i);
      }
    }

    if (!connectBtn) {
      const msgBtn = findBtn(Array.from(root.querySelectorAll('button, a, [role="button"]')), /^message$/i, /^message\b/i);
      if (msgBtn) return { status: 'already_connected', message: 'Already connected — use Send DM instead.' };
      return { status: 'manual', message: 'Opened profile — Connect button not directly available.' };
    }

    connectBtn.click();
    let modal = null;
    for (let i = 0; i < 20 && !modal; i++) {
      await sleep(250);
      modal = document.querySelector('div[role="dialog"].artdeco-modal, div[role="dialog"]');
    }
    if (!modal) return { status: 'manual', message: 'Clicked Connect — complete in opened tab.' };

    const trimmedNote = (noteText || '').trim();
    if (trimmedNote) {
      const addNoteBtn = findBtn(Array.from(modal.querySelectorAll('button')), /add a note/i, /add a note/i);
      if (addNoteBtn) { addNoteBtn.click(); await sleep(400); }
      const ta = modal.querySelector('textarea[name="message"], textarea#custom-message, textarea');
      if (ta) {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
        if (setter) setter.call(ta, trimmedNote); else ta.value = trimmedNote;
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        ta.dispatchEvent(new Event('change', { bubbles: true }));
        await sleep(300);
      }
    }

    const sendRe = trimmedNote
      ? /^(?:send invitation|send now|send)$/i
      : /^(?:send without a note|send invitation|send now|send)$/i;
    for (let i = 0; i < 8; i++) {
      const sendBtn = Array.from(modal.querySelectorAll('button')).find(b =>
        !b.disabled && sendRe.test(norm(b.getAttribute('aria-label') || b.innerText))
      );
      if (sendBtn) {
        sendBtn.click();
        return { status: 'sent', message: 'Connection request sent!' };
      }
      await sleep(250);
    }
    return { status: 'manual', message: 'Note pre-filled in modal — click Send on LinkedIn.' };
  }, [(note || '').slice(0, 300)]);
}

async function handleSendLinkedInDM(profileUrl, messageText) {
  return await openProfileAndRun(profileUrl, async (dmText) => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const norm = s => (s || '').replace(/\s+/g, ' ').trim();
    const isVisible = el => el && (el.offsetParent !== null || el.getClientRects().length > 0);
    const findBtn = (els, reT, reA) => els.find(el =>
      isVisible(el) && ((reA && reA.test(el.getAttribute('aria-label') || '')) || (reT && reT.test(norm(el.innerText))))
    );

    let root = document.querySelector('main') || document.body;
    for (let i = 0; i < 20; i++) {
      root = document.querySelector('main') || document.body;
      if (root.querySelectorAll('button, [role="button"], a[href*="/messaging/"]').length >= 2) break;
      await sleep(350);
    }

    const actionEls = Array.from(root.querySelectorAll('button, a, [role="button"]'));
    const msgBtn = findBtn(actionEls, /^message$/i, /^message\b/i)
      || actionEls.find(el => isVisible(el) && /\/messaging\/compose/i.test(el.getAttribute('href') || ''));
    if (!msgBtn) {
      return { status: 'manual', message: 'Opened profile — Message button not available.' };
    }

    msgBtn.click();
    let editor = null;
    for (let i = 0; i < 24 && !editor; i++) {
      await sleep(300);
      editor = Array.from(document.querySelectorAll('div.msg-form__contenteditable[contenteditable="true"], div[role="textbox"][contenteditable="true"]'))
        .find(isVisible);
    }
    if (!editor) {
      return { status: 'manual', message: 'Clicked Message — complete DM in opened tab.' };
    }

    const cleanText = (dmText || '').trim();
    if (!cleanText) {
      return { status: 'manual', message: 'Message box opened — type your DM and send.' };
    }

    editor.focus();
    let inserted = false;
    try {
      if (typeof document.execCommand === 'function') {
        inserted = document.execCommand('insertText', false, cleanText);
      }
    } catch (e) {}
    if (!inserted || !norm(editor.innerText)) {
      editor.textContent = cleanText;
      editor.dispatchEvent(new InputEvent('input', { bubbles: true, data: cleanText, inputType: 'insertText' }));
      editor.dispatchEvent(new Event('change', { bubbles: true }));
    }
    await sleep(350);

    const form = editor.closest('form, .msg-form, .msg-overlay-conversation-bubble') || document;
    for (let i = 0; i < 10; i++) {
      const sendBtn = Array.from(form.querySelectorAll('button')).find(b =>
        !b.disabled && isVisible(b) && (
          b.classList.contains('msg-form__send-button')
          || b.classList.contains('msg-form__send-btn')
          || /^send$/i.test(norm(b.getAttribute('aria-label') || b.innerText))
        )
      );
      if (sendBtn) {
        sendBtn.click();
        return { status: 'sent', message: 'LinkedIn DM sent!' };
      }
      await sleep(250);
    }
    return { status: 'manual', message: 'DM pre-filled — click Send in LinkedIn.' };
  }, [(messageText || '').trim()]);
}

async function handleSyncMyProfile(tabId = null) {
  if (!chrome.tabs?.query || !chrome.scripting?.executeScript) {
    return { success: false, error: 'Tabs/scripting API unavailable.' };
  }
  let targetTab = null;
  if (tabId != null) {
    targetTab = await chrome.tabs.get(tabId).catch(() => null);
  }
  if (!targetTab) {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
    targetTab = tabs?.[0] || null;
  }
  if (!targetTab?.id || !/linkedin\.com\/in\//i.test(targetTab.url || '')) {
    return { success: false, error: 'Open your own LinkedIn profile (/in/...) in the active tab first, then click Sync.' };
  }
  await ensureScriptsInjected(targetTab.id);
  const res = await chrome.scripting.executeScript({
    target: { tabId: targetTab.id },
    func: () => (typeof ColdMailUtils !== 'undefined' && ColdMailUtils.extractLinkedInProfileData)
      ? ColdMailUtils.extractLinkedInProfileData(document)
      : null
  }).catch(() => null);
  const scraped = res?.[0]?.result;
  if (!scraped || (!scraped.name && !scraped.fullProfileText)) {
    return { success: false, error: 'Could not read LinkedIn profile sections. Scroll down your profile once and try again.' };
  }
  const stored = await chrome.storage.local.get(['userProfile']).catch(() => ({}));
  const prev = (stored?.userProfile && typeof stored.userProfile === 'object') ? stored.userProfile : {};
  const merged = {
    ...prev,
    name: scraped.name || prev.name || '',
    headline: scraped.headline || prev.headline || '',
    location: scraped.location || prev.location || '',
    education: scraped.education || prev.education || '',
    experience: scraped.experience || prev.experience || '',
    skills: scraped.skills || prev.skills || '',
    projects: scraped.projects || prev.projects || '',
    bio: scraped.bio || prev.bio || '',
    linkedinUrl: targetTab.url.split('?')[0],
    fullProfileText: scraped.fullProfileText || prev.fullProfileText || ''
  };
  await chrome.storage.local.set({ userProfile: merged, autoProfileSynced: true });
  return { success: true, userProfile: merged };
}

let isAutoSyncingProfile = false;
async function autoSyncMyProfileOnLaunch() {
  if (isAutoSyncingProfile || !chrome.storage?.local || !chrome.tabs?.query) return { success: false, skipped: true };
  isAutoSyncingProfile = true;
  try {
    const stored = await chrome.storage.local.get(['userProfile', 'autoProfileSynced']).catch(() => ({}));
    if (stored?.autoProfileSynced || stored?.userProfile?.name) {
      return { success: true, alreadySynced: true, userProfile: stored.userProfile };
    }
    // 1. If user already has a /in/... tab open, sync directly from it
    const profileTabs = await chrome.tabs.query({ url: '*://*.linkedin.com/in/*' }).catch(() => []);
    if (profileTabs?.[0]?.id) {
      return await handleSyncMyProfile(profileTabs[0].id);
    }
    // 2. Otherwise inspect any open LinkedIn tab for the signed-in user's own /in/... link
    const liTabs = await chrome.tabs.query({ url: '*://*.linkedin.com/*' }).catch(() => []);
    const feedTab = liTabs?.[0];
    if (!feedTab?.id || !chrome.scripting?.executeScript) return { success: false, waitingForLinkedIn: true };

    const probe = await chrome.scripting.executeScript({
      target: { tabId: feedTab.id },
      func: () => {
        const sel = '.feed-identity-module a[href*="/in/"], [data-view-name="identity-module"] a[href*="/in/"], .global-nav__me a[href*="/in/"], aside a[href*="/in/"]';
        const a = document.querySelector(sel);
        return a ? a.href.split('?')[0] : '';
      }
    }).catch(() => null);
    const myProfileUrl = probe?.[0]?.result || '';
    if (!myProfileUrl || !/linkedin\.com\/in\//i.test(myProfileUrl)) {
      return { success: false, waitingForProfileUrl: true };
    }

    // 3. Open inactive background tab to scrape profile once, then close it
    const bgTab = await chrome.tabs.create({ url: myProfileUrl, active: false }).catch(() => null);
    if (!bgTab?.id) return { success: false, error: 'Could not open background profile tab' };
    try {
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 9000);
        const listener = (tid, info) => {
          if (tid === bgTab.id && info.status === 'complete') {
            chrome.tabs.onUpdated.removeListener(listener);
            clearTimeout(timer);
            setTimeout(resolve, 1200);
          }
        };
        chrome.tabs.onUpdated.addListener(listener);
      });
      return await handleSyncMyProfile(bgTab.id);
    } finally {
      chrome.tabs.remove(bgTab.id).catch(() => {});
    }
  } catch (e) {
    return { success: false, error: e.message };
  } finally {
    isAutoSyncingProfile = false;
  }
}

async function fetchTargetProfileCues(profileUrl) {
  if (!profileUrl || !/linkedin\.com\/in\//i.test(profileUrl)) return '';
  const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), 2000);
  try {
    const res = await fetch(profileUrl, { credentials: 'include', signal: ctrl.signal });
    if (!res.ok) return '';
    const html = (await res.text()).slice(0, 120000);
    const title = (html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] || '').replace(/\s*\|\s*LinkedIn.*$/i, '').trim();
    const metaDesc = (html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i)?.[1] || '').trim();
    const cues = [title, metaDesc].filter(Boolean).join(' | ');
    return cues.slice(0, 600);
  } catch (e) {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

function setAnalysisCache(cacheKey, entry) {
  if (analysisCache.size >= MAX_ANALYSIS_CACHE) {
    const oldest = analysisCache.keys().next().value;
    if (oldest !== undefined) analysisCache.delete(oldest);
  }
  analysisCache.set(cacheKey, entry);
}

function pickBestFallbackGeminiModel(models, failedModelId = '') {
  if (!Array.isArray(models) || !models.length) return null;
  const failed = (failedModelId || '').toLowerCase();
  const candidates = models.filter(m => m?.id && m.id.toLowerCase() !== failed);
  if (!candidates.length) return null;
  const isNonText = id => /(?:tts|image|audio|video|live|robotics|computer-use|embedding|aqa)/i.test(id);
  const isLegacy = id => /gemini-(?:1\.0|1\.5|2\.0|2\.5)\b/i.test(id);
  const ver = id => { const m = id.match(/gemini-(\d+)(?:\.(\d+))?/i); return m ? parseFloat(`${m[1]}.${m[2] || 0}`) : 0; };
  const usable = candidates.filter(m => !isNonText(m.id)), pool = usable.length ? usable : candidates;

  return pool.find(m => /^gemini-3\.5-flash-lite/i.test(m.id))
    || pool.find(m => /^gemini-3\.5-flash(?!-lite)/i.test(m.id))
    || pool.filter(m => /flash/i.test(m.id) && !isLegacy(m.id)).sort((a, b) => (ver(b.id) - ver(a.id)) || (/lite/i.test(b.id) - /lite/i.test(a.id)) || (/(?:exp|preview)/i.test(a.id) - /(?:exp|preview)/i.test(b.id)))[0]
    || pool.filter(m => /^gemini-/i.test(m.id) && !isLegacy(m.id)).sort((a, b) => ver(b.id) - ver(a.id))[0]
    || ((ver(failed) > 0 && ver(failed) < 2.5) ? pool.find(m => /^gemini-2\.5-flash/i.test(m.id)) : null)
    || null;
}

function isCompanyPagePost(post) {
  const author = post?.author || {};
  if (author.isCompanyPage) return true;
  const rawName = (author.name || '').trim().toLowerCase();
  if (/^(?:swiggy|zomato|flipkart|amazon|google|microsoft|apple|meta|infosys|wipro|tcs|hcl|canva|notion|figma|meesho|paytm|blinkit|ola|nykaa|cred|groww|zerodha|razorpay|netflix|uber|airbnb|spotify|shopify|zoom|slack|github|openai|anthropic|nvidia|oracle|ibm|adobe|intel|cisco|atlassian|dropbox|snowflake|palantir|bytedance|tiktok|savesage)$/i.test(rawName)) return true;
  return Boolean(author.profileUrl && /\/(?:company|showcase)\//i.test(author.profileUrl) && !/\/in\//i.test(author.profileUrl));
}

async function getSavedAIAnalysisForPost(postId, profileSig, writingSig) {
  if (!postId) return null;
  const memKey = `ai::${postId}::${profileSig}::${writingSig}`;
  if (analysisCache.has(memKey)) return analysisCache.get(memKey);
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    try {
      const stored = await chrome.storage.local.get(['aiAnalysisByPostId']);
      const entry = stored?.aiAnalysisByPostId?.[postId];
      if (entry?.analysis && entry.profileSig === profileSig && entry.writingSig === writingSig) {
        analysisCache.set(memKey, entry);
        return entry;
      }
    } catch (e) {}
  }
  return null;
}

async function saveAIAnalysisForPost(postId, entry) {
  if (!postId || !entry?.analysis) return;
  const memKey = `ai::${postId}::${entry.profileSig || ''}::${entry.writingSig || ''}`;
  analysisCache.set(memKey, entry);
  if (analysisCache.size > MAX_ANALYSIS_CACHE) analysisCache.delete(analysisCache.keys().next().value);
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    await enqueueAiCacheMutation(async () => {
      try {
        const stored = await chrome.storage.local.get(['aiAnalysisByPostId']);
        const map = (stored?.aiAnalysisByPostId && typeof stored.aiAnalysisByPostId === 'object') ? { ...stored.aiAnalysisByPostId } : {};
        map[postId] = entry;
        const keys = Object.keys(map);
        if (keys.length > MAX_PERSISTED_AI_POSTS) {
          keys.sort((a, b) => String(map[a]?.timestamp || '').localeCompare(String(map[b]?.timestamp || '')));
          for (const k of keys.slice(0, keys.length - MAX_PERSISTED_AI_POSTS)) delete map[k];
        }
        await chrome.storage.local.set({ aiAnalysisByPostId: map });
      } catch (e) {}
    });
  }
}

async function handleAnalyzePost(message, sender) {
  try {
    const tabId = message.tabId ?? sender?.tab?.id;
    const post = message.post || (tabId != null ? await getActivePostForTab(tabId) : null);
    if (!post || typeof post !== 'object') return { success: false, error: 'No active post available to analyze.' };
    if (post.isPromotedAd) {
      return {
        success: true, source: 'ad-guard', isAd: true,
        analysis: { isAd: true, intent: 'Promoted Ad', urgency: 'Low', summary: 'This is a sponsored/promoted advertisement. No outreach recommended.', keyTakeaways: ['Promoted advertisement — not an organic post'], coldOutreachAngle: '', linkedinNote: '', linkedinDM: '', emailSubject: '', emailBody: '', targetForOutreach: { name: '', reason: 'Promoted ad — skip' }, recommendedAction: 'Skip — this is a paid advertisement', imageAnalysis: { hasImage: false, isValuableContext: false, description: '', insight: '' } }
      };
    }

    const client = new GeminiClient(), cfg = await client.loadConfig(), key = (cfg.apiKey || '').trim(), hasKey = key.length > 5;
    const resumeSig = Array.isArray(cfg.baseResumes) ? cfg.baseResumes.map(r => `${r.name}:${(r.text || '').length}`).join('|') : '';
    const profileSig = JSON.stringify({ name: cfg.userProfile?.name || '', headline: cfg.userProfile?.headline || '', skills: cfg.userProfile?.skills || '', edu: cfg.userProfile?.education || '', exp: cfg.userProfile?.experience || '', resumeSig });
    const writingSig = JSON.stringify({ enabled: !!cfg.writingStyle?.enabled, lower: !!cfg.writingStyle?.enforceLowercase, noDash: !!cfg.writingStyle?.noDashesOrApostrophes, short: !!cfg.writingStyle?.shortBluntTone });

    if (!message.force) {
      const savedAI = await getSavedAIAnalysisForPost(post.id, profileSig, writingSig);
      if (savedAI) {
        return {
          success: true, analysis: savedAI.analysis, source: 'gemini', model: savedAI.model || client.model,
          isAd: !!savedAI.analysis?.isAd, cached: true, hasCachedAI: true, hasKey,
          quotaSnapshot: client.getQuotaSnapshot(client.model)
        };
      }
    }

    const mergedEmails = Array.from(new Set([...(post.emails?.foundInPost || []), ...(discoveredEmailsByPostId.get(post.id) || [])].filter(Boolean)));
    const effectivePost = mergedEmails.length > (post.emails?.foundInPost?.length || 0) ? { ...post, emails: { ...(post.emails || {}), foundInPost: mergedEmails } } : post;
    const author = effectivePost.author || {}, companyPage = isCompanyPagePost(effectivePost);

    let geminiError = null;
    if (message.generateAI === true) {
      if (!hasKey) {
        geminiError = 'Gemini API key is not configured. Add a key in Settings (⚙).';
      } else {
        let imageBase64 = effectivePost.media?.imageBase64;
        if (!imageBase64 && effectivePost.media?.imageUrl) {
          try { imageBase64 = await fetchImageAsBase64(effectivePost.media.imageUrl); if (effectivePost.media) effectivePost.media.imageBase64 = imageBase64; } catch (e) {}
        }
        let documentText = effectivePost.media?.documentText || '';
        if (!documentText && effectivePost.media?.documentUrl && /\.pdf(?:$|\?)/i.test(effectivePost.media.documentUrl) && typeof ColdMailUtils?.extractTextFromPdfBytes === 'function') {
          try {
            const pdfRes = await fetch(effectivePost.media.documentUrl);
            if (pdfRes.ok) documentText = await ColdMailUtils.extractTextFromPdfBytes(new Uint8Array(await pdfRes.arrayBuffer()));
          } catch (e) {}
        }
        let targetBackground = '';
        if (!companyPage && author.profileUrl && /linkedin\.com\/in\//i.test(author.profileUrl)) {
          targetBackground = await fetchTargetProfileCues(author.profileUrl);
        }
        try {
          const payload = {
            postText: effectivePost.postText || '', authorName: author.name || 'LinkedIn Member',
            authorTitle: author.parsedTitle || author.headline || '', authorCompany: author.parsedCompany || '',
            isCompanyPage: companyPage, connectionDegree: author.connectionDegree || '', foundEmails: mergedEmails,
            repostInfo: effectivePost.repostInfo || null, imageBase64, imageMimeType: effectivePost.media?.imageMimeType || 'image/jpeg',
            documentText, imageAltText: effectivePost.media?.imageAltText || '', targetBackground,
            isQuoteRepost: effectivePost.repostInfo?.isQuoteRepost || false
          };
          let analysis;
          try { analysis = await client.analyzePost(payload); }
          catch (firstErr) {
            if (!/no longer available|not available|not found|not supported|deprecated|retired|404/i.test(firstErr.message)) throw firstErr;
            const best = pickBestFallbackGeminiModel(await client.listModels(key), client.model);
            if (!best?.id || best.id === client.model) throw firstErr;
            client.setModel(best.id);
            await chrome.storage?.local?.set({ geminiModel: best.id }).catch(() => {});
            analysis = await client.analyzePost(payload);
          }
          if (companyPage) { analysis.linkedinNote = ''; analysis.linkedinDM = ''; }
          else if (typeof analysis.linkedinNote === 'string' && analysis.linkedinNote.length > 300) analysis.linkedinNote = fitLinkedinNote(analysis.linkedinNote, 300);

          await saveAIAnalysisForPost(effectivePost.id, {
            analysis, model: client.model, profileSig, writingSig, timestamp: new Date().toISOString()
          });
          if (!analysis.isAd) await saveLeadToStorage(effectivePost, analysis);
          return {
            success: true, analysis, source: 'gemini', model: client.model,
            isAd: !!analysis.isAd, hasCachedAI: true, hasKey,
            quotaSnapshot: client.getQuotaSnapshot(client.model)
          };
        } catch (apiError) {
          geminiError = apiError.message;
          console.warn('[ColdMail] Gemini API error, falling back to heuristic:', geminiError);
        }
      }
    }

    const rawHeuristic = generateSmartHeuristicAnalysis(effectivePost, cfg.userProfile || {});
    if (message.generateAI !== true) {
      rawHeuristic.coldOutreachAngle = '';
      rawHeuristic.linkedinNote = '';
      rawHeuristic.linkedinDM = '';
      rawHeuristic.emailSubject = '';
      rawHeuristic.emailBody = '';
    }
    const smartAnalysis = client.sanitizeOutreach
      ? client.sanitizeOutreach(rawHeuristic, cfg.userProfile || {}, cfg.writingStyle)
      : rawHeuristic;
    await saveLeadToStorage(effectivePost, smartAnalysis);
    return {
      success: true, analysis: smartAnalysis, source: 'heuristic', geminiError,
      hasCachedAI: false, hasKey, quotaSnapshot: client.getQuotaSnapshot(client.model)
    };
  } catch (err) {
    return { success: true, source: 'heuristic', analysis: { summary: 'Post analysis ready.', intent: 'General Update', urgency: 'Low', keyTakeaways: [], coldOutreachAngle: '', linkedinNote: '', linkedinDM: '', emailSubject: '', emailBody: '' } };
  }
}

function fitLinkedinNote(note, maxLen = 300) {
  const clean = (note || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen - 1), lastSpace = sliced.lastIndexOf(' ');
  return `${(lastSpace > maxLen * 0.6 ? sliced.slice(0, lastSpace) : sliced).replace(/[,;:\-–—]+$/, '').trim()}…`.slice(0, maxLen);
}

function normalizeRoleCandidate(raw, company = '') {
  const utils = typeof ColdMailUtils !== 'undefined' ? ColdMailUtils : null;
  let candidate = utils?.cleanRoleName ? utils.cleanRoleName(raw) : (raw || '').replace(/[*_#~]/g, '').replace(/\s*[:|–—\-].*$/, '').replace(/\s+/g, ' ').trim();
  if (company && candidate) candidate = candidate.replace(new RegExp(`\\s+(?:at|@)\\s+${company.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'), '').trim();
  const valid = utils?.isValidRoleName ? utils.isValidRoleName(candidate) : (candidate.length >= 3 && candidate.length <= 55 && !/\b(?:202\d|batch|with intention|immediate|urgently|experience|years?)\b/i.test(candidate));
  return valid ? candidate : '';
}

function extractRoleFromPost(text, post, company = '') {
  if (post?.jobCard?.title) {
    const cleaned = post.jobCard.title.replace(/[*_#~]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (cleaned.length >= 3) return cleaned;
  }
  const patterns = [
    /(?:we'?re\s+hiring|we\s+are\s+hiring|hiring|open\s+roles?)\s*[:|–—\-]\s*([^|\n.!]+)/i,
    /(?:Position|Role|Designation|Job Title)\s*[:\-]\s*([^|\n.!]+)/i,
    /(?:we(?:'re|\s+are)\s+looking\s+for|looking\s+to\s+hire|looking\s+for)\s+(?:a\s+|an\s+|passionate\s+|experienced\s+|talented\s+|skilled\s+|motivated\s+|strong\s+)?([^.!?\n]{3,65}?)(?:\s+(?:to\s+join|at\s+|for\s+our|who\s+|with\s+)|[.!?\n]|$)/i
  ];
  for (const line of text.split('\n').map(l => l.trim()).filter(Boolean)) {
    for (const re of patterns) {
      const m = line.match(re);
      if (m) { const r = normalizeRoleCandidate(m[1], company); if (r) return r; }
    }
    const bm = line.match(/^[*•\-]\s*([^.!]{3,60})$/);
    if (bm && /(?:engineer|manager|lead|analyst|developer|designer|hr|recruiter|executive|director|associate|officer|intern)/i.test(bm[1])) {
      const r = normalizeRoleCandidate(bm[1], company);
      if (r) return r;
    }
  }
  return '';
}

function extractLocationFromPost(text, post) {
  const raw = post?.jobCard?.location || (text.match(/(?:📍\s*(?:Location\s*[:\-]\s*)?|Location\s*[:\-]\s*)([^\n|]{2,40})/i)?.[1] || '');
  return raw.replace(/^(?:📍\s*)?(?:Location\s*[:\-]\s*)+/i, '').replace(/\s+/g, ' ').trim();
}

function generateSmartHeuristicAnalysis(post, userProfile = {}) {
  const rawText = (post?.postText || '').trim();
  const text = rawText.replace(/#[a-zA-Z0-9_]+/g, '').replace(/\b\d+\s+(?:reactions?|comments?|reposts?|likes?)\b.*$/gim, '').replace(/\s+\n/g, '\n').trim();
  const author = post?.author || {}, rawName = (author.name || '').trim(), companyPage = isCompanyPagePost(post);
  const senderName = userProfile?.name?.trim() || '';
  const signOff = senderName ? [senderName, userProfile?.headline?.trim(), userProfile?.portfolio?.trim()].filter(Boolean).join('\n') : '';
  const signOffBlock = signOff ? `Best regards,\n${signOff}` : 'Best regards,';
  const portfolioLine = userProfile?.portfolio?.trim() ? `\n\nYou can view my work and projects here: ${userProfile.portfolio.trim()}` : '';

  const isRealName = rawName && !/^(?:premium|member|linkedin|undefined|null|LinkedIn Member)$/i.test(rawName);
  const authorName = isRealName ? rawName : (companyPage ? 'Company Page' : 'The poster');
  const firstName = (isRealName ? authorName.replace(/^[^a-zA-Z]+/, '').split(/\s+/)[0] : '') || 'there';
  const company = author.parsedCompany || post?.jobCard?.company || (companyPage && isRealName ? authorName : '');
  const companyOrAuthor = company || authorName, role = author.parsedTitle || '', repost = post?.repostInfo || {};
  const primaryEmail = (post?.emails?.foundInPost || [])[0] || '';
  const firstLine = text.split('\n').find(l => l.trim().length > 20)?.trim() || '';
  const lower = text.toLowerCase();
  const isJobSeekerPost = /\b(?:i'?m|i am|actively|currently)\s+looking\s+for\s+(?:a\s+|an\s+)?(?:[a-z0-9+.#\-]+\s+){0,4}(?:job|role|position|opportunity|opportunities|internship)\b/i.test(lower);
  const hasLookingForHiring = !isJobSeekerPost && (
    /\b(?:we(?:'re|\s+are)|team\s+is|company\s+is)\s+looking\s+for\b/i.test(lower)
    || /\blooking\s+to\s+hire\b/i.test(lower)
    || /\blooking\s+for\s+(?:a\s+|an\s+|passionate\s+|experienced\s+|talented\s+|skilled\s+|motivated\s+|strong\s+)?(?:[a-z]+\s+){0,2}(?:engineers?|developers?|managers?|designers?|analysts?|interns?|specialists?|leads?|architects?|recruiters?|consultants?|executives?|associates?|someone)\b/i.test(lower)
  );
  const hasHiringHashtag = /#(?:hiring|wearehiring|nowhiring|jobopening|jobopenings|jobs|careers)\b/i.test(rawText);
  const isHiring = Boolean(post?.jobCard?.title)
    || hasLookingForHiring
    || (!isJobSeekerPost && hasHiringHashtag)
    || /(?:hiring|open roles?|open positions?|join our team|send (?:your )?(?:resume|cv|profile)|share (?:your )?(?:resume|cv|profile)|apply here|experience required|job description|urgent hiring|immediate opening)\b/i.test(lower);
  const isAnnouncement = !isHiring && /(?:thrilled to announce|excited to share|raised|series [a-c]|seed round|launched|new product|acquisition)\b/i.test(lower);

  let intent = companyPage ? 'Company Announcement' : 'General Update', urgency = 'Low', summary = '';
  const takeaways = [];
  let coldOutreachAngle = '', linkedinNote = '', linkedinDM = '', emailSubject = '', emailBody = '';

  if (isHiring) {
    intent = 'Hiring / Job Opening'; urgency = 'High';
    const roleName = extractRoleFromPost(text, post, company);
    const expReq = text.match(/(?:Experience|Exp\.?)[:\s]+([^|.\n,]{2,40}?\d+[–\-+]?\d*\s*(?:years?|yrs?))/i)?.[1]?.trim() || '';
    const locStr = extractLocationFromPost(text, post);
    const rolePhrase = roleName ? `the ${roleName} role` : 'the open role', companyPhrase = company ? ` at ${company}` : '';

    summary = companyPage
      ? `${companyOrAuthor} is hiring${roleName ? ` for ${roleName}` : ''}.${locStr ? ` Location: ${locStr}.` : ''}${primaryEmail ? ` Apply: ${primaryEmail}.` : ''}`
      : `${authorName}${role ? ` (${role.split('|')[0].trim()})` : ''}${companyPhrase} is hiring${roleName ? ` for ${roleName}` : ''}.${locStr ? ` Location: ${locStr}.` : ''}`;
    if (companyPage) takeaways.push(`Company: ${companyOrAuthor} (Company Page)`);
    if (roleName) takeaways.push(`Role: ${roleName}`);
    if (expReq) takeaways.push(`Experience: ${expReq}`);
    if (locStr) takeaways.push(`Location: ${locStr}`);
    if (primaryEmail) takeaways.push(`Apply: ${primaryEmail}`);
    if (Array.isArray(post?.applyLinks) && post.applyLinks.length > 0) {
      takeaways.push(`Apply Link: ${post.applyLinks[0]}`);
    }

    emailSubject = roleName ? `${roleName}${company ? ` @ ${company}` : ''} — Application` : `Application${company ? ` — ${company}` : ' re: Hiring Post'}`;
    if (companyPage) {
      coldOutreachAngle = `Applying for ${rolePhrase}${companyPhrase}${primaryEmail ? ` via ${primaryEmail}` : ''}.`;
      emailBody = `Hi ${companyOrAuthor} Hiring Team,\n\nI saw your LinkedIn post regarding ${rolePhrase}${companyPhrase}${locStr ? ` (${locStr})` : ''} and wanted to submit my application.\n\n${expReq ? `I bring ${expReq} of relevant experience and would welcome the chance to contribute.` : 'My background aligns closely with the role requirements, and I would love to share my profile.'}${portfolioLine}\n\n${signOffBlock}`;
    } else {
      coldOutreachAngle = `Saw your post on ${rolePhrase}${companyPhrase} — would love to connect and share relevant work.`;
      linkedinNote = `Hi ${firstName}, saw your post on ${rolePhrase}${companyPhrase}. My background aligns well — would love to connect and share my work.`;
      linkedinDM = `Hi ${firstName}, I came across your post on ${rolePhrase}${companyPhrase}. ${expReq ? `I bring ${expReq} of relevant experience` : 'My background aligns closely with what you described'} and I'd love to learn more about the team. Open to a quick chat?`;
      emailBody = `Hi ${firstName},\n\nI saw your LinkedIn post about ${rolePhrase}${companyPhrase} and wanted to reach out directly.\n\n${expReq ? `With ${expReq} of experience in this space, I'd love to share my profile.` : "I'd love to share my profile and learn more about what you're looking for."}${portfolioLine}\n\nOpen to a quick 15-minute call if there's a fit.\n\n${signOffBlock}`;
    }
  } else if (isAnnouncement) {
    intent = 'Company Announcement'; urgency = companyPage ? 'Low' : 'High';
    const fundAmt = text.match(/raised\s+(?:\$[\d.]+[MBK]?|\d+\s*(?:million|billion|crore))/i)?.[0] || '';
    summary = companyPage ? `${companyOrAuthor} announced ${fundAmt || 'a company update'}.` : `${authorName}${company ? ` at ${company}` : ''} announced ${fundAmt || 'an important milestone'}.`;
    takeaways.push(companyPage ? `Published by ${companyOrAuthor} (Company Page)` : 'High-impact announcement — great window for outreach');
    if (fundAmt) takeaways.push(`Funding: ${fundAmt}`);
    if (primaryEmail) takeaways.push(`Contact: ${primaryEmail}`);

    if (!companyPage) {
      coldOutreachAngle = `Huge congrats on ${fundAmt || 'the announcement'}${company ? ` at ${company}` : ''}, ${firstName}!`;
      linkedinNote = `Congrats on the ${fundAmt || 'big news'}${company ? ` at ${company}` : ''}, ${firstName}! Exciting times — would love to connect.`;
      linkedinDM = `Hi ${firstName}, just saw the announcement${company ? ` about ${company}` : ''} — ${fundAmt ? `raising ${fundAmt} is a massive milestone` : 'this is a huge milestone'}. Would love to connect and hear more about where things are heading.`;
      emailSubject = `Congrats on the ${fundAmt || 'announcement'}${company ? ` @ ${company}` : ''}`;
      emailBody = `Hi ${firstName},\n\nSaw the news about ${fundAmt || 'your announcement'}${company ? ` at ${company}` : ''} — congratulations!\n\nI'd love to connect and explore how I can contribute to what you're building next.\n\n${signOffBlock}`;
    } else if (primaryEmail) {
      coldOutreachAngle = `Congrats to ${companyOrAuthor} on ${fundAmt || 'the announcement'} — contact ${primaryEmail}.`;
      emailSubject = `Congrats on the ${fundAmt || 'announcement'} @ ${companyOrAuthor}`;
      emailBody = `Hi ${companyOrAuthor} Team,\n\nSaw the news about ${fundAmt || 'your announcement'} — congratulations!\n\nI'd love to connect regarding opportunities to collaborate.\n\nBest,\n${senderName}`;
    }
  } else {
    const isQuote = Boolean(repost.isQuoteRepost);
    if (isQuote) { intent = 'Thought Leadership'; urgency = companyPage ? 'Low' : 'Medium'; }
    summary = isQuote
      ? `${authorName} shared a perspective on ${firstLine.substring(0, 80) || 'industry trends'}.`
      : (firstLine ? firstLine.substring(0, 160) : `Post by ${authorName}${company ? ` at ${company}` : ''}`);
    takeaways.push(isQuote ? `Original post by: ${authorName}${role ? ` (${role})` : ''}` : (companyPage ? `Published by ${companyOrAuthor} (Company Page)` : `Posted by ${authorName}${role ? ` (${role})` : ''}`));
    if (isQuote && repost.reposterComment) takeaways.push(`Shared with commentary: "${repost.reposterComment.substring(0, 100)}"`);
    if (primaryEmail) takeaways.push(`Contact: ${primaryEmail}`);

    if (!companyPage) {
      coldOutreachAngle = isQuote
        ? (firstLine ? `Your take on "${firstLine.substring(0, 60)}..." is exactly the kind of thinking I've been exploring too.` : "Your perspective on this topic really resonated — I've been thinking about the same thing.")
        : (firstLine ? `Your post about "${firstLine.substring(0, 60)}..." is exactly the kind of content that made me want to reach out.` : `Your recent post caught my attention — interesting perspective${company ? ` given what ${company} is building` : ''}.`);
      linkedinNote = isQuote
        ? `Hi ${firstName}, your post really resonated with me — especially the angle on ${firstLine.substring(0, 50) || 'this topic'}. Would love to connect.`
        : `Hi ${firstName}! Your recent post${firstLine ? ` on "${firstLine.substring(0, 40)}"` : ''} was really insightful — would love to connect.`;
      linkedinDM = `Hi ${firstName}, ${isQuote ? `I came across your post about ${firstLine.substring(0, 60) || 'this topic'} and wanted to reach out.` : `your post ${firstLine ? `about "${firstLine.substring(0, 50)}"` : 'recently'} caught my eye.`} ${coldOutreachAngle} Would love to connect.`;
      emailSubject = isQuote ? `Your LinkedIn post on ${firstLine.substring(0, 40) || 'this topic'} — wanted to connect` : 'Your LinkedIn post — wanted to reach out';
      emailBody = `Hi ${firstName},\n\nI came across your recent post ${firstLine ? `about "${firstLine.substring(0, 60)}"` : 'on LinkedIn'} and found it really insightful.\n\n${coldOutreachAngle}\n\nWould you be open to a quick call?\n\n${signOffBlock}`;
    } else if (primaryEmail) {
      emailSubject = `Re: ${companyOrAuthor}'s ${isQuote ? 'recent LinkedIn post' : 'LinkedIn update'}`;
      emailBody = `Hi ${companyOrAuthor} Team,\n\nI saw your recent post${firstLine ? ` about "${firstLine.substring(0, 60)}"` : ''} and wanted to connect.\n\nBest,\n${senderName}`;
    }
  }

  const targetForOutreach = companyPage
    ? (isHiring
      ? { name: primaryEmail ? `${companyOrAuthor} Hiring Team (${primaryEmail})` : `${companyOrAuthor} Hiring Team`, reason: primaryEmail ? `Company page hiring post — apply via ${primaryEmail}` : 'Company page hiring post — apply via company jobs links' }
      : (primaryEmail ? { name: `${companyOrAuthor} (${primaryEmail})`, reason: `Company page — reach out via ${primaryEmail}` } : { name: companyOrAuthor, reason: 'Company page — no personal LinkedIn outreach applicable' }))
    : { name: authorName, reason: 'Original post author' };

  const recommendedAction = companyPage
    ? (isHiring ? (primaryEmail ? `Apply via email (${primaryEmail}) or check Company & Recent Openings` : 'Check Company & Recent Openings to apply') : (primaryEmail ? `Reach out via ${primaryEmail}` : 'Follow company page or check Company & Recent Openings'))
    : (isHiring ? 'Apply or connect with personalised outreach' : 'Connect with personalised note referencing post');

  return {
    isAd: false, isGenuinePersonPost: !companyPage, isGenuineHiringPost: isHiring,
    summary, intent, urgency, keyTakeaways: takeaways.length ? takeaways : [`Posted by ${authorName}`],
    targetForOutreach, coldOutreachAngle,
    linkedinNote: companyPage ? '' : fitLinkedinNote(linkedinNote, 300),
    linkedinDM: companyPage ? '' : linkedinDM,
    emailSubject, emailBody,
    imageAnalysis: post?.media?.hasImage
      ? { hasImage: true, isValuableContext: true, description: 'Media attached to post.', insight: 'May contain job details, announcements, or relevant context.' }
      : { hasImage: false, isValuableContext: false, description: '', insight: '' },
    recommendedAction
  };
}

async function fetchImageAsBase64(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch image: ${res.status}`);
  const blob = await res.blob(), bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
  return `data:${blob.type || 'image/jpeg'};base64,${btoa(binary)}`;
}

function isValidCompanyDomain(domain) {
  if (!domain || typeof domain !== 'string') return false;
  const clean = domain.trim().toLowerCase().replace(/^www\./, '');
  return /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(clean) && !NON_COMPANY_DOMAINS.has(clean);
}

async function findVerifiedEmailBehindScenes(post) {
  if (!post || post.isPromotedAd) return { status: 'none', emails: [], mxValid: false, reason: 'Skipped ad or empty post' };
  const inPost = Array.isArray(post.emails?.foundInPost) ? post.emails.foundInPost.filter(Boolean) : [];
  if (inPost.length) return { status: 'found', emails: inPost, mxValid: true, source: 'post' };

  const domain = (post.author?.resolvedDomain || '').trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0];
  if (!isValidCompanyDomain(domain)) return { status: 'none', emails: [], mxValid: false, reason: 'No valid company domain' };

  let mxValid = false, mxProvider = '';
  const mxCtrl = new AbortController(), mxTimer = setTimeout(() => mxCtrl.abort(), 3500);
  try {
    const mxRes = await fetch(`https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=MX`, { signal: mxCtrl.signal });
    if (mxRes.ok) {
      const answers = (await mxRes.json()).Answer || [];
      if (answers.length) {
        mxValid = true;
        const mxData = answers.map(a => a.data || '').join(' ').toLowerCase();
        if (mxData.includes('google') || mxData.includes('gmail')) mxProvider = 'Google Workspace';
        else if (mxData.includes('outlook') || mxData.includes('protection.outlook')) mxProvider = 'Microsoft 365';
        else if (mxData.includes('zoho')) mxProvider = 'Zoho Mail';
      }
    }
  } catch (e) {} finally { clearTimeout(mxTimer); }

  const foundSet = new Set(), ignore = ['example.com', 'sentry.io', 'wixpress.com', 'w3.org', 'schema.org'];
  const extractFn = (typeof ColdMailUtils !== 'undefined' && ColdMailUtils.extractEmailsFromText)
    ? ColdMailUtils.extractEmailsFromText
    : (txt => txt.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi) || []);

  const crawlAll = Promise.all(['/', '/contact', '/contact-us', '/careers', '/about'].map(async (p) => {
    const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), 4000);
    try {
      const res = await fetch(`https://${domain}${p}`, { signal: ctrl.signal, redirect: 'follow' });
      if (!res.ok) return;
      const ct = res.headers?.get?.('content-type') || '';
      if (ct && !/(?:text\/|application\/xhtml|application\/json)/i.test(ct)) return;
      for (const em of extractFn((await res.text()).slice(0, 250000))) {
        const cleanEm = String(em || '').toLowerCase().trim(), emDomain = cleanEm.split('@')[1] || '';
        if (!emDomain || ignore.some(b => emDomain.includes(b)) || /^(?:noreply|no-reply|donotreply)@/i.test(cleanEm) || /\.(?:png|jpg|jpeg|gif|svg|webp|css|js)$/i.test(cleanEm)) continue;
        foundSet.add(cleanEm);
      }
    } catch (e) {} finally { clearTimeout(timer); }
  }));

  let overallTimer;
  await Promise.race([crawlAll, new Promise(r => { overallTimer = setTimeout(r, 6000); })]);
  clearTimeout(overallTimer);

  const emails = Array.from(foundSet);
  return { status: emails.length ? 'found' : 'none', emails, mxValid, mxProvider, domain, source: emails.length ? 'company-site' : 'none' };
}

async function mutateSavedLeads(mutator) {
  if (!chrome.storage?.local) return;
  await enqueueLeadsMutation(async () => {
    try {
      const stored = await chrome.storage.local.get(['savedLeads']);
      const leads = Array.isArray(stored.savedLeads) ? [...stored.savedLeads] : [];
      const updated = mutator(leads);
      if (updated) await chrome.storage.local.set({ savedLeads: updated });
    } catch (e) {}
  });
}

const HIRING_LEAD_KEYWORDS_RE = /\b(?:hiring|we'?re hiring|we are hiring|we'?re looking for|we are looking for|looking to hire|open roles?|open positions?|job opening|join our team|looking for (?:a|an|passionate|experienced|talented|skilled|founding|senior|junior|full.?stack|backend|frontend|ai|ml|data|product|design|sales|growth|marketing|software|operations|finance|hr|qa)|(?:send|share|drop) (?:your )?(?:resume|cv|profile|portfolio|github)|apply (?:here|now|via|at|link)|immediate joiner|urgent hiring|internship|interns?|freelance|contract role|founding engineer|founding team|referrals?)\b/i;

function isHiringOrLeadWorthy(post, analysis) {
  if (analysis?.isGenuineHiringPost) return true;
  if (/(?:hiring|job|opening|recruit|intern|career|role)/i.test(String(analysis?.intent || ''))) return true;
  if (post?.jobCard?.title || post?.jobCard?.url) return true;
  if (HIRING_LEAD_KEYWORDS_RE.test(String(post?.postText || ''))) return true;
  return false;
}

async function saveLeadToStorage(post, analysis) {
  if (!chrome.storage?.local || !post || post.isPromotedAd || analysis?.isAd) return;
  if (!isHiringOrLeadWorthy(post, analysis)) return;
  const author = post.author || {};
  if (!author.name || author.name === 'LinkedIn Member' || author.name === 'Promoted Ad') return;
  const companyPage = isCompanyPagePost(post);
  const leadId = post.id || `${author.profileUrl}_${(post.postText || '').slice(0, 30)}`;

  await mutateSavedLeads((leads) => {
    const nowIso = new Date().toISOString();
    const entry = {
      id: leadId,
      savedAt: nowIso,
      postedAt: post.postedAt || '',
      postAgeText: post.postAgeText || '',
      postText: String(post.postText || '').slice(0, 4000),
      authorName: author.name,
      authorTitle: author.parsedTitle || author.headline || '',
      company: author.parsedCompany || post.jobCard?.company || (companyPage ? author.name : ''),
      domain: author.resolvedDomain || '', profileUrl: author.profileUrl || '', postUrl: post.postUrl || '',
      applyLinks: Array.isArray(post.applyLinks) ? post.applyLinks.filter(Boolean).slice(0, 6) : (post.jobCard?.url ? [post.jobCard.url] : []),
      isCompanyPage: companyPage, intent: analysis?.intent || 'Hiring / Job Opening', summary: analysis?.summary || '',
      keyTakeaways: Array.isArray(analysis?.keyTakeaways) ? analysis.keyTakeaways.slice(0, 6) : [],
      fitScore: analysis?.fitScore ?? null, fitReason: analysis?.fitReason || '',
      status: 'New',
      verifiedEmails: Array.from(new Set([...(post.emails?.foundInPost || []), ...(post.emails?.verified || []), ...(discoveredEmailsByPostId.get(leadId) || [])].filter(Boolean))),
      engagementType: post.engagementInfo?.type || '', engagerName: post.engagementInfo?.actorName || '',
      repostComment: post.repostInfo?.reposterComment ? String(post.repostInfo.reposterComment).slice(0, 800) : '',
      linkedinNote: companyPage ? '' : (analysis?.linkedinNote || ''), linkedinDM: companyPage ? '' : (analysis?.linkedinDM || ''),
      emailSubject: analysis?.emailSubject || '', emailBody: analysis?.emailBody || ''
    };
    const idx = leads.findIndex(l => l.id === leadId);
    if (idx !== -1) {
      entry.savedAt = leads[idx].savedAt || entry.savedAt;
      entry.postedAt = leads[idx].postedAt || post.postedAt || '';
      entry.postAgeText = leads[idx].postAgeText || entry.postAgeText || '';
      entry.postText = entry.postText || leads[idx].postText || '';
      entry.postUrl = entry.postUrl || leads[idx].postUrl || '';
      if (!entry.keyTakeaways.length && Array.isArray(leads[idx].keyTakeaways)) entry.keyTakeaways = leads[idx].keyTakeaways;
      entry.verifiedEmails = Array.from(new Set([...(leads[idx].verifiedEmails || []), ...entry.verifiedEmails]));
      entry.applyLinks = Array.from(new Set([...(leads[idx].applyLinks || []), ...(entry.applyLinks || [])])).slice(0, 6);
      entry.status = leads[idx].status || 'New';
      if (leads[idx].lastRemindedAt) entry.lastRemindedAt = leads[idx].lastRemindedAt;
      if (entry.fitScore == null && leads[idx].fitScore != null) entry.fitScore = leads[idx].fitScore;
      leads[idx] = entry;
    } else leads.unshift(entry);
    return leads.slice(0, 500);
  });
}

async function updateLeadEmailsInStorage(postId, emails) {
  if (!postId || !Array.isArray(emails) || !emails.length) return;
  const cleanEmails = emails.filter(Boolean);
  if (!cleanEmails.length) return;
  discoveredEmailsByPostId.set(postId, Array.from(new Set([...(discoveredEmailsByPostId.get(postId) || []), ...cleanEmails])));
  await mutateSavedLeads((leads) => {
    const idx = leads.findIndex(l => l.id === postId);
    if (idx === -1) return null;
    leads[idx] = { ...leads[idx], verifiedEmails: Array.from(new Set([...(leads[idx].verifiedEmails || []), ...cleanEmails])) };
    return leads;
  });
}

async function scanCompanyJobsBehindScenes(post) {
  const author = post?.author || {};
  const companyName = (author.parsedCompany || post?.jobCard?.company || (isCompanyPagePost(post) ? author.name : '') || '').trim();
  const domain = (author.resolvedDomain || '').trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0];
  const companyNorm = companyName.toLowerCase();

  let relatedLeads = [];
  try {
    const stored = await chrome.storage?.local?.get(['savedLeads', 'companyJobsCache']);
    const leads = Array.isArray(stored?.savedLeads) ? stored.savedLeads : [];
    relatedLeads = leads.filter(l => {
      const lComp = (l.company || '').trim().toLowerCase();
      const lDom = (l.domain || '').trim().toLowerCase();
      return (companyNorm && lComp && lComp === companyNorm) || (isValidCompanyDomain(domain) && lDom === domain);
    }).slice(0, 8).map(l => ({
      id: l.id,
      authorName: l.authorName,
      intent: l.intent,
      status: l.status || 'New',
      postedAt: l.postedAt || l.savedAt,
      postUrl: l.postUrl || '',
      applyLinks: l.applyLinks || [],
      verifiedEmails: l.verifiedEmails || []
    }));

    const cache = stored?.companyJobsCache && typeof stored.companyJobsCache === 'object' ? stored.companyJobsCache : {};
    const cacheKey = isValidCompanyDomain(domain) ? domain : companyNorm;
    const cached = cacheKey ? cache[cacheKey] : null;
    if (cached && (Date.now() - new Date(cached.scannedAt || 0).getTime()) < 6 * 3600000) {
      return {
        success: true,
        domain,
        companyName,
        careerPages: cached.careerPages || [],
        discoveredRoles: cached.discoveredRoles || [],
        companyPostsCount: relatedLeads.length,
        recentCompanyPosts: relatedLeads,
        fromCache: true
      };
    }
  } catch (e) {}

  if (!isValidCompanyDomain(domain)) {
    return {
      success: true,
      domain: '',
      companyName,
      careerPages: [],
      discoveredRoles: [],
      companyPostsCount: relatedLeads.length,
      recentCompanyPosts: relatedLeads,
      reason: 'No valid company domain'
    };
  }

  const candidateUrls = [
    `https://${domain}/careers`,
    `https://${domain}/jobs`,
    `https://${domain}/join-us`,
    `https://careers.${domain}`,
    `https://jobs.${domain}`,
    `https://${domain}/`
  ];
  const careerPages = new Set();
  const discoveredRoles = [];
  const seenRoleTitles = new Set();
  const atsRe = /https?:\/\/[^\s"'<>]*(?:greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|wellfound\.com|smartrecruiters\.com|bamboohr\.com|workdayjobs\.com|rippling\.com|icims\.com)[^\s"'<>]*/gi;
  const linkRe = /<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]{1,140}?)<\/a>/gi;

  await Promise.all(candidateUrls.map(async (url) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2800);
    try {
      const res = await fetch(url, { signal: ctrl.signal, redirect: 'follow' });
      if (!res.ok) return;
      const finalUrl = res.url || url;
      const html = (await res.text()).slice(0, 120000);
      if (/career|job|hiring|openings|join-us|positions|talent/i.test(finalUrl) || /open\s+(?:positions|roles)|we(?:'|&#39;)re\s+hiring|join\s+our\s+team/i.test(html)) {
        careerPages.add(finalUrl);
      }
      const atsMatches = html.match(atsRe) || [];
      for (const m of atsMatches.slice(0, 4)) careerPages.add(m.replace(/["'<>].*$/, ''));
      let lm;
      while ((lm = linkRe.exec(html)) !== null && discoveredRoles.length < 10) {
        const href = lm[1] || '';
        const text = lm[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        if (!text || text.length < 4 || text.length > 90) continue;
        if (/(career|jobs|join|hiring|openings|positions)/i.test(href) && !/^https?:\/\/(?:twitter|x|facebook|instagram|youtube|linkedin)\.com/i.test(href)) {
          try { careerPages.add(new URL(href, finalUrl).href); } catch {}
        }
        if (/(engineer|developer|intern|designer|product\s*manager|analyst|scientist|founder|lead|architect|devops|backend|frontend|full[\s-]?stack|ai\b|ml\b)/i.test(text) &&
            /(job|career|role|opening|position|apply|greenhouse|lever|ashby|workable)/i.test(href)) {
          const norm = text.toLowerCase();
          if (!seenRoleTitles.has(norm)) {
            seenRoleTitles.add(norm);
            try { discoveredRoles.push({ title: text, url: new URL(href, finalUrl).href }); } catch {}
          }
        }
      }
    } catch (e) {
    } finally { clearTimeout(timer); }
  }));

  const result = {
    domain,
    companyName,
    careerPages: Array.from(careerPages).slice(0, 5),
    discoveredRoles: discoveredRoles.slice(0, 6),
    scannedAt: new Date().toISOString()
  };

  try {
    const cacheKey = domain || companyNorm;
    if (cacheKey && chrome.storage?.local) {
      const existing = (await chrome.storage.local.get(['companyJobsCache'])).companyJobsCache || {};
      const keys = Object.keys(existing);
      if (keys.length > 100) delete existing[keys[0]];
      existing[cacheKey] = result;
      await chrome.storage.local.set({ companyJobsCache: existing });
    }
  } catch (e) {}

  return {
    success: true,
    ...result,
    companyPostsCount: relatedLeads.length,
    recentCompanyPosts: relatedLeads
  };
}

if (typeof chrome !== 'undefined' && chrome.runtime?.onInstalled) {
  chrome.runtime.onInstalled.addListener(() => {
    autoSyncMyProfileOnLaunch().catch(() => {});
    if (chrome.tabs?.query) {
      chrome.tabs.query({ url: '*://*.linkedin.com/*' }).then((tabs) => {
        (tabs || []).forEach((t) => { if (t?.id != null) ensureScriptsInjected(t.id); });
      }).catch(() => {});
    }
  });
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    isLinkedInTabUrl, pickBestFallbackGeminiModel, isCompanyPagePost,
    generateSmartHeuristicAnalysis, findVerifiedEmailBehindScenes,
    scanCompanyJobsBehindScenes,
    saveLeadToStorage, updateLeadEmailsInStorage,
    handleAnalyzePost, getSavedAIAnalysisForPost, saveAIAnalysisForPost,
    extractLocationFromPost, extractRoleFromPost, fitLinkedinNote
  };
}
