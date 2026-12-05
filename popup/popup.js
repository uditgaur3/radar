(function () {
  'use strict';

  function isLinkedInTabUrl(url) {
    if (!url || typeof url !== 'string') return false;
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
      const host = parsed.hostname.toLowerCase();
      return host === 'linkedin.com' || host.endsWith('.linkedin.com');
    } catch (e) {
      return false;
    }
  }

  function setStatus(message, isWarning = false) {
    const statusBox = document.getElementById('popup-status');
    const statusDot = document.getElementById('popup-status-dot');
    const statusText = document.getElementById('popup-status-text');
    if (statusText) statusText.textContent = message;
    if (statusBox) statusBox.classList.toggle('status-warning', isWarning);
    if (statusDot) statusDot.classList.toggle('dot-warning', isWarning);
  }

  async function refreshTabStatus() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id && isLinkedInTabUrl(tab.url)) {
        setStatus('Ready: Tracking active on LinkedIn', false);
      } else {
        setStatus('Open a LinkedIn tab to launch Radar.', true);
      }
    } catch (err) {
      setStatus('Open LinkedIn to start tracking posts.', true);
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    refreshTabStatus();

    const btnOpenPanel = document.getElementById('btn-open-panel');
    btnOpenPanel?.addEventListener('click', async () => {
      if (!chrome.sidePanel?.open) {
        setStatus('Side Panel API unavailable in this browser.', true);
        return;
      }

      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab?.id) {
          setStatus('No active browser tab found.', true);
          return;
        }
        if (!isLinkedInTabUrl(tab.url)) {
          setStatus('Side panel is enabled on LinkedIn tabs only.', true);
          return;
        }
        await chrome.sidePanel.open({ tabId: tab.id });
        window.close();
      } catch (err) {
        setStatus(err?.message || 'Unable to open side panel for this tab.', true);
      }
    });
  });
})();
