const formEl = document.getElementById('settingsForm');
const serverUrlEl = document.getElementById('serverUrl');
const apiKeyEl = document.getElementById('apiKey');
const toggleKeyBtn = document.getElementById('toggleKeyBtn');
const defaultListIdEl = document.getElementById('defaultListId');
const defaultTagsEl = document.getElementById('defaultTags');
const cropActionBarEl = document.getElementById('cropActionBar');
const showListToastEl = document.getElementById('showListToast');
const autoAuthorTagEl = document.getElementById('autoAuthorTag');
const downloadLocalCopyEl = document.getElementById('downloadLocalCopy');
const testBtn = document.getElementById('testBtn');
const saveBtn = document.getElementById('saveBtn');
const statusBox = document.getElementById('statusBox');

function showStatus(text, type) {
  statusBox.textContent = text;
  statusBox.className = `status ${type}`;
}

function hideStatus() {
  statusBox.className = 'status hidden';
}

function populateLists(lists, selectedId) {
  defaultListIdEl.innerHTML = '';

  const emptyOpt = document.createElement('option');
  emptyOpt.value = '';
  emptyOpt.textContent = '不指定（仅保存到收件箱）';
  defaultListIdEl.appendChild(emptyOpt);

  for (const list of lists) {
    const opt = document.createElement('option');
    opt.value = list.id;
    const suffix = list.parentName ? ` (${list.parentName})` : '';
    opt.textContent = `${list.icon || '📁'} ${list.name}${suffix}`;
    defaultListIdEl.appendChild(opt);
  }

  if (selectedId) {
    defaultListIdEl.value = selectedId;
  }
}

function collectFormSettings() {
  return {
    serverUrl: serverUrlEl.value.trim().replace(/\/+$/, ''),
    apiKey: apiKeyEl.value.trim(),
    defaultListId: defaultListIdEl.value,
    defaultTags: defaultTagsEl.value.trim(),
    cropActionBar: cropActionBarEl.checked,
    showListToast: showListToastEl.checked,
    autoAuthorTag: autoAuthorTagEl.checked,
    downloadLocalCopy: downloadLocalCopyEl.checked
  };
}

async function init() {
  const response = await chrome.runtime.sendMessage({ type: 'GET_SETTINGS' });
  if (!response?.ok) {
    showStatus('读取本地设置失败', 'error');
    return;
  }

  const s = response.settings;
  serverUrlEl.value = s.serverUrl || '';
  apiKeyEl.value = s.apiKey || '';
  defaultTagsEl.value = s.defaultTags ?? 'X';
  cropActionBarEl.checked = s.cropActionBar !== false;
  showListToastEl.checked = s.showListToast !== false;
  autoAuthorTagEl.checked = Boolean(s.autoAuthorTag);
  downloadLocalCopyEl.checked = Boolean(s.downloadLocalCopy);

  // Restore cached lists if available
  const { cachedLists = [] } = await chrome.storage.local.get('cachedLists');
  populateLists(cachedLists, s.defaultListId || '');

  // Silently refresh lists if credentials are already configured
  if (s.serverUrl && s.apiKey) {
    const listRes = await chrome.runtime.sendMessage({
      type: 'TEST_CONNECTION',
      settings: s
    });
    if (listRes?.ok) {
      await chrome.storage.local.set({ cachedLists: listRes.lists });
      populateLists(listRes.lists, s.defaultListId || '');
    }
  }
}

toggleKeyBtn.addEventListener('click', () => {
  apiKeyEl.type = apiKeyEl.type === 'password' ? 'text' : 'password';
});

testBtn.addEventListener('click', async () => {
  hideStatus();
  const current = collectFormSettings();
  if (!current.serverUrl || !current.apiKey) {
    showStatus('请先填写 Karakeep 服务器地址和 API Key', 'error');
    return;
  }

  testBtn.disabled = true;
  testBtn.textContent = '正在连接...';
  try {
    const res = await chrome.runtime.sendMessage({
      type: 'TEST_CONNECTION',
      settings: current
    });
    if (!res?.ok) {
      showStatus(res?.error || '连接失败', 'error');
      return;
    }

    await chrome.storage.local.set({ cachedLists: res.lists });
    populateLists(res.lists, current.defaultListId);
    showStatus(`连接成功！已同步 ${res.lists.length} 个分类列表。`, 'success');
  } catch (err) {
    showStatus(`连接异常：${err.message}`, 'error');
  } finally {
    testBtn.disabled = false;
    testBtn.textContent = '测试连接并拉取分类';
  }
});

formEl.addEventListener('submit', async (event) => {
  event.preventDefault();
  hideStatus();

  const settings = collectFormSettings();
  if (!settings.serverUrl || !settings.apiKey) {
    showStatus('请填写完整的服务器地址和 API Key', 'error');
    return;
  }

  saveBtn.disabled = true;
  try {
    await chrome.storage.local.set(settings);
    showStatus('设置已保存，打开 X 即可一键截图存推文。', 'success');
  } catch (err) {
    showStatus(`保存失败：${err.message}`, 'error');
  } finally {
    saveBtn.disabled = false;
  }
});

init();
