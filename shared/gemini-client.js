/**
 * Gemini AI Client — LinkedIn Post Intelligence & Personalised Outreach Generator
 */

const EXPLICIT_GEMINI_API_KEY = "";
const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

const _lim = (rpm, rpd, tpm = 250000) => ({ rpm, tpm, rpd });
const MODEL_RATE_LIMITS = {
  'gemini-3.5-flash-lite': _lim(15, 500), 'gemini-3.1-flash-lite': _lim(15, 500),
  'gemini-2.5-flash-lite': _lim(10, 20), 'gemini-3.8-flash': _lim(5, 20),
  'gemini-3.6-flash': _lim(5, 20), 'gemini-3-flash': _lim(5, 20),
  'gemini-4-hydrogen': _lim(5, 20), 'gemma-4-26b': _lim(30, 14400, 16000),
  'gemma-4-26b-a4b-it': _lim(30, 14400, 16000),
  'gemma-4-31b': _lim(30, 14400, 16000),
  'gemma-4-31b-it': _lim(30, 14400, 16000)
};

const FALLBACK_MODEL_PRIORITY = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-2.5-flash-lite',
  'gemma-4-31b-it',
  'gemma-4-26b-a4b-it',
  'gemini-3.8-flash',
  'gemini-3-flash'
];

function parseRateLimitError(errorMsg = '') {
  const msg = String(errorMsg || '');
  let retryMs = 0;
  const retryMatch = msg.match(/retry\s+in\s+(?:(\d+)\s*h)?\s*(?:(\d+)\s*m)?\s*(?:([\d.]+)\s*s)?/i);
  if (retryMatch && (retryMatch[1] || retryMatch[2] || retryMatch[3])) {
    const h = parseInt(retryMatch[1] || '0', 10);
    const m = parseInt(retryMatch[2] || '0', 10);
    const s = parseFloat(retryMatch[3] || '0');
    retryMs = Math.ceil(((h * 3600) + (m * 60) + s) * 1000);
  }
  const limitMatch = msg.match(/\blimit:\s*(\d+)/i);
  const limit = limitMatch ? parseInt(limitMatch[1], 10) : null;
  const modelMatch = msg.match(/\bmodel:\s*([a-z0-9._-]+)/i);
  const model = modelMatch ? modelMatch[1].replace(/[.,;:]+$/, '').trim().toLowerCase() : null;
  const isDaily = /per.?day|rpd|daily|free_tier_requests/i.test(msg) || retryMs >= 10 * 60 * 1000;
  return { retryMs, limit, model, isDaily };
}

const DEFAULT_WRITING_STYLE = {
  enabled: true,
  enforceLowercase: true,
  noDashesOrApostrophes: true,
  noCommaBeforeAnd: true,
  shortBluntTone: true,
  verifiedFacts: '',
  bannedWords: 'excited to apply, passionate about, stands out, aligns perfectly, leverage, delve, thrilled',
  customInstructions: 'get straight to the point in the first line. short direct sentences, everyday words, contractions without apostrophes like im, ive, dont, cant. no formal sign offs.'
};

function parseApiKeyList(rawKeys, singleKey = '') {
  const list = [];
  const add = (v) => { const k = String(v || '').trim(); if (k && !list.includes(k)) list.push(k); };
  if (Array.isArray(rawKeys)) rawKeys.forEach(add);
  else if (typeof rawKeys === 'string') rawKeys.split(/[\r\n,;\s]+/).forEach(add);
  if (typeof singleKey === 'string') singleKey.split(/[\r\n,;\s]+/).forEach(add);
  return list;
}

class GeminiClient {
  constructor(apiKey = null, model = null) {
    const parsed = parseApiKeyList(null, typeof apiKey === 'string' ? apiKey : '');
    this._explicitApiKey = parsed[0] || null;
    this._explicitApiKeys = parsed;
    this._explicitModel = (typeof model === 'string' && model.trim()) ? model.trim() : null;
    this._modelOverridden = Boolean(this._explicitModel);
    this._loadedStoredModel = null;
    this.apiKey = this._explicitApiKey || EXPLICIT_GEMINI_API_KEY;
    this.apiKeys = parsed.length ? parsed : parseApiKeyList(null, EXPLICIT_GEMINI_API_KEY);
    this.model = this._explicitModel || DEFAULT_GEMINI_MODEL;
    this.userProfile = {};
    this.baseResumes = [];
    this.writingStyle = { ...DEFAULT_WRITING_STYLE };
    this._quotaState = {};
    this._rotationIndex = 0;
  }

  setModel(modelId) {
    if (typeof modelId === 'string' && modelId.trim()) {
      this.model = modelId.trim();
      this._modelOverridden = true;
    }
  }

  _keyId(key) { return (!key || key.length < 10) ? (key || 'none') : `${key.slice(0, 6)}..${key.slice(-4)}`; }
  _todayStr() { return new Date().toISOString().slice(0, 10); }
  _getLimitsForModel(modelId = this.model) { return MODEL_RATE_LIMITS[(modelId || '').toLowerCase()] || { rpm: 10, tpm: 250000, rpd: 100 }; }
  _endpoint(key) { return `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent?key=${encodeURIComponent(key)}`; }

  async _parseError(res) {
    let msg = `Gemini API error ${res.status}`;
    try { const j = JSON.parse(await res.text()); if (j.error?.message) msg = j.error.message; } catch (e) {}
    return msg;
  }

  async loadConfig() {
    let stored = {};
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      try {
        stored = (await chrome.storage.local.get(['geminiApiKey', 'geminiApiKeys', 'geminiModel', 'userProfile', 'baseResumes', 'writingStyle', 'apiQuotaState', 'apiKeyRotationIndex'])) || {};
      } catch (e) {}
    }
    this.apiKeys = this._explicitApiKeys.length
      ? [...this._explicitApiKeys]
      : (parseApiKeyList(stored.geminiApiKeys, stored.geminiApiKey).length ? parseApiKeyList(stored.geminiApiKeys, stored.geminiApiKey) : parseApiKeyList(null, EXPLICIT_GEMINI_API_KEY));
    this.apiKey = this.apiKeys[0] || '';

    const storedModel = typeof stored.geminiModel === 'string' ? stored.geminiModel.trim() : '';
    if (this._explicitModel) this.model = this._explicitModel;
    else if (!this._modelOverridden && (!this.model || this.model === DEFAULT_GEMINI_MODEL || this.model === this._loadedStoredModel)) {
      this.model = storedModel || DEFAULT_GEMINI_MODEL;
    }
    this._loadedStoredModel = storedModel || null;

    this.userProfile = (stored.userProfile && typeof stored.userProfile === 'object') ? stored.userProfile : {};
    this.baseResumes = Array.isArray(stored.baseResumes) ? stored.baseResumes : [];
    this.writingStyle = (stored.writingStyle && typeof stored.writingStyle === 'object') ? { ...DEFAULT_WRITING_STYLE, ...stored.writingStyle } : { ...DEFAULT_WRITING_STYLE };
    this._quotaState = (stored.apiQuotaState && typeof stored.apiQuotaState === 'object') ? stored.apiQuotaState : {};
    this._rotationIndex = Number.isInteger(stored.apiKeyRotationIndex) ? stored.apiKeyRotationIndex : 0;
    return { apiKey: this.apiKey, apiKeys: this.apiKeys, model: this.model, userProfile: this.userProfile, baseResumes: this.baseResumes, writingStyle: this.writingStyle };
  }

  async getApiKey() { return (await this.loadConfig()).apiKey; }
  async getUserProfile() { return (await this.loadConfig()).userProfile; }

  _getBucket(key, modelId = this.model) {
    const bucketKey = `${this._keyId(key)}::${(modelId || this.model || DEFAULT_GEMINI_MODEL).toLowerCase()}`;
    const today = this._todayStr(), now = Date.now(), prev = this._quotaState[bucketKey] || {};
    return (this._quotaState[bucketKey] = {
      rpmTimestamps: (prev.rpmTimestamps || []).filter(ts => now - ts < 60000),
      rpdDate: today,
      rpdCount: prev.rpdDate === today ? (prev.rpdCount || 0) : 0,
      cooldownUntil: (prev.cooldownUntil && prev.cooldownUntil > now) ? prev.cooldownUntil : 0
    });
  }

  getQuotaSnapshot(modelId = this.model) {
    const limits = this._getLimitsForModel(modelId), keys = this.apiKeys || [];
    const activeKeyIndex = keys.length ? (this._rotationIndex % keys.length) : 0, now = Date.now();
    const perKey = keys.map((k, index) => {
      const b = this._getBucket(k, modelId);
      const cooldownSeconds = b.cooldownUntil > now ? Math.ceil((b.cooldownUntil - now) / 1000) : 0;
      return { index, keyHint: this._keyId(k), rpmUsed: b.rpmTimestamps.length, rpmLimit: limits.rpm, rpdUsed: b.rpdCount, rpdLimit: limits.rpd, cooldownSeconds, exhausted: cooldownSeconds > 0 || b.rpdCount >= limits.rpd, rpmFull: b.rpmTimestamps.length >= limits.rpm };
    });
    const current = perKey[activeKeyIndex] || { index: 0, keyHint: 'none', rpmUsed: 0, rpmLimit: limits.rpm, rpdUsed: 0, rpdLimit: limits.rpd };
    return { model: modelId, limits, totalKeys: keys.length, activeKeyIndex, current, perKey };
  }

  async _saveQuotaState() {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({ apiQuotaState: this._quotaState, apiKeyRotationIndex: this._rotationIndex }).catch(() => {});
    }
  }

  async _recordUsage(key, modelId) {
    const b = this._getBucket(key, modelId);
    b.rpmTimestamps.push(Date.now());
    b.rpdCount += 1;
    await this._saveQuotaState();
  }

  async _markCooldown(key, modelId, isDaily = false, errorMsg = '') {
    const parsed = parseRateLimitError(errorMsg);
    const targetModel = parsed.model || modelId || this.model;
    const effectiveDaily = Boolean(isDaily || parsed.isDaily);
    const normModel = String(targetModel).toLowerCase();
    if (parsed.limit > 0 && effectiveDaily) {
      const base = this._getLimitsForModel(normModel);
      MODEL_RATE_LIMITS[normModel] = { ...base, rpd: parsed.limit };
    }
    const b = this._getBucket(key, targetModel), limits = this._getLimitsForModel(targetModel);
    b.cooldownUntil = Date.now() + (parsed.retryMs > 0 ? parsed.retryMs : (effectiveDaily ? 6 * 3600 * 1000 : 62000));
    if (effectiveDaily) b.rpdCount = Math.max(b.rpdCount, parsed.limit || limits.rpd);
    await this._saveQuotaState();
    return parsed;
  }

  selectHealthyFallbackModel(excludeModels = []) {
    const excluded = new Set((excludeModels || []).map(m => String(m || '').toLowerCase()));
    for (const candidate of FALLBACK_MODEL_PRIORITY) {
      if (excluded.has(candidate.toLowerCase())) continue;
      if (this._selectCandidateKeys(candidate).length > 0) return candidate;
    }
    return null;
  }

  _selectCandidateKeys(modelId = this.model) {
    const keys = this.apiKeys;
    if (!keys?.length) return [];
    const limits = this._getLimitsForModel(modelId), start = this._rotationIndex % keys.length;
    const healthy = [], fallback = [];
    for (let i = 0; i < keys.length; i++) {
      const idx = (start + i) % keys.length, key = keys[idx], b = this._getBucket(key, modelId);
      if (b.cooldownUntil > Date.now() || b.rpdCount >= limits.rpd) continue;
      (b.rpmTimestamps.length < limits.rpm ? healthy : fallback).push({ key, idx });
    }
    return [...healthy, ...fallback];
  }

  async listModels(apiKey = null) {
    const key = (apiKey && apiKey.trim()) || (await this.getApiKey());
    if (!key) throw new Error("Gemini API key is not configured.");
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`);
    if (!res.ok) throw new Error(await this._parseError(res));
    return ((await res.json()).models || [])
      .filter(m => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
      .map(m => ({ id: (m.name || '').replace(/^models\//, ''), displayName: m.displayName || m.name, inputTokenLimit: m.inputTokenLimit || 0, outputTokenLimit: m.outputTokenLimit || 0 }));
  }

  async _callGemini(prompt, imageBase64 = null, imageMimeType = 'image/jpeg') {
    await this.loadConfig();
    if (!this.apiKeys?.length) throw new Error("Gemini API key is not configured. Enter one or more keys in extension settings (⚙).");

    const parts = [{ text: prompt }];
    if (imageBase64) parts.push({ inline_data: { mime_type: imageMimeType || 'image/jpeg', data: imageBase64.replace(/^data:[^;]+;base64,/, '') } });

    const triedModels = [];
    let lastError = null;

    while (this.model && !triedModels.includes(this.model.toLowerCase())) {
      triedModels.push(this.model.toLowerCase());
      const candidates = this._selectCandidateKeys(this.model);
      if (!candidates.length) {
        const nextModel = this.selectHealthyFallbackModel(triedModels);
        if (nextModel) {
          this.model = nextModel;
          if (typeof chrome !== 'undefined' && chrome.storage?.local) {
            await chrome.storage.local.set({ geminiModel: nextModel }).catch(() => {});
          }
          continue;
        }
        const snap = this.getQuotaSnapshot(this.model);
        throw lastError || new Error(`All ${snap.totalKeys} key(s) reached daily/cooldown limit for ${this.model} (${snap.limits.rpd} RPD). Switch model or add another key.`);
      }

      const genConfig = /^gemma-/i.test(this.model)
        ? { temperature: 0.25 }
        : { response_mime_type: 'application/json', temperature: 0.25 };

      for (const { key, idx } of candidates) {
        this._rotationIndex = (idx + 1) % this.apiKeys.length;
        const res = await fetch(this._endpoint(key), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: genConfig })
        });
        if (!res.ok) {
          const msg = await this._parseError(res);
          if (res.status === 429 || /quota|rate.?limit|resource_exhausted/i.test(msg)) {
            await this._markCooldown(key, this.model, /per.?day|rpd|daily|free_tier_requests/i.test(msg), msg);
            lastError = new Error(msg);
            continue;
          }
          throw new Error(msg);
        }
        await this._recordUsage(key, this.model);
        const raw = (await res.json()).candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (!raw) throw new Error("No response generated by Gemini model.");
        try { return JSON.parse(raw.replace(/^```json\s*/i, '').replace(/\s*```$/, '').trim()); }
        catch (e) { throw new Error("Could not parse Gemini JSON response: " + raw.substring(0, 200)); }
      }

      const nextModel = this.selectHealthyFallbackModel(triedModels);
      if (nextModel) {
        this.model = nextModel;
        if (typeof chrome !== 'undefined' && chrome.storage?.local) {
          await chrome.storage.local.set({ geminiModel: nextModel }).catch(() => {});
        }
        continue;
      }
      break;
    }
    throw lastError || new Error(`Rate limit exceeded across all available keys and fallback models.`);
  }

  async analyzePost({ postText, authorName, authorTitle, authorCompany, isCompanyPage = false, connectionDegree = '', foundEmails = [], repostInfo, imageBase64, imageMimeType, documentText = '', imageAltText = '', targetBackground = '' }) {
    const cfg = await this.loadConfig();
    const userProfile = cfg.userProfile, writingStyle = cfg.writingStyle || DEFAULT_WRITING_STYLE;
    const baseResumes = Array.isArray(cfg.baseResumes) ? cfg.baseResumes : [];

    const sys = `LinkedIn intelligence analyst, career strategist, and cold outreach writer. Return ONLY valid JSON (no markdown).
RULES:
1. PROMOTED AD ("Promoted"/ad): set "isAd": true and sensible defaults.
2. REPOST: target ORIGINAL AUTHOR ("Author"), NOT reposter.
3. HIRING & SKILLS: extract role, location (no duplicate "Location:" prefix), hiring contact, any explicit subject/application rule, "directSkills" (explicitly asked in post/doc), and "expectedSkills" (implicit skills expected for this role). Flag "isLowSignalOrBait": true if post is engagement bait (e.g. "comment interested for referral").
4. FIT RANKING: score "fitScore" (integer 1-10) honestly against MY PROFILE + BASE RESUMES. Explain "fitReason" and "gapStrategy" (if post asks 1-3 YOE or a stretch skill, never hide it: state confidently how candidate ramps up in days via fast execution and shadowing).
5. TAILORED RESUME: pick best matching resume from BASE RESUMES (or "Profile-based" if none). Build "tailoredResume" weaving in "directSkills" and "expectedSkills" truthfully by reframing ONLY real experience, projects, education, and skills from MY PROFILE / BASE RESUMES. NEVER invent fake companies, degrees, or projects.
6. EMAIL: highlight personal achievements, projects, and relevant experience; address YOE/skill gaps head on with high agency confidence (ramp in days/shadowing), never undersell. Tone: light, witty, slightly sarcastic, casual professional, never offensive or cringey; add subtle desi flavor ONLY if the post itself has a funny/casual/desi vibe, else keep it clean.
7. LINKEDIN NOTE & DM: personalize deeply to ORIGINAL AUTHOR's background (shared alumni like JIIT/Jaypee, B.Tech/M.Tech, same tech/domain, specific praise for their work) so they want to reply. NEVER say "i will share my resume", "send my resume", or "attach my resume" in LinkedIn Note/DM. Personal authors: "linkedinNote" <= 300 chars; "linkedinDM" 2-4 sentences.
8. Company/Brand Page: set "linkedinNote":"" and "linkedinDM":""; set "targetForOutreach.name" to company/hiring team (+ email if given); write "emailSubject"/"emailBody" to Hiring Team if hiring or email exists, else "".
9. Hindi/Hinglish posts: analyze & write outreach in English. Tagged brands (@Swiggy) in body are NOT the author.
10. HARD FORMAT RULES (NO EXCEPTIONS): NEVER use apostrophes (',’,backtick -> use im, ive, dont, cant), NEVER use dashes (-,–,—), NEVER leave placeholders ([Insert Link], [Your Name], <link>, TBD). Use ONLY real URLs/projects from MY PROFILE / BASE RESUMES.
JSON SCHEMA: {"isAd":false,"isLowSignalOrBait":false,"isGenuinePersonPost":true,"isGenuineHiringPost":true,"fitScore":8,"fitReason":"","gapStrategy":"","directSkills":[""],"expectedSkills":[""],"summary":"","intent":"Hiring / Job Opening | Sales / Pitch | Thought Leadership | Company Announcement | Personal Milestone | Educational | Industry News | Networking | Promoted Ad","urgency":"High | Medium | Low","keyTakeaways":[""],"targetForOutreach":{"name":"","reason":""},"coldOutreachAngle":"","linkedinNote":"","linkedinDM":"","emailSubject":"","emailBody":"","tailoredResume":{"baseResumeUsed":"","targetRole":"","summary":"","highlightedSkills":[""],"tailoredExperience":[{"role":"","company":"","duration":"","bullets":[""]}],"tailoredProjects":[{"name":"","tech":"","bullets":[""]}],"education":"","skillsAddedFromPost":[""]},"imageAnalysis":{"hasImage":false,"isValuableContext":false,"description":"","insight":""},"recommendedAction":""}`;

    const ctx = [`ORIGINAL AUTHOR: ${authorName || 'Unknown'} — ${authorTitle || 'Title unknown'} at ${authorCompany || 'Unknown company'}`];
    if (isCompanyPage) ctx.push('AUTHOR TYPE: Company / Brand Page (do NOT write personal LinkedIn Note or DM)');
    if (connectionDegree) ctx.push(`CONNECTION DEGREE: ${connectionDegree}`);
    if (targetBackground) ctx.push(`TARGET AUTHOR BACKGROUND CUES: ${targetBackground}`);
    if (Array.isArray(foundEmails) && foundEmails.length) ctx.push(`EXPLICIT EMAILS IN POST: ${foundEmails.join(', ')}`);
    if (repostInfo?.isRepost) {
      ctx.push(`POST TYPE: ${repostInfo.isQuoteRepost ? 'Quote Repost' : 'Direct Repost'}`, `REPOSTED BY: ${repostInfo.reposterName || 'Unknown'} (${repostInfo.reposterTitle || ''})`);
      if (repostInfo.reposterComment) ctx.push(`REPOSTER COMMENTARY: "${repostInfo.reposterComment}"`);
      ctx.push(`IMPORTANT: Target ${authorName || 'the original author'}, NOT the reposter.`);
    }

    const pRows = [
      ['Name', userProfile.name], ['Headline', userProfile.headline], ['Location', userProfile.location],
      ['Education', userProfile.education], ['Experience', userProfile.experience],
      ['Achievements', userProfile.achievements], ['Portfolio/GitHub', userProfile.portfolio],
      ['Projects', userProfile.projects], ['Skills', userProfile.skills],
      ['Bio', userProfile.bio], ['Full LinkedIn Profile', userProfile.fullProfileText]
    ].filter(([, v]) => Boolean(v));
    if (pRows.length) ctx.push('\nMY PROFILE (use ONLY real details):', ...pRows.map(([k, v]) => `${k}: ${v}`));

    if (baseResumes.length) {
      ctx.push('\nUPLOADED BASE RESUMES (pick best fit and tailor truthfully):');
      baseResumes.forEach((r, idx) => {
        ctx.push(`--- RESUME ${idx + 1}: ${r.name || `Resume ${idx + 1}`} ---\n${String(r.text || '').slice(0, 3500)}`);
      });
    }

    if (writingStyle?.enabled) {
      ctx.push('\nWRITING STYLE (apply to outreach fields):');
      if (writingStyle.enforceLowercase) ctx.push('- lowercase only');
      if (writingStyle.noDashesOrApostrophes) ctx.push("- no dashes or apostrophes (use im, ive, dont, cant)");
      if (writingStyle.noCommaBeforeAnd) ctx.push('- no comma before "and"');
      if (writingStyle.shortBluntTone) ctx.push('- short blunt cadence, no formal sign offs');
      if (writingStyle.verifiedFacts) ctx.push(`- verified facts only: ${writingStyle.verifiedFacts}`);
      if (writingStyle.bannedWords) ctx.push(`- forbidden words: ${writingStyle.bannedWords}`);
      if (writingStyle.customInstructions) ctx.push(`- extra: ${writingStyle.customInstructions}`);
      ctx.push('- budgets: linkedinNote<=260 chars, linkedinDM 2-3 sentences, emailBody<=140 words.');
    }

    if (documentText) ctx.push(`\nEXTRACTED DOCUMENT / PDF / SLIDE TEXT:\n${documentText.slice(0, 3500)}`);
    if (imageAltText) ctx.push(`\nIMAGE ALT TEXT:\n${imageAltText}`);

    const attachImage = (imageBase64 && (!documentText || documentText.length < 200)) ? imageBase64 : null;
    const prompt = `${sys}\n\n${ctx.join('\n')}\n\nPOST CONTENT:\n"""\n${postText || '(No text content)'}\n"""\n\n${attachImage ? 'Image attached. Analyze carefully.' : (documentText ? 'Document/slide text already extracted above.' : 'No image attached.')}`;
    const result = this.sanitizeOutreach(await this._callGemini(prompt, attachImage, imageMimeType), userProfile, writingStyle);
    if (result && typeof result === 'object') {
      if (result.fitScore != null) {
        const n = Math.round(Number(result.fitScore));
        result.fitScore = Number.isFinite(n) ? Math.max(1, Math.min(10, n)) : null;
      }
      if (isCompanyPage) {
        result.linkedinNote = '';
        result.linkedinDM = '';
        result.isGenuinePersonPost = false;
      } else if (typeof result.linkedinNote === 'string' && result.linkedinNote.length > 300) {
        result.linkedinNote = result.linkedinNote.slice(0, 300).trim();
      }
    }
    return result;
  }

  sanitizeOutreach(analysis, userProfile = {}, writingStyle = null) {
    if (!analysis || typeof analysis !== 'object') return analysis;
    const style = writingStyle || this.writingStyle || DEFAULT_WRITING_STYLE;
    const stripHardRules = (val, applyStyle = true) => {
      if (typeof val !== 'string' || !val) return val || '';
      let out = val;
      if (userProfile.name) out = out.replace(/\[(?:Your Name|Name)\]/gi, userProfile.name);
      if (userProfile.portfolio) out = out.replace(/\[(?:Insert\s+)?(?:Portfolio|GitHub|Project|Work)?\s*Link\]/gi, userProfile.portfolio);
      out = out
        .replace(/[^\n.!?]*\[(?:Insert|Your|Company|Specific|Add|Enter|Paste|Link|URL|Role|Project)[^\]]*\][^\n.!?]*[.!?]?/gi, '')
        .replace(/\[(?:Insert|Your|Company|Specific|Add|Enter|Paste|Link|URL|Role|Project)[^\]]*\]/gi, '')
        .replace(/<[^>]{1,40}>/g, (m) => /^https?:\/\//i.test(m) ? m : '')
        .replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
      const forcedStyle = applyStyle
        ? { ...(style || {}), enabled: true, noDashesOrApostrophes: true }
        : { enabled: true, enforceLowercase: false, noDashesOrApostrophes: true, noCommaBeforeAnd: false, shortBluntTone: false, bannedWords: style?.bannedWords || '' };
      return enforceWritingStyle(out, forcedStyle);
    };
    const stripResumePitch = (val) => stripHardRules(val, true)
      .replace(/\b(?:i will|ill|i can|let me|happy to|love to)\s+(?:share|send|attach)\s+(?:my\s+)?(?:resume|cv)\b[^.!\n]*[.!]?/gi, '')
      .replace(/[ \t]{2,}/g, ' ').trim();

    const sanitized = {
      ...analysis,
      coldOutreachAngle: stripHardRules(analysis.coldOutreachAngle, true),
      linkedinNote: stripResumePitch(analysis.linkedinNote),
      linkedinDM: stripResumePitch(analysis.linkedinDM),
      emailSubject: stripHardRules(analysis.emailSubject, true),
      emailBody: stripHardRules(analysis.emailBody, true),
      fitReason: stripHardRules(analysis.fitReason, false),
      gapStrategy: stripHardRules(analysis.gapStrategy, false)
    };
    if (analysis.tailoredResume && typeof analysis.tailoredResume === 'object') {
      const tr = analysis.tailoredResume;
      const cleanArr = (arr) => Array.isArray(arr) ? arr.map(x => stripHardRules(String(x || ''), false)).filter(Boolean) : [];
      sanitized.tailoredResume = {
        baseResumeUsed: stripHardRules(tr.baseResumeUsed || '', false),
        targetRole: stripHardRules(tr.targetRole || '', false),
        summary: stripHardRules(tr.summary || '', false),
        highlightedSkills: cleanArr(tr.highlightedSkills),
        tailoredExperience: Array.isArray(tr.tailoredExperience) ? tr.tailoredExperience.map(e => ({
          role: stripHardRules(e?.role || '', false),
          company: stripHardRules(e?.company || '', false),
          duration: stripHardRules(e?.duration || '', false),
          bullets: cleanArr(e?.bullets)
        })) : [],
        tailoredProjects: Array.isArray(tr.tailoredProjects) ? tr.tailoredProjects.map(p => ({
          name: stripHardRules(p?.name || '', false),
          tech: stripHardRules(p?.tech || '', false),
          bullets: cleanArr(p?.bullets)
        })) : [],
        education: stripHardRules(tr.education || '', false),
        skillsAddedFromPost: cleanArr(tr.skillsAddedFromPost)
      };
    }
    return sanitized;
  }
}

function enforceWritingStyle(text, style = DEFAULT_WRITING_STYLE) {
  if (!text || typeof text !== 'string' || !style?.enabled) return text || '';
  const protectedTokens = [];
  let out = text.replace(/(?:https?:\/\/[^\s]+|[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g, (m) => {
    protectedTokens.push(style.enforceLowercase ? m.toLowerCase() : m);
    return `__PROTECTED_${protectedTokens.length - 1}__`;
  });
  if (style.bannedWords) {
    for (const term of String(style.bannedWords).split(',').map(s => s.trim()).filter(s => s.length >= 2)) {
      out = out.replace(new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'), '');
    }
  }
  if (style.shortBluntTone) {
    out = out.replace(/^(?:best|warm|kind)?\s*regards,?\s*$/gim, '').replace(/\b(?:i hope you(?:'|’)?re doing well|i hope this finds you well)[.!,\s]*/gi, '');
  }
  if (style.noDashesOrApostrophes) out = out.replace(/['’`]/g, '').replace(/[-–—]+/g, ' ');
  if (style.noCommaBeforeAnd) out = out.replace(/,\s+and\b/gi, ' and');
  if (style.enforceLowercase) out = out.replace(/__PROTECTED_\d+__|[^_]+|_/g, (s) => /^__PROTECTED_\d+__$/.test(s) ? s : s.toLowerCase());
  out = out.replace(/[ \t]{2,}/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').replace(/\s+([.,!?])/g, '$1').trim();
  protectedTokens.forEach((v, i) => { out = out.replace(`__PROTECTED_${i}__`, v); });
  return out;
}

const EXPORTS = { GeminiClient, EXPLICIT_GEMINI_API_KEY, DEFAULT_GEMINI_MODEL, MODEL_RATE_LIMITS, FALLBACK_MODEL_PRIORITY, DEFAULT_WRITING_STYLE, parseApiKeyList, parseRateLimitError, enforceWritingStyle };
if (typeof module !== 'undefined' && module.exports) module.exports = EXPORTS;
if (typeof globalThis !== 'undefined') Object.assign(globalThis, EXPORTS);
