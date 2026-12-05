(function (global) {
  'use strict';

  // ── KNOWN COMPANY DOMAINS ────────────────────────────────────────────────
  const KNOWN_COMPANY_DOMAINS = {
    google: 'google.com', microsoft: 'microsoft.com', apple: 'apple.com', amazon: 'amazon.com', meta: 'meta.com',
    facebook: 'meta.com', netflix: 'netflix.com', salesforce: 'salesforce.com', linkedin: 'linkedin.com', twitter: 'x.com',
    x: 'x.com', uber: 'uber.com', airbnb: 'airbnb.com', stripe: 'stripe.com', openai: 'openai.com', anthropic: 'anthropic.com',
    nvidia: 'nvidia.com', oracle: 'oracle.com', ibm: 'ibm.com', adobe: 'adobe.com', intel: 'intel.com', cisco: 'cisco.com',
    spotify: 'spotify.com', shopify: 'shopify.com', zoom: 'zoom.us', slack: 'slack.com', github: 'github.com', gitlab: 'gitlab.com',
    atlassian: 'atlassian.com', dropbox: 'dropbox.com', snowflake: 'snowflake.com', datadog: 'datadoghq.com', palantir: 'palantir.com',
    coinbase: 'coinbase.com', bytedance: 'bytedance.com', tiktok: 'tiktok.com', zepto: 'zeptonow.com', zomato: 'zomato.com',
    swiggy: 'swiggy.com', meesho: 'meesho.com', razorpay: 'razorpay.com', paytm: 'paytm.com', byju: 'byjus.com', byjus: 'byjus.com',
    flipkart: 'flipkart.com', infosys: 'infosys.com', wipro: 'wipro.com', tcs: 'tcs.com', hcl: 'hcltech.com', techm: 'techm.com',
    techmahindra: 'techmahindra.com', accenture: 'accenture.com', deloitte: 'deloitte.com', mckinsey: 'mckinsey.com',
    bcg: 'bcg.com', bain: 'bain.com', cloudmetica: 'cloudmetica.com', tecnimont: 'tecnimont.com', canva: 'canva.com',
    notion: 'notion.so', figma: 'figma.com', blinkit: 'blinkit.com', dunzo: 'dunzo.in', ola: 'olacabs.com', nykaa: 'nykaa.com',
    boat: 'boat-lifestyle.com', cred: 'cred.club', groww: 'groww.in', zerodha: 'zerodha.com', upstox: 'upstox.com'
  };

  // ── SHARED SELECTORS & REGEXES ───────────────────────────────────────────
  const SEL = {
    BODY: '.update-components-text, .feed-shared-update-v2__description, [data-view-name="feed-commentary"]',
    ACTOR: '.update-components-actor, .feed-shared-actor, [data-view-name="feed-actor"]',
    HEADER: '.feed-shared-header, .update-components-header, [data-view-name="feed-header"]',
    MINI: '.feed-shared-mini-update-v2, .update-components-mini-update-v2, [data-view-name="feed-mini-update"], .feed-shared-update-v2__update-content-wrapper',
    FOOTER: '.update-components-footer, .feed-shared-social-action-bar, .feed-shared-social-counts, .social-details-social-counts, .update-components-social-activity, .comments-comments-list',
    SUB_DESC: '.update-components-actor__sub-description, .feed-shared-actor__sub-description, .update-components-actor__label, [data-view-name="feed-actor-sub-description"]',
    LINK_ANY: 'a[href*="/in/"], a[href*="/company/"], a[href*="/showcase/"]',
    COMP_LINK: 'a[href*="/company/"], a[href*="/showcase/"]',
    NOISE_BASE: '.visually-hidden, script, style, li-icon, svg, button',
    NOISE_ACTOR: '.visually-hidden, script, style, li-icon, svg, button, .update-components-actor__supplementary-actor-info, .update-components-actor__badge, [class*="premium"], [aria-label*="Premium"], [class*="badge"]',
    NOISE_BODY: '.coldmail-post-badge, .visually-hidden, script, style, li-icon, svg, button, .update-components-actor__supplementary-actor-info, .update-components-actor__badge, .feed-shared-actor__sub-description, .feed-shared-social-counts, .social-details-social-counts, .update-components-social-activity, [class*="premium"], [aria-label*="Premium"], [class*="badge"]'
  };

  const DEGREE_RE = /\b(?:1st|2nd|3rd\+?)\b/i;
  const ENGAGEMENT_ROW_REGEX = /\b(?:likes?\s+this|loves?\s+this|celebrates?\s+this|supports?\s+this|insightful|curious|commented(?:\s+on)?|reposted|shared|reacted|followed\s+by)\b/i;
  const FOLLOWERS_PROMOTED_RE = /\bfollowers[\s•·|\-]*(?:promoted|sponsored)\b/i;
  const FEED_NOISE_RE = /^(?:people you may know|add to your feed|recommended for you|jobs recommended for you|discover more|trending now|linkedin news)\b/i;
  const ARIA_NAME_RE = /(?:View profile for|profile of|Photo of|profile picture of)\s+([^''•,]+)/i;
  const BAD_PERSON_NAMES = new Set([
    'premium', 'profile', 'member', 'linkedin member', 'try premium', 'top voice', 'influencer', 'following', 'follow',
    'connect', '1st', '2nd', '3rd', '3rd+', 'view profile', 'author', 'promoted', 'sponsored', 'in', 'verified', 'null',
    'undefined', 'feed post', 'start a post', 'likes this', 'loves this', 'commented', 'reposted this', 'reposted', 'shared',
    'swiggy', 'canva', 'zomato', 'blinkit', 'meesho', 'paytm', 'flipkart', 'amazon', 'google', 'microsoft', 'apple', 'meta',
    'netflix', 'uber', 'airbnb', 'stripe', 'openai', 'anthropic'
  ]);

  // ── DOM & TEXT HELPERS ───────────────────────────────────────────────────
  const getElText = el => (el ? (el.innerText || el.textContent || '') : '');
  const normSpace = s => (s || '').replace(/\s+/g, ' ').trim();
  const splitLines = s => (s || '').split('\n').map(l => l.trim()).filter(Boolean);
  const stripQuery = url => (url ? url.split('?')[0] : '');

  function hashString(str) {
    let h = 2166136261;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
  }

  function cloneAndClean(el, skipEls, removeSel) {
    if (!el) return null;
    const marked = [];
    let clone;
    try {
      for (const s of (skipEls || [])) {
        if (s && s !== el && !s.contains(el)) { s.setAttribute('data-coldmail-tmp-skip', '1'); marked.push(s); }
      }
      clone = el.cloneNode(true);
    } finally { marked.forEach(s => s.removeAttribute('data-coldmail-tmp-skip')); }
    clone.querySelectorAll(removeSel ? `[data-coldmail-tmp-skip], ${removeSel}` : '[data-coldmail-tmp-skip]').forEach(s => s.remove());
    return clone;
  }

  function cloneWithBlocks(el, removeSel, blockSel, maxNewlines) {
    if (!el) return '';
    const clone = cloneAndClean(el, null, removeSel);
    clone.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
    clone.querySelectorAll(blockSel).forEach(b => {
      b.prepend(clone.ownerDocument.createTextNode('\n'));
      b.append(clone.ownerDocument.createTextNode('\n'));
    });
    return (clone.textContent || '').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n')
      .replace(maxNewlines >= 2 ? /\n{3,}/g : /\n{2,}/g, maxNewlines >= 2 ? '\n\n' : '\n').trim();
  }

  const getStructuredText = el => cloneWithBlocks(el, 'script, style', 'div, p, li, h1, h2, h3, h4, section, article, header, footer', 1);
  const extractFormattedText = el => cloneWithBlocks(el, SEL.NOISE_BODY, 'p, div, li', 2)
    .replace(/\b\d+\s+(?:reactions?|comments?|reposts?|likes?)\b.*$/gim, '').replace(/ColdMail Active/gi, '').trim();

  function findPostBodyElement(postElement, headerEl) {
    if (!postElement) return null;
    const explicit = postElement.querySelector(SEL.BODY);
    if (explicit) return explicit;
    const miniUpdate = postElement.querySelector(SEL.MINI);
    for (const bw of postElement.querySelectorAll('span.break-words')) {
      if ((headerEl && headerEl.contains(bw)) || (miniUpdate && miniUpdate.contains(bw))) continue;
      if (bw.closest(`${SEL.ACTOR}, ${SEL.HEADER}`) || bw.closest(SEL.LINK_ANY)) continue;
      return bw;
    }
    return null;
  }

  // ── FEED NOISE & AD CLASSIFICATION ───────────────────────────────────────
  function classifyFeedCard(postElement) {
    if (!postElement) return { isAd: false, isNoise: true, reason: 'Empty element' };
    const ad = reason => ({ isAd: true, isNoise: true, reason });
    const noise = reason => ({ isAd: false, isNoise: true, reason });
    const hasPromotedLine = s => /^[•·|\-\s]*(?:promoted|sponsored)(?:\s+by\b.*)?$/i.test(s) || /[•·|]\s*(?:promoted|sponsored)\b/i.test(s) || /\b(?:promoted|sponsored)\s*[•·|]/i.test(s);

    if (postElement.querySelector('[data-ad-banner], [data-promoted-content], [data-ad-impression]')) return ad('Ad container attribute');
    for (const lbl of postElement.querySelectorAll(SEL.SUB_DESC)) {
      const t = (lbl.textContent || '').trim();
      if (/^(?:[\d,]+\s+followers\s*[•·|\-\s]*)?(?:promoted|sponsored)(?:\s+by\b.*)?$/i.test(t) || FOLLOWERS_PROMOTED_RE.test(t)) return ad('Promoted/Sponsored label');
    }

    const bodyEl = findPostBodyElement(postElement, null);
    if (/\b(?:promoted|sponsored)\b/i.test(postElement.getAttribute('aria-label') || '')) return ad('Promoted aria-label');
    for (const el of postElement.querySelectorAll('[aria-label]')) {
      if (bodyEl && bodyEl.contains(el)) continue;
      const aria = (el.getAttribute('aria-label') || '').trim();
      if (!aria) continue;
      if ((el.closest(SEL.ACTOR) && /\b(?:promoted|sponsored)\b/i.test(aria)) || /^(?:promoted|sponsored)\b|\b(?:promoted|sponsored)$/i.test(aria) ||
          /\bfollowers[\s,•·|\-]*(?:promoted|sponsored)\b/i.test(aria) || (aria.length <= 80 && /\b(?:promoted|sponsored)\b/i.test(aria))) return ad('Promoted aria-label');
    }

    const hc = bodyEl ? cloneAndClean(postElement, [bodyEl], `${SEL.BODY}, .update-components-footer, .feed-shared-social-action-bar, .feed-shared-social-counts`) : postElement;
    const headerTextRaw = (bodyEl ? (hc.textContent || '') : getElText(postElement)).trim().slice(0, 600);
    const headerTextStructured = getStructuredText(hc).slice(0, 600);

    if (FOLLOWERS_PROMOTED_RE.test(headerTextRaw) || FOLLOWERS_PROMOTED_RE.test(headerTextStructured) ||
        /^\s*promoted\s+by\b/im.test(headerTextRaw) || /^\s*promoted\s+by\b/im.test(headerTextStructured) ||
        (bodyEl && /\bpromoted\s+by\b/i.test(headerTextStructured))) return ad('Promoted header pattern');

    const headerLines = Array.from(new Set([...splitLines(headerTextStructured), ...splitLines(headerTextRaw)]));
    if (headerLines.slice(0, 10).some(hasPromotedLine)) return ad('Promoted header line');

    for (const el of postElement.querySelectorAll('span, div, p, strong, small, a')) {
      if ((bodyEl && bodyEl.contains(el)) || el.children.length > 2) continue;
      const t = normSpace(el.textContent);
      if (t.length > 0 && t.length <= 80 && /^(?:(?:[\d,]+\s+followers\s*[•·|\-\s]*)?(?:promoted|sponsored)|promoted\s+by\s+.+)$/i.test(t)) return ad('Promoted element label');
    }

    if (!postElement.querySelector('a[href*="/in/"]')) {
      const cs = bodyEl ? headerTextStructured : headerLines.slice(0, 4).join('\n');
      if (/(?:^|\n)\s*[•·|\-]?\s*(?:promoted|sponsored)\s*(?:$|\n)/i.test(cs) || hasPromotedLine(cs) || FOLLOWERS_PROMOTED_RE.test(cs) || /^\s*promoted\s+by\b/im.test(cs)) {
        return ad('Promoted company card');
      }
    }

    const rawText = getElText(postElement), firstLines = splitLines(getStructuredText(postElement)), rawFirstLines = splitLines(rawText);
    const hasPostBody = !!postElement.querySelector(`${SEL.BODY}, span.break-words`);
    if (FEED_NOISE_RE.test(firstLines.slice(0, 3).join(' ')) || FEED_NOISE_RE.test(rawFirstLines.slice(0, 3).join(' ')) ||
        firstLines.slice(0, 5).some(l => FEED_NOISE_RE.test(l)) || rawFirstLines.slice(0, 5).some(l => FEED_NOISE_RE.test(l)) ||
        (!hasPostBody && /(?:people you may know|add to your feed|recommended for you|jobs recommended for you|trending now|linkedin news)/i.test(rawText.slice(0, 400)))) {
      return noise('Feed recommendation/connection block');
    }

    for (const el of postElement.querySelectorAll('h1, h2, h3, h4, span, div, p')) {
      if ((bodyEl && bodyEl.contains(el)) || el.children.length > 1) continue;
      const t = normSpace(el.textContent);
      if (t.length > 0 && t.length <= 60 && /^(?:people you may know|add to your feed|recommended for you|jobs recommended for you|discover more|trending now|linkedin news)$/i.test(t)) {
        return noise('Feed recommendation/connection block');
      }
    }
    return { isAd: false, isNoise: false, reason: '' };
  }

  const isPromotedAdPost = postElement => classifyFeedCard(postElement).isAd;

  // ── URL, HEADLINE, DOMAIN & VALIDATION HELPERS ───────────────────────────
  function parseLinkedInUrl(url) {
    if (!url) return null;
    try {
      const parsed = new URL(url, 'https://www.linkedin.com'), path = parsed.pathname.replace(/\/+$/, '');
      const inM = path.match(/\/in\/([^\/\?]+)/);
      if (inM) return { type: 'profile', id: inM[1], cleanUrl: `https://www.linkedin.com/in/${inM[1]}/` };
      const compM = path.match(/\/company\/([^\/\?]+)/);
      if (compM) return { type: 'company', id: compM[1], cleanUrl: `https://www.linkedin.com/company/${compM[1]}/` };
      return { type: 'other', id: null, cleanUrl: parsed.origin + parsed.pathname };
    } catch { return null; }
  }

  function isLikelyCompany(str) {
    if (!str) return false;
    const s = str.trim().toLowerCase();
    if (s.length < 2 || s.length > 50) return false;
    if (/^(?:exp|experience|skills?|specialist|expert|open to|looking for|helping|passionate|certified|alumnus|alumni)\b/i.test(s)) return false;
    if (/^(?:mba|btech|mtech|b\.?tech|m\.?tech|phd|bba|bca|mca|b\.?sc|m\.?sc|bs|ms|fellow|graduate)\b/i.test(s)) return false;
    return !/\b\d+\+?\s*(?:yrs?|years?|mos?|months?)\b/i.test(s);
  }

  function inferCompanyFromDomain(domain) {
    if (!domain) return '';
    const clean = domain.split('.')[0].toLowerCase();
    if (['gmail', 'yahoo', 'hotmail', 'outlook', 'icloud', 'proton', 'me'].includes(clean)) return '';
    const fmt = clean.replace(/(tech|infotech|soft|software|cloud|labs|solutions|corp|matrix|group|consulting|ventures|studio|global)/gi, ' $1').trim();
    return fmt.split(/\s+/).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  }

  const cleanTitle = str => (str || '').trim().replace(/^[^a-zA-Z0-9]+/, '').replace(/[^a-zA-Z0-9 &,]+$/, '').trim();
  const cleanCompany = str => (str || '').trim().replace(/\s*\([^)]*\)\s*/g, '').replace(/^(?:ex-|former\s+)/i, '')
    .replace(/\s+(?:Inc\.?|LLC|Ltd\.?|Corp\.?|Co\.?)$/i, '').replace(/^[^a-zA-Z0-9]+/, '').replace(/[^a-zA-Z0-9 &]+$/, '').trim();

  function parseHeadline(headline) {
    if (!headline || typeof headline !== 'string') return { title: '', company: '', tenureCue: '' };
    const cleanH = headline.trim();
    const tenureCue = (cleanH.match(/(?:\(?\b(\d+\+?\s*(?:yrs?|years?|mos?|months?))\b\)?)/i) || [])[1] || '';
    const atMatch = cleanH.match(/^(.+?)\s+(?:at\s+|@\s*)([^|•·\/]+?)(?:\s+-\s+.*|[|•·\/].*)?$/i);
    if (atMatch) return { title: cleanTitle(atMatch[1]), company: cleanCompany(atMatch[2]), tenureCue };
    if (cleanH.includes('|')) {
      const parts = cleanH.split('|').map(p => p.trim()).filter(Boolean);
      return { title: cleanTitle(parts[0]), company: parts.slice(1).map(cleanCompany).find(isLikelyCompany) || '', tenureCue };
    }
    for (const sep of [' - ', ',']) {
      if (cleanH.includes(sep)) {
        const parts = cleanH.split(sep), cand = cleanCompany(parts[1]);
        return { title: cleanTitle(parts[0]), company: isLikelyCompany(cand) ? cand : '', tenureCue };
      }
    }
    return { title: cleanTitle(cleanH), company: '', tenureCue };
  }

  function inferCompanyDomain(companyName) {
    if (!companyName) return '';
    const norm = companyName.toLowerCase().trim().replace(/[^a-z0-9]/g, '');
    if (KNOWN_COMPANY_DOMAINS[norm]) return KNOWN_COMPANY_DOMAINS[norm];
    const cleaned = companyName.toLowerCase().replace(/[,.]/g, '')
      .replace(/\b(inc|llc|ltd|technologies|tech|solutions|corp|corporation|group|global|software)\b/g, '').trim().replace(/\s+/g, '');
    return cleaned.length > 1 ? `${cleaned}.com` : `${norm}.com`;
  }

  function isValidPersonName(str) {
    if (!str || typeof str !== 'string') return false;
    const s = str.trim().toLowerCase();
    if (s.length < 2 || s.length > 60 || /\d/.test(s) || BAD_PERSON_NAMES.has(s)) return false;
    if (/\b(?:likes|loves|supports|celebrates|reacted|commented|reposted|shared|followed|promoted)\b/i.test(s)) return false;
    if (/^(?:premium|profile|following|follow|view profile|connect|join|try premium)\b/i.test(s)) return false;
    return !(/\b(?:india|tech|solutions|services|group|global|corp|ltd|inc|llc|pvt)\b/i.test(s) && !/\s/.test(s));
  }

  function cleanAuthorNameString(str) {
    if (!str) return '';
    return str.replace(/^View\s+(?:profile\s+for\s+)?/i, '')
      .replace(/^(?:Photo|Profile\s+picture)\s+of\s+/i, '')
      .replace(/[\u2019']s\s*(?:profile(?:\s+picture)?)?.*$/i, '').replace(/(?:\u2019s|'s)\s*$/i, '')
      .replace(/\s+(?:likes?|loves?|supports?|celebrates?|finds?\s+this\s+insightful|found\s+this\s+insightful|is\s+curious\s+about\s+this|commented(?:\s+on)?|reposted|shared|reacted|voted)(?:\s+.*)?$/i, '')
      .replace(/^(?:Followed by|Promoted|Sponsored)\s+/i, '').replace(/[•·]\s*(?:Following|Follow|Connect|1st|2nd|3rd\+?)\b/gi, '')
      .replace(/\b(?:1st|2nd|3rd\+?|Following|Follow|Connect|Premium|Top Voice|Verified|Profile)\b/gi, '')
      .replace(/,\s*hiring\b/i, '').replace(/[+•·'\u2019]+$/, '').replace(/\s+/g, ' ').trim();
  }

  function isValidRoleName(str) {
    if (!str || typeof str !== 'string') return false;
    const s = str.trim().toLowerCase();
    if (s.length < 3 || s.length > 55) return false;
    if (/\b(?:202\d|batch|with intention|immediate|urgently|experience|years?|notice period|candidates?|remotely?|salary|lpa)\b/i.test(s)) return false;
    return !/^(?:with|across|multiple|several|some|the|our|for|and|in)\b/i.test(s);
  }

  const cleanRoleName = str => (str ? normSpace(str.replace(/[*_#~]/g, '').replace(/\s*[:|–—\-].*$/, '')) : '');

  function extractEmailsFromText(text) {
    if (!text) return [];
    const unique = [];
    for (const em of (text.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/gi) || [])) {
      const clean = em.replace(/[.,;:!?]+$/, '').toLowerCase().trim()
        .replace(/\.(com|org|net|in|io|co|ai)(?:please|send|apply|urgent|for|[a-z]{3,})$/i, (_, tld) => `.${tld}`);
      const parts = clean.split('@');
      if (parts.length === 2 && parts[1].includes('.') && !unique.includes(clean)) unique.push(clean);
    }
    return unique;
  }

  function generateEmailPermutations(fullName, companyName, explicitDomain = '') {
    if (!fullName) return [];
    const parts = fullName.replace(/^(?:Dr\.|Mr\.|Ms\.|Mrs\.|Prof\.)\s+/i, '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!parts.length) return [];
    const first = parts[0].replace(/[^a-z]/g, ''), last = parts.length > 1 ? parts[parts.length - 1].replace(/[^a-z]/g, '') : '';
    const domain = explicitDomain || inferCompanyDomain(companyName);
    if (!domain) return [];
    if (first && last) {
      return [
        { email: `${first}.${last}@${domain}`, confidence: 'High', pattern: 'first.last@domain' },
        { email: `${first}@${domain}`, confidence: 'High', pattern: 'first@domain' },
        { email: `${first[0]}${last}@${domain}`, confidence: 'Medium', pattern: 'flast@domain' },
        { email: `${first}${last[0]}@${domain}`, confidence: 'Medium', pattern: 'firstl@domain' },
        { email: `${first}_${last}@${domain}`, confidence: 'Low', pattern: 'first_last@domain' },
        { email: `${last}.${first}@${domain}`, confidence: 'Low', pattern: 'last.first@domain' }
      ];
    }
    return first ? [{ email: `${first}@${domain}`, confidence: 'High', pattern: 'first@domain' }] : [];
  }

  function buildIntelligenceLinks(personName, companyName, companySlug, explicitDomain = '') {
    const links = {};
    if (companyName) {
      links.linkedinJobs = `https://www.linkedin.com/jobs/search/?keywords=${encodeURIComponent(companyName)}&sortBy=DD`;
      links.googleJobs = `https://www.google.com/search?q=${encodeURIComponent(companyName + ' jobs careers recently posted')}`;
    }
    if (companySlug) links.companyJobsTab = `https://www.linkedin.com/company/${encodeURIComponent(companySlug)}/jobs/`;
    if (personName && (companyName || explicitDomain)) {
      const domain = explicitDomain || inferCompanyDomain(companyName);
      links.googleContactDork = `https://www.google.com/search?q=${encodeURIComponent('"' + personName + '" "' + (companyName || domain) + '" (email OR contact OR "@' + domain + '")')}`;
      links.hunterSearch = `https://hunter.io/search?domain=${encodeURIComponent(domain)}`;
    }
    return links;
  }

  // ── FIND ACTIVE POST (PURE, NO DOM MUTATIONS) ────────────────────────────
  function findActiveLinkedInPost(doc) {
    if (!doc && typeof document !== 'undefined') doc = document;
    if (!doc) return null;
    const allCards = doc.querySelectorAll(
      'div[componentkey*="update-card-focus"], div[componentkey*="update-card"], div[data-view-name="feed-full-update"], ' +
      'div.feed-shared-update-v2, div[data-urn*="urn:li:activity"], div[data-id*="urn:li:activity"], div.occludable-update'
    );
    const validPosts = [];
    for (const card of allCards) {
      if (!doc.contains(card)) continue;
      const rect = card.getBoundingClientRect();
      if (rect.height < 60 || rect.width < 120) continue;
      if (card.querySelector('button[aria-label*="Start a post"], .share-box-feed-entry__wrapper')) continue;
      const closestMini = card.closest('.feed-shared-mini-update-v2, .update-components-mini-update-v2');
      if (closestMini && closestMini !== card) continue;
      if (card.querySelectorAll('div[data-view-name="feed-full-update"], div.occludable-update').length > 1) continue;
      const hasActor = !!(card.querySelector(SEL.LINK_ANY) || card.querySelector(SEL.ACTOR));
      const hasText = getElText(card).length > 20 || !!card.querySelector('.update-components-text, span.break-words');
      if ((!hasActor && !hasText) || classifyFeedCard(card).isAd || classifyFeedCard(card).isNoise) continue;
      const idx = validPosts.findIndex(p => p.contains(card) || card.contains(p));
      if (idx !== -1) {
        const ex = validPosts[idx];
        if ((card.getAttribute('componentkey')?.includes('update-card-focus') && !ex.getAttribute('componentkey')?.includes('update-card-focus')) || card.contains(ex)) {
          validPosts[idx] = card;
        }
      } else validPosts.push(card);
    }
    if (!validPosts.length) return null;

    const winH = doc.defaultView?.innerHeight || doc.documentElement?.clientHeight || 800, centerY = winH / 2;
    let bestPost = null, maxScore = -Infinity;
    for (const post of validPosts) {
      const rect = post.getBoundingClientRect(), vTop = Math.max(0, rect.top), vBot = Math.min(winH, rect.bottom), vH = Math.max(0, vBot - vTop);
      if (vH < 40) continue;
      let score = vH + (rect.top <= centerY && rect.bottom >= centerY ? 10000 : -Math.abs((vTop + vBot) / 2 - centerY) * 2);
      const actor = post.querySelector(SEL.ACTOR);
      if (actor) { const ar = actor.getBoundingClientRect(); if (ar.top >= 0 && ar.bottom <= winH) score += 1000; }
      if (score > maxScore) { maxScore = score; bestPost = post; }
    }
    return bestPost;
  }

  // ── ACTOR & ENGAGEMENT EXTRACTION ────────────────────────────────────────
  const cleanCompanyLabel = str => str ? normSpace(
    str.replace(/^View\s+(?:organization|company|page|profile)?\s*(?:for\s+)?/i, '')
      .replace(/^Visit\s+/i, '').replace(/^Photo of\s+/i, '').replace(/\s+logo$/i, '')
      .replace(/,?\s*[\d,]+\s+followers.*$/i, '').replace(/\s*[•·|\-]\s*(?:Promoted|Sponsored|Following|Follow).*$/i, '')
      .replace(/\b(?:Promoted|Sponsored|Verified)\b/gi, '')
  ) : '';
  const isValidCompanyLabel = c => !!c && c.length >= 2 && !/^(?:view|follow|company|job|more|logo)$/i.test(c);

  function extractLinkDisplayText(linkEl) {
    if (!linkEl) return '';
    return normSpace(linkEl.querySelector('[aria-hidden="true"]')?.textContent) || normSpace(extractFormattedText(linkEl)) || normSpace(getElText(linkEl));
  }

  function extractConnectionDegreeFromActor(actorEl) {
    if (!actorEl) return '';
    const degRe = /(?:^|\s|•|·)(1st|2nd|3rd\+?)(?=\s|•|·|,|$)/i;
    const supp = actorEl.querySelector('.update-components-actor__supplementary-actor-info, [data-view-name*="supplementary"]');
    const sm = supp ? getElText(supp).match(degRe) : null;
    if (sm) return sm[1].toLowerCase();
    const clone = cloneAndClean(actorEl, null, 'button, svg, li-icon, script, style');
    clone.querySelectorAll('span, div, p, li, a').forEach(el => {
      el.prepend(clone.ownerDocument.createTextNode(' ')); el.append(clone.ownerDocument.createTextNode(' '));
    });
    const m = normSpace(clone.textContent).match(degRe);
    return m ? m[1].toLowerCase() : '';
  }

  function extractNameFromAttr(str) {
    if (!str || typeof str !== 'string') return '';
    const m = str.match(ARIA_NAME_RE);
    if (m) {
      const c = cleanAuthorNameString(m[1]);
      if (isValidPersonName(c)) return c;
    }
    const raw = str.trim();
    if (/^(?:avatar|cover|background|banner|image|photo|logo|icon|decorative)\b/i.test(raw)) return '';
    const cleaned = cleanAuthorNameString(raw);
    return isValidPersonName(cleaned) ? cleaned : '';
  }

  function extractActorFromContainer(actorEl) {
    if (!actorEl) return null;
    let name = '', profileUrl = '', avatarUrl = '', headline = '', isCompanyPage = false;

    const titleEl = actorEl.querySelector(
      '.update-components-actor__title [aria-hidden="true"], .update-components-actor__name [aria-hidden="true"], ' +
      '.feed-shared-actor__name [aria-hidden="true"], .feed-shared-actor__title [aria-hidden="true"], [data-field="actor_name"] [aria-hidden="true"]'
    );
    if (titleEl) { const c = cleanAuthorNameString(titleEl.textContent); if (isValidPersonName(c)) name = c; }

    const pLinks = Array.from(actorEl.querySelectorAll('a[href*="/in/"]'));
    if (pLinks.length) {
      profileUrl = stripQuery(pLinks[0].href);
      for (const pLink of pLinks) {
        name = name || extractNameFromAttr(pLink.getAttribute('aria-label'));
        if (!name) {
          const lt = cleanAuthorNameString(extractLinkDisplayText(pLink));
          if (isValidPersonName(lt)) name = lt;
        }
        if (!name) {
          for (const line of splitLines(extractFormattedText(pLink))) {
            const lc = cleanAuthorNameString(line);
            if (isValidPersonName(lc)) { name = lc; break; }
          }
        }
        if (name) break;
      }
    }

    const img = actorEl.querySelector('img.update-components-actor__avatar-image, img.EntityPhoto-square-3, img');
    if (img?.src && !img.src.startsWith('data:')) {
      avatarUrl = img.src;
      if (!name && pLinks.length) name = extractNameFromAttr(img.getAttribute('alt'));
    }

    if (!name && pLinks.length) {
      for (const l of splitLines(getStructuredText(cloneAndClean(actorEl, null, SEL.NOISE_BASE)))) {
        if (/^(?:follow|following|connect|\+\s*follow|view profile|promoted|sponsored|edited|\d+[smhdw](?:\s*•.*)?|[\d,]+\s+followers.*)$/i.test(l)) continue;
        if (l.includes('|') || /\b(?:at|@)\b/i.test(l)) continue;
        const cand = cleanAuthorNameString(l);
        if (isValidPersonName(cand)) { name = cand; break; }
      }
    }

    if (!name && profileUrl) {
      const sm = profileUrl.match(/\/in\/([^\/\?]+)/);
      if (sm) {
        const slug = sm[1].replace(/[-_][0-9a-f]{4,}.*$/i, '').replace(/[-_][0-9]+$/i, '').replace(/[0-9]+/g, '').replace(/[-_]/g, ' ').trim();
        if (slug.length > 2 && !/\d/.test(slug)) {
          const fmt = slug.split(/\s+/).map(w => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(' ');
          if (isValidPersonName(fmt)) name = fmt;
        }
      }
    }

    if (!profileUrl) {
      const compLinks = Array.from(actorEl.querySelectorAll(SEL.COMP_LINK));
      if (compLinks.length) {
        isCompanyPage = true; profileUrl = stripQuery(compLinks[0].href);
        for (const cl of compLinks) {
          if (!avatarUrl) { const ci = cl.querySelector('img'); if (ci?.src && !ci.src.startsWith('data:')) avatarUrl = ci.src; }
          if (!name) {
            for (const line of splitLines(extractFormattedText(cl))) {
              if (/^(?:[\d,]+\s+followers|promoted|sponsored|\d+[smhdw]\b|following|follow)/i.test(line)) continue;
              const cand = cleanCompanyLabel(line);
              if (isValidCompanyLabel(cand)) { name = cand; break; }
            }
          }
          for (const rc of [cl.getAttribute('aria-label'), cl.querySelector('img')?.getAttribute('alt')]) {
            if (name) break;
            const cand = cleanCompanyLabel(rc || '');
            if (isValidCompanyLabel(cand)) name = cand;
          }
        }
        if (!name && profileUrl) {
          const cm = profileUrl.match(/\/(?:company|showcase)\/([^\/\?]+)/);
          if (cm) name = cm[1].replace(/-/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
        }
      }
    }

    const descEl = actorEl.querySelector('.update-components-actor__description, .feed-shared-actor__description');
    if (descEl) {
      headline = normSpace(getElText(cloneAndClean(descEl, null, SEL.NOISE_ACTOR)));
    } else if (!isCompanyPage) {
      for (const l of splitLines(getStructuredText(cloneAndClean(actorEl, null, SEL.NOISE_BASE)))) {
        if (name && (l === name || l.replace(/[•·\s]*(?:1st|2nd|3rd\+?)\b.*/i, '').trim() === name)) continue;
        if (/^[•·|\-\s]*(?:1st|2nd|3rd\+?)\s*(?:degree.*)?$/i.test(l)) continue;
        if (/^(?:follow|following|connect|\+\s*follow|view profile|promoted|sponsored|edited|\d+[smhdw](?:\s*•.*)?|[\d,]+\s+followers.*)$/i.test(l)) continue;
        headline = l; break;
      }
    }

    const connectionDegree = isCompanyPage ? '' : extractConnectionDegreeFromActor(actorEl);
    const collaborators = [], seenUrls = new Set(profileUrl ? [profileUrl] : []), seenNames = new Set(name ? [name.toLowerCase()] : []);
    const addCollab = (cName, cUrl = '') => {
      const cleanC = cleanAuthorNameString(cName);
      if (!isValidPersonName(cleanC) || (cUrl && seenUrls.has(cUrl)) || seenNames.has(cleanC.toLowerCase())) return;
      if (cUrl) seenUrls.add(cUrl);
      seenNames.add(cleanC.toLowerCase());
      collaborators.push({ name: cleanC, profileUrl: cUrl });
    };

    for (const lnk of pLinks) {
      const url = stripQuery(lnk.href);
      if (!url || seenUrls.has(url)) continue;
      const m = (lnk.getAttribute('aria-label') || '').match(ARIA_NAME_RE);
      addCollab(m ? m[1] : extractLinkDisplayText(lnk), url);
    }
    for (const line of splitLines(getStructuredText(actorEl))) {
      const wm = line.match(/(?:^|\.\.\.\s*|\s)with\s+([A-Z][^•·|\n]{1,80}?)(?:\s*[•·|]|$)/);
      if (wm) wm[1].split(/\s*(?:,|&|\band\b)\s*/i).map(s => s.trim()).filter(Boolean).forEach(p => addCollab(p.replace(/\s+\d+[smhdw].*$/i, '').trim(), ''));
    }
    if (headline) headline = headline.replace(/\s*(?:\.\.\.\s*)?\bwith\s+[A-Z][^•·|\n]*$/i, '').trim();
    return { name: name || '', profileUrl, avatarUrl, headline, connectionDegree, isCompanyPage, collaborators };
  }

  function stripSocialEngagementNoise(text) {
    if (!text) return '';
    return text.replace(/^Followed by\s+[^\n]+\n?/im, '')
      .replace(/^[^\n]+(?:likes?|loves?|supports?|celebrates?|finds?\s+this\s+insightful|found\s+this\s+insightful|is\s+curious\s+about\s+this|reacted(?:\s+to)?|commented(?:\s+on)?|reposted|shared)\s*(?:this|a post|on this)?\n?/im, '')
      .replace(/^↑\s*New posts\n?/im, '').replace(/^\s*[\d,]+\s+followers(?:\s*[•·|\-\s]*(?:promoted|sponsored|.*))?$/gim, '')
      .replace(/^\s*followers(?:promoted|sponsored)\s*$/gim, '').replace(/^\s*(?:promoted|sponsored)(?:\s+by\b[^\n]*)?$/gim, '')
      .replace(/^\s*\d+[smhdw]\s*(?:•\s*Edited)?\s*[•·]?\s*$/gim, '').replace(/\n{3,}/g, '\n\n').replace(/^\s+/, '').trim();
  }

  function classifyEngagementRow(rawText) {
    if (!rawText || rawText.length > 160) return '';
    if (/^\s*followed\s+by\b/i.test(rawText)) return 'follow';
    if (/\b(?:reposted|shared)\b/i.test(rawText)) return 'direct_repost';
    if (/\bcommented\b/i.test(rawText)) return 'comment';
    if (/\blikes?\b/i.test(rawText)) return 'like';
    return /\b(?:loves?|celebrates?|supports?|insightful|curious|reacted)\b/i.test(rawText) ? 'reaction' : '';
  }

  function isCompactEngagementRow(row) {
    const rt = normSpace(extractFormattedText(row));
    return rt.length > 0 && rt.length <= 160 && ENGAGEMENT_ROW_REGEX.test(rt) && !DEGREE_RE.test(rt) && !/\bfollowers\b/i.test(rt);
  }

  function parseEngagementHeader(postElement) {
    let headerEl = postElement.querySelector(SEL.HEADER);
    if (!headerEl) {
      const bodyEl = findPostBodyElement(postElement, null), miniUpdate = postElement.querySelector(SEL.MINI);
      for (const a of postElement.querySelectorAll('a[href*="/in/"]')) {
        if ((bodyEl && bodyEl.contains(a)) || (miniUpdate && miniUpdate.contains(a)) || a.closest(SEL.FOOTER)) continue;
        for (let d = 0, row = a.parentElement; d < 4 && row && row !== postElement; d++, row = row.parentElement) {
          if ((bodyEl && row.contains(bodyEl)) || (miniUpdate && row.contains(miniUpdate)) || row.querySelector(SEL.COMP_LINK)) break;
          const rt = normSpace(getElText(row));
          if (isCompactEngagementRow(row) || (rt.length <= 160 && /\b(?:likes?\s+this|loves?\s+this|celebrates?\s+this|supports?\s+this|finds?\s+this|commented\s+on\s+this|reposted\s+this|shared\s+this|reacted\s+to\s+this|followed\s+by)\b/i.test(rt))) {
            headerEl = row;
            break;
          }
        }
        if (headerEl) break;
      }
    }
    if (!headerEl) return { headerEl: null, engagementInfo: null };
    const rawHeader = normSpace(extractFormattedText(headerEl)), type = classifyEngagementRow(rawHeader);
    if (!rawHeader || !type || type === 'follow') return { headerEl, engagementInfo: null };
    const actorLink = headerEl.querySelector('a[href*="/in/"]');
    const actorName = cleanAuthorNameString(actorLink ? extractLinkDisplayText(actorLink)
      : rawHeader.replace(/\s+(?:likes?|loves?|celebrates?|supports?|finds?|found|is|commented|reposted|shared|reacted).*$/i, ''));
    return {
      headerEl,
      engagementInfo: {
        type, actorName: isValidPersonName(actorName) ? actorName : '',
        actorProfileUrl: stripQuery(actorLink?.href), actorTitle: '', actorComment: '', rawLabel: rawHeader
      }
    };
  }

  function findPostActorElement(postElement, headerEl) {
    for (const el of postElement.querySelectorAll(SEL.ACTOR)) {
      if (headerEl && headerEl.contains(el)) continue;
      if (el.contains(headerEl) && !Array.from(el.querySelectorAll(SEL.LINK_ANY)).some(a => !headerEl.contains(a))) continue;
      return el;
    }
    const bodyEl = findPostBodyElement(postElement, headerEl), miniUpdate = postElement.querySelector(SEL.MINI);
    const isValidActorLink = a => {
      if ((headerEl && headerEl.contains(a)) || (bodyEl && bodyEl.contains(a)) || (miniUpdate && miniUpdate.contains(a)) || a.closest(SEL.FOOTER)) return false;
      for (let d = 0, row = a.parentElement; d < 3 && row && row !== postElement; d++, row = row.parentElement) {
        if (bodyEl && row.contains(bodyEl)) break;
        if (isCompactEngagementRow(row)) return false;
      }
      if (!bodyEl) {
        const block = a.closest('p, div, li');
        if (block && block !== postElement) {
          const full = getElText(block), lt = getElText(a);
          if (lt && full.indexOf(lt) > 80 && !DEGREE_RE.test(full) && !/\bfollowers\b/i.test(full)) return false;
        }
      }
      return true;
    };
    const resolveContainer = a => {
      let c = a.closest('div, p') || a.parentElement;
      const p = c?.parentElement;
      if (p && p !== postElement && (!headerEl || (!headerEl.contains(p) && !p.contains(headerEl))) &&
          (!bodyEl || !p.contains(bodyEl)) && (!miniUpdate || !p.contains(miniUpdate)) && !p.querySelector(SEL.BODY) && getElText(p).length <= 280) {
        const hasBodyBw = Array.from(p.querySelectorAll('span.break-words')).some(bw => !c.contains(bw) && !bw.closest(SEL.LINK_ANY));
        const hasBodySib = Array.from(p.children).filter(ch => ch !== c).some(ch => {
          if (ch.querySelector(`${SEL.LINK_ANY}, img`)) return false;
          const st = getElText(ch).trim();
          return st.length > 100 || extractEmailsFromText(st).length > 0;
        });
        if (!hasBodyBw && !hasBodySib) c = p;
      }
      return c;
    };
    for (const sel of ['a[href*="/in/"]', SEL.COMP_LINK]) {
      for (const a of postElement.querySelectorAll(sel)) if (isValidActorLink(a)) return resolveContainer(a);
    }
    return null;
  }

  function findSocialActionBar(postElement) {
    const explicit = postElement.querySelector(SEL.FOOTER);
    if (explicit) return explicit;
    for (const btn of postElement.querySelectorAll('button')) {
      const lbl = normSpace(btn.getAttribute('aria-label') || getElText(btn));
      if (/\b(?:like|comment|repost|send)\b/i.test(lbl)) {
        let bar = btn.parentElement;
        for (let i = 0; i < 5 && bar && bar !== postElement; i++, bar = bar.parentElement) {
          const btns = [...bar.querySelectorAll('button')].map(b => normSpace(b.getAttribute('aria-label') || getElText(b)));
          if (btns.some(t => /\blike\b/i.test(t)) && btns.some(t => /\bcomment\b/i.test(t))) return bar;
        }
      }
    }
    return null;
  }

  function findEmbeddedQuoteContainer(postElement, headerEl, outerActorEl, engagementInfo = null) {
    const legacy = postElement.querySelector(`${SEL.MINI}, [data-view-name="feed-reshare"], [data-view-name*="mini-update"]`);
    if (legacy) return legacy;
    if (engagementInfo && (engagementInfo.type === 'comment' || engagementInfo.type === 'like' || engagementInfo.type === 'reaction')) return null;
    const bodyEl = findPostBodyElement(postElement, headerEl);
    const socialBar = findSocialActionBar(postElement);
    const outerUrl = stripQuery(outerActorEl?.querySelector(SEL.LINK_ANY)?.href);
    const engagerUrl = stripQuery(engagementInfo?.actorProfileUrl);
    const engagerRaw = (engagementInfo?.rawLabel || '').toLowerCase();
    const COMMENT_SEL = `${SEL.FOOTER}, .comments-comments-list, .comments-comment-item, .comments-comment-entity, .social-details-social-activity, [data-view-name*="comment"]`;
    for (const a of postElement.querySelectorAll(SEL.LINK_ANY)) {
      const aUrl = stripQuery(a.href);
      if ((headerEl && headerEl.contains(a)) || (outerActorEl && outerActorEl.contains(a)) || (bodyEl && bodyEl.contains(a)) || a.closest(COMMENT_SEL) || (outerUrl && aUrl === outerUrl) || (engagerUrl && aUrl === engagerUrl)) continue;
      if (socialBar && (socialBar.contains(a) || (typeof socialBar.compareDocumentPosition === 'function' && (socialBar.compareDocumentPosition(a) & 4)))) continue;
      const linkName = cleanAuthorNameString(extractLinkDisplayText(a));
      if (engagerRaw && linkName && engagerRaw.includes(linkName.toLowerCase())) continue;
      let actorHeader = null;
      for (let d = 0, cur = a.parentElement; d < 4 && cur && cur !== postElement; d++, cur = cur.parentElement) {
        if ((outerActorEl && cur.contains(outerActorEl)) || (headerEl && cur.contains(headerEl)) || cur.matches?.(COMMENT_SEL) || cur.closest(COMMENT_SEL)) break;
        const txt = normSpace(getElText(cur));
        if ((cur.querySelector('img') || DEGREE_RE.test(txt) || /[\d,]+\s+followers\b/i.test(txt) || /\bFollow\b/.test(txt)) && txt.length <= 320) actorHeader = cur;
      }
      if (!actorHeader) continue;
      let root = actorHeader;
      while (root.parentElement && root.parentElement !== postElement &&
             (!outerActorEl || !root.parentElement.contains(outerActorEl)) && (!headerEl || !root.parentElement.contains(headerEl))) root = root.parentElement;
      if (root.matches?.(COMMENT_SEL) || root.querySelector?.('.comments-comment-item, .comments-comment-entity')) continue;
      if (socialBar && (socialBar.contains(root) || (typeof socialBar.compareDocumentPosition === 'function' && (socialBar.compareDocumentPosition(root) & 4)))) continue;
      const extraTextLen = normSpace(getElText(root)).length - normSpace(getElText(actorHeader)).length;
      if (extraTextLen < 25 && !root.querySelector('img:not([alt*="profile" i]), [data-view-name*="job"]')) continue;
      return root;
    }
    return null;
  }

  function extractJobCard(searchEl) {
    const jobLink = searchEl.querySelector('a[href*="/jobs/view/"], .feed-shared-entity-card, [data-view-name*="job"]');
    if (!jobLink) return null;
    const cleanLines = splitLines(getElText(jobLink)).filter(l => !/^(?:view job|verified job|\d+ applicants?)$/i.test(l))
      .map(l => l.replace(/\s*\(Verified job\)/i, '').trim());
    const jTitle = cleanLines[0] || 'Job Opportunity', rem = cleanLines.filter(l => l !== jTitle && !/^(?:on-site|remote|hybrid)$/i.test(l));
    return {
      title: jTitle,
      company: rem.find(l => !/(East|West|North|South|Bengaluru|Mumbai|Delhi|Pune|Noida|Gurugram|Hyderabad|Chennai|View|job)/i.test(l)) || rem[0] || '',
      location: rem.find(l => /(Bengaluru|Mumbai|Delhi|Pune|Noida|Gurugram|Hyderabad|Chennai|On-site|Remote|Hybrid|India)/i.test(l)) || '',
      url: stripQuery(jobLink.tagName === 'A' ? jobLink.href : jobLink.querySelector('a[href*="/jobs/view/"]')?.href)
    };
  }

  function normalizeRelativeAgeText(rawText) {
    const t = normSpace(rawText);
    if (!t || t.length > 120) return '';
    if (/^(?:just\s+now|now)\b(?:\s*[•·|]|$)/i.test(t)) return '0s';
    if (/^yesterday\b(?:\s*[•·|]|$)/i.test(t)) return '1d';
    const full = t.match(/\b(\d+)\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|wks?|months?|mos?|years?|yrs?)\s+ago\b/i);
    if (full) {
      const n = parseInt(full[1], 10);
      const u = full[2].toLowerCase();
      const unit = u.startsWith('sec') ? 's'
        : u.startsWith('min') ? 'm'
        : u.startsWith('h') ? 'h'
        : u.startsWith('d') ? 'd'
        : u.startsWith('w') ? 'w'
        : u.startsWith('mo') ? 'mo'
        : 'y';
      return `${n}${unit}`;
    }
    const compact = t.match(/^(\d+\s*(?:mo|s|m|h|d|w|y))\b(?:\s*[•·|]|\s+Edited|\s+Visible|$)/i)
      || t.match(/[•·|]\s*(\d+\s*(?:mo|s|m|h|d|w|y))\b/i)
      || t.match(/\b(\d+\s*(?:mo|s|m|h|d|w|y))\s*[•·|]/i);
    return compact ? compact[1].replace(/\s+/g, '').toLowerCase() : '';
  }

  function extractPostUrn(postElement, innerQuoteContainer) {
    if (!postElement) return '';
    const urnPattern = /urn:li:(?:activity|share|ugcPost):\d+/i;
    const direct = [
      postElement.getAttribute('data-urn'),
      postElement.getAttribute('data-id'),
      postElement.dataset?.id,
      postElement.getAttribute('data-chameleon-result-urn'),
      postElement.getAttribute('componentkey')
    ].find(v => v && urnPattern.test(v));
    if (direct) return direct.match(urnPattern)[0];

    const ancestor = postElement.closest?.('[data-urn], [data-id], [data-chameleon-result-urn]');
    if (ancestor && ancestor !== postElement && ancestor.querySelectorAll('[data-view-name="feed-full-update"]').length <= 1) {
      const ancVal = [
        ancestor.getAttribute('data-urn'),
        ancestor.getAttribute('data-id'),
        ancestor.getAttribute('data-chameleon-result-urn')
      ].find(v => v && urnPattern.test(v));
      if (ancVal) return ancVal.match(urnPattern)[0];
    }

    const COMMENT_SEL = `${SEL.FOOTER}, .comments-comments-list, .comments-comment-item, .comments-comment-entity, [data-view-name*="comment"]`;
    const isExcluded = el => (innerQuoteContainer && innerQuoteContainer.contains(el)) || !!el.closest(COMMENT_SEL);

    for (const el of postElement.querySelectorAll('[data-urn*="urn:li:"], [data-id*="urn:li:"], [data-entity-urn*="urn:li:"]')) {
      if (isExcluded(el)) continue;
      const val = el.getAttribute('data-urn') || el.getAttribute('data-id') || el.getAttribute('data-entity-urn') || '';
      const m = val.match(urnPattern);
      if (m) return m[0];
    }
    for (const a of postElement.querySelectorAll('a[href*="urn:li:"], a[href*="-activity-"]')) {
      if (isExcluded(a)) continue;
      const href = a.getAttribute('href') || a.href || '';
      const m = href.match(urnPattern);
      if (m) return m[0];
      const act = href.match(/-activity-(\d{16,20})(?:[/?#-]|$)/);
      if (act) return `urn:li:activity:${act[1]}`;
    }

    return postElement.getAttribute('data-urn') || postElement.getAttribute('data-id') || postElement.dataset?.id || postElement.getAttribute('componentkey') || '';
  }

  function extractPostAgeFallback(postElement, outerActorEl, headerEl, bodyEl = null, innerQuoteContainer = null) {
    if (!postElement) return '';
    const socialBar = findSocialActionBar(postElement);
    const COMMENT_SEL = `${SEL.FOOTER}, .comments-comments-list, .comments-comment-item, .comments-comment-entity, [data-view-name*="comment"], .update-components-actor__description, .feed-shared-actor__description`;
    const isExcluded = el => {
      if (!el) return true;
      if (headerEl && headerEl.contains(el)) return true;
      if (bodyEl && (bodyEl.contains(el) || (typeof bodyEl.compareDocumentPosition === 'function' && (bodyEl.compareDocumentPosition(el) & 4)))) return true;
      if (socialBar && (socialBar.contains(el) || (typeof socialBar.compareDocumentPosition === 'function' && (socialBar.compareDocumentPosition(el) & 4)))) return true;
      if (innerQuoteContainer && innerQuoteContainer.contains(el)) return true;
      if (el.closest(`${SEL.BODY}, ${COMMENT_SEL}`)) return true;
      return false;
    };

    const scopes = [outerActorEl, postElement].filter(Boolean);
    for (const scope of scopes) {
      for (const timeEl of scope.querySelectorAll('time[datetime]')) {
        if (isExcluded(timeEl)) continue;
        const dt = timeEl.getAttribute('datetime');
        if (dt && !Number.isNaN(Date.parse(dt))) return dt;
      }
      for (const el of scope.querySelectorAll('time, a, span, p, div')) {
        if (isExcluded(el)) continue;
        const aria = el.getAttribute('aria-label') || el.getAttribute('title') || '';
        if (aria) {
          const parsedAria = normalizeRelativeAgeText(aria);
          if (parsedAria) return parsedAria;
        }
      }
      for (const el of scope.querySelectorAll('span, p, time, a')) {
        if (isExcluded(el)) continue;
        let cleanText = '';
        if (el.classList?.contains('visually-hidden')) {
          cleanText = normSpace(el.textContent);
        } else {
          const clone = cloneAndClean(el, null, '.visually-hidden, script, style, svg');
          cleanText = normSpace(clone?.textContent || '');
        }
        if (cleanText) {
          const parsed = normalizeRelativeAgeText(cleanText);
          if (parsed) return parsed;
        }
        const rawText = normSpace(el.textContent);
        if (rawText && rawText !== cleanText) {
          const parsedRaw = normalizeRelativeAgeText(rawText);
          if (parsedRaw) return parsedRaw;
        }
      }
    }
    return '';
  }

  function extractApplyLinks(postElement, postText, jobCard) {
    const urls = new Set();
    const normalizeLink = raw => {
      if (!raw) return '';
      let href = String(raw).trim().replace(/[.,;:!?]+$/, '');
      try {
        const u = new URL(href);
        if (/linkedin\.com$/i.test(u.hostname) && /\/redir\/redirect/i.test(u.pathname)) {
          const inner = u.searchParams.get('url');
          if (inner && /^https?:\/\//i.test(inner)) href = inner;
        }
      } catch {}
      return href;
    };
    if (jobCard?.url) urls.add(normalizeLink(jobCard.url));
    const textUrls = String(postText || '').match(/https?:\/\/[^\s<>"')\]]+/gi) || [];
    for (const u of textUrls) urls.add(normalizeLink(u));
    if (postElement) {
      const APPLY_HOST_OR_PATH_RE = /(lnkd\.in|jobs\/view|careers|jobs|apply|hiring|opening|recruit|greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|wellfound\.com|smartrecruiters\.com|bamboohr\.com|myworkdayjobs\.com|workday\.com|icims\.com|jobvite\.com|breezy\.hr|recruitee\.com|rippling\.com|keka\.com|darwinbox|zohorecruit|forms\.gle|docs\.google\.com\/forms|forms\.office\.com|typeform\.com|airtable\.com|notion\.site|tally\.so|bit\.ly|tinyurl\.com|unstop\.com|internshala\.com|cutshort\.io|instahyre\.com|naukri\.com)/i;
      for (const a of postElement.querySelectorAll('a[href^="http"]')) {
        if (a.closest(SEL.FOOTER) || a.closest(SEL.HEADER) || a.closest(SEL.ACTOR)) continue;
        const href = normalizeLink(a.href || '');
        if (!href) continue;
        if (/linkedin\.com/i.test(href) && !/linkedin\.com\/jobs\/view\//i.test(href)) continue;
        if (/licdn\.com/i.test(href)) continue;
        if (a.closest(SEL.BODY) || APPLY_HOST_OR_PATH_RE.test(href)) {
          urls.add(/linkedin\.com\/redir/i.test(a.href || '') ? href : stripQuery(href));
        }
      }
    }
    return Array.from(urls).filter(u => u && (!/linkedin\.com/i.test(u) || /linkedin\.com\/jobs\/view\//i.test(u)) && !/licdn\.com/i.test(u)).slice(0, 6);
  }

  function extractPostedAtFromPost(rawUrn, subDescription) {
    const m = String(rawUrn || '').match(/urn:li:(?:activity|share|ugcPost):(\d+)/);
    if (m) {
      try {
        const ms = Number(BigInt(m[1]) >> 22n);
        if (Number.isFinite(ms) && ms >= 1420070400000 && ms <= 2051222400000) {
          return new Date(ms).toISOString();
        }
      } catch {}
    }
    const rawSub = String(subDescription || '').trim();
    if (/^\d{4}-\d{2}-\d{2}(?:T|\s|$)/.test(rawSub) && !Number.isNaN(Date.parse(rawSub))) {
      return new Date(rawSub).toISOString();
    }
    const normalized = normalizeRelativeAgeText(rawSub) || rawSub;
    const rel = normalized.match(/\b(\d+)\s*(mo|s|m|h|d|w|y)\b/i);
    if (rel) {
      const n = parseInt(rel[1], 10);
      const unitMs = { s: 1000, m: 60000, h: 3600000, d: 86400000, w: 604800000, mo: 2592000000, y: 31536000000 }[rel[2].toLowerCase()];
      if (n >= 0 && unitMs) return new Date(Date.now() - n * unitMs).toISOString();
    }
    return '';
  }

  // ── MAIN EXTRACTION ──────────────────────────────────────────────────────
  function extractLinkedInPostData(postElement) {
    if (!postElement) return null;

    const classification = classifyFeedCard(postElement);
    if (classification.isAd || classification.isNoise) {
      const adUrn = postElement.getAttribute('data-urn') || postElement.getAttribute('data-id') || postElement.dataset?.id || postElement.getAttribute('componentkey') || '';
      const adText = extractFormattedText(postElement) || getElText(postElement).trim();
      return {
        id: `ad_${hashString(adUrn || adText.slice(0, 300))}`, extractedAt: new Date().toISOString(),
        isPromotedAd: true, noiseReason: classification.reason, postText: adText.slice(0, 200),
        author: { name: classification.isAd ? 'Promoted Ad' : 'Feed Block', headline: '', profileUrl: '', avatarUrl: '', parsedCompany: '', isCompanyPage: false },
        repostInfo: { isRepost: false }, engagementInfo: null, jobCard: null, media: { hasImage: false },
        emails: { foundInPost: [], verified: [], status: 'none', permutations: [] }, links: {}
      };
    }

    const { headerEl, engagementInfo } = parseEngagementHeader(postElement);
    const outerActorEl = findPostActorElement(postElement, headerEl);
    const innerQuoteContainer = findEmbeddedQuoteContainer(postElement, headerEl, outerActorEl, engagementInfo);
    const repostInfo = { isRepost: false, isQuoteRepost: false, isDirectRepost: false, reposterName: '', reposterTitle: '', reposterProfileUrl: '', reposterAvatarUrl: '', reposterComment: '' };
    let finalEngagement = engagementInfo;

    if (innerQuoteContainer) {
      repostInfo.isRepost = repostInfo.isQuoteRepost = true;
      const oa = extractActorFromContainer(outerActorEl || postElement);
      repostInfo.reposterName = oa?.name || ''; repostInfo.reposterTitle = oa?.headline || '';
      repostInfo.reposterProfileUrl = oa?.profileUrl || ''; repostInfo.reposterAvatarUrl = oa?.avatarUrl || '';
      try {
        const outerTextEl = postElement.querySelector(SEL.BODY);
        repostInfo.reposterComment = (outerTextEl && !innerQuoteContainer.contains(outerTextEl)
          ? extractFormattedText(outerTextEl)
          : stripSocialEngagementNoise(extractFormattedText(cloneAndClean(postElement, [headerEl, outerActorEl, innerQuoteContainer], `${SEL.FOOTER}, ${SEL.NOISE_BASE}`)))
        ).slice(0, 500);
      } catch {}
      finalEngagement = {
        type: 'quote_repost', actorName: repostInfo.reposterName, actorProfileUrl: repostInfo.reposterProfileUrl,
        actorTitle: repostInfo.reposterTitle, actorComment: repostInfo.reposterComment,
        rawLabel: `${repostInfo.reposterName || 'Someone'} reposted with thoughts`
      };
    } else if (engagementInfo?.type === 'direct_repost') {
      repostInfo.isRepost = repostInfo.isDirectRepost = true;
      repostInfo.reposterName = engagementInfo.actorName; repostInfo.reposterProfileUrl = engagementInfo.actorProfileUrl;
    }

    let authorName = '', profileUrl = '', avatarUrl = '', headline = '', connectionDegree = '', isCompanyPage = false, collaborators = [];
    const applyActor = a => {
      if (!a) return;
      authorName = a.name || ''; profileUrl = a.profileUrl || ''; avatarUrl = a.avatarUrl || '';
      headline = a.headline || ''; connectionDegree = a.connectionDegree || '';
      isCompanyPage = !!a.isCompanyPage; collaborators = a.collaborators || [];
    };

    if (repostInfo.isQuoteRepost && innerQuoteContainer) {
      const innerActorEl = innerQuoteContainer.querySelector(SEL.ACTOR) || findPostActorElement(innerQuoteContainer, null);
      applyActor(extractActorFromContainer(innerActorEl || innerQuoteContainer));
      if (!authorName) {
        for (const a of innerQuoteContainer.querySelectorAll('a[href*="/in/"]')) {
          const img = a.querySelector('img'), cleaned = cleanAuthorNameString(img?.getAttribute('alt') || a.getAttribute('aria-label') || '');
          if (isValidPersonName(cleaned)) { authorName = cleaned; profileUrl = stripQuery(a.href); avatarUrl = img?.src || ''; isCompanyPage = false; break; }
        }
      }
    }
    if (!authorName && outerActorEl) applyActor(extractActorFromContainer(outerActorEl));

    let companySlug = '';
    const actorArea = repostInfo.isQuoteRepost && innerQuoteContainer
      ? (innerQuoteContainer.querySelector(SEL.ACTOR) || findPostActorElement(innerQuoteContainer, null) || innerQuoteContainer)
      : (outerActorEl || postElement.querySelector(SEL.ACTOR));
    const compLink = actorArea?.querySelector(SEL.COMP_LINK);
    if (compLink) {
      const m = compLink.href.match(/\/(?:company|showcase)\/([^\/\?]+)/);
      if (m) companySlug = m[1];
      if (!authorName) {
        const ct = cleanCompanyLabel(compLink.getAttribute('aria-label') || compLink.querySelector('img')?.getAttribute('alt') || extractLinkDisplayText(compLink));
        if (isValidCompanyLabel(ct)) {
          authorName = ct; isCompanyPage = true;
          if (!profileUrl) profileUrl = stripQuery(compLink.href);
          if (!avatarUrl) avatarUrl = compLink.querySelector('img')?.src || '';
        }
      }
    }
    if (profileUrl && /\/(?:company|showcase)\//i.test(profileUrl) && !/\/in\//i.test(profileUrl)) isCompanyPage = true;

    if (!headline && !isCompanyPage && authorName && authorName !== 'LinkedIn Member') {
      const lines = splitLines(getStructuredText(postElement)), aIdx = lines.findIndex(l => l === authorName || l.startsWith(authorName));
      if (aIdx !== -1) {
        for (let i = aIdx + 1; i < Math.min(aIdx + 5, lines.length); i++) {
          const l = lines[i];
          if (/^(?:Follow|Connect|\+\s*Follow|1st|2nd|3rd\+?|Following|\d+[smhdw]|Edited|Promoted|Sponsored|[\d,]+\s+followers.*)$/i.test(l)) continue;
          if (/(?:\||at |@|Lead|Manager|Engineer|Specialist|Director|Officer|Consultant|Head|Founder|CEO|HR|Talent|Recruiter|VP|Associate|Analyst|Product|Growth|Marketing|Brand)/i.test(l)) { headline = l; break; }
        }
      }
    }
    if (!authorName) authorName = 'LinkedIn Member';

    const textEl = repostInfo.isQuoteRepost ? null : findPostBodyElement(postElement, headerEl);
    const subEl = (outerActorEl || postElement.querySelector('.update-components-actor, .feed-shared-actor'))?.querySelector(SEL.SUB_DESC);
    const subDescription = subEl ? extractFormattedText(subEl) : '';
    const subAge = normalizeRelativeAgeText(subDescription);
    const ageCandidate = subAge || extractPostAgeFallback(postElement, outerActorEl, headerEl, textEl, innerQuoteContainer);

    let postText = '';
    if (repostInfo.isQuoteRepost && innerQuoteContainer) {
      const innerTextEl = innerQuoteContainer.querySelector(`${SEL.BODY}, span.break-words`);
      if (innerTextEl) postText = stripSocialEngagementNoise(extractFormattedText(innerTextEl));
      else {
        const innerActorEl = innerQuoteContainer.querySelector(SEL.ACTOR) || findPostActorElement(innerQuoteContainer, null);
        const skip = (innerActorEl && getElText(innerActorEl).length <= 280) ? [innerActorEl] : [];
        postText = stripSocialEngagementNoise(extractFormattedText(cloneAndClean(innerQuoteContainer, skip, `${SEL.ACTOR}, ${SEL.NOISE_BASE}`)));
      }
    } else {
      if (textEl) postText = stripSocialEngagementNoise(extractFormattedText(textEl));
      else {
        const skip = [headerEl];
        if (outerActorEl && !outerActorEl.querySelector(`${SEL.BODY}, span.break-words`) &&
            extractEmailsFromText(getElText(outerActorEl)).length === 0 && getElText(outerActorEl).length <= 220) skip.push(outerActorEl);
        postText = stripSocialEngagementNoise(extractFormattedText(cloneAndClean(postElement, skip, `${SEL.ACTOR}, ${SEL.HEADER}, ${SEL.FOOTER}, ${SEL.NOISE_BASE}`)));
      }
    }

    const jobCard = extractJobCard(repostInfo.isQuoteRepost && innerQuoteContainer ? innerQuoteContainer : postElement);
    const media = extractPostMediaAndDocs(postElement);
    const emailsInPost = extractEmailsFromText(postText);

    const headlineParsed = parseHeadline(headline);
    let resolvedCompany = headlineParsed.company, explicitDomain = '';
    if (emailsInPost.length) { const c = emailsInPost[0].split('@')[1]; if (inferCompanyFromDomain(c)) explicitDomain = c; }
    if (isCompanyPage && authorName && authorName !== 'LinkedIn Member') resolvedCompany = authorName;
    if (!resolvedCompany && jobCard?.company) resolvedCompany = jobCard.company;
    if (!resolvedCompany && explicitDomain) resolvedCompany = inferCompanyFromDomain(explicitDomain);
    if (!resolvedCompany && companySlug) resolvedCompany = companySlug.replace(/-/g, ' ').replace(/\b\w/g, l => l.toUpperCase());

    const rawUrn = extractPostUrn(postElement, innerQuoteContainer);
    const postId = rawUrn || `post_${hashString(`${authorName}|${profileUrl}|${postText.slice(0, 200)}`)}`;
    let postUrl = /^urn:li:(?:activity|share|ugcPost):/.test(rawUrn) ? `https://www.linkedin.com/feed/update/${rawUrn}/` : '';
    if (!postUrl) {
      const linkEl = Array.from(postElement.querySelectorAll('a[href*="/feed/update/"], a[href*="/posts/"]')).find(a =>
        !(headerEl && headerEl.contains(a)) && !(innerQuoteContainer && innerQuoteContainer.contains(a)) && !a.closest(SEL.FOOTER)
      );
      if (linkEl?.href) postUrl = stripQuery(linkEl.href);
    }
    const postAgeText = normalizeRelativeAgeText(ageCandidate || subDescription) || '';
    const postedAt = extractPostedAtFromPost(rawUrn, ageCandidate || subDescription);
    const applyLinks = extractApplyLinks(postElement, postText, jobCard);

    return {
      id: postId, postUrl, postedAt, postAgeText, extractedAt: new Date().toISOString(), isPromotedAd: false, postText,
      applyLinks,
      author: {
        name: authorName, headline, profileUrl, avatarUrl, subDescription, companySlug, isCompanyPage,
        parsedTitle: headlineParsed.title || headline, parsedCompany: resolvedCompany,
        resolvedDomain: explicitDomain || inferCompanyDomain(resolvedCompany),
        connectionDegree, collaborators, tenureCue: headlineParsed.tenureCue || subDescription
      },
      jobCard, repostInfo, engagementInfo: finalEngagement,
      media,
      emails: { foundInPost: emailsInPost, verified: emailsInPost, status: emailsInPost.length ? 'found' : 'searching', permutations: [] },
      links: buildIntelligenceLinks(authorName, resolvedCompany, companySlug, explicitDomain)
    };
  }

  function extractPostMediaAndDocs(postElement) {
    if (!postElement || !postElement.querySelectorAll) {
      return { hasImage: false, imageUrl: null, imageUrls: [], imageAltText: '', imageBase64: null, imageMimeType: 'image/jpeg', hasDocument: false, documentTitle: '', documentUrl: '', documentText: '' };
    }
    const imgs = [...postElement.querySelectorAll('.feed-shared-image img, .update-components-image img, img.ivm-view-attr__img--centered, .ssplayer-carousel img, .document-s-container img')]
      .filter(img => img?.src && !img.src.startsWith('data:image/svg') && !/profile-displayphoto|company-logo|shrink_100_100/i.test(img.src));
    const imageUrls = Array.from(new Set(imgs.map(i => i.src))).slice(0, 4);
    const altTexts = imgs.map(i => (i.getAttribute?.('alt') || i.alt || '').trim())
      .filter(a => a && a.length > 8 && !/^(?:no alternative text|image|photo|post image|slide \d+)/i.test(a));

    const docRoot = postElement.querySelector('.feed-shared-document, .document-s-container, .ssplayer-carousel, [data-test-id*="document"]');
    const docIframe = postElement.querySelector('iframe[src*="document"], iframe[src*="pdf"], iframe[title*="document" i]');
    const pdfLink = postElement.querySelector('a[href*=".pdf" i]');
    const documentTitle = (docRoot?.querySelector('.feed-shared-document__title, .document-s-container__title, h2, h3, figcaption')?.textContent || docIframe?.getAttribute?.('title') || '').replace(/\s+/g, ' ').trim();
    const documentUrl = pdfLink?.href || docIframe?.src || '';
    const slideTexts = docRoot
      ? [...docRoot.querySelectorAll('p, li, span[aria-hidden="false"], .ssplayer-slide-text, [class*="transcript"], [class*="ocr"]')]
        .map(el => (el.textContent || '').replace(/\s+/g, ' ').trim())
        .filter(t => t && t.length > 3)
      : [];
    const documentText = Array.from(new Set([...slideTexts, ...altTexts])).join('\n').slice(0, 4000);

    return {
      hasImage: imageUrls.length > 0,
      imageUrl: imageUrls[0] || null,
      imageUrls,
      imageAltText: Array.from(new Set(altTexts)).join(' | ').slice(0, 1200),
      imageBase64: null,
      imageMimeType: 'image/jpeg',
      hasDocument: Boolean(docRoot || docIframe || pdfLink),
      documentTitle,
      documentUrl,
      documentText
    };
  }

  function extractLinkedInProfileData(doc) {
    if (!doc || !doc.querySelector) return null;
    const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
    const name = clean(doc.querySelector('h1')?.textContent);
    const headline = clean(doc.querySelector('.text-body-medium.break-words, [data-generated-suggestion-target]')?.textContent);
    const location = clean(doc.querySelector('.text-body-small.inline.t-black--light.break-words')?.textContent);
    const sectionText = (id) => {
      const anchor = doc.querySelector(`#${id}, section[id="${id}"]`);
      const sec = anchor?.closest('section') || anchor;
      if (!sec) return '';
      return clean(extractFormattedText(sec)).replace(new RegExp(`^${id}\\s*`, 'i'), '').slice(0, 2200);
    };
    const bio = sectionText('about');
    const experience = sectionText('experience');
    const education = sectionText('education');
    const skills = sectionText('skills');
    const projects = sectionText('projects');
    const fullProfileText = [
      name && `Name: ${name}`,
      headline && `Headline: ${headline}`,
      location && `Location: ${location}`,
      bio && `About: ${bio}`,
      experience && `Experience: ${experience}`,
      education && `Education: ${education}`,
      projects && `Projects: ${projects}`,
      skills && `Skills: ${skills}`
    ].filter(Boolean).join('\n\n').slice(0, 7000);
    return { name, headline, location, bio, experience, education, skills, projects, fullProfileText };
  }

  async function extractTextFromPdfBytes(bytes) {
    if (!bytes || !bytes.length) return '';
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const latin1 = Array.from(u8, b => String.fromCharCode(b)).join('');
    const chunks = [latin1];

    if (typeof DecompressionStream === 'function') {
      const streamRe = /stream[ \t]*\r?\n([\s\S]*?)\r?\n?endstream/g;
      let m;
      while ((m = streamRe.exec(latin1)) !== null && chunks.length < 250) {
        const raw = m[1];
        if (!raw || raw.length < 8) continue;
        const rawBytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) rawBytes[i] = raw.charCodeAt(i) & 0xff;
        if (rawBytes[0] === 0x78) {
          try {
            const ds = new DecompressionStream('deflate');
            const writer = ds.writable.getWriter();
            writer.write(rawBytes);
            writer.close();
            const outBuf = await new Response(ds.readable).arrayBuffer();
            const outU8 = new Uint8Array(outBuf);
            chunks.push(Array.from(outU8, b => String.fromCharCode(b)).join(''));
          } catch (e) {}
        }
      }
    }

    const decodePdfString = (s) => s
      .replace(/\\n/g, '\n').replace(/\\r/g, ' ').replace(/\\t/g, ' ')
      .replace(/\\\(/g, '(').replace(/\\\)/g, ')').replace(/\\\\/g, '\\')
      .replace(/[^\x20-\x7E\n]/g, ' ');

    const decodePdfHex = (hex) => {
      const clean = hex.replace(/\s+/g, '');
      if (clean.length < 2) return '';
      if (/^feff/i.test(clean) && clean.length >= 4) {
        let out = '';
        for (let i = 4; i + 3 < clean.length; i += 4) {
          const code = parseInt(clean.slice(i, i + 4), 16);
          if (code >= 0x20 && code !== 0x7f) out += String.fromCharCode(code);
          else if (code === 0x0a || code === 0x0d || code === 0x09) out += ' ';
        }
        return out;
      }
      let out = '';
      for (let i = 0; i + 1 < clean.length; i += 2) {
        const code = parseInt(clean.slice(i, i + 2), 16);
        if (code >= 0x20 && code <= 0x7e) out += String.fromCharCode(code);
        else if (code === 0x0a || code === 0x0d || code === 0x09) out += ' ';
      }
      return out;
    };

    const extracted = [];
    for (const chunk of chunks) {
      const tjRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj/g;
      let m;
      while ((m = tjRe.exec(chunk)) !== null) {
        const t = decodePdfString(m[1]).trim();
        if (t) extracted.push(t);
      }
      const hexTjRe = /<([0-9A-Fa-f\s]+)>\s*Tj/g;
      while ((m = hexTjRe.exec(chunk)) !== null) {
        const t = decodePdfHex(m[1]).trim();
        if (t) extracted.push(t);
      }
      const tjArrRe = /\[([\s\S]*?)\]\s*TJ/g;
      while ((m = tjArrRe.exec(chunk)) !== null) {
        const inner = m[1];
        const parts = [];
        const tokenRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)|<([0-9A-Fa-f\s]+)>/g;
        let sm;
        while ((sm = tokenRe.exec(inner)) !== null) {
          if (sm[1] !== undefined) parts.push(decodePdfString(sm[1]));
          else if (sm[2] !== undefined) parts.push(decodePdfHex(sm[2]));
        }
        const joined = parts.join('').trim();
        if (joined) extracted.push(joined);
      }
    }
    return extracted.join(' ').replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 20000);
  }

  function decodeXmlEntities(str) {
    return String(str || '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
      .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  }

  async function inflateRawBytes(rawBytes) {
    if (typeof DecompressionStream === 'function') {
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      writer.write(rawBytes);
      writer.close();
      const outBuf = await new Response(ds.readable).arrayBuffer();
      return new Uint8Array(outBuf);
    }
    return null;
  }

  async function extractTextFromDocxBytes(bytes) {
    if (!bytes || bytes.length < 22) return '';
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);

    // Locate End of Central Directory (0x06054b50)
    let eocdOffset = -1;
    const minOff = Math.max(0, u8.length - 65557);
    for (let i = u8.length - 22; i >= minOff; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset === -1) return '';

    const cdSize = dv.getUint32(eocdOffset + 12, true);
    const cdOffset = dv.getUint32(eocdOffset + 16, true);
    if (cdOffset + cdSize > u8.length) return '';

    const entries = [];
    let pos = cdOffset;
    const decoder = new TextDecoder('utf-8', { fatal: false });

    while (pos + 46 <= cdOffset + cdSize) {
      if (dv.getUint32(pos, true) !== 0x02014b50) break;
      const compressionMethod = dv.getUint16(pos + 10, true);
      const compressedSize = dv.getUint32(pos + 20, true);
      const nameLen = dv.getUint16(pos + 28, true);
      const extraLen = dv.getUint16(pos + 30, true);
      const commentLen = dv.getUint16(pos + 32, true);
      const localHeaderOffset = dv.getUint32(pos + 42, true);
      const name = decoder.decode(u8.subarray(pos + 46, pos + 46 + nameLen));
      entries.push({ name, compressionMethod, compressedSize, localHeaderOffset });
      pos += 46 + nameLen + extraLen + commentLen;
    }

    const targetEntries = entries
      .filter(e => /^word\/(document|header\d*|footer\d*)\.xml$/i.test(e.name))
      .sort((a, b) => (a.name.toLowerCase() === 'word/document.xml' ? -1 : b.name.toLowerCase() === 'word/document.xml' ? 1 : a.name.localeCompare(b.name)));

    const xmlTexts = [];
    for (const entry of targetEntries) {
      const lh = entry.localHeaderOffset;
      if (lh + 30 > u8.length || dv.getUint32(lh, true) !== 0x04034b50) continue;
      const lhNameLen = dv.getUint16(lh + 26, true);
      const lhExtraLen = dv.getUint16(lh + 28, true);
      const dataStart = lh + 30 + lhNameLen + lhExtraLen;
      const dataEnd = dataStart + entry.compressedSize;
      if (dataEnd > u8.length) continue;

      const slice = u8.subarray(dataStart, dataEnd);
      let rawXmlBytes = null;
      if (entry.compressionMethod === 0) {
        rawXmlBytes = slice;
      } else if (entry.compressionMethod === 8) {
        try { rawXmlBytes = await inflateRawBytes(slice); } catch (e) { rawXmlBytes = null; }
      }
      if (!rawXmlBytes) continue;

      const xml = decoder.decode(rawXmlBytes);
      const plain = decodeXmlEntities(
        xml
          .replace(/<w:tab[^>]*\/?>/gi, ' ')
          .replace(/<w:br[^>]*\/?>/gi, '\n')
          .replace(/<\/w:tc>/gi, ' | ')
          .replace(/<\/w:p>/gi, '\n')
          .replace(/<\/w:tr>/gi, '\n')
          .replace(/<[^>]+>/g, '')
      )
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      if (plain) xmlTexts.push(plain);
    }

    return xmlTexts.join('\n\n').trim().slice(0, 20000);
  }

  function extractTextFromDocBytes(bytes) {
    if (!bytes || !bytes.length) return '';
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);

    // Extract UTF-16LE runs (common in Word 97-2003 .doc)
    const utf16Runs = [];
    let cur = '';
    for (let i = 0; i + 1 < u8.length; i += 2) {
      const lo = u8[i], hi = u8[i + 1];
      if (hi === 0 && ((lo >= 0x20 && lo <= 0x7e) || lo === 0x0a || lo === 0x0d || lo === 0x09)) {
        cur += lo === 0x0d ? '\n' : String.fromCharCode(lo);
      } else {
        if (cur.trim().length >= 8) utf16Runs.push(cur.trim());
        cur = '';
      }
    }
    if (cur.trim().length >= 8) utf16Runs.push(cur.trim());

    // Extract ASCII runs as fallback
    const asciiRuns = [];
    let acur = '';
    for (let i = 0; i < u8.length; i++) {
      const b = u8[i];
      if ((b >= 0x20 && b <= 0x7e) || b === 0x0a || b === 0x0d || b === 0x09) {
        acur += b === 0x0d ? '\n' : String.fromCharCode(b);
      } else {
        if (acur.trim().length >= 8) asciiRuns.push(acur.trim());
        acur = '';
      }
    }
    if (acur.trim().length >= 8) asciiRuns.push(acur.trim());

    const oleNoiseRe = /^(?:Root Entry|WordDocument|1Table|0Table|SummaryInformation|DocumentSummaryInformation|CompObj|Microsoft Word|Normal\.dotm?)$/i;
    const chosen = (utf16Runs.join(' ').length >= asciiRuns.join(' ').length ? utf16Runs : asciiRuns)
      .filter(s => !oleNoiseRe.test(s) && /[a-zA-Z]{2,}/.test(s));

    return chosen.join('\n').replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 20000);
  }

  async function extractResumeTextFromFileBytes(fileName, bytes) {
    if (!bytes || !bytes.length) return '';
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const name = String(fileName || '').toLowerCase();
    if (name.endsWith('.pdf')) return await extractTextFromPdfBytes(u8);
    if (name.endsWith('.docx')) return await extractTextFromDocxBytes(u8);
    if (name.endsWith('.doc')) return extractTextFromDocBytes(u8);
    return new TextDecoder('utf-8', { fatal: false }).decode(u8).trim().slice(0, 20000);
  }

  function extractLinkedInJobPageData(doc, pageUrl = '') {
    if (!doc) return null;
    const urlStr = String(pageUrl || doc.location?.href || '');
    if (!/linkedin\.com\/jobs\//i.test(urlStr)) return null;

    const idMatch = urlStr.match(/\/jobs\/view\/(\d+)/i) || urlStr.match(/[?&]currentJobId=(\d+)/i);
    const jobId = idMatch ? idMatch[1] : String(hashString(urlStr));
    const cleanJobUrl = idMatch ? `https://www.linkedin.com/jobs/view/${jobId}/` : stripQuery(urlStr);

    const titleEl = doc.querySelector('.job-details-jobs-unified-top-card__job-title h1, .job-details-jobs-unified-top-card__job-title, .jobs-unified-top-card__job-title h1, .jobs-unified-top-card__job-title, main h1');
    let jobTitle = (titleEl?.textContent || '').replace(/\s+/g, ' ').trim();
    const docTitleParts = String(doc.title || '').replace(/^\(\d+\)\s*/, '').split('|').map(s => s.trim()).filter(Boolean);
    if (!jobTitle && docTitleParts.length >= 2 && !/^linkedin$/i.test(docTitleParts[0])) {
      jobTitle = docTitleParts[0];
    }
    if (!jobTitle) return null;

    const compLink = Array.from(doc.querySelectorAll('.job-details-jobs-unified-top-card__company-name a[href*="/company/"], .jobs-unified-top-card__company-name a[href*="/company/"], main a[href*="/company/"]'))
      .find(a => (a.textContent || '').replace(/\s+/g, ' ').trim().length > 0);
    const compNameEl = compLink || doc.querySelector('.job-details-jobs-unified-top-card__company-name, .jobs-unified-top-card__company-name');
    let companyName = (compNameEl?.textContent || '').replace(/\s+/g, ' ').trim();
    if (!companyName && docTitleParts.length >= 3) {
      companyName = docTitleParts[1];
    }
    const companyUrl = compLink ? stripQuery(compLink.href) : '';
    const companySlug = companyUrl ? parseLinkedInUrl(companyUrl).companySlug : '';

    const metaEl = doc.querySelector('.job-details-jobs-unified-top-card__primary-description-container, .jobs-unified-top-card__primary-description, .job-details-jobs-unified-top-card__tertiary-description-container');
    const mainHeadText = (doc.querySelector('main')?.textContent || doc.body?.textContent || '').replace(/\s+/g, ' ').slice(0, 1500);
    const metaText = ((metaEl?.textContent || '').replace(/\s+/g, ' ').trim()) || mainHeadText;
    const agoSnippet = metaText.match(/\b(\d+\s*(?:minutes?|mins?|hours?|hrs?|days?|weeks?|wks?|months?|mos?|years?|yrs?)\s+ago)\b/i)?.[1] || metaText;
    const ageNorm = normalizeRelativeAgeText(agoSnippet);
    const postedAt = extractPostedAtFromPost('', ageNorm);
    const location = (metaEl ? metaText : '').split(/[·•|]/).map(s => s.trim()).find(s => s && !/\b(?:ago|applicant|reposted|promoted)\b/i.test(s)) || '';

    const hirerLink = doc.querySelector('.hirer-card__hirer-information a[href*="/in/"], [class*="hirer-card"] a[href*="/in/"]');
    const hirerName = hirerLink ? cleanAuthorNameString(hirerLink.textContent || '') : '';
    const hirerUrl = hirerLink ? stripQuery(hirerLink.href) : '';

    let descEl = doc.querySelector('#job-details, .jobs-description__content, .jobs-box__html-content, .jobs-description-content__text');
    if (!descEl) {
      const aboutHeading = Array.from(doc.querySelectorAll('main h2, main h3, main p, main span'))
        .find(el => /^\s*About the job\s*$/i.test(el.textContent || ''));
      if (aboutHeading) descEl = aboutHeading.closest('section, div[class], div') || aboutHeading.parentElement;
    }
    const rawDesc = descEl ? extractFormattedText(descEl).replace(/^About the job\s*/i, '') : '';
    const postText = rawDesc ? `${jobTitle}${companyName ? ` at ${companyName}` : ''}\n\n${rawDesc}`.slice(0, 5000) : jobTitle;

    const emailsInPost = extractEmailsFromText(postText);
    let explicitDomain = '';
    if (emailsInPost.length) {
      const c = emailsInPost[0].split('@')[1];
      if (inferCompanyFromDomain(c)) explicitDomain = c;
    }
    const resolvedDomain = explicitDomain || inferCompanyDomain(companyName);
    const isCompanyPage = !hirerName;
    const authorName = hirerName || companyName || 'Hiring Team';

    return {
      id: `job_${jobId}`,
      postUrl: cleanJobUrl,
      postedAt,
      extractedAt: new Date().toISOString(),
      isPromotedAd: false,
      isJobPage: true,
      postText,
      applyLinks: [cleanJobUrl],
      author: {
        name: authorName,
        headline: isCompanyPage ? `${companyName} · Job Posting` : `Hiring Team at ${companyName || 'Company'}`,
        profileUrl: hirerUrl || companyUrl,
        avatarUrl: '',
        subDescription: ageNorm || metaText.slice(0, 60),
        companySlug,
        isCompanyPage,
        parsedTitle: isCompanyPage ? jobTitle : 'Hiring Team',
        parsedCompany: companyName,
        resolvedDomain,
        connectionDegree: '',
        collaborators: [],
        tenureCue: location
      },
      jobCard: { title: jobTitle, company: companyName, location, url: cleanJobUrl },
      repostInfo: { isRepost: false, isQuoteRepost: false },
      engagementInfo: { hasEngagement: false },
      media: { hasImage: false, hasVideo: false, hasDocument: false },
      emails: { foundInPost: emailsInPost, verified: emailsInPost, status: emailsInPost.length ? 'found' : 'searching', permutations: [] },
      links: buildIntelligenceLinks(authorName, companyName, companySlug, explicitDomain)
    };
  }

  const utilsExport = {
    KNOWN_COMPANY_DOMAINS, parseLinkedInUrl, parseHeadline, inferCompanyDomain, inferCompanyFromDomain,
    isLikelyCompany, classifyFeedCard, isPromotedAdPost, stripSocialEngagementNoise, extractEmailsFromText,
    generateEmailPermutations, buildIntelligenceLinks, cleanAuthorNameString, isValidPersonName, cleanRoleName,
    isValidRoleName, extractActorFromContainer, parseEngagementHeader, findPostActorElement,
    findActiveLinkedInPost, extractLinkedInPostData, extractLinkedInJobPageData, extractPostedAtFromPost, extractPostAgeFallback, extractPostUrn, normalizeRelativeAgeText, extractPostMediaAndDocs, extractLinkedInProfileData,
    extractTextFromPdfBytes, extractTextFromDocxBytes, extractTextFromDocBytes, extractResumeTextFromFileBytes
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = utilsExport;
  if (typeof globalThis !== 'undefined') globalThis.ColdMailUtils = utilsExport;
  if (typeof window !== 'undefined') window.ColdMailUtils = utilsExport;
  if (typeof self !== 'undefined') self.ColdMailUtils = utilsExport;

})(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : this);
