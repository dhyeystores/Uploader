const mediaGrid = document.getElementById('media-grid');
const searchInput = document.getElementById('search-input');
const countBadge = document.getElementById('count-badge');
const userSubtitle = document.getElementById('user-subtitle');
const statusBanner = document.getElementById('status-banner');
const refreshBtn = document.getElementById('refresh-btn');
const tgIdInput = document.getElementById('tg-id-input');
const switchIdBtn = document.getElementById('switch-id-btn');
const myIdBtn = document.getElementById('my-id-btn');
const lockBtn = document.getElementById('lock-btn');

const pinModal = document.getElementById('pin-modal');
const pinModalTitle = document.getElementById('pin-modal-title');
const pinModalDesc = document.getElementById('pin-modal-desc');
const pinInput = document.getElementById('pin-input');
const pinError = document.getElementById('pin-error');
const pinSubmitBtn = document.getElementById('pin-submit-btn');
const pinCancelBtn = document.getElementById('pin-cancel-btn');

const STORAGE_ID_KEY = 'cloud_media_target_id';
const STORAGE_CACHE_PREFIX = 'cloud_media_cache_';
const STORAGE_PIN_PREFIX = 'cloud_media_pin_session_';
const PIN_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

const DEMO_ITEMS = [
  {
    id: 1,
    telegramUserId: 123456789,
    url: 'https://media-hosting.dhyeyp254.workers.dev/1798773097514_b6c9er.txt',
    filename: 'test.txt',
    sizeFormatted: '5 B',
    mimeType: 'text/plain',
    createdAt: new Date().toISOString(),
  },
];

const urlParams = new URLSearchParams(window.location.search);
const paramUid = Number(urlParams.get('uid') || urlParams.get('userId'));

let allItems = [];
let ownTelegramUserId = null;
let activeTargetUserId =
  (Number.isSafeInteger(paramUid) && paramUid > 0 ? paramUid : null) ||
  Number(localStorage.getItem(STORAGE_ID_KEY)) ||
  null;
if (Number.isSafeInteger(paramUid) && paramUid > 0) {
  localStorage.setItem(STORAGE_ID_KEY, String(paramUid));
}
let enteredPinsByUser = new Map();
let currentHasPin = false;

function isTelegramRuntime() {
  const tg = window.Telegram?.WebApp;
  return Boolean(tg && tg.initData && tg.Serverless);
}

function showStatus(text) {
  statusBanner.textContent = text;
  statusBanner.classList.remove('hidden');
}

function hideStatus() {
  statusBanner.classList.add('hidden');
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function renderPreview(item) {
  const mime = (item.mimeType || '').toLowerCase();
  const safeUrl = escapeHtml(item.url);
  if (mime.startsWith('image/')) {
    return `<img src="${safeUrl}" alt="${escapeHtml(item.filename)}" loading="lazy" />`;
  }
  if (mime.startsWith('video/')) {
    return `<video src="${safeUrl}" controls preload="metadata"></video>`;
  }
  return '<span class="preview-icon">📄</span>';
}

function renderItems(items) {
  countBadge.textContent = `${items.length} file${items.length === 1 ? '' : 's'}`;
  if (items.length === 0) {
    mediaGrid.innerHTML =
      '<div class="empty">No uploaded media found for this Telegram ID.</div>';
    return;
  }

  mediaGrid.innerHTML = items
    .map((item) => {
      const dateLabel = item.createdAt ? new Date(item.createdAt).toLocaleString() : '';
      const metaParts = [item.sizeFormatted, item.mimeType, dateLabel].filter(Boolean);
      return `
        <article class="card">
          <div class="preview">${renderPreview(item)}</div>
          <div class="card-body">
            <div class="filename">${escapeHtml(item.filename)}</div>
            <div class="meta">${escapeHtml(metaParts.join(' • '))}</div>
            <div class="url-text">${escapeHtml(item.url)}</div>
            <div class="actions">
              <a class="btn btn-primary" href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">Open</a>
              <button class="btn btn-secondary copy-btn" type="button" data-url="${escapeHtml(item.url)}">Copy URL</button>
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  for (const btn of mediaGrid.querySelectorAll('.copy-btn')) {
    btn.addEventListener('click', async () => {
      const url = btn.getAttribute('data-url');
      if (!url) return;
      await navigator.clipboard.writeText(url);
      btn.textContent = 'Copied!';
      setTimeout(() => {
        btn.textContent = 'Copy URL';
      }, 1500);
    });
  }
}

function applyFilter() {
  const q = searchInput.value.trim().toLowerCase();
  if (!q) {
    renderItems(allItems);
    return;
  }
  const filtered = allItems.filter((item) =>
    [item.filename, item.mimeType, item.url].some((v) => String(v || '').toLowerCase().includes(q)),
  );
  renderItems(filtered);
}

function updatePinButtons(hasPin) {
  currentHasPin = hasPin;
  lockBtn.classList.toggle('hidden', !hasPin);
}

function openPinModal(message = '') {
  pinInput.value = '';
  pinError.classList.add('hidden');
  pinError.textContent = '';
  pinModalTitle.textContent = 'Enter Security PIN';
  pinModalDesc.textContent = message || `Telegram ID ${activeTargetUserId} is protected by a PIN.`;
  pinModal.classList.remove('hidden');
  pinInput.focus();
}

function closePinModal() {
  pinModal.classList.add('hidden');
}

async function callServerApi(endpoint, payload) {
  if (isTelegramRuntime()) {
    return new Promise((resolve, reject) => {
      window.Telegram.WebApp.Serverless.call(endpoint, payload, (err, result) => {
        if (err) {
          const error = new Error(err.message || 'Request failed');
          error.parameters = err.parameters;
          reject(error);
          return;
        }
        resolve(result);
      });
    });
  }

  const res = await fetch(`/api/${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(data.error || `HTTP ${res.status}`);
    error.parameters = data.parameters;
    throw error;
  }
  return data;
}

function readLocalCache(userId) {
  try {
    const raw = localStorage.getItem(`${STORAGE_CACHE_PREFIX}${userId}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeLocalCache(userId, items) {
  try {
    localStorage.setItem(`${STORAGE_CACHE_PREFIX}${userId}`, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

function getSavedPin(userId) {
  if (enteredPinsByUser.has(userId)) return enteredPinsByUser.get(userId);
  try {
    const raw = localStorage.getItem(`${STORAGE_PIN_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.pin && Date.now() - Number(parsed.verifiedAt || 0) < PIN_SESSION_TTL_MS) {
      enteredPinsByUser.set(userId, parsed.pin);
      return parsed.pin;
    }
    localStorage.removeItem(`${STORAGE_PIN_PREFIX}${userId}`);
  } catch {
    // ignore
  }
  return null;
}

function savePinSession(userId, pin) {
  enteredPinsByUser.set(userId, pin);
  try {
    localStorage.setItem(
      `${STORAGE_PIN_PREFIX}${userId}`,
      JSON.stringify({ pin, verifiedAt: Date.now() }),
    );
  } catch {
    // ignore
  }
}

function clearPinSession(userId) {
  enteredPinsByUser.delete(userId);
  try {
    localStorage.removeItem(`${STORAGE_PIN_PREFIX}${userId}`);
  } catch {
    // ignore
  }
}

async function loadMedia() {
  hideStatus();
  const cached = activeTargetUserId ? readLocalCache(activeTargetUserId) : null;
  if (Array.isArray(cached) && !currentHasPin) {
    allItems = cached;
    applyFilter();
    showStatus('Showing locally stored URLs • Syncing with MongoDB…');
  } else {
    showStatus('Fetching uploaded media…');
  }

  const payload = {};
  if (activeTargetUserId) {
    payload.telegramUserId = activeTargetUserId;
    const cachedPin = getSavedPin(activeTargetUserId);
    if (cachedPin) payload.pin = cachedPin;
  }

  try {
    const result = await callServerApi('getMyMedia', payload);
    hideStatus();
    const user = result?.user || {};
    ownTelegramUserId = user.id || ownTelegramUserId;
    activeTargetUserId = result?.targetUserId || ownTelegramUserId;
    tgIdInput.value = String(activeTargetUserId);
    myIdBtn.classList.toggle('hidden', !ownTelegramUserId || activeTargetUserId === ownTelegramUserId);

    const isOwn = activeTargetUserId === ownTelegramUserId;
    const name = user.username ? `@${user.username}` : user.first_name || 'Telegram User';
    userSubtitle.textContent = isOwn
      ? `${name} • ID: ${activeTargetUserId}`
      : `Viewing ID: ${activeTargetUserId} (Signed in as ${name})`;

    updatePinButtons(Boolean(result?.hasPin));

    allItems = Array.isArray(result?.items) ? result.items : [];
    const activePin = enteredPinsByUser.get(activeTargetUserId);
    if (result?.hasPin && activePin) {
      savePinSession(activeTargetUserId, activePin);
    }
    writeLocalCache(activeTargetUserId, allItems);
    applyFilter();
  } catch (err) {
    const isPinRequired =
      err.parameters?.code === 'PIN_REQUIRED' || String(err.message || '').includes('PIN required');
    const isInvalidPin =
      err.parameters?.code === 'INVALID_PIN' || String(err.message || '').includes('Incorrect PIN');
    if (isPinRequired || isInvalidPin) {
      activeTargetUserId = err.parameters?.targetUserId || activeTargetUserId;
      clearPinSession(activeTargetUserId);
      localStorage.removeItem(`${STORAGE_CACHE_PREFIX}${activeTargetUserId}`);
      updatePinButtons(true);
      allItems = [];
      mediaGrid.innerHTML = '<div class="empty">🔒 Protected by PIN. Enter PIN to unlock.</div>';
      countBadge.textContent = 'Locked';
      hideStatus();
      openPinModal(isInvalidPin ? 'Incorrect PIN. Please try again.' : '');
      return;
    }
    if (Array.isArray(cached) && !currentHasPin) {
      showStatus('Offline / API unreachable — showing locally stored URLs.');
      return;
    }
    showStatus(`Failed to load media: ${err.message || 'Start local server with "npm run web"'}`);
  }
}

async function handlePinSubmit() {
  const pin = pinInput.value.trim();
  if (!/^\d{4,8}$/.test(pin)) {
    pinError.textContent = 'PIN must be 4 to 8 digits.';
    pinError.classList.remove('hidden');
    return;
  }

  enteredPinsByUser.set(activeTargetUserId, pin);
  closePinModal();
  await loadMedia();
}

switchIdBtn.addEventListener('click', () => {
  const parsed = Number(tgIdInput.value.trim());
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    showStatus('Please enter a valid positive Telegram User ID.');
    return;
  }
  activeTargetUserId = parsed;
  localStorage.setItem(STORAGE_ID_KEY, String(parsed));
  loadMedia();
});

myIdBtn.addEventListener('click', () => {
  if (!ownTelegramUserId) return;
  activeTargetUserId = ownTelegramUserId;
  localStorage.setItem(STORAGE_ID_KEY, String(ownTelegramUserId));
  loadMedia();
});

lockBtn.addEventListener('click', () => {
  clearPinSession(activeTargetUserId);
  void loadMedia();
});
pinSubmitBtn.addEventListener('click', () => {
  void handlePinSubmit();
});
pinCancelBtn.addEventListener('click', closePinModal);
pinInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') void handlePinSubmit();
});

if (window.Telegram?.WebApp) {
  window.Telegram.WebApp.ready();
  window.Telegram.WebApp.expand();
}

searchInput.addEventListener('input', applyFilter);
refreshBtn.addEventListener('click', loadMedia);
loadMedia();
