const DEFAULT_SETTINGS = {
  serverUrl: '',
  apiKey: '',
  defaultListId: '',
  defaultTags: 'X',
  autoAuthorTag: false,
  cropActionBar: true,
  showListToast: true,
  downloadLocalCopy: false
};

function normalizeServerUrl(url) {
  return String(url || '').trim().replace(/\/+$/, '');
}

async function getSettings() {
  const stored = await chrome.storage.local.get(Object.keys(DEFAULT_SETTINGS));
  return { ...DEFAULT_SETTINGS, ...stored };
}

async function getSavedTweets() {
  const { savedTweets = {} } = await chrome.storage.local.get('savedTweets');
  return savedTweets && typeof savedTweets === 'object' ? savedTweets : {};
}

async function upsertSavedTweet(statusId, record) {
  if (!statusId) return;
  const savedTweets = await getSavedTweets();
  savedTweets[statusId] = record;
  await chrome.storage.local.set({ savedTweets });
}

async function removeSavedTweet(statusId) {
  if (!statusId) return;
  const savedTweets = await getSavedTweets();
  if (Object.prototype.hasOwnProperty.call(savedTweets, statusId)) {
    delete savedTweets[statusId];
    await chrome.storage.local.set({ savedTweets });
  }
}

async function updateSavedTweetList(statusId, listId, add) {
  if (!statusId || !listId) return;
  const savedTweets = await getSavedTweets();
  const entry = savedTweets[statusId];
  if (!entry) return;
  const set = new Set(Array.isArray(entry.assignedListIds) ? entry.assignedListIds : []);
  if (add) {
    set.add(listId);
  } else {
    set.delete(listId);
  }
  savedTweets[statusId] = {
    ...entry,
    assignedListIds: [...set]
  };
  await chrome.storage.local.set({ savedTweets });
}

async function parseErrorMessage(response) {
  const statusInfo = `HTTP ${response.status}`;
  try {
    const text = await response.text();
    if (!text) return statusInfo;
    try {
      const parsed = JSON.parse(text);
      if (parsed?.error) {
        return typeof parsed.error === 'string'
          ? `${statusInfo}: ${parsed.error}`
          : `${statusInfo}: ${JSON.stringify(parsed.error)}`;
      }
      if (parsed?.message) {
        return `${statusInfo}: ${parsed.message}`;
      }
    } catch {
      // Plain text error body
    }
    return `${statusInfo}: ${text.slice(0, 220)}`;
  } catch {
    return statusInfo;
  }
}

async function karakeepFetch(settings, path, options = {}) {
  const baseUrl = normalizeServerUrl(settings.serverUrl);
  if (!baseUrl) {
    throw new Error('请先在 KaraSnap 插件设置中填写 Karakeep 服务器地址');
  }
  if (!settings.apiKey || !settings.apiKey.trim()) {
    throw new Error('请先在 KaraSnap 插件设置中填写 API Key');
  }

  const headers = new Headers(options.headers || {});
  headers.set('Authorization', `Bearer ${settings.apiKey.trim()}`);

  let response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      ...options,
      headers
    });
  } catch (err) {
    throw new Error(`无法连接到 ${baseUrl}（请检查 Tailscale 连接与服务器状态）：${err.message}`);
  }

  if (!response.ok) {
    const detail = await parseErrorMessage(response);
    throw new Error(detail);
  }

  if (response.status === 204) {
    return null;
  }

  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return await response.json();
  }
  return await response.text();
}

function dataUrlToBlob(dataUrl) {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = header.match(/data:([^;]+);/);
  const mimeType = mimeMatch ? mimeMatch[1] : 'image/png';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

async function fetchLists(overrideSettings = null) {
  const settings = overrideSettings
    ? { ...DEFAULT_SETTINGS, ...overrideSettings }
    : await getSettings();

  const data = await karakeepFetch(settings, '/api/v1/lists', { method: 'GET' });
  const rawLists = Array.isArray(data) ? data : (data?.lists || []);

  const nameById = new Map();
  for (const item of rawLists) {
    if (item?.id) {
      nameById.set(item.id, item.name || '');
    }
  }

  return rawLists
    .filter((item) => item && item.type !== 'smart')
    .map((item) => ({
      id: item.id,
      name: item.name || '未命名列表',
      icon: item.icon || '📁',
      parentId: item.parentId || null,
      parentName: item.parentId ? (nameById.get(item.parentId) || '') : ''
    }));
}

async function uploadImageAndCreateBookmark(payload) {
  const settings = await getSettings();
  const baseUrl = normalizeServerUrl(settings.serverUrl);
  const blob = dataUrlToBlob(payload.imageDataUrl);
  const fileName = payload.fileName || `tweet-${Date.now()}.png`;

  // 1. Upload screenshot binary to Karakeep assets endpoint
  const formData = new FormData();
  formData.append('file', blob, fileName);

  const assetResult = await karakeepFetch(settings, '/api/v1/assets', {
    method: 'POST',
    body: formData
  });

  const assetId = assetResult?.assetId || assetResult?.id;
  if (!assetId) {
    throw new Error('上传图片成功，但 Karakeep 未返回 assetId');
  }

  // 2. Create asset bookmark with tweet metadata (title + note + sourceUrl)
  const bookmarkBody = {
    type: 'asset',
    assetType: 'image',
    assetId,
    fileName: assetResult?.fileName || fileName,
    title: payload.title || fileName,
    note: payload.note || ''
  };
  if (payload.tweetUrl && /^https?:\/\//i.test(payload.tweetUrl)) {
    bookmarkBody.sourceUrl = payload.tweetUrl;
  }

  let bookmark;
  try {
    bookmark = await karakeepFetch(settings, '/api/v1/bookmarks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bookmarkBody)
    });
  } catch (err) {
    // Fallback for older Hoarder/Karakeep instances that reject extra keys on asset bookmark creation
    const minimalBody = {
      type: 'asset',
      assetType: 'image',
      assetId,
      title: payload.title || fileName,
      note: payload.note || ''
    };
    bookmark = await karakeepFetch(settings, '/api/v1/bookmarks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(minimalBody)
    });
  }

  const bookmarkId = bookmark?.id;
  if (!bookmarkId) {
    throw new Error('创建书签失败：服务器未返回 bookmark id');
  }

  // 3. Attach default tags + optional @author tag (non-fatal if tags fail)
  const tagNames = [];
  if (settings.defaultTags) {
    const splitTags = settings.defaultTags
      .split(/[,，\n]/)
      .map((t) => t.trim())
      .filter(Boolean);
    tagNames.push(...splitTags);
  }
  if (settings.autoAuthorTag && payload.authorHandle) {
    tagNames.push(payload.authorHandle.replace(/^@/, ''));
  }

  const uniqueTags = [...new Set(tagNames)];
  if (uniqueTags.length > 0) {
    try {
      await karakeepFetch(settings, `/api/v1/bookmarks/${encodeURIComponent(bookmarkId)}/tags`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tags: uniqueTags.map((tagName) => ({ tagName }))
        })
      });
    } catch (tagErr) {
      console.warn('[KaraSnap] Failed to attach tags:', tagErr);
    }
  }

  // 4. Add to default list if configured
  const assignedListIds = [];
  if (settings.defaultListId) {
    try {
      await karakeepFetch(
        settings,
        `/api/v1/lists/${encodeURIComponent(settings.defaultListId)}/bookmarks/${encodeURIComponent(bookmarkId)}`,
        { method: 'PUT' }
      );
      assignedListIds.push(settings.defaultListId);
    } catch (listErr) {
      console.warn('[KaraSnap] Failed to add to default list:', listErr);
    }
  }

  // 5. Fetch lists for instant post-save classification toast
  let lists = [];
  if (settings.showListToast) {
    try {
      lists = await fetchLists(settings);
    } catch (listErr) {
      console.warn('[KaraSnap] Failed to fetch lists for toast:', listErr);
    }
  }

  const bookmarkUrl = `${baseUrl}/dashboard/preview/${bookmarkId}`;
  if (payload.statusId) {
    await upsertSavedTweet(payload.statusId, {
      bookmarkId,
      bookmarkUrl,
      assignedListIds,
      savedAt: Date.now()
    });
  }

  return {
    statusId: payload.statusId || '',
    bookmarkId,
    assetId,
    bookmarkUrl,
    assignedListIds,
    lists,
    settings: {
      showListToast: settings.showListToast,
      downloadLocalCopy: settings.downloadLocalCopy
    }
  };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    try {
      switch (message?.type) {
        case 'GET_SETTINGS': {
          const settings = await getSettings();
          sendResponse({ ok: true, settings });
          break;
        }

        case 'TEST_CONNECTION': {
          const lists = await fetchLists(message.settings);
          sendResponse({ ok: true, lists });
          break;
        }

        case 'FETCH_LISTS': {
          const lists = await fetchLists();
          sendResponse({ ok: true, lists });
          break;
        }

        case 'CAPTURE_VISIBLE_TAB': {
          const windowId = sender?.tab?.windowId;
          const dataUrl = await chrome.tabs.captureVisibleTab(windowId, {
            format: 'png'
          });
          sendResponse({ ok: true, dataUrl });
          break;
        }

        case 'SAVE_TWEET_SCREENSHOT': {
          const result = await uploadImageAndCreateBookmark(message.payload);
          sendResponse({ ok: true, result });
          break;
        }

        case 'OPEN_SAVED_TWEET': {
          const { statusId } = message.payload || {};
          const savedTweets = await getSavedTweets();
          const record = statusId ? savedTweets[statusId] : null;
          if (!record?.bookmarkId) {
            sendResponse({ ok: false, error: '未找到该推文的本地保存记录' });
            break;
          }
          let lists = [];
          try {
            lists = await fetchLists();
          } catch (listErr) {
            console.warn('[KaraSnap] Failed to fetch lists for saved tweet:', listErr);
          }
          sendResponse({
            ok: true,
            result: {
              statusId,
              bookmarkId: record.bookmarkId,
              bookmarkUrl: record.bookmarkUrl,
              assignedListIds: Array.isArray(record.assignedListIds) ? record.assignedListIds : [],
              lists,
              fromExisting: true
            }
          });
          break;
        }

        case 'TOGGLE_BOOKMARK_LIST': {
          const settings = await getSettings();
          const { bookmarkId, listId, add, statusId } = message.payload;
          await karakeepFetch(
            settings,
            `/api/v1/lists/${encodeURIComponent(listId)}/bookmarks/${encodeURIComponent(bookmarkId)}`,
            { method: add ? 'PUT' : 'DELETE' }
          );
          if (statusId) {
            await updateSavedTweetList(statusId, listId, add);
          }
          sendResponse({ ok: true });
          break;
        }

        case 'DELETE_BOOKMARK': {
          const settings = await getSettings();
          const { bookmarkId, statusId } = message.payload;
          try {
            await karakeepFetch(
              settings,
              `/api/v1/bookmarks/${encodeURIComponent(bookmarkId)}`,
              { method: 'DELETE' }
            );
          } catch (delErr) {
            // If already deleted on Karakeep server (404), still clear local saved state
            if (!String(delErr?.message || '').includes('HTTP 404')) {
              throw delErr;
            }
          }
          if (statusId) {
            await removeSavedTweet(statusId);
          }
          sendResponse({ ok: true });
          break;
        }

        default:
          sendResponse({ ok: false, error: `Unknown message type: ${message?.type}` });
      }
    } catch (err) {
      sendResponse({
        ok: false,
        error: err instanceof Error ? err.message : String(err)
      });
    }
  })();

  return true;
});
