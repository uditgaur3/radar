/**
 * Automated unit & runtime contract test suite for ColdMail Radar core utilities,
 * GeminiClient configuration/models, and service-worker message contracts.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const {
  parseHeadline,
  inferCompanyDomain,
  inferCompanyFromDomain,
  extractEmailsFromText,
  generateEmailPermutations,
  buildIntelligenceLinks,
  parseLinkedInUrl,
  cleanRoleName,
  isValidRoleName,
  stripSocialEngagementNoise
} = require('./shared/utils.js');

const {
  GeminiClient,
  DEFAULT_GEMINI_MODEL,
  parseRateLimitError
} = require('./shared/gemini-client.js');

async function main() {
  console.log('🧪 Starting ColdMail Radar Core & Runtime Unit Tests...\n');

  // 1. Headline parsing tests
  console.log('1. Testing Headline Parsing:');
  const testCasesHeadline = [
    {
      input: 'Senior Software Engineer at Google',
      expectedTitle: 'Senior Software Engineer',
      expectedCompany: 'Google'
    },
    {
      input: 'Founder & CEO @ TechCorp | Ex-Apple',
      expectedTitle: 'Founder & CEO',
      expectedCompany: 'TechCorp'
    },
    {
      input: 'VP of Sales - Stripe',
      expectedTitle: 'VP of Sales',
      expectedCompany: 'Stripe'
    },
    {
      input: 'Product Manager | Microsoft (3 yrs)',
      expectedTitle: 'Product Manager',
      expectedCompany: 'Microsoft'
    },
    {
      input: 'Software Engineer at Mercedes-Benz | Automotive',
      expectedTitle: 'Software Engineer',
      expectedCompany: 'Mercedes-Benz'
    }
  ];

  testCasesHeadline.forEach((tc, idx) => {
    const res = parseHeadline(tc.input);
    assert.strictEqual(res.title, tc.expectedTitle, `Failed title for "${tc.input}"`);
    assert.strictEqual(res.company, tc.expectedCompany, `Failed company for "${tc.input}"`);
    console.log(`  ✓ Case ${idx + 1}: "${tc.input}" -> Title: "${res.title}", Company: "${res.company}"`);
  });

  // 2. Email extraction & typo repair tests
  console.log('\n2. Testing Email Extraction from Post Text:');
  const samplePost = `
  We are expanding our core platform engineering team at Acme Corp!
  If you love building distributed systems, reach out directly.
  Send your resume to careers@acmecorp.io or ping sarah.connor@acme.com for questions.
  `;
  const extracted = extractEmailsFromText(samplePost);
  assert.strictEqual(extracted.length, 2);
  assert.ok(extracted.includes('careers@acmecorp.io'));
  assert.ok(extracted.includes('sarah.connor@acme.com'));
  console.log(`  ✓ Extracted emails correctly: ${extracted.join(', ')}`);

  const userScreenshotPost = `
  Hiring: Senior QA Engineer / QA Lead | Remote WFH (UK Time Zone)
  career@omexinfotech.com
  Experience Required: 10-14 Years
  `;
  const extractedUserPost = extractEmailsFromText(userScreenshotPost);
  assert.deepStrictEqual(extractedUserPost, ['career@omexinfotech.com']);
  const inferredComp = inferCompanyFromDomain(extractedUserPost[0].split('@')[1]);
  assert.strictEqual(inferredComp, 'Omex Infotech');
  console.log(`  ✓ Screenshot Post Verified: extracted "${extractedUserPost[0]}" -> "${inferredComp}"`);

  // 3. Domain inference, role cleaning & social noise stripping
  console.log('\n3. Testing Domain Inference, Role Validation & Noise Stripping:');
  assert.strictEqual(inferCompanyDomain('SaveSage'), 'savesage.com');
  assert.strictEqual(inferCompanyDomain('Blinkit'), 'blinkit.com');
  assert.strictEqual(cleanRoleName('**Product Management Interns** | Remote'), 'Product Management Interns');
  assert.strictEqual(isValidRoleName('Product Management Interns'), true);
  assert.strictEqual(isValidRoleName('(2026-27)'), false);

  const noisyText = [
    'Krati Jain 🏳️‍🌈 likes this',
    '13,623 followers',
    '2h • Edited •',
    'Promoted',
    "🚀 We're Hiring | Product Management Interns at SaveSage!",
    'Apply: hr@savesage.club'
  ].join('\n');
  const cleanedText = stripSocialEngagementNoise(noisyText);
  assert.ok(!cleanedText.includes('13,623 followers'), 'Should strip follower count');
  assert.ok(!cleanedText.includes('Promoted'), 'Should strip Promoted noise');
  assert.ok(!cleanedText.includes('Krati Jain'), 'Should strip engagement header');
  assert.ok(cleanedText.includes('Product Management Interns'), 'Should preserve post body');
  console.log('  ✓ Domain inference, role validation & stripSocialEngagementNoise verified');

  // Keep unit coverage of utility function even though extension production flow uses zero-guess verified emails
  const perms = generateEmailPermutations('John Doe', 'OpenAI');
  assert.ok(perms.length >= 4);
  assert.strictEqual(perms[0].email, 'john.doe@openai.com');

  // 4. Intelligence Links tests
  console.log('\n4. Testing Intelligence Links:');
  const links = buildIntelligenceLinks('Satya Nadella', 'Microsoft', 'microsoft');
  assert.ok(links.linkedinJobs.includes('sortBy=DD'));
  assert.ok(links.companyJobsTab.includes('/company/microsoft/jobs/'));
  assert.ok(decodeURIComponent(links.googleContactDork).includes('Satya Nadella'));
  assert.strictEqual(links.hunterSearch, 'https://hunter.io/search?domain=microsoft.com');
  console.log('  ✓ Generated LinkedIn Jobs, Company Jobs Tab, Contact Dork & Hunter links');

  // 5. LinkedIn URL normalization
  console.log('\n5. Testing Profile & Company URL Normalization:');
  const prof = parseLinkedInUrl('https://www.linkedin.com/in/satyanadella/?miniProfileUrn=urn%3Ali%3Afs_miniProfile%3A...');
  assert.strictEqual(prof.type, 'profile');
  assert.strictEqual(prof.id, 'satyanadella');
  assert.strictEqual(prof.cleanUrl, 'https://www.linkedin.com/in/satyanadella/');
  const comp = parseLinkedInUrl('https://www.linkedin.com/company/savesage/?lipi=123');
  assert.strictEqual(comp.type, 'company');
  assert.strictEqual(comp.id, 'savesage');
  console.log('  ✓ Normalized Profile & Company URLs');

  // 6. GeminiClient config, model handling, listModels & analyzePost contracts
  console.log('\n6. Testing GeminiClient Config, Model Handling & Constraints:');
  assert.strictEqual(DEFAULT_GEMINI_MODEL, 'gemini-3.5-flash-lite');

  const prevChrome = global.chrome;
  const prevFetch = global.fetch;
  try {
    const mockLocal = {
      geminiApiKey: 'AIzaStoredKey999',
      geminiModel: 'gemini-3.5-flash',
      userProfile: { name: 'Dev', headline: 'Staff SWE', skills: 'Node, Chrome' }
    };
    global.chrome = {
      storage: {
        local: {
          get: async () => ({ ...mockLocal }),
          set: async (obj) => Object.assign(mockLocal, obj)
        }
      }
    };

    const hydratedClient = new GeminiClient();
    const cfg = await hydratedClient.loadConfig();
    assert.strictEqual(cfg.apiKey, 'AIzaStoredKey999');
    assert.strictEqual(cfg.model, 'gemini-3.5-flash');
    assert.strictEqual(cfg.userProfile.name, 'Dev');

    // Explicit constructor override must not be overwritten by storage
    const explicitClient = new GeminiClient('AIzaExplicit123', 'gemini-3.5-flash-lite');
    const expCfg = await explicitClient.loadConfig();
    assert.strictEqual(expCfg.apiKey, 'AIzaExplicit123');
    assert.strictEqual(expCfg.model, 'gemini-3.5-flash-lite');

    // setModel() override must persist across subsequent loadConfig()
    hydratedClient.setModel('gemini-3.5-flash-lite');
    await hydratedClient.loadConfig();
    assert.strictEqual(hydratedClient.model, 'gemini-3.5-flash-lite');

    // Test sanitizeOutreach removes all bracketed placeholders & uses real profile links/names
    const sanitized = hydratedClient.sanitizeOutreach({
      coldOutreachAngle: 'Check out [Insert Link]!',
      linkedinNote: 'Hi [Your Name]!',
      linkedinDM: 'Here is [Insert Link].',
      emailSubject: 'Application: [Your Name]',
      emailBody: 'Here is my work: [Insert Link].\n\nI noticed she tends to [Insert specific behavioral flaw, e.g., hallucinate].\n\nBest,\n[Your Name]'
    }, { name: 'Alex Rivera', portfolio: 'https://github.com/alexrivera' });
    assert.ok(!/\[(?:Insert|Your)[^\]]*\]/i.test(sanitized.emailBody), 'No bracketed placeholders may remain in emailBody');
    assert.ok(sanitized.emailBody.includes('https://github.com/alexrivera'), 'Should substitute real portfolio URL');
    assert.ok(sanitized.emailBody.includes('alex rivera'), 'Should substitute real user name in lowercase style');

    // Test Writing Style stone rules (zero uppercase, zero dashes/apostrophes, no comma before and, banned words, URL preserved)
    const { enforceWritingStyle, DEFAULT_WRITING_STYLE, MODEL_RATE_LIMITS, parseApiKeyList } = require('./shared/gemini-client.js');
    assert.strictEqual(MODEL_RATE_LIMITS['gemini-3.6-flash'].rpd, 20);
    assert.strictEqual(MODEL_RATE_LIMITS['gemini-3.5-flash-lite'].rpd, 500);
    assert.deepStrictEqual(parseApiKeyList('AIzaKey1\nAIzaKey2, AIzaKey1', ''), ['AIzaKey1', 'AIzaKey2']);

    const styled = enforceWritingStyle(
      "Hi Samreen, I'm excited to apply! I've built SampleEngine—an end-to-end Python, LLM, and RAG engine. Check https://github.com/alex-rivera/sample-engine.",
      DEFAULT_WRITING_STYLE
    );
    assert.strictEqual(styled, styled.toLowerCase(), 'Must have zero uppercase letters');
    assert.ok(!/['’`\-–—]/.test(styled.replace(/https?:\/\/\S+/g, '')), 'Must have zero dashes or apostrophes in prose');
    assert.ok(!/,\s+and\b/.test(styled), 'Must have no comma before and');
    assert.ok(!styled.includes('excited to apply'), 'Must strip banned words');
    assert.ok(styled.includes('https://github.com/alex-rivera/sample-engine'), 'Must preserve URLs');

    // Test multi-key rotation on 429
    const multiKeyClient = new GeminiClient('AIzaKeyOne\nAIzaKeyTwo', 'gemini-3.5-flash-lite');
    let keyCalls = [];
    global.fetch = async (url) => {
      keyCalls.push(url);
      if (url.includes('AIzaKeyOne')) {
        return { ok: false, status: 429, text: async () => JSON.stringify({ error: { message: 'Rate limit exceeded' } }) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ ok: true }) }] } }] })
      };
    };
    const rotRes = await multiKeyClient._callGemini('test prompt');
    assert.strictEqual(rotRes.ok, true);
    assert.strictEqual(keyCalls.length, 2, 'Should automatically rotate from 429 Key 1 to Key 2');
    assert.ok(keyCalls[0].includes('AIzaKeyOne') && keyCalls[1].includes('AIzaKeyTwo'));

    // Mock fetch for listModels & analyzePost
    let capturedEndpoint = '';
    global.fetch = async (url) => {
      capturedEndpoint = url;
      if (url.includes('/v1beta/models?key=')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            models: [
              { name: 'models/gemini-3.5-flash-lite', displayName: 'Gemini 3.5 Flash Lite', supportedGenerationMethods: ['generateContent'], inputTokenLimit: 1048576, outputTokenLimit: 65536 },
              { name: 'models/embedding-001', displayName: 'Embedding', supportedGenerationMethods: ['embedContent'] }
            ]
          })
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{
            content: {
              parts: [{
                text: JSON.stringify({
                  isAd: false,
                  isGenuinePersonPost: true,
                  isGenuineHiringPost: true,
                  summary: 'Summary',
                  intent: 'Hiring / Job Opening',
                  urgency: 'High',
                  keyTakeaways: ['Point 1'],
                  targetForOutreach: { name: 'SaveSage Hiring Team', reason: 'Company page' },
                  coldOutreachAngle: 'Angle',
                  linkedinNote: 'A'.repeat(350),
                  linkedinDM: 'Long personal DM',
                  emailSubject: 'Application',
                  emailBody: 'Body',
                  imageAnalysis: { hasImage: false, isValuableContext: false, description: '', insight: '' },
                  recommendedAction: 'Apply'
                })
              }]
            }
          }]
        })
      };
    };

    const listed = await hydratedClient.listModels();
    assert.strictEqual(listed.length, 1);
    assert.strictEqual(listed[0].id, 'gemini-3.5-flash-lite');

    const companyRes = await hydratedClient.analyzePost({
      postText: 'Hiring PM Interns',
      authorName: 'SaveSage',
      isCompanyPage: true
    });
    assert.ok(capturedEndpoint.includes('/models/gemini-3.5-flash-lite:generateContent'));
    assert.strictEqual(companyRes.linkedinNote, '', 'Company page must suppress linkedinNote');
    assert.strictEqual(companyRes.linkedinDM, '', 'Company page must suppress linkedinDM');
    assert.strictEqual(companyRes.isGenuinePersonPost, false);

    const personRes = await hydratedClient.analyzePost({
      postText: 'Hiring Engineers',
      authorName: 'Alice',
      isCompanyPage: false
    });
    assert.ok(personRes.linkedinNote.length <= 300, 'Personal linkedinNote must be <= 300 chars');
    console.log('  ✓ GeminiClient config, model override, listModels & company/person rules verified');
  } finally {
    global.chrome = prevChrome;
    global.fetch = prevFetch;
  }

  // 7. Service Worker contracts (tabId isolation, model fallback, VERIFY_GEMINI_KEY, FIND_VERIFIED_EMAIL, atomic leads)
  console.log('\n7. Testing Service Worker Runtime Contracts:');
  let msgHandler = null;
  let storageChangedCb = null;
  const sessionStore = {};
  const localStore = {
    geminiApiKey: 'AIzaTestKey123456',
    geminiModel: 'gemini-2.5-flash',
    userProfile: { name: 'Tester', headline: 'SWE', skills: 'JS' }
  };
  const broadcasts = [];
  const sidePanelCalls = [];
  const updatedListeners = [];

  const chromeSwMock = {
    runtime: {
      onInstalled: { addListener: () => {} },
      onStartup: { addListener: () => {} },
      onMessage: { addListener: (cb) => { msgHandler = cb; } },
      sendMessage: (msg) => { broadcasts.push(msg); return Promise.resolve(); }
    },
    sidePanel: {
      setPanelBehavior: (arg) => { sidePanelCalls.push(['setPanelBehavior', arg]); return Promise.resolve(); },
      setOptions: (arg) => { sidePanelCalls.push(['setOptions', arg]); return Promise.resolve(); },
      open: (arg) => { sidePanelCalls.push(['open', arg]); return Promise.resolve(); }
    },
    action: { setPopup: () => Promise.resolve() },
    tabs: {
      query: async () => [],
      get: async (id) => ({ id, url: 'https://www.linkedin.com/feed/' }),
      create: async ({ url }) => {
        setTimeout(() => { updatedListeners.forEach(cb => cb(999, { status: 'complete' })); }, 5);
        return { id: 999, url };
      },
      onCreated: { addListener: () => {} },
      onActivated: { addListener: () => {} },
      onUpdated: {
        addListener: (cb) => { updatedListeners.push(cb); },
        removeListener: (cb) => {
          const i = updatedListeners.indexOf(cb);
          if (i !== -1) updatedListeners.splice(i, 1);
        }
      },
      onRemoved: { addListener: () => {} }
    },
    scripting: {
      executeScript: async ({ args }) => [{ result: { status: 'sent', message: `Executed with ${args?.[0] || ''}` } }],
      insertCSS: async () => {}
    },
    storage: {
      onChanged: { addListener: (cb) => { storageChangedCb = cb; } },
      session: {
        get: async () => ({ ...sessionStore }),
        set: async (obj) => Object.assign(sessionStore, obj)
      },
      local: {
        get: async () => ({ ...localStore }),
        set: async (obj) => Object.assign(localStore, obj)
      }
    }
  };

  let generateCalls = 0;
  const swFetchMock = async (url) => {
    if (url.includes('/models/gemini-2.5-flash:generateContent')) {
      generateCalls++;
      return {
        ok: false,
        status: 404,
        text: async () => JSON.stringify({ error: { message: 'This model models/gemini-2.5-flash is no longer available to new users.' } })
      };
    }
    if (url.includes('/v1beta/models?key=')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          models: [
            { name: 'models/gemini-2.0-flash', displayName: 'Gemini 2.0 Flash', supportedGenerationMethods: ['generateContent'], inputTokenLimit: 1000, outputTokenLimit: 1000 },
            { name: 'models/gemini-3.5-flash-lite', displayName: 'Gemini 3.5 Flash Lite', supportedGenerationMethods: ['generateContent'], inputTokenLimit: 1048576, outputTokenLimit: 65536 },
            { name: 'models/gemini-3.5-flash', displayName: 'Gemini 3.5 Flash', supportedGenerationMethods: ['generateContent'], inputTokenLimit: 1048576, outputTokenLimit: 65536 }
          ]
        })
      };
    }
    if (url.includes('/models/gemini-3.5-flash-lite:generateContent')) {
      generateCalls++;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{
            content: {
              parts: [{
                text: JSON.stringify({
                  isAd: false,
                  isGenuinePersonPost: false,
                  isGenuineHiringPost: true,
                  summary: 'SaveSage is hiring PM interns in Gurugram.',
                  intent: 'Hiring / Job Opening',
                  urgency: 'High',
                  keyTakeaways: ['Location: Gurugram'],
                  targetForOutreach: { name: 'SaveSage Hiring Team', reason: 'Company hiring' },
                  coldOutreachAngle: 'Apply via hr@savesage.club',
                  linkedinNote: 'Should be wiped',
                  linkedinDM: 'Should be wiped',
                  emailSubject: 'PM Intern Application',
                  emailBody: 'Hi SaveSage Hiring Team,\n\nApplying!',
                  imageAnalysis: { hasImage: false, isValuableContext: false, description: '', insight: '' },
                  recommendedAction: 'Apply via email'
                })
              }]
            }
          }]
        })
      };
    }
    if (url.includes('dns.google/resolve')) {
      return { ok: true, status: 200, json: async () => ({ Answer: [{ data: '10 aspmx.l.google.com.' }] }) };
    }
    if (url === 'https://acme-verified.example/contact') {
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'text/html; charset=utf-8' },
        text: async () => 'Reach us at talent@acme-verified.example'
      };
    }
    return { ok: false, status: 404, headers: { get: () => 'text/html' }, text: async () => '' };
  };

  const sandbox = {
    console, Promise, Set, Map, URL, JSON, Array, Object, String, Number, Boolean, Math, RegExp, Date, Error,
    Uint8Array, DataView, TextDecoder, DecompressionStream, Response,
    encodeURIComponent, decodeURIComponent, btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    setTimeout, clearTimeout, AbortController,
    chrome: chromeSwMock,
    fetch: swFetchMock,
    importScripts: (...paths) => {
      for (const p of paths) {
        const resolved = path.resolve(path.join(__dirname, 'background'), p);
        vm.runInContext(fs.readFileSync(resolved, 'utf8'), sandbox, { filename: resolved });
      }
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'background/service-worker.js'), 'utf8'), sandbox);

  function sendSwMsg(msg, sender = {}) {
    return new Promise((resolve) => msgHandler(msg, sender, resolve));
  }

  // Multi-tab activePostsByTab scoping
  await sendSwMsg({ type: 'POST_FOCUSED', post: { id: 'p-tab1', author: { name: 'Tab1' } } }, { tab: { id: 101 } });
  await sendSwMsg({ type: 'POST_FOCUSED', post: { id: 'p-tab2', author: { name: 'Tab2' } } }, { tab: { id: 202 } });
  const got1 = await sendSwMsg({ type: 'GET_LATEST_POST', tabId: 101 });
  const got2 = await sendSwMsg({ type: 'GET_LATEST_POST', tabId: 202 });
  assert.strictEqual(got1.post.id, 'p-tab1');
  assert.strictEqual(got2.post.id, 'p-tab2');
  assert.strictEqual(sessionStore.activePostsByTab['101'].id, 'p-tab1');
  assert.strictEqual(sessionStore.activePostsByTab['202'].id, 'p-tab2');
  assert.deepStrictEqual(broadcasts.map(b => b.tabId), [101, 202]);

  // OPEN_SIDEPANEL passes tabId strictly
  const openRes = await sendSwMsg({ type: 'OPEN_SIDEPANEL' }, { tab: { id: 101, url: 'https://www.linkedin.com/feed/' } });
  assert.strictEqual(openRes.success, true);
  const openCall = sidePanelCalls.find(c => c[0] === 'open');
  assert.ok(openCall, 'chrome.sidePanel.open should be called');
  assert.strictEqual(openCall[1]?.tabId, 101);
  assert.deepStrictEqual(Object.keys(openCall[1]), ['tabId']);

  // VERIFY_GEMINI_KEY
  const verifyRes = await sendSwMsg({ type: 'VERIFY_GEMINI_KEY', apiKey: 'AIzaTestKey123456' });
  assert.strictEqual(verifyRes.success, true);
  assert.ok(verifyRes.models.some(m => m.id === 'gemini-3.5-flash-lite'));

  // ANALYZE_POST without generateAI stays heuristic (zero Gemini calls on scroll)
  const scrollPreviewRes = await sendSwMsg({
    type: 'ANALYZE_POST',
    post: {
      id: 'ss-analyze',
      postText: 'Hiring PM Interns\n📍 Location: Gurugram\nApply: hr@savesage.club',
      author: { name: 'SaveSage', isCompanyPage: true, parsedCompany: 'SaveSage', profileUrl: 'https://www.linkedin.com/company/savesage/' },
      emails: { foundInPost: ['hr@savesage.club'] }
    }
  }, { tab: { id: 101 } });
  assert.strictEqual(scrollPreviewRes.success, true);
  assert.strictEqual(scrollPreviewRes.source, 'heuristic');
  assert.strictEqual(scrollPreviewRes.analysis.linkedinNote, '', 'Scroll preview must not generate template LI Note');
  assert.strictEqual(scrollPreviewRes.analysis.linkedinDM, '', 'Scroll preview must not generate template LI DM');
  assert.strictEqual(generateCalls, 0, 'Scrolling/previewing must NOT call Gemini API');

  // ANALYZE_POST with generateAI: true + deprecated model auto-fallback + per-post persistence
  const analyzeRes = await sendSwMsg({
    type: 'ANALYZE_POST',
    generateAI: true,
    post: {
      id: 'ss-analyze',
      postText: 'Hiring PM Interns\n📍 Location: Gurugram\nApply: hr@savesage.club',
      author: { name: 'SaveSage', isCompanyPage: true, parsedCompany: 'SaveSage', profileUrl: 'https://www.linkedin.com/company/savesage/' },
      emails: { foundInPost: ['hr@savesage.club'] }
    }
  }, { tab: { id: 101 } });
  assert.strictEqual(analyzeRes.success, true);
  assert.strictEqual(analyzeRes.source, 'gemini');
  assert.strictEqual(localStore.geminiModel, 'gemini-3.5-flash-lite', 'Should persist auto-fallback model');
  assert.strictEqual(analyzeRes.analysis.linkedinNote, '');
  assert.strictEqual(analyzeRes.analysis.linkedinDM, '');
  assert.strictEqual(generateCalls, 2, 'Should fail once on 2.5-flash and retry once on 3.5-flash-lite');
  assert.ok(localStore.aiAnalysisByPostId?.['ss-analyze']?.analysis, 'Should persist AI output per post.id');

  // Cached hit on revisit (even without generateAI: true) vs cache invalidation on userProfile change
  const cachedRes = await sendSwMsg({
    type: 'ANALYZE_POST',
    post: {
      id: 'ss-analyze',
      postText: 'Hiring PM Interns\n📍 Location: Gurugram\nApply: hr@savesage.club',
      author: { name: 'SaveSage', isCompanyPage: true, parsedCompany: 'SaveSage', profileUrl: 'https://www.linkedin.com/company/savesage/' },
      emails: { foundInPost: ['hr@savesage.club'] }
    }
  }, { tab: { id: 101 } });
  assert.strictEqual(cachedRes.cached, true);
  assert.strictEqual(cachedRes.source, 'gemini');
  assert.strictEqual(generateCalls, 2, 'Revisiting a post with saved AI must not call Gemini again');
  localStore.userProfile = { name: 'NewUser' };
  storageChangedCb({ userProfile: { newValue: { name: 'NewUser' } } }, 'local');
  const postInvalidationRes = await sendSwMsg({
    type: 'ANALYZE_POST',
    post: {
      id: 'ss-analyze',
      postText: 'Hiring PM Interns\n📍 Location: Gurugram\nApply: hr@savesage.club',
      author: { name: 'SaveSage', isCompanyPage: true, parsedCompany: 'SaveSage', profileUrl: 'https://www.linkedin.com/company/savesage/' },
      emails: { foundInPost: ['hr@savesage.club'] }
    }
  }, { tab: { id: 101 } });
  assert.strictEqual(Boolean(postInvalidationRes.cached), false, 'Cache should clear when userProfile changes');

  // 429 Rate limit parser + zero-ping local model fallback
  const parsed429 = parseRateLimitError(
    'Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 20, model: gemini-3.6-flash. Please retry in 14h40m26.53050806s.'
  );
  assert.strictEqual(parsed429.limit, 20);
  assert.strictEqual(parsed429.model, 'gemini-3.6-flash');
  assert.strictEqual(parsed429.isDaily, true);
  assert.ok(parsed429.retryMs >= 52826000 && parsed429.retryMs <= 52827000);

  let fallbackFetchCalls = 0;
  let listModelPings = 0;
  const origFetch = global.fetch;
  global.fetch = async (url) => {
    const u = String(url);
    if (u.includes('/models?key=')) { listModelPings++; return { ok: true, json: async () => ({ models: [] }) }; }
    fallbackFetchCalls++;
    if (u.includes('gemini-3.6-flash')) {
      return { ok: false, status: 429, text: async () => JSON.stringify({ error: { message: 'Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 20, model: gemini-3.6-flash. Please retry in 14h40m26.53s.' } }) };
    }
    return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ isAd: false, summary: 'ok', intent: 'General Update', urgency: 'Low', keyTakeaways: ['x'], targetForOutreach: { name: 'A', reason: 'B' }, coldOutreachAngle: 'hey', linkedinNote: 'hi', linkedinDM: 'hi', emailSubject: 's', emailBody: 'b', imageAnalysis: { hasImage: false, isValuableContext: false, description: '', insight: '' }, recommendedAction: 'connect' }) }] } }] }) };
  };
  try {
    const client429 = new GeminiClient('AIzaTestKey429_12345', 'gemini-3.6-flash');
    const out429 = await client429.analyzePost({ postText: 'We are hiring engineers', authorName: 'Jane Doe' });
    assert.strictEqual(out429.summary, 'ok');
    assert.strictEqual(client429.model, 'gemini-3.5-flash-lite', 'Should switch locally to healthy high-RPD model');
    assert.strictEqual(listModelPings, 0, 'Should NOT ping listModels on 429 fallback');
    assert.strictEqual(fallbackFetchCalls, 2);
    const snap36 = client429.getQuotaSnapshot('gemini-3.6-flash');
    assert.strictEqual(snap36.limits.rpd, 20);
    assert.strictEqual(snap36.perKey[0].exhausted, true);
  } finally {
    global.fetch = origFetch;
  }

  // FIND_VERIFIED_EMAIL zero-guess + company site extraction + atomic lead update
  const gmailSkip = await sendSwMsg({
    type: 'FIND_VERIFIED_EMAIL',
    post: { id: 'gm-1', author: { resolvedDomain: 'gmail.com' }, emails: { foundInPost: [] } }
  });
  assert.strictEqual(gmailSkip.emails.length, 0);
  const siteFound = await sendSwMsg({
    type: 'FIND_VERIFIED_EMAIL',
    post: { id: 'ss-analyze', author: { resolvedDomain: 'acme-verified.example' }, emails: { foundInPost: [] } }
  });
  assert.strictEqual(siteFound.success, true);
  assert.ok(siteFound.emails.includes('talent@acme-verified.example'));
  assert.strictEqual(siteFound.mxValid, true);
  const storedLead = localStore.savedLeads.find(l => l.id === 'ss-analyze');
  assert.ok(storedLead.verifiedEmails.includes('talent@acme-verified.example'));

  // pickBestFallbackGeminiModel never picks deprecated 2.0/1.5 or tts utility models
  const picked = sandbox.pickBestFallbackGeminiModel([
    { id: 'gemini-2.0-flash' },
    { id: 'gemini-3.5-flash-tts' },
    { id: 'gemini-3.5-flash' },
    { id: 'gemini-3.5-flash-lite' }
  ], 'gemini-2.5-flash');
  assert.strictEqual(picked.id, 'gemini-3.5-flash-lite');

  // PDF text extraction, LinkedIn profile scraping, sanitizeOutreach hard rules, & lead status update
  const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj <<>> stream\nBT (Senior Python LLM Role) Tj [(Apply ) (Today)] TJ ET\nendstream\nendobj', 'latin1');
  const extractedPdf = await require('./shared/utils.js').extractTextFromPdfBytes(new Uint8Array(pdfBytes));
  assert.ok(extractedPdf.includes('Senior Python LLM Role') && extractedPdf.includes('Apply Today'));

  const pdfMsgRes = await sendSwMsg({ type: 'EXTRACT_PDF_TEXT', bytes: Array.from(pdfBytes) });
  assert.strictEqual(pdfMsgRes.success, true);
  assert.ok(pdfMsgRes.text.includes('Senior Python LLM Role'));

  // DOCX, DOC, TXT, and hex-PDF extraction + EXTRACT_RESUME_TEXT + unlimited local resumes
  const zlib = require('zlib');
  const buildMinimalDocx = (xmlContent) => {
    const nameBuf = Buffer.from('word/document.xml', 'utf8');
    const rawBuf = Buffer.from(xmlContent, 'utf8');
    const compBuf = zlib.deflateRawSync(rawBuf);
    const lfh = Buffer.alloc(30 + nameBuf.length);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(8, 8);
    lfh.writeUInt32LE(compBuf.length, 18);
    lfh.writeUInt32LE(rawBuf.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(lfh, 30);

    const cdh = Buffer.alloc(46 + nameBuf.length);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(8, 10);
    cdh.writeUInt32LE(compBuf.length, 20);
    cdh.writeUInt32LE(rawBuf.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt32LE(0, 42);
    nameBuf.copy(cdh, 46);

    const cdOffset = lfh.length + compBuf.length;
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(1, 8);
    eocd.writeUInt16LE(1, 10);
    eocd.writeUInt32LE(cdh.length, 12);
    eocd.writeUInt32LE(cdOffset, 16);
    return new Uint8Array(Buffer.concat([lfh, compBuf, cdh, eocd]));
  };

  const ColdMailUtilsRef = require('./shared/utils.js');
  const docxBytes = buildMinimalDocx('<w:document><w:body><w:p><w:r><w:t>Alex Rivera</w:t></w:r></w:p><w:p><w:r><w:t>Built LLM Agents &amp; RAG Pipelines</w:t></w:r></w:p></w:body></w:document>');
  const extractedDocx = await ColdMailUtilsRef.extractResumeTextFromFileBytes('resume.docx', docxBytes);
  assert.ok(extractedDocx.includes('Alex Rivera') && extractedDocx.includes('Built LLM Agents & RAG Pipelines'), 'DOCX extraction must work');

  const docMsgRes = await sendSwMsg({ type: 'EXTRACT_RESUME_TEXT', fileName: 'resume.docx', bytes: Array.from(docxBytes) });
  assert.strictEqual(docMsgRes.success, true);
  assert.ok(docMsgRes.text.includes('Alex Rivera'));

  const docBinary = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0]), Buffer.from('Senior Backend Engineer Python FastAPI\n', 'utf16le')]);
  const extractedDoc = await ColdMailUtilsRef.extractResumeTextFromFileBytes('legacy.doc', new Uint8Array(docBinary));
  assert.ok(extractedDoc.includes('Senior Backend Engineer Python FastAPI'), 'Legacy DOC extraction must work');

  const txtBytes = new Uint8Array(Buffer.from('Plain text resume: PyTorch, TypeScript, Docker', 'utf8'));
  const extractedTxt = await ColdMailUtilsRef.extractResumeTextFromFileBytes('resume.txt', txtBytes);
  assert.ok(extractedTxt.includes('PyTorch, TypeScript, Docker'), 'TXT extraction must work');

  const hexPdf = Buffer.from('%PDF-1.4\n1 0 obj <<>> stream\nBT <48656C6C6F20504446> Tj ET\nendstream\nendobj', 'latin1');
  const extractedHexPdf = await ColdMailUtilsRef.extractTextFromPdfBytes(new Uint8Array(hexPdf));
  assert.ok(extractedHexPdf.includes('Hello PDF'), 'Hex PDF string extraction must work');

  const manifestJson = JSON.parse(fs.readFileSync(path.join(__dirname, 'manifest.json'), 'utf8'));
  assert.ok(manifestJson.permissions.includes('unlimitedStorage'), 'manifest.json must include unlimitedStorage');
  const sidepanelHtml = fs.readFileSync(path.join(__dirname, 'sidepanel', 'sidepanel.html'), 'utf8');
  assert.ok(sidepanelHtml.includes('.pdf,.doc,.docx,.txt'), 'sidepanel.html must accept .pdf,.doc,.docx,.txt');
  assert.ok(!sidepanelHtml.includes('Up to 4'), 'sidepanel.html must not cap resumes at 4');

  // Verify GeminiClient passes > 4 baseResumes without slicing
  localStore.baseResumes = Array.from({ length: 6 }, (_, i) => ({ name: `Resume_${i + 1}.pdf`, text: `UniqueSkillToken_${i + 1}` }));
  let capturedResumePrompt = '';
  const multiResClient = new GeminiClient('AIzaTestKeyMulti_12345', 'gemini-3.5-flash-lite');
  multiResClient.loadConfig = async () => ({ apiKey: 'AIzaTestKeyMulti_12345', apiKeys: ['AIzaTestKeyMulti_12345'], model: 'gemini-3.5-flash-lite', userProfile: {}, baseResumes: localStore.baseResumes, writingStyle: {} });
  multiResClient._callGemini = async (prompt) => {
    capturedResumePrompt = prompt;
    return { isAd: false, summary: 'ok', intent: 'Hiring / Job Opening', urgency: 'Medium', keyTakeaways: [], targetForOutreach: { name: 'HR', reason: 'Hiring' }, coldOutreachAngle: 'hi', linkedinNote: 'hi', linkedinDM: 'hi', emailSubject: 'hi', emailBody: 'hi', imageAnalysis: { hasImage: false, isValuableContext: false, description: '', insight: '' }, recommendedAction: 'apply' };
  };
  await multiResClient.analyzePost({ postText: 'Hiring AI Engineer', authorName: 'Jane Doe' });
  assert.ok(capturedResumePrompt.includes('UniqueSkillToken_6'), 'GeminiClient must include more than 4 base resumes');

  const statusRes = await sendSwMsg({ type: 'UPDATE_LEAD_STATUS', leadId: 'ss-analyze', status: 'Applied' });
  assert.strictEqual(statusRes.success, true);
  assert.strictEqual(localStore.savedLeads.find(l => l.id === 'ss-analyze').status, 'Applied');

  const sanClient = new GeminiClient('AIzaTestKeySan_12345', 'gemini-3.5-flash-lite');
  const sanitized = sanClient.sanitizeOutreach({
    linkedinNote: "Hi there — I'm a CS grad and I will share my resume soon. [Insert Link]",
    linkedinDM: "Hey — don't miss this, I'll send my resume over!",
    emailSubject: "AI Intern - Application",
    emailBody: "I'm ready to ramp up — check <placeholder>.",
    tailoredResume: {
      baseResumeUsed: "AI_Resume.pdf",
      targetRole: "AI Engineer - Intern",
      summary: "I've built LLM evals — fast learner.",
      highlightedSkills: ["Python", "LLM-Evals"],
      tailoredExperience: [{ role: "Intern", company: "Acme Corp", duration: "2024 - 2025", bullets: ["Shipped it — no issues"] }],
      tailoredProjects: [{ name: "SampleEngine", tech: "Python", bullets: ["It's fast"] }],
      education: "B.Tech CS - State Tech University",
      skillsAddedFromPost: ["Evals"]
    }
  }, { name: 'Alex Rivera' }, { enabled: true, enforceLowercase: true, noDashesOrApostrophes: true, noCommaBeforeAnd: true, shortBluntTone: true });
  assert.ok(!/['’`\-–—\[]/.test(sanitized.linkedinNote), 'linkedinNote must have zero apostrophes, dashes, or placeholders');
  assert.ok(!/share my resume|send my resume/i.test(sanitized.linkedinNote + ' ' + sanitized.linkedinDM), 'LinkedIn Note/DM must never say share/send my resume');
  assert.ok(!/['’`\-–—<>\[]/.test(sanitized.emailBody), 'emailBody must have zero apostrophes, dashes, or placeholders');
  assert.ok(!/['’`\-–—]/.test(sanitized.tailoredResume.summary + sanitized.tailoredResume.education), 'tailoredResume must have zero apostrophes or dashes');

  // Verify 1-click LinkedIn Connect and DM message contracts
  const invalidConnect = await sendSwMsg({ type: 'SEND_CONNECTION_REQUEST', profileUrl: 'https://example.com', note: 'hi' });
  assert.strictEqual(invalidConnect.success, false);
  assert.strictEqual(invalidConnect.status, 'invalid');

  const okConnect = await sendSwMsg({ type: 'SEND_CONNECTION_REQUEST', profileUrl: 'https://www.linkedin.com/in/jane-doe/', note: 'Hi Jane' });
  assert.strictEqual(okConnect.success, true);
  assert.strictEqual(okConnect.status, 'sent');

  const okDm = await sendSwMsg({ type: 'SEND_LINKEDIN_DM', profileUrl: 'https://www.linkedin.com/in/jane-doe/', message: 'Hey Jane, loved your post!' });
  assert.strictEqual(okDm.success, true);
  assert.strictEqual(okDm.status, 'sent');

  const sidepanelJs = fs.readFileSync(path.join(__dirname, 'sidepanel', 'sidepanel.js'), 'utf8');
  assert.ok(sidepanelJs.includes('SEND_LINKEDIN_DM') && sidepanelJs.includes('Send DM'), 'sidepanel.js must support 1-click Send DM');

  // Verify heuristic hiring detection for "We are looking for..." + #Hiring + job-seeker guard
  const prevKey = localStore.geminiApiKey;
  localStore.geminiApiKey = '';
  try {
    const agastyHeuristic = await sendSwMsg({
      type: 'ANALYZE_POST',
      tabId: 101,
      post: {
        id: 'agasty-hiring-1',
        postText: 'We officially kicked off office life at agasty.ai in Bengaluru.\nWant to join the ride? We are looking for passionate Product Managers and QA Engineers. If you want in comment below this post or share your profile at info@agasty.ai\n#AgastyAI #Bengaluru #Hiring #Careers #Jobs',
        author: { name: 'Aditya K', parsedTitle: 'Software Engineer Intern', parsedCompany: 'Agasty', resolvedDomain: 'agasty.ai' },
        emails: { foundInPost: ['info@agasty.ai'] },
        links: {}
      }
    });
    assert.strictEqual(agastyHeuristic.source, 'heuristic');
    assert.strictEqual(agastyHeuristic.analysis.intent, 'Hiring / Job Opening', 'Must classify "We are looking for..." as Hiring / Job Opening');
    assert.strictEqual(agastyHeuristic.analysis.urgency, 'High');
    assert.ok(agastyHeuristic.analysis.summary.includes('Product Managers and QA Engineers'), 'Summary must include extracted roles');
    assert.ok(agastyHeuristic.analysis.keyTakeaways.some(t => t.includes('Product Managers and QA Engineers')), 'Takeaways must include Role');
    const savedAgasty = (localStore.savedLeads || []).find(l => l.id === 'agasty-hiring-1');
    assert.ok(savedAgasty && savedAgasty.postText.includes('We are looking for passionate Product Managers and QA Engineers'), 'Saved lead must store exact original postText');

    const seekerHeuristic = await sendSwMsg({
      type: 'ANALYZE_POST',
      tabId: 101,
      post: {
        id: 'seeker-post-1',
        postText: "Hi network! I'm looking for a Software Engineer role or internship in Bengaluru.",
        author: { name: 'Rahul Verma', parsedTitle: 'CS Grad', parsedCompany: '' },
        emails: { foundInPost: [] },
        links: {}
      }
    });
    assert.strictEqual(seekerHeuristic.analysis.intent, 'General Update', 'Must NOT misclassify job-seeker "I am looking for a role" as Hiring');
  } finally {
    localStore.geminiApiKey = prevKey;
  }

  console.log('  ✓ Service worker tab isolation, model fallback, email verification, PDF/resume & hard format rules verified');
  console.log('\n🎉 ALL CORE & RUNTIME UNIT TESTS PASSED SUCCESSFULLY!');
}

main().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
