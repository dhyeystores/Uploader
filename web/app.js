const tabFeedBtn = document.getElementById('tab-feed-btn');
const tabProfileBtn = document.getElementById('tab-profile-btn');
const feedView = document.getElementById('feed-view');
const profileView = document.getElementById('profile-view');
const userSubtitle = document.getElementById('user-subtitle');

const feedGrid = document.getElementById('feed-grid');
const feedStatus = document.getElementById('feed-status');
const refreshFeedBtn = document.getElementById('refresh-feed-btn');
const filterTabs = document.querySelectorAll('.filter-tab');

const tgIdInput = document.getElementById('tg-id-input');
const switchIdBtn = document.getElementById('switch-id-btn');
const lockBtn = document.getElementById('lock-btn');
const igProfileCard = document.getElementById('ig-profile-card');
const igAvatar = document.getElementById('ig-avatar');
const igDisplayName = document.getElementById('ig-display-name');
const igHandle = document.getElementById('ig-handle');
const statUploads = document.getElementById('stat-uploads');
const statLikes = document.getElementById('stat-likes');
const statShares = document.getElementById('stat-shares');
const profileStatus = document.getElementById('profile-status');
const profileGrid = document.getElementById('profile-grid');

const pinModal = document.getElementById('pin-modal');
const pinModalDesc = document.getElementById('pin-modal-desc');
const pinInput = document.getElementById('pin-input');
const pinError = document.getElementById('pin-error');
const pinSubmitBtn = document.getElementById('pin-submit-btn');
const pinCancelBtn = document.getElementById('pin-cancel-btn');

const mediaModal = document.getElementById('media-modal');
const modalMediaBox = document.getElementById('modal-media-box');
const modalMediaTitle = document.getElementById('modal-media-title');
const modalMediaMeta = document.getElementById('modal-media-meta');
const modalLikeBtn = document.getElementById('modal-like-btn');
const modalShareBtn = document.getElementById('modal-share-btn');
const modalCloseBtn = document.getElementById('modal-close-btn');

const STORAGE_ID_KEY = 'cloud_media_target_id';
const STORAGE_PIN_PREFIX = 'cloud_media_pin_session_';
const PIN_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

const urlParams = new URLSearchParams(window.location.search);
const paramUid = Number(urlParams.get('uid') || urlParams.get('userId'));
const paramMediaId = urlParams.get('media');

let feedItems = [];
let profileItems = [];
let activeFeedFilter = 'all';
let activeTargetUserId =
  (Number.isSafeInteger(paramUid) && paramUid > 0 ? paramUid : null) ||
  Number(localStorage.getItem(STORAGE_ID_KEY)) ||
  null;
let enteredPinsByUser = new Map();
let activeModalItem = null;

function formatCount(n) {
  const num = Number(n || 0);
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
  return String(num);
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function shareUrlFor(item) {
  const base = `${window.location.origin}/?uid=${encodeURIComponent(item.telegramUserId)}`;
  return item.id ? `${base}&media=${encodeURIComponent(item.id)}` : base;
}

function getSavedPin(userId) {
  if (!userId) return null;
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

async function postJson(path, payload) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `HTTP ${res.status}`);
    err.parameters = data.parameters;
    throw err;
  }
  return data;
}

function renderMediaElement(item) {
  const mime = (item.mimeType || '').toLowerCase();
  const safeUrl = escapeHtml(item.url);
  if (mime.startsWith('image/')) {
    return `<img src="${safeUrl}" alt="${escapeHtml(item.filename)}" loading="lazy" />`;
  }
  if (mime.startsWith('video/')) {
    return `<video src="${safeUrl}" controls playsinline preload="metadata"></video>`;
  }
  return '<span class="preview-icon">📄</span>';
}

async function handleInteract(item, type, btnEl) {
  try {
    const res = await postJson('/api/interact', { mediaId: item.id, type });
    item.likes = res.likes;
    item.shares = res.shares;
    if (btnEl) {
      btnEl.textContent =
        type === 'like' ? `❤️ ${formatCount(res.likes)}` : `🔗 ${formatCount(res.shares)}`;
    }
    if (type === 'share') {
      const link = shareUrlFor(item);
      if (navigator.share) {
        await navigator.share({ title: item.filename, url: link }).catch(() => {});
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(link);
        if (btnEl) btnEl.textContent = 'Copied Link!';
      }
    }
  } catch {
    // ignore transient error
  }
}

function openMediaModal(item) {
  activeModalItem = item;
  modalMediaBox.innerHTML = renderMediaElement(item);
  modalMediaTitle.textContent = item.filename;
  modalMediaMeta.textContent = `${item.sizeFormatted || ''} • ${item.mimeType || ''}`;
  modalLikeBtn.textContent = `❤️ ${formatCount(item.likes)}`;
  modalShareBtn.textContent = `🔗 Share (${formatCount(item.shares)})`;
  mediaModal.classList.remove('hidden');
}

function switchTab(tab) {
  const isFeed = tab === 'feed';
  feedView.classList.toggle('hidden', !isFeed);
  profileView.classList.toggle('hidden', isFeed);
  tabFeedBtn.classList.toggle('btn-primary', isFeed);
  tabFeedBtn.classList.toggle('btn-secondary', !isFeed);
  tabProfileBtn.classList.toggle('btn-primary', !isFeed);
  tabProfileBtn.classList.toggle('btn-secondary', isFeed);
  userSubtitle.textContent = isFeed ? 'Public Reels & Media Feed' : 'Instagram-Style User Profile';
}

function renderFeed() {
  const filtered = feedItems.filter((item) => {
    const mime = (item.mimeType || '').toLowerCase();
    if (activeFeedFilter === 'video') return mime.startsWith('video/');
    if (activeFeedFilter === 'image') return mime.startsWith('image/');
    return true;
  });

  if (filtered.length === 0) {
    feedGrid.innerHTML = '<div class="empty">No media in the public feed yet.</div>';
    return;
  }

  feedGrid.innerHTML = filtered
    .map((item, idx) => {
      const uploader = item.username
        ? `@${item.username}`
        : item.firstName || `User ${item.telegramUserId}`;
      const meta = [item.sizeFormatted, item.mimeType].filter(Boolean).join(' • ');
      return `
        <article class="card">
          <div class="preview" data-idx="${idx}">${renderMediaElement(item)}</div>
          <div class="card-body">
            <button class="uploader-link" type="button" data-uid="${item.telegramUserId}">${escapeHtml(uploader)}</button>
            <div class="filename">${escapeHtml(item.filename)}</div>
            <div class="meta">${escapeHtml(meta)}</div>
            <div class="actions">
              <button class="btn btn-secondary like-btn" type="button" data-idx="${idx}">❤️ ${formatCount(item.likes)}</button>
              <button class="btn btn-primary share-btn" type="button" data-idx="${idx}">🔗 ${formatCount(item.shares)}</button>
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  for (const el of feedGrid.querySelectorAll('.preview')) {
    el.addEventListener('click', () => openMediaModal(filtered[Number(el.dataset.idx)]));
  }
  for (const el of feedGrid.querySelectorAll('.uploader-link')) {
    el.addEventListener('click', () => {
      activeTargetUserId = Number(el.dataset.uid);
      localStorage.setItem(STORAGE_ID_KEY, String(activeTargetUserId));
      switchTab('profile');
      void loadProfile();
    });
  }
  for (const el of feedGrid.querySelectorAll('.like-btn')) {
    el.addEventListener('click', () => void handleInteract(filtered[Number(el.dataset.idx)], 'like', el));
  }
  for (const el of feedGrid.querySelectorAll('.share-btn')) {
    el.addEventListener('click', () => void handleInteract(filtered[Number(el.dataset.idx)], 'share', el));
  }
}

async function loadPublicFeed() {
  feedStatus.textContent = 'Loading public feed…';
  feedStatus.classList.remove('hidden');
  try {
    const data = await postJson('/api/getPublicFeed', { limit: 60 });
    feedStatus.classList.add('hidden');
    feedItems = Array.isArray(data.items) ? data.items : [];
    renderFeed();
    if (paramMediaId) {
      const target = feedItems.find((x) => String(x.id) === String(paramMediaId));
      if (target) openMediaModal(target);
    }
  } catch (err) {
    feedStatus.textContent = `Failed to load feed: ${err.message}`;
  }
}

function renderProfileGrid() {
  if (profileItems.length === 0) {
    profileGrid.innerHTML = '<div class="empty">No uploads found for this profile.</div>';
    return;
  }
  profileGrid.innerHTML = profileItems
    .map((item, idx) => {
      return `
        <div class="ig-tile" data-idx="${idx}">
          ${renderMediaElement(item)}
          <span class="ig-tile-badge">❤️ ${formatCount(item.likes)}</span>
        </div>
      `;
    })
    .join('');

  for (const tile of profileGrid.querySelectorAll('.ig-tile')) {
    tile.addEventListener('click', () => openMediaModal(profileItems[Number(tile.dataset.idx)]));
  }
}

async function loadProfile() {
  if (!activeTargetUserId) {
    igProfileCard.classList.add('hidden');
    profileStatus.textContent = 'Enter a Telegram User ID above to view their Instagram-style profile.';
    profileStatus.classList.remove('hidden');
    profileGrid.innerHTML = '';
    return;
  }

  tgIdInput.value = String(activeTargetUserId);
  profileStatus.textContent = 'Loading profile…';
  profileStatus.classList.remove('hidden');

  const payload = { telegramUserId: activeTargetUserId };
  const savedPin = getSavedPin(activeTargetUserId);
  if (savedPin) payload.pin = savedPin;

  try {
    const res = await postJson('/api/getMyMedia', payload);
    profileStatus.classList.add('hidden');
    igProfileCard.classList.remove('hidden');
    lockBtn.classList.toggle('hidden', !res.hasPin);

    const displayName = res.user?.username
      ? `@${res.user.username}`
      : res.user?.first_name || `User ${activeTargetUserId}`;
    igDisplayName.textContent = displayName;
    igHandle.textContent = `Telegram ID: ${activeTargetUserId}`;
    igAvatar.textContent = displayName.replace('@', '').slice(0, 2).toUpperCase();

    statUploads.textContent = formatCount(res.stats?.uploads ?? res.items.length);
    statLikes.textContent = formatCount(res.stats?.likes ?? 0);
    statShares.textContent = formatCount(res.stats?.shares ?? 0);

    profileItems = Array.isArray(res.items) ? res.items : [];
    const activePin = enteredPinsByUser.get(activeTargetUserId);
    if (res.hasPin && activePin) {
      savePinSession(activeTargetUserId, activePin);
    }
    renderProfileGrid();
  } catch (err) {
    const isPinReq =
      err.parameters?.code === 'PIN_REQUIRED' || String(err.message || '').includes('PIN required');
    const isBadPin =
      err.parameters?.code === 'INVALID_PIN' || String(err.message || '').includes('Incorrect PIN');
    if (isPinReq || isBadPin) {
      clearPinSession(activeTargetUserId);
      profileStatus.classList.add('hidden');
      igProfileCard.classList.add('hidden');
      profileGrid.innerHTML = '<div class="empty">🔒 Profile is PIN protected.</div>';
      pinInput.value = '';
      pinError.classList.add('hidden');
      pinModalDesc.textContent = isBadPin
        ? 'Incorrect PIN. Please try again.'
        : `Enter PIN for ID ${activeTargetUserId} (saved for 7 days).`;
      pinModal.classList.remove('hidden');
      pinInput.focus();
      return;
    }
    profileStatus.textContent = `Error: ${err.message}`;
  }
}

tabFeedBtn.addEventListener('click', () => switchTab('feed'));
tabProfileBtn.addEventListener('click', () => {
  switchTab('profile');
  void loadProfile();
});
refreshFeedBtn.addEventListener('click', () => void loadPublicFeed());

for (const tab of filterTabs) {
  tab.addEventListener('click', () => {
    activeFeedFilter = tab.dataset.type || 'all';
    for (const t of filterTabs) {
      t.classList.toggle('btn-primary', t === tab);
      t.classList.toggle('btn-secondary', t !== tab);
    }
    renderFeed();
  });
}

switchIdBtn.addEventListener('click', () => {
  const parsed = Number(tgIdInput.value.trim());
  if (!Number.isSafeInteger(parsed) || parsed <= 0) return;
  activeTargetUserId = parsed;
  localStorage.setItem(STORAGE_ID_KEY, String(parsed));
  void loadProfile();
});

lockBtn.addEventListener('click', () => {
  clearPinSession(activeTargetUserId);
  void loadProfile();
});

pinSubmitBtn.addEventListener('click', () => {
  const pin = pinInput.value.trim();
  if (!/^\d{4,8}$/.test(pin)) {
    pinError.textContent = 'PIN must be 4 to 8 digits.';
    pinError.classList.remove('hidden');
    return;
  }
  enteredPinsByUser.set(activeTargetUserId, pin);
  pinModal.classList.add('hidden');
  void loadProfile();
});

pinCancelBtn.addEventListener('click', () => pinModal.classList.add('hidden'));
modalCloseBtn.addEventListener('click', () => mediaModal.classList.add('hidden'));
modalLikeBtn.addEventListener('click', () => {
  if (activeModalItem) void handleInteract(activeModalItem, 'like', modalLikeBtn);
});
modalShareBtn.addEventListener('click', () => {
  if (activeModalItem) void handleInteract(activeModalItem, 'share', modalShareBtn);
});

if (window.Telegram?.WebApp) {
  window.Telegram.WebApp.ready();
  window.Telegram.WebApp.expand();
}

// Default: Public Feed, unless ?uid= is explicitly passed without ?media=
if (Number.isSafeInteger(paramUid) && paramUid > 0 && !paramMediaId) {
  switchTab('profile');
  void loadProfile();
} else {
  switchTab('feed');
  void loadPublicFeed();
}
