(() => {
  if (window.__KARASNAP_LOADED__) return;
  window.__KARASNAP_LOADED__ = true;

  const BTN_WRAP_CLASS = 'karasnap-btn-wrap';
  const TOAST_HOST_ID = 'karasnap-toast-host';
  const CAPTURE_PADDING_PX = 12;
  const MULTI_SLICE_DELAY_MS = 580;

  let scanScheduled = false;
  let activeToastCleanup = null;
  let savedTweetsCache = {};

  const ICON_CAMERA_SNAP = `
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M4 7a2 2 0 0 1 2-2h2.2l1.2-1.6A1.5 1.5 0 0 1 10.6 3h2.8a1.5 1.5 0 0 1 1.2.6L15.8 5H18a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7z"/>
      <circle cx="12" cy="12" r="3.2"/>
    </svg>
  `;

  const ICON_CAMERA_FILLED = `
    <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
      <path fill-rule="evenodd" clip-rule="evenodd" d="M10.4 3h3.2c.6 0 1.15.3 1.48.8L15.88 5H18a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3h2.12l.8-1.2c.33-.5.88-.8 1.48-.8zM12 8.75a3.75 3.75 0 1 0 0 7.5 3.75 3.75 0 0 0 0-7.5zm0 2a1.75 1.75 0 1 0 0 3.5 1.75 1.75 0 0 0 0-3.5z"/>
    </svg>
  `;

  const ICON_SPINNER = `
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" style="animation: karasnap-spin 0.85s linear infinite;">
      <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
    </svg>
  `;

  const ICON_CHECK = `
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <polyline points="20 6 9 17 4 12"/>
    </svg>
  `;

  const ICON_ERROR = `
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9"/>
      <line x1="12" y1="8" x2="12" y2="12"/>
      <line x1="12" y1="16" x2="12.01" y2="16"/>
    </svg>
  `;

  function injectBaseStyles() {
    if (document.getElementById('karasnap-inline-style')) return;
    const style = document.createElement('style');
    style.id = 'karasnap-inline-style';
    style.textContent = `
      @keyframes karasnap-spin {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
      }
      .${BTN_WRAP_CLASS} {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        margin-left: 2px;
      }
      .karasnap-trigger-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 34px;
        height: 34px;
        padding: 0;
        border: none;
        border-radius: 9999px;
        background: transparent;
        color: rgb(113, 118, 123);
        cursor: pointer;
        transition: background-color 0.16s ease, color 0.16s ease;
      }
      .karasnap-trigger-btn:hover {
        background-color: rgba(29, 155, 240, 0.12);
        color: rgb(29, 155, 240);
      }
      .karasnap-trigger-btn[data-state="busy"] {
        color: rgb(29, 155, 240);
        cursor: wait;
      }
      .karasnap-trigger-btn[data-state="done"] {
        color: rgb(0, 186, 124);
      }
      .karasnap-trigger-btn[data-state="saved"] {
        color: rgb(29, 155, 240);
      }
      .karasnap-trigger-btn[data-state="saved"]:hover {
        background-color: rgba(29, 155, 240, 0.14);
        color: rgb(29, 155, 240);
      }
      .karasnap-trigger-btn[data-state="error"] {
        color: rgb(244, 33, 46);
      }
    `;
    document.head.appendChild(style);
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function waitFrames(count = 2) {
    for (let i = 0; i < count; i += 1) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  }

  function getPageBackgroundColor() {
    const bodyBg = getComputedStyle(document.body).backgroundColor;
    if (bodyBg && bodyBg !== 'rgba(0, 0, 0, 0)' && bodyBg !== 'transparent') {
      return bodyBg;
    }
    return '#000000';
  }

  function findActionBar(article) {
    const groups = article.querySelectorAll('div[role="group"]');
    for (let i = groups.length - 1; i >= 0; i -= 1) {
      const group = groups[i];
      if (
        group.querySelector(
          '[data-testid="reply"], [data-testid="retweet"], [data-testid="unretweet"], [data-testid="like"], [data-testid="unlike"], [data-testid="bookmark"], [data-testid="removeBookmark"]'
        )
      ) {
        return group;
      }
    }
    return null;
  }

  function extractTextWithEmojis(node) {
    if (!node) return '';
    let result = '';
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        result += child.textContent || '';
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        if (child.tagName === 'IMG' && child.alt) {
          result += child.alt;
        } else if (child.tagName === 'BR') {
          result += '\n';
        } else {
          result += extractTextWithEmojis(child);
        }
      }
    }
    return result;
  }

  function normalizeExternalLink(anchor) {
    const href = anchor.getAttribute('href') || '';
    if (!href || href.startsWith('#')) return null;

    if (href.startsWith('/')) {
      return null;
    }

    if (/^https?:\/\/t\.co\//i.test(href)) {
      const visible = (anchor.textContent || '').trim().replace(/…$/, '');
      if (visible && /^https?:\/\//i.test(visible)) {
        return visible;
      }
      if (visible && /^[a-z0-9.-]+\.[a-z]{2,}(\/\S*)?$/i.test(visible)) {
        return `https://${visible}`;
      }
      return href;
    }

    return href;
  }

  function getTweetStatusId(article) {
    const timeLinks = article.querySelectorAll('a[href*="/status/"]');
    for (const link of timeLinks) {
      if (link.querySelector('time')) {
        const match = (link.getAttribute('href') || '').match(/\/status\/(\d+)/);
        if (match) return match[1];
      }
    }
    const pathMatch = window.location.pathname.match(/\/status\/(\d+)/);
    if (pathMatch) {
      const firstArticle = document.querySelector('article[data-testid="tweet"]');
      if (firstArticle === article) {
        return pathMatch[1];
      }
    }
    return '';
  }

  function applyButtonVisualState(btn, state, customTitle = '') {
    btn.dataset.state = state;
    if (state === 'saved') {
      btn.innerHTML = ICON_CAMERA_FILLED;
      btn.title = customTitle || 'KaraSnap: 已存到 Karakeep（点击管理分类或重截）';
    } else if (state === 'busy') {
      btn.innerHTML = ICON_SPINNER;
      btn.title = customTitle || 'KaraSnap: 正在截图并上传到 Karakeep...';
    } else if (state === 'done') {
      btn.innerHTML = ICON_CHECK;
      btn.title = customTitle || 'KaraSnap: 已保存到 Karakeep';
    } else if (state === 'error') {
      btn.innerHTML = ICON_ERROR;
      btn.title = customTitle || 'KaraSnap: 保存失败';
    } else {
      btn.innerHTML = ICON_CAMERA_SNAP;
      btn.title = customTitle || 'KaraSnap: 截图存到 Karakeep';
    }
  }

  function syncVisibleButtonStates() {
    const buttons = document.querySelectorAll('.karasnap-trigger-btn');
    for (const btn of buttons) {
      const state = btn.dataset.state;
      if (state === 'busy' || state === 'done') continue;
      const statusId = btn.dataset.statusId;
      if (statusId && savedTweetsCache[statusId]) {
        if (state !== 'saved') {
          applyButtonVisualState(btn, 'saved');
        }
      } else if (state === 'saved') {
        applyButtonVisualState(btn, 'idle');
      }
    }
  }

  async function initSavedTweetsCache() {
    try {
      const { savedTweets = {} } = await chrome.storage.local.get('savedTweets');
      savedTweetsCache = savedTweets && typeof savedTweets === 'object' ? savedTweets : {};
      syncVisibleButtonStates();
    } catch (err) {
      console.warn('[KaraSnap] Failed to read savedTweets cache:', err);
    }
  }

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local' || !changes.savedTweets) return;
    const next = changes.savedTweets.newValue;
    savedTweetsCache = next && typeof next === 'object' ? next : {};
    syncVisibleButtonStates();
  });

  function extractTweetMetadata(article) {
    // 1. Canonical tweet URL (anchor wrapping <time>)
    let tweetUrl = '';
    const timeLinks = article.querySelectorAll('a[href*="/status/"]');
    for (const link of timeLinks) {
      if (link.querySelector('time')) {
        const href = link.getAttribute('href') || '';
        tweetUrl = href.startsWith('http') ? href : `https://x.com${href}`;
        break;
      }
    }
    if (!tweetUrl && /\/status\/\d+/.test(window.location.pathname)) {
      tweetUrl = window.location.href.split('?')[0];
    }

    // 2. Author display name & @handle
    let authorName = '';
    let authorHandle = '';
    const userNameContainer = article.querySelector('div[data-testid="User-Name"]');
    if (userNameContainer) {
      const spans = [...userNameContainer.querySelectorAll('span')]
        .map((s) => (s.textContent || '').trim())
        .filter(Boolean);
      const handleToken = spans.find((text) => text.startsWith('@'));
      if (handleToken) {
        authorHandle = handleToken;
      }
      const displayToken = spans.find((text) => !text.startsWith('@') && text !== '·');
      if (displayToken) {
        authorName = displayToken;
      }
    }
    if (!authorHandle && tweetUrl) {
      const match = tweetUrl.match(/x\.com\/([^/]+)\/status\//i);
      if (match) {
        authorHandle = `@${match[1]}`;
      }
    }

    // 3. Tweet text (main + optional quoted tweet)
    const textNodes = [...article.querySelectorAll('div[data-testid="tweetText"]')];
    const mainText = textNodes[0] ? extractTextWithEmojis(textNodes[0]).trim() : '';
    const quotedText = textNodes[1] ? extractTextWithEmojis(textNodes[1]).trim() : '';

    // 4. External links inside tweet text & cards
    const externalLinks = [];
    const linkContainers = [
      ...textNodes,
      ...article.querySelectorAll('div[data-testid="card.wrapper"]')
    ];
    for (const box of linkContainers) {
      for (const anchor of box.querySelectorAll('a[href]')) {
        const resolved = normalizeExternalLink(anchor);
        if (resolved && !externalLinks.includes(resolved)) {
          externalLinks.push(resolved);
        }
      }
    }

    // 5. Title & Note formatting
    const authorLabel = authorName && authorHandle
      ? `${authorName} (${authorHandle})`
      : (authorName || authorHandle || 'X 推文');
    const firstLine = (mainText.split('\n').find((line) => line.trim()) || '').trim();
    const snippet = firstLine.length > 52 ? `${firstLine.slice(0, 52)}...` : firstLine;
    const title = snippet ? `${authorLabel} - ${snippet}` : authorLabel;

    const noteParts = [`作者: ${authorLabel}`];
    if (tweetUrl) {
      noteParts.push(`原帖: ${tweetUrl}`);
    }
    if (mainText) {
      noteParts.push('', mainText);
    }
    if (quotedText) {
      noteParts.push('', `> 引用推文:\n${quotedText}`);
    }
    if (externalLinks.length > 0) {
      noteParts.push('', '相关链接:', ...externalLinks.map((link) => `- ${link}`));
    }

    const statusIdMatch = tweetUrl.match(/\/status\/(\d+)/);
    const statusId = statusIdMatch ? statusIdMatch[1] : getTweetStatusId(article);
    const cleanHandle = (authorHandle || 'tweet').replace(/[^a-zA-Z0-9_-]/g, '');
    const fileName = `karasnap-${cleanHandle}-${statusId || Date.now()}.png`;

    return {
      statusId,
      authorName,
      authorHandle,
      tweetUrl,
      title,
      note: noteParts.join('\n'),
      fileName
    };
  }

  function loadImage(dataUrl) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('无法解码截屏图像'));
      img.src = dataUrl;
    });
  }

  async function captureTabPng() {
    const response = await chrome.runtime.sendMessage({ type: 'CAPTURE_VISIBLE_TAB' });
    if (!response?.ok || !response.dataUrl) {
      throw new Error(response?.error || '截屏失败');
    }
    return response.dataUrl;
  }

  function hideOverlappingFixedElements(article) {
    const hidden = [];
    const seen = new Set();
    const articleRect = article.getBoundingClientRect();
    const sampleX = Math.min(
      window.innerWidth - 10,
      Math.max(10, Math.round(articleRect.left + articleRect.width / 2))
    );
    const sampleYs = [
      8,
      28,
      54,
      84,
      118,
      Math.max(0, window.innerHeight - 16),
      Math.max(0, window.innerHeight - 56)
    ];

    const maybeHide = (el) => {
      if (!el || el === document.body || el === document.documentElement || seen.has(el)) return;
      if (el.contains(article) || article.contains(el)) return;
      const style = getComputedStyle(el);
      if (style.position !== 'fixed' && style.position !== 'sticky') return;
      if (style.visibility === 'hidden' || style.display === 'none') return;

      const r = el.getBoundingClientRect();
      const horizontalOverlap = r.right > articleRect.left && r.left < articleRect.right;
      if (!horizontalOverlap) return;

      seen.add(el);
      hidden.push({ el, prevVisibility: el.style.visibility });
      el.style.visibility = 'hidden';
    };

    for (const y of sampleYs) {
      const hits = document.elementsFromPoint(sampleX, y);
      for (const hit of hits) {
        let cur = hit;
        while (cur && cur !== document.body && cur !== document.documentElement) {
          maybeHide(cur);
          cur = cur.parentElement;
        }
      }
    }

    const toastHost = document.getElementById(TOAST_HOST_ID);
    if (toastHost && !seen.has(toastHost)) {
      hidden.push({ el: toastHost, prevVisibility: toastHost.style.visibility });
      toastHost.style.visibility = 'hidden';
    }

    return () => {
      for (const item of hidden) {
        item.el.style.visibility = item.prevVisibility;
      }
    };
  }

  function measureTweetBox(article, actionBar, cropActionBar) {
    const articleRect = article.getBoundingClientRect();
    let bottom = articleRect.bottom;

    if (cropActionBar && actionBar) {
      const barRect = actionBar.getBoundingClientRect();
      if (barRect.top > articleRect.top + 36 && barRect.top <= articleRect.bottom + 8) {
        bottom = Math.max(articleRect.top + 36, barRect.top - 4);
      }
    }

    return {
      left: articleRect.left,
      top: articleRect.top,
      width: articleRect.width,
      bottom,
      height: Math.max(40, bottom - articleRect.top)
    };
  }

  async function captureCleanTweetPng(article, actionBar, btnWrap, cropActionBar) {
    const origScrollX = window.scrollX;
    const origScrollY = window.scrollY;
    let didScroll = false;

    const prevBtnVisibility = btnWrap.style.visibility;
    btnWrap.style.visibility = 'hidden';

    let restoreOverlays = () => {};

    try {
      let box = measureTweetBox(article, actionBar, cropActionBar);
      const viewportH = window.innerHeight;
      const dpr = window.devicePixelRatio || 1;
      const bgColor = getPageBackgroundColor();
      const pad = CAPTURE_PADDING_PX;

      // Single-viewport capture (fast path: 1 captureVisibleTab call)
      if (box.height <= viewportH - 20) {
        if (box.top < 12 || box.bottom > viewportH - 12) {
          const targetY = Math.max(0, window.scrollY + box.top - 24);
          window.scrollTo({ top: targetY, behavior: 'instant' });
          didScroll = true;
          await waitFrames(2);
          await sleep(120);
        }

        restoreOverlays = hideOverlappingFixedElements(article);
        await waitFrames(2);

        box = measureTweetBox(article, actionBar, cropActionBar);
        const rawDataUrl = await captureTabPng();
        const img = await loadImage(rawDataUrl);

        const scaleX = img.width / window.innerWidth;
        const scaleY = img.height / window.innerHeight;

        const srcX = Math.max(0, Math.round(box.left * scaleX));
        const srcY = Math.max(0, Math.round(box.top * scaleY));
        const srcW = Math.min(img.width - srcX, Math.round(box.width * scaleX));
        const srcH = Math.min(img.height - srcY, Math.round(box.height * scaleY));

        const padX = Math.round(pad * scaleX);
        const padY = Math.round(pad * scaleY);

        const canvas = document.createElement('canvas');
        canvas.width = srcW + padX * 2;
        canvas.height = srcH + padY * 2;

        const ctx = canvas.getContext('2d');
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, srcX, srcY, srcW, srcH, padX, padY, srcW, srcH);

        return canvas.toDataURL('image/png');
      }

      // Multi-slice stitching for tall tweets exceeding viewport height
      const startScrollY = Math.max(0, window.scrollY + box.top - 16);
      window.scrollTo({ top: startScrollY, behavior: 'instant' });
      didScroll = true;
      await waitFrames(2);
      await sleep(140);

      restoreOverlays = hideOverlappingFixedElements(article);
      await waitFrames(2);

      box = measureTweetBox(article, actionBar, cropActionBar);
      const totalWidth = Math.round(box.width);
      const totalHeight = Math.round(box.height);

      const canvas = document.createElement('canvas');
      canvas.width = Math.round((totalWidth + pad * 2) * dpr);
      canvas.height = Math.round((totalHeight + pad * 2) * dpr);

      const ctx = canvas.getContext('2d');
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      let capturedHeight = 0;
      let sliceIndex = 0;
      const maxSlices = 14;

      while (capturedHeight < totalHeight && sliceIndex < maxSlices) {
        if (sliceIndex > 0) {
          await sleep(MULTI_SLICE_DELAY_MS);
        }

        // Re-hide any newly revealed sticky overlays
        restoreOverlays();
        restoreOverlays = hideOverlappingFixedElements(article);
        await waitFrames(2);

        const curBox = measureTweetBox(article, actionBar, cropActionBar);
        const bandTopInViewport = curBox.top + capturedHeight;
        const bandBottomInViewport = curBox.top + totalHeight;

        const visTop = Math.max(0, bandTopInViewport);
        const visBottom = Math.min(viewportH, bandBottomInViewport);
        const visHeight = visBottom - visTop;

        if (visHeight <= 2) {
          break;
        }

        const rawDataUrl = await captureTabPng();
        const img = await loadImage(rawDataUrl);

        const scaleX = img.width / window.innerWidth;
        const scaleY = img.height / window.innerHeight;

        const srcX = Math.max(0, Math.round(curBox.left * scaleX));
        const srcY = Math.max(0, Math.round(visTop * scaleY));
        const srcW = Math.min(img.width - srcX, Math.round(curBox.width * scaleX));
        const srcH = Math.min(img.height - srcY, Math.round(visHeight * scaleY));

        const destYOffset = visTop - curBox.top;
        const destX = Math.round(pad * dpr);
        const destY = Math.round((pad + destYOffset) * dpr);
        const destW = Math.round(curBox.width * dpr);
        const destH = Math.round(visHeight * dpr);

        ctx.drawImage(img, srcX, srcY, srcW, srcH, destX, destY, destW, destH);

        capturedHeight = Math.ceil(visBottom - curBox.top);
        sliceIndex += 1;

        if (capturedHeight < totalHeight) {
          const prevY = window.scrollY;
          const nextStep = Math.max(120, Math.floor(viewportH * 0.8));
          window.scrollBy({ top: nextStep, behavior: 'instant' });
          await waitFrames(2);
          await sleep(100);
          if (Math.abs(window.scrollY - prevY) < 2) {
            break;
          }
        }
      }

      return canvas.toDataURL('image/png');
    } finally {
      restoreOverlays();
      btnWrap.style.visibility = prevBtnVisibility;
      if (didScroll) {
        window.scrollTo({ left: origScrollX, top: origScrollY, behavior: 'instant' });
      }
    }
  }

  function triggerLocalDownload(dataUrl, fileName) {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function removeExistingToast() {
    if (activeToastCleanup) {
      activeToastCleanup();
      activeToastCleanup = null;
    }
    const existing = document.getElementById(TOAST_HOST_ID);
    if (existing) existing.remove();
  }

  function showErrorToast(message) {
    removeExistingToast();

    const host = document.createElement('div');
    host.id = TOAST_HOST_ID;
    host.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:2147483647;';
    const shadow = host.attachShadow({ mode: 'open' });

    const wrapper = document.createElement('div');
    wrapper.innerHTML = `
      <style>
        .err-card {
          width: 320px;
          background: #181a20;
          color: #f3f4f6;
          border: 1px solid rgba(248, 113, 113, 0.45);
          border-radius: 12px;
          box-shadow: 0 14px 36px rgba(0, 0, 0, 0.45);
          padding: 12px 14px;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
          font-size: 13px;
          line-height: 1.45;
        }
        .err-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          margin-bottom: 6px;
          font-weight: 600;
          color: #f87171;
        }
        .err-close {
          background: none;
          border: none;
          color: #9ca3af;
          cursor: pointer;
          font-size: 16px;
          padding: 0 4px;
        }
        .err-msg {
          color: #d1d5db;
          word-break: break-word;
        }
      </style>
      <div class="err-card">
        <div class="err-head">
          <span>KaraSnap 保存失败</span>
          <button class="err-close" type="button" aria-label="关闭">×</button>
        </div>
        <div class="err-msg"></div>
      </div>
    `;
    wrapper.querySelector('.err-msg').textContent = message;
    wrapper.querySelector('.err-close').addEventListener('click', removeExistingToast);
    shadow.appendChild(wrapper);
    document.body.appendChild(host);

    const timer = setTimeout(removeExistingToast, 6500);
    activeToastCleanup = () => clearTimeout(timer);
  }

  function showSavedListToast(result, context = {}) {
    removeExistingToast();

    const { statusId = '', bookmarkId, bookmarkUrl, lists = [], assignedListIds = [] } = result;
    const selectedSet = new Set(assignedListIds);

    const host = document.createElement('div');
    host.id = TOAST_HOST_ID;
    host.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:2147483647;';
    const shadow = host.attachShadow({ mode: 'open' });

    const container = document.createElement('div');
    container.innerHTML = `
      <style>
        * { box-sizing: border-box; }
        .card {
          width: 344px;
          background: #16181f;
          color: #eef1f7;
          border: 1px solid #2b3142;
          border-radius: 14px;
          box-shadow: 0 18px 42px rgba(0, 0, 0, 0.5);
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
          font-size: 13px;
          overflow: hidden;
          animation: ks-in 0.18s ease-out;
        }
        @keyframes ks-in {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          padding: 11px 12px;
          border-bottom: 1px solid #242938;
        }
        .status {
          display: flex;
          align-items: center;
          gap: 6px;
          font-weight: 600;
          color: #4ade80;
          white-space: nowrap;
        }
        .header-actions {
          display: flex;
          align-items: center;
          gap: 5px;
          flex-shrink: 0;
        }
        .pill-btn {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          padding: 4px 7px;
          border-radius: 7px;
          border: 1px solid #2e3547;
          background: #1e222e;
          color: #e5e7eb;
          font-size: 12px;
          white-space: nowrap;
          text-decoration: none;
          cursor: pointer;
        }
        .pill-btn:hover {
          background: #272c3c;
        }
        .pill-btn.danger:hover {
          border-color: rgba(248, 113, 113, 0.5);
          color: #f87171;
        }
        .close-btn {
          background: none;
          border: none;
          color: #9ca3af;
          font-size: 17px;
          line-height: 1;
          cursor: pointer;
          padding: 2px 4px;
        }
        .close-btn:hover {
          color: #ffffff;
        }
        .search-wrap {
          padding: 9px 10px 6px;
        }
        .search-input {
          width: 100%;
          padding: 7px 10px;
          border-radius: 8px;
          border: 1px solid #2b3142;
          background: #101218;
          color: #eef1f7;
          font-size: 12px;
          outline: none;
        }
        .search-input:focus {
          border-color: #3b82f6;
        }
        .list-body {
          max-height: 230px;
          overflow-y: auto;
          padding: 4px 6px 8px;
          scrollbar-width: none;
          -ms-overflow-style: none;
        }
        .list-body::-webkit-scrollbar {
          display: none;
        }
        .list-item {
          display: flex;
          align-items: center;
          justify-content: space-between;
          width: 100%;
          gap: 8px;
          padding: 7px 9px;
          border: none;
          border-radius: 8px;
          background: transparent;
          color: #eef1f7;
          text-align: left;
          cursor: pointer;
          transition: background-color 0.12s ease;
        }
        .list-item:hover {
          background: #222736;
        }
        .list-item.selected {
          background: rgba(59, 130, 246, 0.16);
        }
        .list-item:disabled {
          opacity: 0.6;
          cursor: wait;
        }
        .list-left {
          display: flex;
          align-items: center;
          gap: 9px;
          min-width: 0;
        }
        .list-icon {
          font-size: 15px;
          flex-shrink: 0;
        }
        .list-meta {
          display: flex;
          flex-direction: column;
          min-width: 0;
        }
        .list-name {
          font-size: 13px;
          font-weight: 500;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .list-parent {
          font-size: 11px;
          color: #8f98ad;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .list-check {
          flex-shrink: 0;
          width: 18px;
          height: 18px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          border-radius: 5px;
          border: 1px solid #394156;
          font-size: 11px;
          color: transparent;
        }
        .list-item.selected .list-check {
          background: #3b82f6;
          border-color: #3b82f6;
          color: #ffffff;
        }
        .empty {
          padding: 14px 10px;
          text-align: center;
          color: #8f98ad;
          font-size: 12px;
        }
      </style>
      <div class="card">
        <div class="header">
          <div class="status">
            <span>✓</span>
            <span class="status-text">已存到 Karakeep</span>
          </div>
          <div class="header-actions">
            <a class="pill-btn open-link" target="_blank" rel="noopener noreferrer">打开</a>
            <button class="pill-btn resnap-btn" type="button" title="重新截图并保存一份">重截</button>
            <button class="pill-btn danger delete-btn" type="button" title="撤销删除">撤销</button>
            <button class="close-btn" type="button" aria-label="关闭">×</button>
          </div>
        </div>
        <div class="search-wrap">
          <input class="search-input" type="text" placeholder="搜索分类列表...">
        </div>
        <div class="list-body"></div>
      </div>
    `;

    const cardEl = container.querySelector('.card');
    const statusTextEl = container.querySelector('.status-text');
    const openLinkEl = container.querySelector('.open-link');
    const resnapBtnEl = container.querySelector('.resnap-btn');
    const deleteBtnEl = container.querySelector('.delete-btn');
    const closeBtnEl = container.querySelector('.close-btn');
    const searchWrapEl = container.querySelector('.search-wrap');
    const searchInputEl = container.querySelector('.search-input');
    const listBodyEl = container.querySelector('.list-body');

    openLinkEl.href = bookmarkUrl;
    if (!context.onResnap) {
      resnapBtnEl.style.display = 'none';
    } else {
      resnapBtnEl.addEventListener('click', () => {
        removeExistingToast();
        context.onResnap();
      });
    }

    let dismissTimer = null;
    let isHovered = false;
    let isFocused = false;

    const resetTimer = (ms = 6000) => {
      if (dismissTimer) clearTimeout(dismissTimer);
      if (isHovered || isFocused) return;
      dismissTimer = setTimeout(removeExistingToast, ms);
    };

    cardEl.addEventListener('mouseenter', () => {
      isHovered = true;
      if (dismissTimer) clearTimeout(dismissTimer);
    });
    cardEl.addEventListener('mouseleave', () => {
      isHovered = false;
      resetTimer(3200);
    });
    searchInputEl.addEventListener('focus', () => {
      isFocused = true;
      if (dismissTimer) clearTimeout(dismissTimer);
    });
    searchInputEl.addEventListener('blur', () => {
      isFocused = false;
      resetTimer(3500);
    });

    closeBtnEl.addEventListener('click', removeExistingToast);

    deleteBtnEl.addEventListener('click', async () => {
      deleteBtnEl.disabled = true;
      deleteBtnEl.textContent = '删除中...';
      const res = await chrome.runtime.sendMessage({
        type: 'DELETE_BOOKMARK',
        payload: { bookmarkId, statusId }
      });
      if (res?.ok) {
        if (statusId && savedTweetsCache[statusId]) {
          delete savedTweetsCache[statusId];
        }
        if (context.btn && context.btn.isConnected) {
          applyButtonVisualState(context.btn, 'idle');
        }
        statusTextEl.textContent = '已撤销删除';
        searchWrapEl.style.display = 'none';
        listBodyEl.style.display = 'none';
        setTimeout(removeExistingToast, 1100);
      } else {
        deleteBtnEl.disabled = false;
        deleteBtnEl.textContent = '撤销';
        statusTextEl.textContent = res?.error || '删除失败';
      }
    });

    function renderLists(filterText = '') {
      listBodyEl.innerHTML = '';

      if (!lists.length) {
        searchWrapEl.style.display = 'none';
        const emptyEl = document.createElement('div');
        emptyEl.className = 'empty';
        emptyEl.textContent = '未检测到手动分类列表（已保存到收件箱）';
        listBodyEl.appendChild(emptyEl);
        return;
      }

      const q = filterText.trim().toLowerCase();
      const filtered = q
        ? lists.filter(
            (l) =>
              l.name.toLowerCase().includes(q) ||
              (l.parentName && l.parentName.toLowerCase().includes(q))
          )
        : lists;

      if (!filtered.length) {
        const emptyEl = document.createElement('div');
        emptyEl.className = 'empty';
        emptyEl.textContent = '没有匹配的分类列表';
        listBodyEl.appendChild(emptyEl);
        return;
      }

      for (const list of filtered) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `list-item${selectedSet.has(list.id) ? ' selected' : ''}`;

        const left = document.createElement('div');
        left.className = 'list-left';

        const iconSpan = document.createElement('span');
        iconSpan.className = 'list-icon';
        iconSpan.textContent = list.icon || '📁';

        const meta = document.createElement('div');
        meta.className = 'list-meta';

        const nameSpan = document.createElement('span');
        nameSpan.className = 'list-name';
        nameSpan.textContent = list.name;
        meta.appendChild(nameSpan);

        if (list.parentName) {
          const parentSpan = document.createElement('span');
          parentSpan.className = 'list-parent';
          parentSpan.textContent = `in ${list.parentName}`;
          meta.appendChild(parentSpan);
        }

        left.appendChild(iconSpan);
        left.appendChild(meta);

        const checkSpan = document.createElement('span');
        checkSpan.className = 'list-check';
        checkSpan.textContent = '✓';

        btn.appendChild(left);
        btn.appendChild(checkSpan);

        btn.addEventListener('click', async () => {
          const willAdd = !selectedSet.has(list.id);
          btn.disabled = true;

          const res = await chrome.runtime.sendMessage({
            type: 'TOGGLE_BOOKMARK_LIST',
            payload: {
              statusId,
              bookmarkId,
              listId: list.id,
              add: willAdd
            }
          });

          btn.disabled = false;
          if (res?.ok) {
            if (willAdd) {
              selectedSet.add(list.id);
              btn.classList.add('selected');
            } else {
              selectedSet.delete(list.id);
              btn.classList.remove('selected');
            }
            if (statusId && savedTweetsCache[statusId]) {
              savedTweetsCache[statusId].assignedListIds = [...selectedSet];
            }
          } else {
            statusTextEl.textContent = res?.error || '分类更新失败';
          }
        });

        listBodyEl.appendChild(btn);
      }
    }

    searchInputEl.addEventListener('input', () => {
      renderLists(searchInputEl.value);
    });

    renderLists('');
    shadow.appendChild(container);
    document.body.appendChild(host);

    resetTimer(6000);
    activeToastCleanup = () => {
      if (dismissTimer) clearTimeout(dismissTimer);
    };
  }

  async function captureAndSaveTweet(article, actionBar, btnWrap, btn) {
    if (btn.dataset.state === 'busy') return;

    applyButtonVisualState(btn, 'busy');

    try {
      const settingsRes = await chrome.runtime.sendMessage({ type: 'GET_SETTINGS' });
      const settings = settingsRes?.settings || {};

      if (!settings.serverUrl || !settings.apiKey) {
        throw new Error('请先点击浏览器右上角 KaraSnap 图标配置 Karakeep 服务器地址和 API Key');
      }

      const cropActionBar = settings.cropActionBar !== false;
      const metadata = extractTweetMetadata(article);
      if (metadata.statusId) {
        btn.dataset.statusId = metadata.statusId;
      }

      const imageDataUrl = await captureCleanTweetPng(article, actionBar, btnWrap, cropActionBar);

      if (settings.downloadLocalCopy) {
        triggerLocalDownload(imageDataUrl, metadata.fileName);
      }

      const saveRes = await chrome.runtime.sendMessage({
        type: 'SAVE_TWEET_SCREENSHOT',
        payload: {
          statusId: metadata.statusId,
          imageDataUrl,
          fileName: metadata.fileName,
          title: metadata.title,
          note: metadata.note,
          tweetUrl: metadata.tweetUrl,
          authorHandle: metadata.authorHandle
        }
      });

      if (!saveRes?.ok) {
        throw new Error(saveRes?.error || '上传到 Karakeep 失败');
      }

      if (metadata.statusId) {
        savedTweetsCache[metadata.statusId] = {
          bookmarkId: saveRes.result.bookmarkId,
          bookmarkUrl: saveRes.result.bookmarkUrl,
          assignedListIds: saveRes.result.assignedListIds || [],
          savedAt: Date.now()
        };
      }

      applyButtonVisualState(btn, 'done');

      if (saveRes.result?.settings?.showListToast !== false) {
        showSavedListToast(saveRes.result, {
          btn,
          onResnap: () => captureAndSaveTweet(article, actionBar, btnWrap, btn)
        });
      }

      setTimeout(() => {
        if (!btn.isConnected) return;
        const stillSaved = metadata.statusId ? Boolean(savedTweetsCache[metadata.statusId]) : true;
        applyButtonVisualState(btn, stillSaved ? 'saved' : 'idle');
      }, 1100);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      applyButtonVisualState(btn, 'error', `KaraSnap 错误: ${msg}`);
      showErrorToast(msg);

      setTimeout(() => {
        if (!btn.isConnected) return;
        const statusId = btn.dataset.statusId;
        const isSaved = statusId && Boolean(savedTweetsCache[statusId]);
        applyButtonVisualState(btn, isSaved ? 'saved' : 'idle');
      }, 3500);
    }
  }

  async function handleSnapClick(article, actionBar, btnWrap, btn) {
    if (btn.dataset.state === 'busy') return;

    const statusId = btn.dataset.statusId || getTweetStatusId(article);
    if (statusId) {
      btn.dataset.statusId = statusId;
    }

    // Already saved: reopen classification toast instead of creating a duplicate
    if (btn.dataset.state === 'saved' && statusId && savedTweetsCache[statusId]) {
      const res = await chrome.runtime.sendMessage({
        type: 'OPEN_SAVED_TWEET',
        payload: { statusId }
      });
      if (res?.ok && res.result) {
        showSavedListToast(res.result, {
          btn,
          onResnap: () => captureAndSaveTweet(article, actionBar, btnWrap, btn)
        });
        return;
      }
    }

    await captureAndSaveTweet(article, actionBar, btnWrap, btn);
  }

  function injectButtonsIntoVisibleTweets() {
    const articles = document.querySelectorAll('article[data-testid="tweet"]');
    for (const article of articles) {
      const actionBar = findActionBar(article);
      if (!actionBar || actionBar.querySelector(`.${BTN_WRAP_CLASS}`)) {
        continue;
      }

      const statusId = getTweetStatusId(article);
      const isAlreadySaved = Boolean(statusId && savedTweetsCache[statusId]);

      const btnWrap = document.createElement('div');
      btnWrap.className = BTN_WRAP_CLASS;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'karasnap-trigger-btn';
      btn.dataset.statusId = statusId;
      btn.setAttribute('aria-label', 'KaraSnap 截图保存到 Karakeep');
      applyButtonVisualState(btn, isAlreadySaved ? 'saved' : 'idle');

      btn.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        handleSnapClick(article, actionBar, btnWrap, btn);
      });

      btnWrap.appendChild(btn);
      actionBar.appendChild(btnWrap);
    }
  }

  function scheduleScan() {
    if (scanScheduled) return;
    scanScheduled = true;
    requestAnimationFrame(() => {
      scanScheduled = false;
      injectButtonsIntoVisibleTweets();
    });
  }

  injectBaseStyles();
  initSavedTweetsCache();
  scheduleScan();

  const observer = new MutationObserver(() => {
    scheduleScan();
  });
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true
  });
})();
