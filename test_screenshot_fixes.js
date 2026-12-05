/**
 * End-to-end regression suite for all live screenshot & multi-tab bugs:
 * 1. Author name blacklisting ("Premium", badges)
 * 2. Email typo repair (infoorigin.complease -> infoorigin.com)
 * 3. Role name sanitization
 * 4. Real ColdMailUtils.findActiveLinkedInPost viewport scoring
 * 5. "Location: Location: Gurugram" & SaveSage company-page heuristic regression
 * 6. Real content/feed-observer.js highlight/badge isolation & ad click guard
 * 7. Real sidepanel/sidepanel.js tab isolation, ad bleed guard, 2-tab outreach & settings contracts
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const utils = require('./shared/utils.js');
const sw = require('./background/service-worker.js');

async function main() {
  console.log('🧪 Running Comprehensive Screenshot & Cross-File Regression Suite...\n');

  // 1. Author Name Blacklisting
  console.log('1. Testing Author Name Blacklisting:');
  assert.strictEqual(utils.isValidPersonName('Premium'), false);
  assert.strictEqual(utils.isValidPersonName('LinkedIn Member'), false);
  assert.strictEqual(utils.isValidPersonName('Top Voice'), false);
  assert.strictEqual(utils.isValidPersonName('Following'), false);
  assert.strictEqual(utils.isValidPersonName('Swapnika Pervela'), true);
  assert.strictEqual(utils.isValidPersonName('Sneha Ukey'), true);
  assert.strictEqual(utils.isValidPersonName('Krati Jain 🏳️‍🌈'), true);
  console.log('  ✓ Blacklist and real names verified');

  // 2. Email Typo Repair
  console.log('\n2. Testing Email Typo Repair:');
  const emailText = 'Send resume to sneha.ukey@infoorigin.complease mention QA in subject';
  const extracted = utils.extractEmailsFromText(emailText);
  assert.deepStrictEqual(extracted, ['sneha.ukey@infoorigin.com']);
  console.log('  ✓ Repaired "sneha.ukey@infoorigin.complease" -> "sneha.ukey@infoorigin.com"');

  // 3. Role Name Sanitization
  console.log('\n3. Testing Role Name Sanitization:');
  assert.strictEqual(utils.isValidRoleName('(2026-27)'), false);
  assert.strictEqual(utils.isValidRoleName('WITH INTENTION!'), false);
  assert.strictEqual(utils.isValidRoleName('across 4 roles'), false);
  assert.strictEqual(utils.isValidRoleName('Brand & Social Media Lead'), true);
  assert.strictEqual(utils.isValidRoleName('QA AUTOMATION ENGINEER'), true);
  console.log('  ✓ Role sanitization verified');

  // 4. Real ColdMailUtils.findActiveLinkedInPost Viewport Center Scoring
  console.log('\n4. Testing Real ColdMailUtils.findActiveLinkedInPost Scoring:');
  const vpDom = new JSDOM(`
    <html><body>
      <main>
        <div id="top-post" data-view-name="feed-full-update" data-urn="urn:li:activity:10">
          <div class="update-components-actor"><a href="https://www.linkedin.com/in/sneha-ukey/">Sneha Ukey</a></div>
          <div class="update-components-text">Hiring QA Lead</div>
        </div>
        <div id="middle-post" data-view-name="feed-full-update" data-urn="urn:li:activity:20">
          <div class="update-components-actor"><a href="https://www.linkedin.com/in/swapnika-pervela/">Swapnika Pervela</a></div>
          <div class="update-components-text">Hiring Brand &amp; Social Media Lead</div>
        </div>
      </main>
    </body></html>
  `, { url: 'https://www.linkedin.com/feed/' });
  vpDom.window.innerHeight = 850;
  const topEl = vpDom.window.document.getElementById('top-post');
  const middleEl = vpDom.window.document.getElementById('middle-post');
  topEl.getBoundingClientRect = () => ({ top: -250, bottom: 200, width: 520, height: 450 });
  middleEl.getBoundingClientRect = () => ({ top: 220, bottom: 780, width: 520, height: 560 });

  const activePost = utils.findActiveLinkedInPost(vpDom.window.document);
  assert.strictEqual(activePost, middleEl, 'Center-screen Swapnika Pervela post must win over scrolled-off top post');
  console.log('  ✓ Real findActiveLinkedInPost selects center post decisively');

  // 5. "Location: Location: Gurugram" & SaveSage Company-Page Heuristic Regression
  console.log('\n5. Testing "Location: Location: Gurugram" & SaveSage Heuristic:');
  assert.strictEqual(sw.extractLocationFromPost('📍 Location: Gurugram\nApply: hr@savesage.club'), 'Gurugram');
  assert.strictEqual(sw.extractLocationFromPost('Location: Location: Gurugram\nApply: hr@savesage.club'), 'Gurugram');

  const saveSageHeuristic = sw.generateSmartHeuristicAnalysis({
    id: 'ss-gurugram',
    postText: "🚀 We're Hiring | Product Management Interns at SaveSage!\n📍 Location: Gurugram\nApply: hr@savesage.club",
    author: {
      name: 'SaveSage',
      isCompanyPage: true,
      parsedCompany: 'SaveSage',
      profileUrl: 'https://www.linkedin.com/company/savesage/'
    },
    emails: { foundInPost: ['hr@savesage.club'] }
  });
  assert.ok(!saveSageHeuristic.summary.includes('Location: Location:'), 'Summary must not duplicate "Location:"');
  assert.ok(saveSageHeuristic.summary.includes('Location: Gurugram'), 'Summary must show "Location: Gurugram"');
  assert.ok(saveSageHeuristic.keyTakeaways.includes('Location: Gurugram'));
  assert.ok(!saveSageHeuristic.keyTakeaways.some(t => t.includes('Location: Location:')));
  assert.strictEqual(saveSageHeuristic.linkedinNote, '', 'Company page must not produce fake personal LI note');
  assert.strictEqual(saveSageHeuristic.linkedinDM, '', 'Company page must not produce fake personal LI DM');
  assert.ok(saveSageHeuristic.targetForOutreach.name.includes('SaveSage Hiring Team'));
  assert.ok(saveSageHeuristic.targetForOutreach.name.includes('hr@savesage.club'));
  console.log('  ✓ "Location: Gurugram" and SaveSage hiring heuristic verified');

  // 6. Real content/feed-observer.js Highlight Isolation & Badge CSS
  console.log('\n6. Testing content/feed-observer.js Single-Post Highlight & Ad Guard:');
  const obsCss = fs.readFileSync(path.join(__dirname, 'content/feed-observer.css'), 'utf8');
  assert.ok(obsCss.includes('bottom: 10px'), 'Badge must anchor at bottom: 10px');
  assert.ok(obsCss.includes('right: 12px'), 'Badge must anchor at right: 12px');
  assert.ok(obsCss.includes('top: auto'), 'Badge must clear top positioning');
  assert.ok(obsCss.includes('width: 26px'), 'Badge must be compact 26px circular icon');

  const obsDom = new JSDOM(`
    <html><body>
      <main>
        <div id="cybersentriq-ad" data-view-name="feed-full-update">
          <div><a href="https://www.linkedin.com/company/cybersentriq/">CyberSentriq</a></div>
          <div>5,909 followers</div>
          <div>Promoted</div>
          <div><span class="break-words">Could your MSP pass a six-question security audit?</span></div>
        </div>
        <div id="savesage-post" data-view-name="feed-full-update" data-urn="urn:li:activity:777">
          <div><a href="https://www.linkedin.com/in/krati-jain/">Krati Jain 🏳️‍🌈</a> likes this</div>
          <div>
            <a href="https://www.linkedin.com/company/savesage/">SaveSage</a>
            <span>13,623 followers</span>
          </div>
          <div><span class="break-words">We're Hiring | Product Management Interns at SaveSage! Apply: hr@savesage.club</span></div>
        </div>
        <div id="second-post" data-view-name="feed-full-update" data-urn="urn:li:activity:888">
          <div class="update-components-actor"><a href="https://www.linkedin.com/in/priya-sharma/">Priya Sharma</a><span>• 1st</span></div>
          <div class="update-components-text">Hiring engineers!</div>
        </div>
      </main>
    </body></html>
  `, { url: 'https://www.linkedin.com/feed/', runScripts: 'outside-only' });

  const odoc = obsDom.window.document;
  obsDom.window.innerHeight = 850;
  const cybEl = odoc.getElementById('cybersentriq-ad');
  const ssEl = odoc.getElementById('savesage-post');
  const secEl = odoc.getElementById('second-post');

  const obsRects = new Map([
    [cybEl, { top: 20, bottom: 320, width: 520, height: 300 }],
    [ssEl, { top: 340, bottom: 720, width: 520, height: 380 }],
    [secEl, { top: 760, bottom: 1100, width: 520, height: 340 }]
  ]);
  for (const el of [cybEl, ssEl, secEl]) {
    el.getBoundingClientRect = () => obsRects.get(el);
  }

  let obsMsgCb = null;
  const obsSent = [];
  obsDom.window.chrome = {
    runtime: {
      id: 'ext-test',
      sendMessage: (m) => { obsSent.push(m); return Promise.resolve({ success: true }); },
      onMessage: { addListener: (cb) => { obsMsgCb = cb; } }
    }
  };
  obsDom.window.eval(fs.readFileSync(path.join(__dirname, 'shared/utils.js'), 'utf8'));
  obsDom.window.eval(fs.readFileSync(path.join(__dirname, 'content/feed-observer.js'), 'utf8'));

  let forceResp = null;
  obsMsgCb({ type: 'FORCE_ANALYZE_CURRENT' }, {}, (r) => { forceResp = r; });
  assert.strictEqual(forceResp.success, true);
  assert.strictEqual(forceResp.post.author.name, 'SaveSage');
  assert.strictEqual(odoc.querySelectorAll('.coldmail-active-focus').length, 1);
  assert.strictEqual(odoc.querySelectorAll('.coldmail-post-badge').length, 1);
  assert.strictEqual(ssEl.style.position, 'relative');

  // Clicking CyberSentriq Promoted ad must NOT focus/highlight/badge it
  cybEl.querySelector('.break-words').dispatchEvent(new obsDom.window.MouseEvent('click', { bubbles: true }));
  assert.strictEqual(cybEl.classList.contains('coldmail-active-focus'), false);
  assert.strictEqual(odoc.querySelectorAll('.coldmail-active-focus').length, 1);

  // Clicking second valid post must clear SaveSage highlight & badge completely
  secEl.querySelector('.update-components-text').dispatchEvent(new obsDom.window.MouseEvent('click', { bubbles: true }));
  assert.strictEqual(ssEl.classList.contains('coldmail-active-focus'), false);
  assert.strictEqual(ssEl.style.outline, '');
  assert.strictEqual(secEl.classList.contains('coldmail-active-focus'), true);
  assert.strictEqual(odoc.querySelectorAll('.coldmail-post-badge').length, 1);

  // Scrolling so only Promoted ad is visible clears all highlights
  obsRects.set(cybEl, { top: 100, bottom: 500, width: 520, height: 400 });
  obsRects.set(ssEl, { top: -500, bottom: -100, width: 520, height: 400 });
  obsRects.set(secEl, { top: 950, bottom: 1300, width: 520, height: 350 });
  obsMsgCb({ type: 'FORCE_ANALYZE_CURRENT' }, {}, (r) => { forceResp = r; });
  assert.strictEqual(forceResp.post, null);
  assert.strictEqual(odoc.querySelectorAll('.coldmail-active-focus').length, 0);
  assert.strictEqual(odoc.querySelectorAll('.coldmail-post-badge').length, 0);

  // Self-terminate observer cleanly
  obsDom.window.chrome.runtime.id = undefined;
  obsMsgCb({ type: 'FORCE_ANALYZE_CURRENT' }, {}, () => {});
  obsDom.window.close();
  console.log('  ✓ Feed observer single-highlight, ad-click guard, and cleanup verified');

  // 7. Real sidepanel/sidepanel.js Contracts
  console.log('\n7. Testing sidepanel/sidepanel.js Tab Isolation, Ad Guard & 2-Tab Outreach:');
  const spHtml = fs.readFileSync(path.join(__dirname, 'sidepanel/sidepanel.html'), 'utf8');
  const spDom = new JSDOM(spHtml, { url: 'chrome-extension://ext-id/sidepanel/sidepanel.html', runScripts: 'outside-only' });
  const spWin = spDom.window;
  const spDoc = spWin.document;

  let spRuntimeCb = null;
  let spStorageChangedCb = null;
  let resolvePendingEmail = null;
  const copiedTexts = [];

  const spLocalStore = {
    geminiApiKey: '',
    geminiModel: 'gemini-3.6-flash',
    userProfile: { name: 'Aarav', headline: 'PM', skills: 'Product' },
    savedLeads: []
  };
  const spSessionStore = {
    activePostsByTab: {
      '20': { id: 'other-tab-post', author: { name: 'Other Tab' }, postText: 'Wrong tab', emails: { foundInPost: [] }, links: {} }
    }
  };

  spWin.chrome = {
    tabs: {
      query: async () => [{ id: 10, url: 'https://www.linkedin.com/feed/' }],
      get: async (id) => ({ id, url: 'https://www.linkedin.com/feed/' }),
      sendMessage: async () => ({ success: true, post: null }),
      onActivated: { addListener: () => {} },
      onUpdated: { addListener: () => {} }
    },
    runtime: {
      onMessage: { addListener: (cb) => { spRuntimeCb = cb; } },
      sendMessage: (msg) => {
        if (msg.type === 'GET_LATEST_POST') return Promise.resolve({ success: true, post: null });
        if (msg.type === 'FIND_VERIFIED_EMAIL') {
          return new Promise((resolve) => { resolvePendingEmail = resolve; });
        }
        if (msg.type === 'ANALYZE_POST') {
          if (msg.post?.id === 'disguised-ad') {
            return Promise.resolve({ success: true, isAd: true, analysis: { isAd: true, intent: 'Promoted Ad' } });
          }
          if (msg.post?.author?.isCompanyPage) {
            return Promise.resolve({
              success: true,
              source: 'heuristic',
              analysis: {
                isAd: false,
                intent: 'Hiring / Job Opening',
                summary: 'SaveSage is hiring.',
                keyTakeaways: ['Location: Gurugram'],
                coldOutreachAngle: 'Apply via hr@savesage.club',
                linkedinNote: '',
                linkedinDM: '',
                emailSubject: 'PM Intern @ SaveSage',
                emailBody: 'Hi SaveSage Hiring Team,\n\nApplying for PM Intern.',
                targetForOutreach: { name: 'SaveSage Hiring Team' },
                imageAnalysis: { hasImage: false }
              }
            });
          }
          return Promise.resolve({
            success: true,
            source: 'heuristic',
            analysis: {
              isAd: false,
              intent: 'General Update',
              summary: 'Summary.',
              keyTakeaways: ['Point 1'],
              coldOutreachAngle: 'Nice post!',
              linkedinNote: 'Hi Priya, loved your post!',
              linkedinDM: 'Hi Priya, great insights — would love to chat.',
              emailSubject: 'Re: Your post',
              emailBody: 'Hi Priya,\n\nLoved your post.',
              targetForOutreach: { name: 'Priya Sharma' },
              imageAnalysis: { hasImage: false }
            }
          });
        }
        return Promise.resolve({ success: false });
      }
    },
    storage: {
      local: {
        get: async () => ({ ...spLocalStore }),
        set: async (obj) => Object.assign(spLocalStore, obj)
      },
      session: {
        get: async () => ({ ...spSessionStore }),
        set: async (obj) => Object.assign(spSessionStore, obj)
      },
      onChanged: { addListener: (cb) => { spStorageChangedCb = cb; } }
    }
  };
  spWin.navigator.clipboard = {
    writeText: async (text) => { copiedTexts.push(text); }
  };

  spWin.eval(fs.readFileSync(path.join(__dirname, 'shared/utils.js'), 'utf8'));
  spWin.eval(fs.readFileSync(path.join(__dirname, 'shared/gemini-client.js'), 'utf8'));
  spWin.eval(fs.readFileSync(path.join(__dirname, 'sidepanel/sidepanel.js'), 'utf8'));

  await new Promise(r => setTimeout(r, 80));

  // Settings model dropdown preserves saved model not in initial <select>
  assert.strictEqual(spDoc.getElementById('select-model').value, 'gemini-3.6-flash');

  // Other-tab isolation on init and POST_FOCUSED
  assert.strictEqual(spDoc.getElementById('empty-state').classList.contains('hidden'), false);
  spRuntimeCb({ type: 'POST_FOCUSED', tabId: 20, post: { id: 'p20', author: { name: 'Wrong Tab' }, postText: 'Wrong', emails: { foundInPost: [] }, links: {} } }, {});
  await new Promise(r => setTimeout(r, 20));
  assert.strictEqual(spDoc.getElementById('empty-state').classList.contains('hidden'), false);

  // Export CSV button disabled when 0 leads
  assert.strictEqual(spDoc.getElementById('btn-export-csv').disabled, true);

  // Company page SaveSage -> suppresses personal LI tabs, shows Email + Hiring Links
  spRuntimeCb({
    type: 'POST_FOCUSED',
    tabId: 10,
    post: {
      id: 'ss-ui-1',
      postText: "We're Hiring | Product Management Interns at SaveSage!",
      author: { name: 'SaveSage', isCompanyPage: true, parsedCompany: 'SaveSage', profileUrl: 'https://www.linkedin.com/company/savesage/', resolvedDomain: 'savesage.club' },
      engagementInfo: { type: 'like', actorName: 'Krati Jain 🏳️‍🌈', actorProfileUrl: 'https://www.linkedin.com/in/krati-jain/', rawLabel: 'Krati Jain 🏳️‍🌈 likes this' },
      emails: { foundInPost: ['hr@savesage.club'] },
      links: { companyJobsTab: 'https://www.linkedin.com/company/savesage/jobs/', linkedinJobs: 'https://www.linkedin.com/jobs/search/?keywords=SaveSage&sortBy=DD' }
    }
  }, {});
  await new Promise(r => setTimeout(r, 60));
  assert.strictEqual(spDoc.getElementById('otab-btn-linkedin').classList.contains('hidden'), true);
  assert.strictEqual(spDoc.getElementById('otab-btn-email').classList.contains('hidden'), false);
  assert.strictEqual(spDoc.getElementById('outreach-hiring-links').classList.contains('hidden'), false);
  assert.strictEqual(spDoc.getElementById('btn-company-jobs-tab').classList.contains('hidden'), false);
  assert.ok(spDoc.getElementById('btn-open-gmail').href.includes('hr%40savesage.club'));

  // 1st-degree personal post -> "LI DM (1st)" with no maxlength
  spRuntimeCb({
    type: 'POST_FOCUSED',
    tabId: 10,
    post: {
      id: 'p-1st-deg',
      postText: 'Hiring team leads!',
      author: { name: 'Priya Sharma', connectionDegree: '1st', profileUrl: 'https://www.linkedin.com/in/priya-sharma/', parsedCompany: 'Razorpay' },
      emails: { foundInPost: [] },
      links: {}
    }
  }, {});
  await new Promise(r => setTimeout(r, 60));
  assert.strictEqual(spDoc.getElementById('otab-btn-linkedin').textContent.trim(), 'LI DM (1st)');
  assert.strictEqual(spDoc.getElementById('outreach-linkedin-text').getAttribute('maxlength'), null);

  // Double-click Copy button preserves dataset.originalText
  const hookCopyBtn = spDoc.querySelector('[data-copy="ai-hook-text"]');
  hookCopyBtn.click();
  await new Promise(r => setTimeout(r, 15));
  assert.strictEqual(hookCopyBtn.textContent, 'Copied!');
  hookCopyBtn.click();
  await new Promise(r => setTimeout(r, 15));
  assert.strictEqual(hookCopyBtn.dataset.originalText, 'Copy');
  assert.strictEqual(copiedTexts.length, 2);

  // Empty company hides #jobs-card
  spRuntimeCb({
    type: 'POST_FOCUSED',
    tabId: 10,
    post: {
      id: 'no-company-post',
      postText: 'General update',
      author: { name: 'Priya Sharma', connectionDegree: '3rd+', profileUrl: 'https://www.linkedin.com/in/priya-sharma/', parsedCompany: '' },
      emails: { foundInPost: [] },
      links: {}
    }
  }, {});
  await new Promise(r => setTimeout(r, 60));
  assert.strictEqual(spDoc.getElementById('jobs-card').classList.contains('hidden'), true);
  assert.strictEqual(spDoc.getElementById('otab-btn-linkedin').textContent.trim(), 'LI Note');
  assert.strictEqual(spDoc.getElementById('outreach-linkedin-text').getAttribute('maxlength'), '300');

  // Disguised ad marked by AI hides all 7 cards and cancels pending FIND_VERIFIED_EMAIL
  spRuntimeCb({
    type: 'POST_FOCUSED',
    tabId: 10,
    post: {
      id: 'disguised-ad',
      postText: 'Sponsored platform',
      author: { name: 'CyberSentriq', parsedCompany: 'CyberSentriq' },
      emails: { foundInPost: [] },
      links: {}
    }
  }, {});
  await new Promise(r => setTimeout(r, 60));
  if (resolvePendingEmail) {
    resolvePendingEmail({ status: 'found', emails: ['ads@cybersentriq.com'], domain: 'cybersentriq.com', mxValid: true });
  }
  await new Promise(r => setTimeout(r, 20));
  for (const id of ['person-card', 'email-card', 'jobs-card', 'repost-card', 'outreach-card', 'image-context-card', 'job-card-section']) {
    assert.strictEqual(spDoc.getElementById(id).classList.contains('hidden'), true, `#${id} must be hidden on ad`);
  }
  assert.strictEqual(spDoc.getElementById('ad-banner').classList.contains('hidden'), false);
  assert.strictEqual(spDoc.getElementById('explicit-emails-list').children.length, 0);

  // Verify post age display in sidepanel bento card (3h ago + formatted date)
  spRuntimeCb({
    type: 'POST_FOCUSED',
    tabId: 10,
    post: {
      id: 'post-age-check',
      postedAt: new Date(Date.now() - 3 * 3600000).toISOString(),
      postAgeText: '3h',
      postText: 'Hiring Strategic Alliances at 1 Finance! priti.jha@1finance.co.in https://lnkd.in/geY4JYv4',
      applyLinks: ['https://lnkd.in/geY4JYv4'],
      author: { name: 'Preeti Jha', parsedCompany: '1 Finance' },
      emails: { foundInPost: ['priti.jha@1finance.co.in'] },
      links: {}
    }
  }, {});
  await new Promise(r => setTimeout(r, 40));
  assert.strictEqual(spDoc.getElementById('bento-post-age').textContent, '3h ago', 'Must display 3h ago in Post Age card');
  assert.ok(spDoc.getElementById('bento-post-date').textContent.includes('·'), 'Must display formatted date & time below Post Age');
  assert.strictEqual(spDoc.getElementById('apply-links-card').classList.contains('hidden'), false, 'Must show In-Post Application / Hiring Link card');
  assert.ok(spDoc.getElementById('apply-links-list').querySelector('a[href="https://lnkd.in/geY4JYv4"]'), 'Must render clickable lnkd.in apply link in Live Radar');

  // Verify Leads card expands to show exact original postText and Open Original Post link
  spLocalStore.savedLeads = [{
    id: 'lead-expand-1',
    savedAt: new Date().toISOString(),
    postedAt: new Date(Date.now() - 3600000).toISOString(),
    authorName: 'Aditya K',
    authorTitle: 'Software Engineer Intern',
    company: 'Agasty',
    profileUrl: 'https://www.linkedin.com/in/aditya-k/',
    postUrl: 'https://www.linkedin.com/feed/update/urn:li:activity:7400000000000000000/',
    postText: 'Want to join the ride? We are looking for passionate Product Managers and QA Engineers. Share your profile at info@agasty.ai',
    intent: 'Hiring / Job Opening',
    summary: 'Aditya K at Agasty is hiring for Product Managers and QA Engineers.',
    verifiedEmails: ['info@agasty.ai'],
    status: 'New'
  }];
  if (spStorageChangedCb) spStorageChangedCb({ savedLeads: { newValue: spLocalStore.savedLeads } }, 'local');
  spDoc.getElementById('nav-leads').click();
  await new Promise(r => setTimeout(r, 30));
  const leadCard = spDoc.querySelector('.lead-item');
  assert.ok(leadCard, 'Lead card must render in Leads view');
  assert.strictEqual(leadCard.classList.contains('expanded'), false, 'Lead card starts collapsed');
  leadCard.querySelector('.lead-toggle-expand').click();
  assert.strictEqual(leadCard.classList.contains('expanded'), true, 'Lead card must expand on click');
  assert.ok(leadCard.querySelector('.lead-expanded-body').textContent.includes('We are looking for passionate Product Managers'), 'Expanded card must display exact original postText');
  assert.ok(leadCard.querySelector('a[href*="urn:li:activity:7400000000000000000"]'), 'Expanded card must include Open Original Post link');

  spWin.close();
  console.log('  ✓ Side panel tab isolation, ad bleed guard, 2-tab outreach & UI controls verified');
  console.log('\n🎉 ALL REAL-WORLD SCREENSHOT & CROSS-FILE REGRESSION TESTS PASSED!\n');
  process.exit(0);
}

main().catch((err) => {
  console.error('❌ Regression suite failed:', err);
  process.exit(1);
});
