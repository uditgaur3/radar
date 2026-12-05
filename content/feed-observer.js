/**
 * LinkedIn Feed Observer Content Script
 * Seamless real-time feed tracking and post extraction powered by ColdMailUtils
 */

(function () {
  'use strict';

  // Prevent duplicate listener registration on multiple script injections (allow re-init if previous was terminated on extension reload)
  if (window.__coldmailObserverInjected && !window.__coldmailObserverTerminated) {
    return;
  }
  window.__coldmailObserverInjected = true;
  window.__coldmailObserverTerminated = false;

  const POST_CARD_SELECTOR =
    'div[componentkey*="update-card-focus"], ' +
    'div[componentkey*="update-card"], ' +
    'div[data-view-name="feed-full-update"], ' +
    'div.feed-shared-update-v2, ' +
    'div[data-urn*="urn:li:activity"], ' +
    'div[data-id*="urn:li:activity"], ' +
    'div.occludable-update';

  let currentActiveElement = null;
  let currentActivePostId = null;
  let lastObservedUrl = typeof location !== 'undefined' ? location.href : '';
  let scrollDebounceTimeout = null;
  let pollInterval = null;
  let mutationObserver = null;
  let initialTimers = [];
  let isTerminated = false;

  init();

  function isRuntimeAlive() {
    try {
      return !!(typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id);
    } catch (e) {
      return false;
    }
  }

  function terminateObserver() {
    if (isTerminated) return;
    isTerminated = true;
    window.__coldmailObserverTerminated = true;
    if (pollInterval) {
      clearInterval(pollInterval);
      pollInterval = null;
    }
    if (scrollDebounceTimeout) {
      clearTimeout(scrollDebounceTimeout);
      scrollDebounceTimeout = null;
    }
    initialTimers.forEach(t => clearTimeout(t));
    initialTimers = [];
    if (mutationObserver) {
      mutationObserver.disconnect();
      mutationObserver = null;
    }
    document.removeEventListener('scroll', handleScroll, true);
    window.removeEventListener('scroll', handleScroll, true);
    window.removeEventListener('resize', handleScroll);
    document.removeEventListener('click', handlePageClick, true);
  }

  function init() {
    if (!isRuntimeAlive()) return;
    console.log('[ColdMail Radar] Content script initialized on LinkedIn feed.');

    // Scroll & Resize listeners with capture phase to detect feed movements instantly
    document.addEventListener('scroll', handleScroll, { capture: true, passive: true });
    window.addEventListener('scroll', handleScroll, { capture: true, passive: true });
    window.addEventListener('resize', handleScroll, { passive: true });

    // Click-to-focus: clicking directly on any valid post on the LinkedIn feed immediately focuses and inspects it
    document.addEventListener('click', handlePageClick, true);

    // Initial detection passes
    initialTimers.push(setTimeout(() => detectActivePost(true), 400));
    initialTimers.push(setTimeout(() => detectActivePost(false), 1200));

    // Dynamic feed mutation observer for infinite scroll
    mutationObserver = new MutationObserver(() => {
      if (!isRuntimeAlive()) {
        terminateObserver();
        return;
      }
      if (!currentActiveElement || !document.contains(currentActiveElement)) {
        detectActivePost(false);
      }
    });

    if (document.body) {
      mutationObserver.observe(document.body, { childList: true, subtree: true });
    }

    // Continuous polling check (every 600ms) to ensure sync while browsing
    pollInterval = setInterval(() => {
      if (!isRuntimeAlive()) {
        terminateObserver();
        return;
      }
      if (document.visibilityState === 'visible') {
        detectActivePost(false);
      }
    }, 600);

    // Message listener for Side Panel and Service Worker
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (!isRuntimeAlive()) {
        terminateObserver();
        return false;
      }
      if (message.type === 'FORCE_ANALYZE_CURRENT' || message.type === 'GET_ACTIVE_POST') {
        try {
          detectActivePost(true);
          const utils = window.ColdMailUtils;
          let post = null;
          if (utils && typeof location !== 'undefined' && /\/jobs\//i.test(location.pathname) && utils.extractLinkedInJobPageData) {
            post = utils.extractLinkedInJobPageData(document, location.href);
          } else if (utils && currentActiveElement) {
            post = utils.extractLinkedInPostData(currentActiveElement);
          }
          sendResponse({ success: true, post });
        } catch (err) {
          sendResponse({ success: false, error: err.message });
        }
        return true;
      }
    });
  }

  function handleScroll() {
    if (!isRuntimeAlive()) {
      terminateObserver();
      return;
    }
    if (scrollDebounceTimeout) clearTimeout(scrollDebounceTimeout);
    scrollDebounceTimeout = setTimeout(() => {
      detectActivePost(false);
    }, 120);
  }

  function resolveOutermostPostContainer(el) {
    let current = el;
    while (current && current.parentElement) {
      const outer = current.parentElement.closest(
        'div[componentkey*="update-card-focus"], div[data-view-name="feed-full-update"], div.feed-shared-update-v2, div.occludable-update'
      );
      if (!outer || outer === current || outer.matches('main, body, html')) break;
      if (outer.querySelectorAll('div[data-view-name="feed-full-update"], div.occludable-update').length > 1) break;
      if (current.getAttribute('componentkey')?.includes('update-card-focus') &&
          !outer.getAttribute('componentkey')?.includes('update-card-focus')) {
        break;
      }
      current = outer;
    }
    return current;
  }

  function handlePageClick(e) {
    if (!isRuntimeAlive()) {
      terminateObserver();
      return;
    }
    if (!e.target || typeof e.target.closest !== 'function') return;
    if (e.target.closest('.coldmail-post-badge')) return;

    let postEl = e.target.closest(POST_CARD_SELECTOR);
    if (!postEl || !document.contains(postEl)) return;

    postEl = resolveOutermostPostContainer(postEl);
    if (postEl.querySelector('button[aria-label*="Start a post"], .share-box-feed-entry__wrapper')) return;

    const utils = window.ColdMailUtils;
    if (utils?.classifyFeedCard) {
      const cls = utils.classifyFeedCard(postEl);
      if (cls.isAd || cls.isNoise) return;
    }

    setActivePost(postEl, true);
  }

  function clearAllHighlights(exceptElement = null) {
    document.querySelectorAll('.coldmail-active-focus, .coldmail-post-focused').forEach(el => {
      if (exceptElement && el === exceptElement) return;
      el.classList.remove('coldmail-active-focus', 'coldmail-post-focused');
      el.style.outline = '';
      el.style.outlineOffset = '';
      el.style.borderRadius = '';
      el.style.position = '';
    });
    document.querySelectorAll('.coldmail-post-badge').forEach(badge => {
      if (exceptElement && badge.parentElement === exceptElement) return;
      badge.remove();
    });
  }

  function detectActivePost(force = false) {
    if (!isRuntimeAlive()) {
      terminateObserver();
      return;
    }
    const utils = window.ColdMailUtils;
    if (!utils || !utils.findActiveLinkedInPost) return;

    const currentHref = typeof location !== 'undefined' ? location.href : '';
    if (currentHref && currentHref !== lastObservedUrl) {
      lastObservedUrl = currentHref;
      currentActiveElement = null;
      currentActivePostId = null;
      force = true;
    }

    if (typeof location !== 'undefined' && /\/jobs\//i.test(location.pathname) && utils.extractLinkedInJobPageData) {
      clearAllHighlights();
      const jobPost = utils.extractLinkedInJobPageData(document, location.href);
      if (!jobPost) {
        // Job DOM may still be hydrating after SPA navigation; retry on next poll
        lastObservedUrl = '';
        return;
      }
      if (jobPost.id !== currentActivePostId || force) {
        currentActiveElement = null;
        currentActivePostId = jobPost.id;
        chrome.runtime.sendMessage({ type: 'POST_FOCUSED', post: jobPost }).catch(() => {});
      }
      return;
    }

    const bestPost = utils.findActiveLinkedInPost(document);
    if (!bestPost) {
      clearAllHighlights();
      currentActiveElement = null;
      currentActivePostId = null;
      return;
    }
    if (bestPost !== currentActiveElement || force) {
      setActivePost(bestPost, force);
    } else {
      clearAllHighlights(currentActiveElement);
    }
  }

  function setActivePost(postElement, force = false) {
    if (!postElement || !document.contains(postElement)) return;

    const utils = window.ColdMailUtils;
    if (utils?.classifyFeedCard) {
      const cls = utils.classifyFeedCard(postElement);
      if (cls.isAd || cls.isNoise) return;
    }

    clearAllHighlights(postElement);

    currentActiveElement = postElement;
    currentActiveElement.classList.add('coldmail-active-focus', 'coldmail-post-focused');
    currentActiveElement.style.position = 'relative';
    currentActiveElement.style.outline = '2px solid #0a66c2';
    currentActiveElement.style.outlineOffset = '2px';
    currentActiveElement.style.borderRadius = '8px';
    attachBadge(currentActiveElement);

    if (!utils || !utils.extractLinkedInPostData) return;

    const postData = utils.extractLinkedInPostData(currentActiveElement);
    if (!postData || postData.isPromotedAd) return;

    if (!force && currentActivePostId === postData.id) return;
    currentActivePostId = postData.id;

    try {
      const p = chrome.runtime.sendMessage({
        type: 'POST_FOCUSED',
        post: postData
      });
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (e) {
      // Context might cycle on extension reload
    }
  }

  function attachBadge(element) {
    const existing = Array.from(element.querySelectorAll('.coldmail-post-badge'));
    if (existing.length === 1 && existing[0].parentElement === element) {
      return;
    }
    existing.forEach(b => b.remove());

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'coldmail-post-badge';
    btn.title = 'ColdMail Active — Open Side Panel';
    btn.setAttribute('aria-label', 'ColdMail Active — Open Side Panel');
    btn.innerHTML = `
      <span class="coldmail-badge-dot"></span>
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
        <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/>
        <polyline points="22,6 12,13 2,6"/>
      </svg>
    `;

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!isRuntimeAlive()) {
        terminateObserver();
        return;
      }
      try {
        const p = chrome.runtime.sendMessage({ type: 'OPEN_SIDEPANEL' });
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (err) {}
    });

    element.appendChild(btn);
  }

})();
