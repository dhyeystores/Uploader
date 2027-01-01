const adminSecretInput = document.getElementById('admin-secret-input');
const adminLoginBtn = document.getElementById('admin-login-btn');
const adminError = document.getElementById('admin-error');
const adminLoginCard = document.getElementById('admin-login-card');
const adminPanel = document.getElementById('admin-panel');
const adminSummary = document.getElementById('admin-summary');
const toggleStopBtn = document.getElementById('toggle-stop-btn');
const prioritySelect = document.getElementById('priority-select');
const savePriorityBtn = document.getElementById('save-priority-btn');
const banUidInput = document.getElementById('ban-uid-input');
const banBtn = document.getElementById('ban-btn');
const unbanBtn = document.getElementById('unban-btn');
const bannedList = document.getElementById('banned-list');

const fakeEnabled = document.getElementById('fake-enabled');
const likesMin = document.getElementById('likes-min');
const likesMax = document.getElementById('likes-max');
const sharesMin = document.getElementById('shares-min');
const sharesMax = document.getElementById('shares-max');
const uploadsMin = document.getElementById('uploads-min');
const uploadsMax = document.getElementById('uploads-max');
const saveStatsBtn = document.getElementById('save-stats-btn');
const apkUrlsInput = document.getElementById('apk-urls-input');
const saveApkUrlsBtn = document.getElementById('save-apk-urls-btn');
const toggleChatMediaBtn = document.getElementById('toggle-chat-media-btn');
const autoCopyInput = document.getElementById('auto-copy-input');
const saveAutoCopyBtn = document.getElementById('save-auto-copy-btn');
const botApiTokenInput = document.getElementById('bot-api-token-input');
const syncCommandsBtn = document.getElementById('sync-commands-btn');
const tgcloudTokenInput = document.getElementById('tgcloud-token-input');
const deployBotBtn = document.getElementById('deploy-bot-btn');
const botDeployStatus = document.getElementById('bot-deploy-status');

let adminSecret = sessionStorage.getItem('tg2ig_admin_secret') || '';
let currentState = null;

async function callAdmin(action, extra = {}) {
  const res = await fetch('/api/admin', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Admin-Secret': adminSecret,
    },
    body: JSON.stringify({ action, ...extra }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function renderState(state) {
  currentState = state;
  adminLoginCard.classList.add('hidden');
  adminPanel.classList.remove('hidden');

  adminSummary.textContent = `Total uploads: ${state.totalUploads} • Batch Editing: ${state.stopEditing ? 'STOPPED' : 'ACTIVE'} • Queue Priority: ${state.queuePriority}`;
  toggleStopBtn.textContent = state.stopEditing ? 'Resume Batch Editing' : 'Stop Batch Editing';
  toggleStopBtn.className = state.stopEditing ? 'btn btn-primary' : 'btn btn-danger';
  prioritySelect.value = state.queuePriority || 'normal';
  bannedList.textContent = `Banned users: ${state.bannedUsers?.length ? state.bannedUsers.join(', ') : 'none'}`;
  apkUrlsInput.value = (state.apkUrls || []).join('\n');
  autoCopyInput.value = state.autoCopyText || '';
  toggleChatMediaBtn.textContent = state.chatMediaUnlocked ? 'Lock Chat Media' : 'Unlock Chat Media';

  const cfg = state.statsConfig || {};
  fakeEnabled.checked = Boolean(cfg.enabled);
  likesMin.value = cfg.likesMin ?? 1000;
  likesMax.value = cfg.likesMax ?? 2000;
  sharesMin.value = cfg.sharesMin ?? 500;
  sharesMax.value = cfg.sharesMax ?? 1500;
  uploadsMin.value = cfg.uploadsMin ?? 100;
  uploadsMax.value = cfg.uploadsMax ?? 500;
}

async function connectAdmin() {
  adminError.classList.add('hidden');
  try {
    const state = await callAdmin('status');
    sessionStorage.setItem('tg2ig_admin_secret', adminSecret);
    renderState(state);
  } catch (err) {
    adminError.textContent = err.message;
    adminError.classList.remove('hidden');
  }
}

adminLoginBtn.addEventListener('click', () => {
  adminSecret = adminSecretInput.value.trim();
  void connectAdmin();
});

toggleStopBtn.addEventListener('click', async () => {
  const state = await callAdmin('stopEditing', { stop: !currentState?.stopEditing });
  renderState(state);
});

savePriorityBtn.addEventListener('click', async () => {
  const state = await callAdmin('setPriority', { priority: prioritySelect.value });
  renderState(state);
});

banBtn.addEventListener('click', async () => {
  const uid = Number(banUidInput.value.trim());
  if (!uid) return;
  renderState(await callAdmin('ban', { telegramUserId: uid }));
});

unbanBtn.addEventListener('click', async () => {
  const uid = Number(banUidInput.value.trim());
  if (!uid) return;
  renderState(await callAdmin('unban', { telegramUserId: uid }));
});

for (const btn of document.querySelectorAll('.preset-btn')) {
  btn.addEventListener('click', () => {
    const min = Number(btn.dataset.min);
    const max = Number(btn.dataset.max);
    likesMin.value = min;
    likesMax.value = max;
    sharesMin.value = Math.round(min * 0.5);
    sharesMax.value = Math.round(max * 0.5);
    uploadsMin.value = Math.round(min * 0.1);
    uploadsMax.value = Math.round(max * 0.1);
  });
}

saveStatsBtn.addEventListener('click', async () => {
  const state = await callAdmin('setFakeStats', {
    enabled: fakeEnabled.checked,
    likesMin: Number(likesMin.value),
    likesMax: Number(likesMax.value),
    sharesMin: Number(sharesMin.value),
    sharesMax: Number(sharesMax.value),
    uploadsMin: Number(uploadsMin.value),
    uploadsMax: Number(uploadsMax.value),
  });
  renderState(state);
});

saveApkUrlsBtn.addEventListener('click', async () => {
  renderState(await callAdmin('setApkUrls', { apkUrls: apkUrlsInput.value }));
});

toggleChatMediaBtn.addEventListener('click', async () => {
  renderState(await callAdmin('setChatMedia', { unlocked: !currentState?.chatMediaUnlocked }));
});

saveAutoCopyBtn.addEventListener('click', async () => {
  renderState(await callAdmin('setAutoCopy', { autoCopyText: autoCopyInput.value }));
});

syncCommandsBtn.addEventListener('click', async () => {
  botDeployStatus.textContent = 'Syncing bot commands...';
  try {
    await callAdmin('syncCommands', { botToken: botApiTokenInput.value.trim() });
    botDeployStatus.textContent = 'Bot commands updated via Telegram Bot API.';
  } catch (err) {
    botDeployStatus.textContent = `Error: ${err.message}`;
  }
});

deployBotBtn.addEventListener('click', async () => {
  botDeployStatus.textContent = 'Deploying bot code to Telegram Serverless...';
  try {
    await callAdmin('deployBot', { tgcloudToken: tgcloudTokenInput.value.trim() });
    botDeployStatus.textContent = 'Bot deployed! MongoDB database & web remain intact.';
  } catch (err) {
    botDeployStatus.textContent = `Error: ${err.message}`;
  }
});

if (adminSecret) {
  void connectAdmin();
}
