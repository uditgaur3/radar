/**
 * Test LinkedIn DOM post detection, feed card classification, author vs. engager
 * resolution, company-authored posts, reposts, and pure viewport active-post selection.
 */

const assert = require('assert');
const { JSDOM } = require('jsdom');
const {
  parseHeadline,
  cleanAuthorNameString,
  classifyFeedCard,
  extractLinkedInPostData,
  findActiveLinkedInPost,
  isPromotedAdPost
} = require('./shared/utils.js');

console.log('🧪 Testing Modern LinkedIn DOM Parsing & Viewport Selection...\n');

// 1. Legacy/modern Vatsal Kesarwani fixture
const mockHtml = `
<div class="scaffold-layout__main">
  <div class="share-box-feed-entry__wrapper" style="height: 120px;">
    <button aria-label="Start a post">Start a post</button>
  </div>

  <div class="occludable-update" data-urn="urn:li:activity:72519283746182">
    <div class="feed-shared-update-v2" data-view-name="feed-full-update">
      <div class="update-components-actor">
        <a class="update-components-actor__image" href="https://www.linkedin.com/in/vatsal-kesarwani/">
          <img class="update-components-actor__avatar-image" src="https://media.licdn.com/dms/image/vatsal.jpg">
        </a>
        <div class="update-components-actor__meta">
          <a class="update-components-actor__meta-link" href="https://www.linkedin.com/in/vatsal-kesarwani/">
            <span class="update-components-actor__title">
              <span dir="ltr">
                <span aria-hidden="true">Vatsal kesarwani</span>
                <span class="visually-hidden">View profile for Vatsal kesarwani</span>
              </span>
            </span>
          </a>
          <span class="update-components-actor__description">
            <span dir="ltr">
              <span aria-hidden="true">SDE 2 @Blinkit (Zomato) | Android ... with Mayank Gera</span>
            </span>
          </span>
          <span class="update-components-actor__sub-description">
            <span aria-hidden="true">16h • Edited</span>
          </span>
        </div>
      </div>

      <div class="update-components-text">
        <span class="break-words">
          🎉 We're hiring Android Engineers at Blinkit! 💛
          🔍 Who we're looking for:
          We're looking for SDE-1s & Android Interns from the 2024-2027 graduating batches.
        </span>
      </div>

      <div class="feed-shared-social-action-bar">
        <button aria-label="React Like">Like</button>
      </div>
    </div>
  </div>
</div>
`;

const dom = new JSDOM(mockHtml, { url: 'https://www.linkedin.com/feed/' });
const postEl = dom.window.document.querySelector('div[data-view-name="feed-full-update"]');
const extracted = extractLinkedInPostData(postEl);

assert.strictEqual(extracted.isPromotedAd, false);
assert.strictEqual(extracted.author.name, 'Vatsal kesarwani');
assert.strictEqual(extracted.author.parsedCompany, 'Blinkit');
assert.strictEqual(extracted.author.resolvedDomain, 'blinkit.com');
assert.ok(extracted.postText.includes('hiring Android Engineers at Blinkit'));
assert.strictEqual(extracted.emails.permutations.length, 0, 'Never return unverified email guesses');
assert.strictEqual(parseHeadline('SDE 2 @Blinkit (Zomato) | Android ... with Mayank Gera').company, 'Blinkit');
console.log('  ✓ Vatsal Kesarwani post & headline parsed');

// 2. "Sidhartha Rajput likes this" + Halimathu Sadia (legacy & obfuscated 2026 DOM)
const likedDom = new JSDOM(`
  <div class="feed-shared-update-v2" data-view-name="feed-full-update" data-urn="urn:li:activity:999888777">
    <div class="update-components-header">
      <a href="https://www.linkedin.com/in/sidhartha-rajput/">Sidhartha Rajput’s</a> likes this
    </div>
    <div class="update-components-actor">
      <a href="https://www.linkedin.com/in/halimathu-sadia/">
        <span class="update-components-actor__title"><span aria-hidden="true">Halimathu Sadia</span></span>
      </a>
      <span class="update-components-actor__description">HR Manager Intern @ Laneway | MBA Graduate</span>
    </div>
    <div class="update-components-text">
      🚀 We're Hiring | Product Manager Intern & Project Manager Intern<br>
      Apply at: hr@laneway.in
    </div>
    <button class="coldmail-post-badge">ColdMail Active</button>
  </div>
`, { url: 'https://www.linkedin.com/feed/' });
const likedPost = extractLinkedInPostData(likedDom.window.document.querySelector('.feed-shared-update-v2'));
assert.strictEqual(likedPost.author.name, 'Halimathu Sadia');
assert.strictEqual(likedPost.author.parsedCompany, 'Laneway');
assert.strictEqual(likedPost.engagementInfo.type, 'like');
assert.strictEqual(likedPost.engagementInfo.actorName, 'Sidhartha Rajput');
assert.deepStrictEqual(likedPost.emails.foundInPost, ['hr@laneway.in']);
assert.strictEqual(likedPost.emails.permutations.length, 0);
assert.ok(!likedPost.postText.includes('ColdMail Active'));
assert.strictEqual(likedPost.postUrl, 'https://www.linkedin.com/feed/update/urn:li:activity:999888777/');
assert.strictEqual(cleanAuthorNameString('Sidhartha Rajput’s'), 'Sidhartha Rajput');

const obfuscatedDom = new JSDOM(`
  <div data-view-name="feed-full-update" data-urn="urn:li:activity:111222333">
    <div class="xyz-social-row">
      <a href="https://www.linkedin.com/in/sidhartha-rajput/">Sidhartha Rajput</a> likes this
    </div>
    <div class="xyz-author-card">
      <div class="xyz-author-row">
        <a href="https://www.linkedin.com/in/halimathu-sadia/">Halimathu Sadia</a>
        <span>• 3rd+</span>
      </div>
      <div class="xyz-headline">HR Manager Intern @ Laneway | MBA Graduate</div>
    </div>
    <div class="update-components-text">
      We're Hiring | Product Manager Intern<br>Apply at: hr@laneway.in
    </div>
  </div>
`, { url: 'https://www.linkedin.com/feed/' });
const obfPost = extractLinkedInPostData(obfuscatedDom.window.document.querySelector('[data-view-name="feed-full-update"]'));
assert.strictEqual(obfPost.author.name, 'Halimathu Sadia');
assert.strictEqual(obfPost.author.connectionDegree, '3rd+');
assert.strictEqual(obfPost.engagementInfo.type, 'like');
assert.strictEqual(obfPost.engagementInfo.actorName, 'Sidhartha Rajput');
console.log('  ✓ Legacy & obfuscated 2026 engagement header attribution verified');

// 3. 1st-degree connection detection
const firstDegDom = new JSDOM(`
  <div class="feed-shared-update-v2" data-view-name="feed-full-update">
    <div class="update-components-actor">
      <a href="https://www.linkedin.com/in/priya-sharma/">
        <span class="update-components-actor__title"><span aria-hidden="true">Priya Sharma</span></span>
      </a>
      <span>• 1st</span>
      <span class="update-components-actor__description">VP Engineering at Razorpay</span>
    </div>
    <div class="update-components-text">Hiring backend engineers!</div>
  </div>
`, { url: 'https://www.linkedin.com/feed/' });
const firstDegPost = extractLinkedInPostData(firstDegDom.window.document.querySelector('.feed-shared-update-v2'));
assert.strictEqual(firstDegPost.author.name, 'Priya Sharma');
assert.strictEqual(firstDegPost.author.connectionDegree, '1st');
console.log('  ✓ 1st-degree connectionDegree extracted');

// 4. Company-authored post in obfuscated 2026 DOM ("Krati Jain 🏳️‍🌈 likes this" -> SaveSage, NO /in/ author link)
const saveSageBreakWordsDom = new JSDOM(`
  <div data-view-name="feed-full-update">
    <div>
      <span><a href="https://www.linkedin.com/in/krati-jain/">Krati Jain 🏳️‍🌈</a> likes this</span>
    </div>
    <div class="feed-card-inner">
      <div class="actor-header">
        <a href="https://www.linkedin.com/company/savesage/">SaveSage</a>
        <span>13,623 followers</span>
        <span>2h • Edited</span>
      </div>
      <div>
        <span class="break-words">🚀 We're Hiring | Product Management Interns at SaveSage!<br>📍 Location: Gurugram<br>Apply: hr@savesage.club</span>
      </div>
    </div>
  </div>
`, { url: 'https://www.linkedin.com/feed/' });
const saveSagePost = extractLinkedInPostData(saveSageBreakWordsDom.window.document.querySelector('[data-view-name="feed-full-update"]'));
assert.strictEqual(saveSagePost.isPromotedAd, false);
assert.strictEqual(saveSagePost.author.name, 'SaveSage');
assert.strictEqual(saveSagePost.author.isCompanyPage, true);
assert.strictEqual(saveSagePost.author.parsedCompany, 'SaveSage');
assert.strictEqual(saveSagePost.author.connectionDegree, '');
assert.strictEqual(saveSagePost.engagementInfo.type, 'like');
assert.strictEqual(saveSagePost.engagementInfo.actorName, 'Krati Jain 🏳️‍🌈');
assert.ok(saveSagePost.postText.includes('Product Management Interns'), 'Must preserve postText inside wrapped obfuscated card');
assert.ok(!saveSagePost.postText.includes('13,623 followers'), 'Must strip follower count');
assert.deepStrictEqual(saveSagePost.emails.foundInPost, ['hr@savesage.club']);
assert.strictEqual(saveSagePost.links.companyJobsTab, 'https://www.linkedin.com/company/savesage/jobs/');

// Plain div variant without span.break-words
const saveSagePlainDivDom = new JSDOM(`
  <div data-view-name="feed-full-update">
    <div><a href="https://www.linkedin.com/in/krati-jain/">Krati Jain 🏳️‍🌈</a> likes this</div>
    <div class="feed-card-inner">
      <div class="actor-header">
        <a href="https://www.linkedin.com/company/savesage/">
          <span>SaveSage</span>
          <span>13,623 followers</span>
        </a>
        <span>2h • Edited</span>
      </div>
      <div>We're Hiring | Product Management Interns at SaveSage! 📍 Location: Gurugram Apply: hr@savesage.club</div>
    </div>
  </div>
`, { url: 'https://www.linkedin.com/feed/' });
const saveSagePlain = extractLinkedInPostData(saveSagePlainDivDom.window.document.querySelector('[data-view-name="feed-full-update"]'));
assert.strictEqual(saveSagePlain.author.name, 'SaveSage');
assert.strictEqual(saveSagePlain.author.isCompanyPage, true);
assert.ok(saveSagePlain.postText.includes('Product Management Interns'));
assert.deepStrictEqual(saveSagePlain.emails.foundInPost, ['hr@savesage.club']);
assert.notStrictEqual(saveSagePost.id, saveSagePlain.id.replace(/.*/, '') && ''); // deterministic non-empty ID
assert.strictEqual(
  extractLinkedInPostData(saveSagePlainDivDom.window.document.querySelector('[data-view-name="feed-full-update"]')).id,
  saveSagePlain.id,
  'Post ID must be deterministic across repeated extractions'
);
console.log('  ✓ Company-authored SaveSage post ("Krati Jain likes this", no /in/ author link) verified');

// 5. Quote Repost & Direct Repost detection
const quoteRepostDom = new JSDOM(`
  <div data-view-name="feed-full-update" data-urn="urn:li:activity:555666777">
    <div class="update-components-actor">
      <a href="https://www.linkedin.com/in/rohan-mehta/">
        <span class="update-components-actor__title"><span aria-hidden="true">Rohan Mehta</span></span>
      </a>
      <span class="update-components-actor__description">Product Lead at FinStack</span>
    </div>
    <div class="update-components-text">Great opportunity for early-career PMs!</div>
    <div class="update-components-mini-update-v2">
      <div class="update-components-actor">
        <a href="https://www.linkedin.com/in/neha-kapoor/">
          <span class="update-components-actor__title"><span aria-hidden="true">Neha Kapoor</span></span>
        </a>
        <span>• 2nd</span>
        <span class="update-components-actor__description">Talent Partner @ Cred</span>
      </div>
      <div class="update-components-text">Hiring Associate Product Managers in Bengaluru. Write to careers@cred.club</div>
    </div>
  </div>
`, { url: 'https://www.linkedin.com/feed/' });
const quotePost = extractLinkedInPostData(quoteRepostDom.window.document.querySelector('[data-view-name="feed-full-update"]'));
assert.strictEqual(quotePost.repostInfo.isRepost, true);
assert.strictEqual(quotePost.repostInfo.isQuoteRepost, true);
assert.strictEqual(quotePost.repostInfo.reposterName, 'Rohan Mehta');
assert.ok(quotePost.repostInfo.reposterComment.includes('Great opportunity'));
assert.strictEqual(quotePost.author.name, 'Neha Kapoor');
assert.strictEqual(quotePost.author.parsedCompany, 'Cred');
assert.strictEqual(quotePost.author.connectionDegree, '2nd');
assert.deepStrictEqual(quotePost.emails.foundInPost, ['careers@cred.club']);

const directRepostDom = new JSDOM(`
  <div data-view-name="feed-full-update" data-urn="urn:li:activity:888999000">
    <div><a href="https://www.linkedin.com/in/ananya-verma/">Ananya Verma</a> reposted this</div>
    <div class="xyz-actor">
      <a href="https://www.linkedin.com/in/vikram-rao/">Vikram Rao</a>
      <span>• 3rd+</span>
      <div>Engineering Manager at Zepto</div>
    </div>
    <div><span class="break-words">We are hiring Backend Engineers at Zepto!</span></div>
  </div>
`, { url: 'https://www.linkedin.com/feed/' });
const directPost = extractLinkedInPostData(directRepostDom.window.document.querySelector('[data-view-name="feed-full-update"]'));
assert.strictEqual(directPost.repostInfo.isRepost, true);
assert.strictEqual(directPost.repostInfo.isDirectRepost, true);
assert.strictEqual(directPost.repostInfo.isQuoteRepost, false);
assert.strictEqual(directPost.repostInfo.reposterName, 'Ananya Verma');
assert.strictEqual(directPost.author.name, 'Vikram Rao');
assert.strictEqual(directPost.author.parsedCompany, 'Zepto');

// Obfuscated 2026 Quote Repost (no mini-update class, plus inline @mention in reposter commentary)
const obfuscatedQuoteDom = new JSDOM(`
  <div data-view-name="feed-full-update" data-urn="urn:li:activity:777666555">
    <div class="xyz-outer-actor">
      <a href="https://www.linkedin.com/in/rajat-kumar-jain/">Rajat Kumar Jain</a>
      <span>• 1st</span>
      <div>Payments Operations | 10+ years in Fintech | Reconciliation, Settlements</div>
      <div>2h •</div>
    </div>
    <div class="xyz-outer-comment">
      <a href="https://www.linkedin.com/company/tonic-worldwide/">Tonic Worldwide</a> is hiring for Creative Strategist - Content Creator
      Email ID: samreen.ghani@tonicworldwide.com.
      Contact Person: <a href="https://www.linkedin.com/in/samreen-ghani/">Samreen Ghani</a>
    </div>
    <div class="xyz-embedded-card">
      <div class="xyz-inner-actor">
        <a href="https://www.linkedin.com/in/samreen-ghani/"><img src="https://media.licdn.com/samreen.jpg">Samreen Ghani</a>
        <span>• 2nd</span>
        <div>HR @Tonic Worldwide | Actively hiring for roles across...</div>
        <div>with <a href="https://www.linkedin.com/in/aaisha-b/">Aaisha B.</a> • 5h • Edited</div>
        <button>+ Follow</button>
      </div>
      <div class="xyz-inner-body">Two roles open. 1. Creative Strategist 2. Content Creator. Send portfolio to samreen.ghani@tonicworldwide.com</div>
    </div>
  </div>
`, { url: 'https://www.linkedin.com/feed/' });
const obfQuotePost = extractLinkedInPostData(obfuscatedQuoteDom.window.document.querySelector('[data-view-name="feed-full-update"]'));
assert.strictEqual(obfQuotePost.repostInfo.isRepost, true);
assert.strictEqual(obfQuotePost.repostInfo.isQuoteRepost, true);
assert.strictEqual(obfQuotePost.repostInfo.reposterName, 'Rajat Kumar Jain');
assert.ok(obfQuotePost.repostInfo.reposterComment.includes('Creative Strategist'));
assert.strictEqual(obfQuotePost.author.name, 'Samreen Ghani');
assert.strictEqual(obfQuotePost.author.connectionDegree, '2nd');
assert.strictEqual(obfQuotePost.author.collaborators.length, 1);
assert.strictEqual(obfQuotePost.author.collaborators[0].name, 'Aaisha B.');
assert.strictEqual(obfQuotePost.author.collaborators[0].profileUrl, 'https://www.linkedin.com/in/aaisha-b/');
assert.strictEqual(obfQuotePost.author.parsedCompany, 'Tonic Worldwide');
assert.strictEqual(obfQuotePost.author.resolvedDomain, 'tonicworldwide.com');
assert.ok(obfQuotePost.postText.includes('Two roles open'));
assert.deepStrictEqual(obfQuotePost.emails.foundInPost, ['samreen.ghani@tonicworldwide.com']);

console.log('  ✓ Quote repost & Direct repost attribution verified');

// 6. classifyFeedCard tests (Promoted variants, noise blocks, and non-ad guard)
const adVariants = [
  {
    name: 'CyberSentriq newline Promoted',
    html: `<div data-view-name="feed-full-update"><a href="https://www.linkedin.com/company/cybersentriq/">CyberSentriq</a><div>5,909 followers</div><div>Promoted</div><div><span class="break-words">Could your MSP pass?</span></div></div>`
  },
  {
    name: 'followers • Promoted',
    html: `<div data-view-name="feed-full-update"><a href="https://www.linkedin.com/company/cybersentriq/">CyberSentriq</a><div>5,909 followers • Promoted</div><div><span class="break-words">Audit today</span></div></div>`
  },
  {
    name: 'followersPromoted concatenated',
    html: `<div data-view-name="feed-full-update"><a href="https://www.linkedin.com/company/apple/">Apple</a><div>18,501,770 followersPromoted</div><div><span class="break-words">Introducing MacBook Pro</span></div></div>`
  },
  {
    name: 'Promoted by',
    html: `<div data-view-name="feed-full-update"><div>Promoted by CyberSentriq</div><div><span class="break-words">Security audit</span></div></div>`
  },
  {
    name: 'Legacy sub-description Promoted',
    html: `<div class="feed-shared-update-v2" data-view-name="feed-full-update"><div class="update-components-actor"><span class="update-components-actor__sub-description">Promoted</span></div><div class="update-components-text">Try cloud</div></div>`
  },
  {
    name: 'data-ad-impression attribute',
    html: `<div data-view-name="feed-full-update"><div data-ad-impression="1">Ad content</div></div>`
  }
];

for (const v of adVariants) {
  const d = new JSDOM(v.html, { url: 'https://www.linkedin.com/feed/' });
  const el = d.window.document.querySelector('[data-view-name="feed-full-update"]');
  const cls = classifyFeedCard(el);
  assert.strictEqual(cls.isAd, true, `Expected isAd=true for ${v.name}`);
  assert.strictEqual(isPromotedAdPost(el), true, `Expected isPromotedAdPost=true for ${v.name}`);
  assert.strictEqual(extractLinkedInPostData(el).isPromotedAd, true, `Expected extractLinkedInPostData.isPromotedAd=true for ${v.name}`);
}

const noiseTitles = [
  'People you may know',
  'Add to your feed',
  'Recommended for you',
  'Jobs recommended for you',
  'Trending now',
  'LinkedIn News'
];
for (const title of noiseTitles) {
  const d = new JSDOM(`<div data-view-name="feed-full-update"><div>${title}</div><button>Connect</button></div>`, { url: 'https://www.linkedin.com/feed/' });
  const el = d.window.document.querySelector('[data-view-name="feed-full-update"]');
  const cls = classifyFeedCard(el);
  assert.strictEqual(cls.isNoise, true, `Expected isNoise=true for "${title}"`);
  assert.strictEqual(cls.isAd, false, `Expected isAd=false for "${title}"`);
}

// Organic company post mentioning the verb "promoted" must NOT be flagged as an ad
const organicMentionDom = new JSDOM(`
  <div data-view-name="feed-full-update">
    <div><a href="https://www.linkedin.com/company/acme/">Acme Corp</a><div>10,000 followers</div><div>2h</div></div>
    <div>We just promoted Alex to VP of Engineering!</div>
  </div>
`, { url: 'https://www.linkedin.com/feed/' });
const organicCls = classifyFeedCard(organicMentionDom.window.document.querySelector('[data-view-name="feed-full-update"]'));
assert.strictEqual(organicCls.isAd, false, 'Mid-sentence "promoted" must not false-positive as ad');
assert.strictEqual(organicCls.isNoise, false);
console.log('  ✓ classifyFeedCard ad/noise variants & organic non-ad guard verified');

// 7. Real ColdMailUtils.findActiveLinkedInPost(doc) with mocked getBoundingClientRect
const feedDom = new JSDOM(`
  <html><body>
    <main>
      <div id="top-post" data-view-name="feed-full-update" data-urn="urn:li:activity:1">
        <div class="update-components-actor"><a href="https://www.linkedin.com/in/top-user/">Top User</a></div>
        <div class="update-components-text">Top partially visible post</div>
      </div>
      <div id="center-ad" data-view-name="feed-full-update">
        <a href="https://www.linkedin.com/company/cybersentriq/">CyberSentriq</a>
        <div>5,909 followers</div>
        <div>Promoted</div>
        <div><span class="break-words">Sponsored security ad</span></div>
      </div>
      <div id="pymk-card" data-view-name="feed-full-update">
        <div>People you may know</div>
        <button>Connect</button>
      </div>
      <div id="center-post" data-view-name="feed-full-update" data-urn="urn:li:activity:2">
        <div class="update-components-actor"><a href="https://www.linkedin.com/company/savesage/">SaveSage</a></div>
        <div class="update-components-text">Hiring PM Interns at SaveSage!</div>
      </div>
    </main>
  </body></html>
`, { url: 'https://www.linkedin.com/feed/' });

const fdoc = feedDom.window.document;
feedDom.window.innerHeight = 850;
const topCard = fdoc.getElementById('top-post');
const adCard = fdoc.getElementById('center-ad');
const pymkCard = fdoc.getElementById('pymk-card');
const centerCard = fdoc.getElementById('center-post');

const rectMap = new Map([
  [topCard, { top: -250, bottom: 180, width: 520, height: 430 }],
  [adCard, { top: 200, bottom: 650, width: 520, height: 450 }],
  [pymkCard, { top: 260, bottom: 520, width: 520, height: 260 }],
  [centerCard, { top: 220, bottom: 760, width: 520, height: 540 }]
]);
for (const c of [topCard, adCard, pymkCard, centerCard]) {
  c.getBoundingClientRect = () => rectMap.get(c);
}

const picked = findActiveLinkedInPost(fdoc);
assert.strictEqual(picked, centerCard, 'Center valid post must beat scrolled top post and skip Promoted/PYMK cards');
assert.strictEqual(picked.style.outline, '', 'findActiveLinkedInPost must be pure and not mutate inline outline');
assert.strictEqual(fdoc.querySelectorAll('.coldmail-active-focus').length, 0, 'findActiveLinkedInPost must not mutate classes');

// Only Promoted/offscreen cards -> must return null (no validPosts[0] fallback)
rectMap.set(topCard, { top: -500, bottom: -50, width: 520, height: 450 });
rectMap.set(centerCard, { top: 900, bottom: 1400, width: 520, height: 500 });
assert.strictEqual(findActiveLinkedInPost(fdoc), null, 'Must return null when only ads or offscreen posts remain');
console.log('  ✓ Pure ColdMailUtils.findActiveLinkedInPost viewport selection verified');

// 8. "Rohan Surana commented on this" with Avlesh Singh original author & comment preview at bottom
const commentedPostDom = new JSDOM(`
  <div data-view-name="feed-full-update" data-urn="urn:li:activity:999">
    <div><div><a href="https://www.linkedin.com/in/rohan-surana/">Rohan Surana</a> commented on this</div></div>
    <div>
      <a href="https://www.linkedin.com/in/avlesh-singh/">
        <img alt="Avlesh Singh" src="https://media.licdn.com/avlesh.jpg" />
        <span>Avlesh Singh</span>
      </a>
      <span>2nd</span>
      <span>Co-founder at WebEngage</span>
      <button>Follow</button>
    </div>
    <div><span class="break-words">Hiring 2 guys in the founders office at <a href="https://www.linkedin.com/company/webengage/">WebEngage</a> with <a href="https://www.linkedin.com/in/ankit/">Ankit</a>.</span></div>
    <div class="comments-comments-list">
      <div class="comments-comment-entity">
        <a href="https://www.linkedin.com/in/rohan-surana/"><img src="https://media.licdn.com/rohan.jpg" />Rohan Surana • Following</a>
        <span>Great opportunity!</span>
      </div>
    </div>
  </div>
`, { url: 'https://www.linkedin.com/feed/' });
const cRes = extractLinkedInPostData(commentedPostDom.window.document.querySelector('[data-view-name="feed-full-update"]'));
assert.strictEqual(cRes.author.name, 'Avlesh Singh', 'Must extract original author Avlesh Singh, not commenter Rohan Surana');
assert.strictEqual(cRes.repostInfo.isRepost, false, 'Comment preview must not be mistaken for quote repost');
assert.strictEqual(cRes.engagementInfo.actorName, 'Rohan Surana');
assert.strictEqual(cRes.engagementInfo.type, 'comment');
assert.ok(cRes.postText.includes('Hiring 2 guys in the founders office'));
console.log('  ✓ Commented-on-this post attribution (Avlesh Singh vs Rohan Surana) verified');

// 9. Obfuscated 2026 DOM: "Narotam Mishra and Gautam Rana commented on this" with NO .comments-comments-list class
const obfCommentDom = new JSDOM(`
  <div data-view-name="feed-full-update" data-urn="urn:li:activity:888">
    <div><div><a href="https://www.linkedin.com/in/narotam-mishra/">Narotam Mishra</a> and <a href="https://www.linkedin.com/in/gautam-rana/">Gautam Rana</a> commented on this</div></div>
    <div>
      <a href="https://www.linkedin.com/in/yogita-nath/">
        <img alt="Yogita Nath" src="https://media.licdn.com/yogita.jpg" />
        <span>Yogita Nath</span>
      </a>
      <span>3rd+</span>
      <span>Technical Recruiter | Technology Hiring Pan India</span>
      <button>Follow</button>
    </div>
    <div><span class="break-words">We are Hiring | Full Stack Developer Intern at Inference Labs. Email yogita.nath@inference.in</span></div>
    <div>
      <button aria-label="React Like">Like</button>
      <button aria-label="Comment">Comment</button>
      <button aria-label="Repost">Repost</button>
      <button aria-label="Send">Send</button>
    </div>
    <div>
      <div>
        <a href="https://www.linkedin.com/in/narotam-mishra/"><img src="https://media.licdn.com/narotam.jpg" />Narotam Mishra</a>
        <span>Following</span>
        <span>Interested! Please check my profile.</span>
      </div>
    </div>
  </div>
`, { url: 'https://www.linkedin.com/feed/' });
const obfRes = extractLinkedInPostData(obfCommentDom.window.document.querySelector('[data-view-name="feed-full-update"]'));
assert.strictEqual(obfRes.author.name, 'Yogita Nath', 'Must extract Yogita Nath as original author');
assert.strictEqual(obfRes.repostInfo.isRepost, false, 'Must NOT mistake obfuscated comment preview for quote repost');
assert.strictEqual(obfRes.engagementInfo.actorName, 'Narotam Mishra');
assert.strictEqual(obfRes.engagementInfo.type, 'comment');
assert.ok(obfRes.emails.foundInPost.includes('yogita.nath@inference.in'));
console.log('  ✓ Obfuscated 2026 multi-commenter post (Yogita Nath vs Narotam Mishra) verified');

// 10. Obfuscated 2026 DOM: "Followed by Sarvleen Walia" header above Satyam Singh
const followedByDom = new JSDOM(`
  <div data-view-name="feed-full-update" data-urn="urn:li:activity:777">
    <div><div>Followed by <a href="https://www.linkedin.com/in/sarvleen-walia/">Sarvleen Walia</a></div></div>
    <div>
      <a href="https://www.linkedin.com/in/satyam-singh/">
        <img alt="Satyam Singh" src="https://media.licdn.com/satyam.jpg" />
        <span>Satyam Singh</span>
      </a>
      <span>2nd</span>
      <span>Co-Founder @ Simulithic (YC F26) | 41x Hackathon Wins</span>
      <button>Follow</button>
    </div>
    <div><span class="break-words">We started YC with an idea. We finished the batch at $634k ARR.</span></div>
  </div>
`, { url: 'https://www.linkedin.com/feed/' });
const fbRes = extractLinkedInPostData(followedByDom.window.document.querySelector('[data-view-name="feed-full-update"]'));
assert.strictEqual(fbRes.author.name, 'Satyam Singh', 'Must extract Satyam Singh, not Followed by Sarvleen Walia');
assert.strictEqual(fbRes.repostInfo.isRepost, false);
assert.strictEqual(fbRes.engagementInfo, null);
assert.ok(fbRes.postText.startsWith('We started YC with an idea'));
console.log('  ✓ Obfuscated 2026 "Followed by" post attribution (Satyam Singh vs Sarvleen Walia) verified');

// 11. Obfuscated 2026 DOM: "Rohan Surana commented on this" with icon-only aria-label action buttons and long comment card
const riyaCommentDom = new JSDOM(`
  <div data-view-name="feed-full-update" data-urn="urn:li:activity:666">
    <div><div><a href="https://www.linkedin.com/in/rohan-surana/">Rohan Surana</a> commented on this</div></div>
    <div>
      <a href="https://www.linkedin.com/in/riyajumnani/">
        <img alt="Riya J." src="https://media.licdn.com/riya.jpg" />
        <span>Riya J.</span>
      </a>
      <span>2nd</span>
      <span>Leadership Hiring | Executive Search | Recruitment Consultant</span>
      <button>Connect</button>
    </div>
    <div><span class="break-words">Hiring: Founder's Office & Investor Relations Role | Noida</span></div>
    <div>
      <button aria-label="React Like to Riya J.'s post"></button>
      <button aria-label="Comment on Riya J.'s post"></button>
      <button aria-label="Repost Riya J.'s post"></button>
      <button aria-label="Send in a private message"></button>
    </div>
    <div>
      <div>
        <a href="https://www.linkedin.com/in/rohan-surana/"><img src="https://media.licdn.com/rohan.jpg" />Rohan Surana Verified Profile FollowingRohan Surana • Following</a>
        <span>30K+ | Founder's Office | Ex-Wells Fargo</span>
        <span>Strong Founder's Office & Investor Relations Opportunities. Adding these to my Startup Operator Roles Tracker.</span>
      </div>
    </div>
  </div>
`, { url: 'https://www.linkedin.com/feed/' });
const rRes = extractLinkedInPostData(riyaCommentDom.window.document.querySelector('[data-view-name="feed-full-update"]'));
assert.strictEqual(rRes.author.name, 'Riya J.', 'Must extract Riya J. as original author');
assert.strictEqual(rRes.repostInfo.isRepost, false, 'Must NOT treat comment card with aria-label action bar as quote repost');
assert.strictEqual(rRes.engagementInfo.actorName, 'Rohan Surana');
assert.strictEqual(rRes.engagementInfo.type, 'comment');
console.log('  ✓ Icon-only aria-label action bar & concatenated commenter link guard verified');

// 12. Post Age Extraction: Obfuscated 2026 DOM (Preeti Jha / 1 Finance screenshot), visually-hidden, aria-label, Edited•2d, URN Snowflake & body/comment guards
const preetiAgeDom = new JSDOM(`
  <div data-view-name="feed-full-update">
    <div><div><a href="https://www.linkedin.com/in/rohan-surana/">Rohan Surana</a> commented on this</div></div>
    <div class="xyz-actor-block">
      <div class="xyz-name-row">
        <a href="https://www.linkedin.com/in/preetijha/">Preeti Jha</a>
        <span>• 2nd</span>
      </div>
      <div>Head - Strategic Alliances at 1 Finance | Qualified Financial Advisor and Strategic Partnerships</div>
    </div>
    <div><a href="https://1finance.co.in">Visit my website</a></div>
    <div class="xyz-meta-row">
      <p>
        <span>3h • </span>
        <span class="visually-hidden">3 hours ago • Visible to anyone on or off LinkedIn</span>
      </p>
    </div>
    <div><span class="break-words">I'm hiring for Strategic Alliances (2–5 years) and Event Management Interns (3-6 months). Email priti.jha@1finance.co.in</span></div>
    <div class="feed-shared-social-action-bar">
      <button aria-label="Like">Like</button>
      <button aria-label="Comment">Comment</button>
    </div>
    <div class="comments-comments-list"><span>1m</span></div>
  </div>
`, { url: 'https://www.linkedin.com/feed/' });
const preetiRes = extractLinkedInPostData(preetiAgeDom.window.document.querySelector('[data-view-name="feed-full-update"]'));
assert.strictEqual(preetiRes.postAgeText, '3h', 'Must extract 3h even when outside outerActorEl and alongside long visually-hidden text');
assert.ok(preetiRes.postedAt && !Number.isNaN(Date.parse(preetiRes.postedAt)), 'Must parse postedAt ISO date');
const preetiAgeHours = (Date.now() - Date.parse(preetiRes.postedAt)) / 3600000;
assert.ok(preetiAgeHours >= 2.9 && preetiAgeHours <= 3.1, `Expected ~3h ago, got ${preetiAgeHours}`);

const editedAgeDom = new JSDOM(`
  <div data-view-name="feed-full-update">
    <div><a href="https://www.linkedin.com/in/alex-doe/">Alex Doe</a><span> • 1st</span></div>
    <div><span>Edited • 2d</span></div>
    <div><span class="break-words">Hiring engineers with 24h on-call rotation.</span></div>
  </div>
`, { url: 'https://www.linkedin.com/feed/' });
const editedRes = extractLinkedInPostData(editedAgeDom.window.document.querySelector('[data-view-name="feed-full-update"]'));
assert.strictEqual(editedRes.postAgeText, '2d');

const ariaAgeDom = new JSDOM(`
  <div data-view-name="feed-full-update">
    <div><a href="https://www.linkedin.com/in/alex-doe/">Alex Doe</a></div>
    <div><a href="https://www.linkedin.com/posts/alex-doe_hiring-activity-7251928374618212352-AbCd" aria-label="5 hours ago">5h</a></div>
    <div><span class="break-words">We are hiring!</span></div>
  </div>
`, { url: 'https://www.linkedin.com/feed/' });
const ariaRes = extractLinkedInPostData(ariaAgeDom.window.document.querySelector('[data-view-name="feed-full-update"]'));
assert.strictEqual(ariaRes.postAgeText, '5h');
assert.ok(ariaRes.postUrl.includes('urn:li:activity:7251928374618212352'), 'Must extract 19-digit activity URN from /posts/ link');
assert.ok(ariaRes.postedAt && !Number.isNaN(Date.parse(ariaRes.postedAt)), 'Must decode Snowflake timestamp from 19-digit URN');

const noAgeBodyTrapDom = new JSDOM(`
  <div data-view-name="feed-full-update">
    <div><a href="https://www.linkedin.com/in/alex-doe/">Alex Doe</a></div>
    <div><span class="break-words">24h hackathon! 3-6 months internship! 2y experience!</span></div>
    <div class="comments-comments-list"><span>4m</span></div>
  </div>
`, { url: 'https://www.linkedin.com/feed/' });
const trapRes = extractLinkedInPostData(noAgeBodyTrapDom.window.document.querySelector('[data-view-name="feed-full-update"]'));
assert.strictEqual(trapRes.postAgeText, '', 'Must NOT match durations inside post body or comments');
assert.strictEqual(trapRes.postedAt, '');
console.log('  ✓ Post age extraction (3h •, visually-hidden, Edited • 2d, aria-label, 19-digit URN, body/comment guard) verified');

// 13. In-post Application / Hiring Link extraction (lnkd.in, redir/redirect, Google Forms)
const applyLinkDom = new JSDOM(`
  <div data-view-name="feed-full-update">
    <div>
      <a href="https://www.linkedin.com/in/jadhavjanhavi/" aria-label="View Janhavi Jadhav’s profile">
        <img alt="Janhavi Jadhav" src="https://media.licdn.com/janhavi.jpg" />
      </a>
      <a href="https://www.linkedin.com/in/jadhavjanhavi/">
        <span>Janhavi Jadhav</span>
        <span>• 2nd</span>
        <span>Human Resource | Recruiting | Operations</span>
      </a>
    </div>
    <div><span>21h • </span></div>
    <div class="update-components-text">
      <span class="break-words">
        We're hiring an SDE-1 at SuperMoney! Ready to build? Apply To the link below!
        <a href="https://lnkd.in/geY4JYv4">https://lnkd.in/geY4JYv4</a>
        Or fill <a href="https://www.linkedin.com/redir/redirect?url=https%3A%2F%2Fdocs.google.com%2Fforms%2Fd%2Fe%2F1FAIpQLScTest">Form</a>
        <a href="https://www.linkedin.com/search/results/all/?keywords=%23hiring">#Hiring</a>
      </span>
    </div>
  </div>
`, { url: 'https://www.linkedin.com/feed/' });
const applyLinkRes = extractLinkedInPostData(applyLinkDom.window.document.querySelector('[data-view-name="feed-full-update"]'));
assert.strictEqual(applyLinkRes.author.name, 'Janhavi Jadhav', 'Must extract actual name Janhavi Jadhav instead of URL slug Jadhavjanhavi');
assert.ok(applyLinkRes.applyLinks.includes('https://lnkd.in/geY4JYv4'), 'Must extract lnkd.in apply link from post');
assert.ok(applyLinkRes.applyLinks.includes('https://docs.google.com/forms/d/e/1FAIpQLScTest'), 'Must unwrap LinkedIn redir/redirect apply link');
assert.ok(!applyLinkRes.applyLinks.some(u => u.includes('linkedin.com/search/')), 'Must NOT include LinkedIn hashtag search links in applyLinks');
console.log('  ✓ Actual author name (Janhavi Jadhav vs slug) & apply link filtering (excluding linkedin.com/search/) verified');

console.log('\n🎉 ALL MODERN LINKEDIN DOM TESTS PASSED SUCCESSFULLY!');
