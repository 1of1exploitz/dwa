const statusMessage = document.querySelector('#statusMessage');
const purchaseSection = document.querySelector('#purchase');
const generatedKeyEl = document.querySelector('#generatedKey');
const purchaseStatusEl = document.querySelector('#purchaseStatus');
const redeemInput = document.querySelector('#redeemInput');
const purchaseButton = document.querySelector('#purchaseButton');
const redeemButton = document.querySelector('#redeemButton');
const executorSection = document.querySelector('#executor');
const whitelistSection = document.querySelector('#whitelist');
const sidebarStatus = document.querySelector('#sidebarStatus');
const executorUsernameField = document.querySelector('#executorUsername');
const executorApiHost = document.querySelector('#executorApiHost');
const usernameInput = document.querySelector('#usernameInput');
const checkButton = document.querySelector('#checkButton');
const executeButton = document.querySelector('#executeButton');
const clearButton = document.querySelector('#clearButton');
const executorMessage = document.querySelector('#executorMessage');
const editorContainer = document.querySelector('#editorContainer');
const navItems = Array.from(document.querySelectorAll('.nav-item'));

let currentUsername = '';
let currentKey = null;
let editor = null;

function setStatus(text, isError = false) {
  statusMessage.textContent = text;
  statusMessage.style.color = isError ? '#fca5a5' : '#cbd5e1';
}

function setPurchaseStatus(text, isError = false) {
  purchaseStatusEl.textContent = text;
  purchaseStatusEl.style.color = isError ? '#fca5a5' : '#cbd5e1';
}

function updateSidebarStatus(text) {
  sidebarStatus.textContent = text;
}

function updateExecutorHeader() {
  executorApiHost.textContent = API_BASE;
}

function setVisibleSection(target) {
  navItems.forEach((button) => {
    button.classList.toggle('active', button.dataset.target === target);
  });

  document.querySelectorAll('section.panel').forEach((section) => {
    section.classList.toggle('active-panel', section.id === target);
    section.classList.toggle('hidden-panel', section.id !== target);
  });
}

async function getJson(path) {
  const response = await fetch(`${API_BASE}${path}`);
  return response.json();
}

async function postJson(path, body) {
  const response = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return response.json();
}

async function validateKey(key) {
  if (!key) return false;
  try {
    const data = await getJson(`/keys/validate?key=${encodeURIComponent(key)}`);
    return data.valid === true;
  } catch (err) {
    return false;
  }
}

function saveKey(key) {
  currentKey = key;
  localStorage.setItem('divine_redeemed_key', key);
  updateSidebarStatus('Key active');
}

function clearKey() {
  currentKey = null;
  localStorage.removeItem('divine_redeemed_key');
  updateSidebarStatus('Key required');
}

async function refreshAccessStatus() {
  const storedKey = localStorage.getItem('divine_redeemed_key');
  if (!storedKey) {
    clearKey();
    setPurchaseStatus('Buy or redeem a key to continue.');
    return;
  }

  setPurchaseStatus('Validating stored key...');
  const valid = await validateKey(storedKey);
  if (valid) {
    saveKey(storedKey);
    generatedKeyEl.textContent = storedKey;
    setPurchaseStatus('Key is valid. Access granted.');
    whitelistSection.classList.remove('hidden-panel');
  } else {
    clearKey();
    setPurchaseStatus('Stored key is invalid. Purchase or redeem a key.');
    whitelistSection.classList.add('hidden-panel');
    executorSection.classList.add('hidden-panel');
  }
}

async function purchaseKey() {
  setPurchaseStatus('Generating purchase key...', false);
  try {
    const result = await postJson('/keys/purchase', {});
    if (result.success) {
      generatedKeyEl.textContent = result.key;
      setPurchaseStatus('Key generated. Copy it and redeem below.');
    } else {
      setPurchaseStatus(result.error || 'Unable to generate key.', true);
    }
  } catch (err) {
    setPurchaseStatus('Unable to contact the API. Check backend host.', true);
  }
}

async function redeemKey() {
  const key = redeemInput.value.trim();
  if (!key) {
    setPurchaseStatus('Enter a key to redeem.', true);
    return;
  }

  setPurchaseStatus('Redeeming key...', false);
  try {
    const result = await postJson('/keys/redeem', { key });
    if (result.success) {
      saveKey(key);
      generatedKeyEl.textContent = key;
      setPurchaseStatus('Key redeemed successfully. Access unlocked.');
      whitelistSection.classList.remove('hidden-panel');
    } else {
      setPurchaseStatus(result.error || 'Key redemption failed.', true);
    }
  } catch (err) {
    setPurchaseStatus('Unable to contact the API. Check backend host.', true);
  }
}

async function checkWhitelist(username) {
  if (!currentKey) {
    setStatus('Redeem a valid key first.', true);
    return;
  }

  if (!username) {
    setStatus('Enter a Roblox username.', true);
    return;
  }

  setStatus('Checking whitelist status...', false);
  try {
    const data = await getJson(`/check-user?username=${encodeURIComponent(username)}`);
    if (data.allowed) {
      currentUsername = username;
      executorUsernameField.textContent = username;
      executorSection.classList.remove('hidden-panel');
      setStatus(`${username} is whitelisted. Executor unlocked.`, false);
    } else {
      setStatus(`${username} is not whitelisted.`, true);
    }
  } catch (err) {
    setStatus('Unable to contact the API. Verify backend host and network.', true);
  }
}

async function queueScript() {
  if (!currentKey) {
    setExecutorStatus('Redeem a key to access the executor.', true);
    return;
  }

  if (!currentUsername) {
    setExecutorStatus('Check whitelist with a username first.', true);
    return;
  }

  const script = editor.getValue();
  if (!script.trim()) {
    setExecutorStatus('Script cannot be empty.', true);
    return;
  }

  setExecutorStatus('Queueing script...', false);
  try {
    const result = await postJson('/script-queue', {
      username: currentUsername,
      script,
    });
    if (result.success) {
      setExecutorStatus('Script queued successfully. Roblox will fetch it soon.', false);
      editor.setValue('');
    } else {
      setExecutorStatus(result.error || 'Failed to queue script.', true);
    }
  } catch (err) {
    setExecutorStatus('Unable to submit script. Check API connectivity.', true);
  }
}

function initMonaco() {
  require.config({ paths: { vs: 'https://cdn.jsdelivr.net/npm/monaco-editor@0.39.0/min/vs' } });
  require(['vs/editor/editor.main'], () => {
    editor = monaco.editor.create(editorContainer, {
      value: '-- Start writing your Lua script here.\n-- Example:\n-- local player = game.Players.LocalPlayer\n-- print(player.Name)\n',
      language: 'lua',
      theme: 'vs-dark',
      fontSize: 15,
      minimap: { enabled: false },
      automaticLayout: true,
      scrollBeyondLastLine: false,
      renderLineHighlight: 'all',
      roundedSelection: false,
    });
  });
}

purchaseButton.addEventListener('click', purchaseKey);
redeemButton.addEventListener('click', redeemKey);
checkButton.addEventListener('click', () => {
  checkWhitelist(usernameInput.value.trim());
});
executeButton.addEventListener('click', queueScript);
clearButton.addEventListener('click', () => {
  if (editor) {
    editor.setValue('');
  }
  setExecutorStatus('Editor cleared.', false);
});

navItems.forEach((item) => {
  item.addEventListener('click', () => setVisibleSection(item.dataset.target));
});

document.querySelector('#refreshKeyButton').addEventListener('click', refreshAccessStatus);

window.addEventListener('DOMContentLoaded', async () => {
  updateExecutorHeader();
  await refreshAccessStatus();
  initMonaco();
  setVisibleSection('purchase');
});
