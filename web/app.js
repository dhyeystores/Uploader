const mainHeader = document.getElementById('main-header');
const userSubtitle = document.getElementById('user-subtitle');
const refreshBtn = document.getElementById('refresh-btn');

const feedView = document.getElementById('feed-view');
const reelsView = document.getElementById('reels-view');
const profileView = document.getElementById('profile-view');

const navFeed = document.getElementById('nav-feed');
const navReels = document.getElementById('nav-reels');
const navUpload = document.getElementById('nav-upload');
const navProfile = document.getElementById('nav-profile');
const reelsBadge = document.getElementById('reels-badge');

const feedGrid = document.getElementById('feed-grid');
const feedStatus = document.getElementById('feed-status');
const feedSentinel = document.getElementById('feed-sentinel');
const filterChips = document.querySelectorAll('.filter-chip');

const reelsStatus = document.getElementById('reels-status');
const reelsTrack = document.getElementById('reels-track');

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

const uploadModal = document.getElementById('upload-modal');
const uploadUidInput = document.getElementById('upload-uid-input');
const uploadFileInput = document.getElementById('upload-file-input');
const uploadProgressWrap = document.getElementById('upload-progress-wrap');
const uploadProgress = document.getElementById('upload-progress');
const uploadProgressLabel = document.getElementById('upload-progress-label');
const uploadError = document.getElementById('upload-error');
const uploadSubmitBtn = document.getElementById('upload-submit-btn');
const uploadCancelBtn = document.getElementById('upload-cancel-btn');

const STORAGE_ID_KEY = 'cloud_media_target_id';
const STORAGE_PIN_PREFIX = 'cloud_media_pin_session_';
const PIN_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MEDIA_HOSTING_UPLOAD_URL = 'https://media-hosting.dhyeyp254.workers.dev/api/upload';
const MEDIA_HOSTING_API_KEY = 'ct_dev_588398c191e82aa6e26f21175b365d48';
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const PAGE_SIZE = 15;

const urlParams = new URLSearchParams(window.location.search);
const paramUid = Number(urlParams.get('uid') || urlParams.get('userId'));
const paramMediaId = urlParams.get('media');

let feedItems = [];
let feedOffset = 0;
let feedHasMore = true;
let isLoadingFeed = false;
let activeFeedFilter = 'all';
let activeTab = 'feed';
let profileItems = [];
let activeTargetUserId =
  (Number.isSafeInteger(paramUid) && paramUid > 0 ? paramUid : null) ||
  Number(localStorage.getItem(STORAGE_ID_KEY)) ||
  null;
let enteredPinsByUser = new Map();
let activeModalItem = null;
const preloadedUrls = new Set();
let lastScrollY = window.scrollY;

function refreshIcons() {
  if (window.lucide) {
    window.lucide.createIcons();
  }
}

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

function preloadMediaBatch(items, startIndex = 0, count = 4) {
  for (let i = startIndex; i < Math.min(items.length, startIndex + count); i++) {
    const item = items[i];
    if (!item?.url || preloadedUrls.has(item.url)) continue;
    preloadedUrls.add(item.url);
    const mime = (item.mimeType || '').toLowerCase();
    if (mime.startsWith('image/')) {
      const img = new Image();
      img.src = item.url;
    } else if (mime.startsWith('video/')) {
      fetch(item.url, { mode: 'no-cors' }).catch(() => {});
    }
  }
}

function isAnyModalOpen() {
  return (
    !pinModal.classList.contains('hidden') ||
    !mediaModal.classList.contains('hidden') ||
    !uploadModal.classList.contains('hidden')
  );
}

window.addEventListener(
  'scroll',
  () => {
    if (isAnyModalOpen() || activeTab === 'reels') {
      mainHeader.classList.remove('header-hidden');
      return;
    }
    const y = window.scrollY;
    if (y > lastScrollY && y > 64) {
      mainHeader.classList.add('header-hidden');
    } else if (y < lastScrollY) {
      mainHeader.classList.remove('header-hidden');
    }
    lastScrollY = Math.max(0, y);
  },
  { passive: true },
);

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

function renderMediaElement(item, autoplay = false) {
  const mime = (item.mimeType || '').toLowerCase();
  const safeUrl = escapeHtml(item.url);
  if (mime.startsWith('image/')) {
    return `<img src="${safeUrl}" alt="${escapeHtml(item.filename)}" loading="lazy" />`;
  }
  if (mime.startsWith('video/')) {
    return `<video src="${safeUrl}" controls playsinline ${autoplay ? 'loop muted' : ''} preload="metadata"></video>`;
  }
  return '<div class="empty">File preview unavailable</div>';
}

async function handleInteract(item, type, countSpan) {
  try {
    const res = await postJson('/api/interact', { mediaId: item.id, type });
    item.likes = res.likes;
    item.shares = res.shares;
    if (countSpan) {
      countSpan.textContent = formatCount(type === 'like' ? res.likes : res.shares);
    }
    if (type === 'share') {
      const link = shareUrlFor(item);
      if (navigator.share) {
        await navigator.share({ title: item.filename, url: link }).catch(() => {});
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(link);
      }
    }
  } catch {
    // ignore transient errors
  }
}

function openMediaModal(item, list = feedItems, idx = 0) {
  activeModalItem = item;
  preloadMediaBatch(list, idx + 1, 3);
  modalMediaBox.innerHTML = renderMediaElement(item);
  modalMediaTitle.textContent = item.filename;
  modalMediaMeta.textContent = `${item.sizeFormatted || ''} • ${item.mimeType || ''}`;
  modalLikeBtn.textContent = `Like (${formatCount(item.likes)})`;
  modalShareBtn.textContent = `Share (${formatCount(item.shares)})`;
  mediaModal.classList.remove('hidden');
}

function switchTab(tab) {
  activeTab = tab;
  mainHeader.classList.remove('header-hidden');

  feedView.classList.toggle('hidden', tab !== 'feed');
  reelsView.classList.toggle('hidden', tab !== 'reels');
  profileView.classList.toggle('hidden', tab !== 'profile');

  navFeed.setAttribute('aria-current', tab === 'feed' ? 'page' : 'false');
  navReels.setAttribute('aria-current', tab === 'reels' ? 'page' : 'false');
  navProfile.setAttribute('aria-current', tab === 'profile' ? 'page' : 'false');

  userSubtitle.textContent =
    tab === 'feed' ? 'Public feed' : tab === 'reels' ? 'Reels' : 'User profile';

  if (tab === 'reels') renderReels();
}

function createFeedCard(item, idx, list) {
  const uploader = item.username
    ? `@${item.username}`
    : item.firstName || `User ${item.telegramUserId}`;
  const initials = uploader.replace('@', '').slice(0, 2).toUpperCase();
  const meta = [item.sizeFormatted, item.mimeType].filter(Boolean).join(' • ');

  const card = document.createElement('article');
  card.className = 'card';
  card.innerHTML = `
    <div class="card-header">
      <button class="uploader-link" type="button">
        <span class="uploader-dot">${escapeHtml(initials)}</span>
        <span>${escapeHtml(uploader)}</span>
      </button>
      <span class="meta">${escapeHtml(item.sizeFormatted || '')}</span>
    </div>
    <div class="preview">${renderMediaElement(item)}</div>
    <div class="card-body">
      <div class="filename">${escapeHtml(item.filename)}</div>
      <div class="meta">${escapeHtml(meta)}</div>
      <div class="actions">
        <button class="action-pill like-btn" type="button">
          <i data-lucide="heart"></i>
          <span class="like-count">${formatCount(item.likes)}</span>
        </button>
        <button class="action-pill share-btn" type="button">
          <i data-lucide="share-2"></i>
          <span class="share-count">${formatCount(item.shares)}</span>
        </button>
      </div>
    </div>
  `;

  card.querySelector('.uploader-link').addEventListener('click', () => {
    activeTargetUserId = item.telegramUserId;
    localStorage.setItem(STORAGE_ID_KEY, String(activeTargetUserId));
    switchTab('profile');
    void loadProfile();
  });

  const likeBtn = card.querySelector('.like-btn');
  const likeCount = card.querySelector('.like-count');
  likeBtn.addEventListener('click', () => {
    likeBtn.classList.add('liked');
    void handleInteract(item, 'like', likeCount);
  });

  const shareBtn = card.querySelector('.share-btn');
  const shareCount = card.querySelector('.share-count');
  shareBtn.addEventListener('click', () => void handleInteract(item, 'share', shareCount));

  preloadMediaBatch(list, idx + 1, 2);
  return card;
}

function renderFeed(reset = false) {
  const filtered = feedItems.filter((item) => {
    const mime = (item.mimeType || '').toLowerCase();
    if (activeFeedFilter === 'video') return mime.startsWith('video/');
    if (activeFeedFilter === 'image') return mime.startsWith('image/');
    return true;
  });

  const videoCount = feedItems.filter((i) => (i.mimeType || '').toLowerCase().startsWith('video/')).length;
  reelsBadge.textContent = String(videoCount);
  reelsBadge.classList.toggle('hidden', videoCount === 0);

  if (reset) {
    feedGrid.innerHTML = '';
  }
  if (filtered.length === 0) {
    feedGrid.innerHTML = '<div class="empty">No media in the public feed yet.</div>';
    return;
  }

  feedGrid.innerHTML = '';
  filtered.forEach((item, idx) => {
    feedGrid.appendChild(createFeedCard(item, idx, filtered));
  });
  refreshIcons();
}

function renderReels() {
  const videos = feedItems.filter((i) => (i.mimeType || '').toLowerCase().startsWith('video/'));
  const list = videos.length > 0 ? videos : feedItems;
  reelsTrack.innerHTML = '';
  if (list.length === 0) {
    reelsTrack.innerHTML = '<div class="empty">No reels available yet.</div>';
    return;
  }

  list.forEach((item, idx) => {
    const uploader = item.username
      ? `@${item.username}`
      : item.firstName || `User ${item.telegramUserId}`;
    const slide = document.createElement('div');
    slide.className = 'reel-slide';
    slide.innerHTML = `
      ${renderMediaElement(item, true)}
      <div class="reel-overlay-left">
        <button class="uploader-link" type="button" style="color:#fff">${escapeHtml(uploader)}</button>
        <div class="filename" style="margin-top:4px">${escapeHtml(item.filename)}</div>
      </div>
      <div class="reel-overlay-right">
        <div>
          <button class="reel-action like-btn" type="button"><i data-lucide="heart"></i></button>
          <div class="reel-count like-count">${formatCount(item.likes)}</div>
        </div>
        <div>
          <button class="reel-action share-btn" type="button"><i data-lucide="send"></i></button>
          <div class="reel-count share-count">${formatCount(item.shares)}</div>
        </div>
      </div>
    `;
    slide.querySelector('.uploader-link').addEventListener('click', () => {
      activeTargetUserId = item.telegramUserId;
      switchTab('profile');
      void loadProfile();
    });
    slide.querySelector('.like-btn').addEventListener('click', () => {
      void handleInteract(item, 'like', slide.querySelector('.like-count'));
    });
    slide.querySelector('.share-btn').addEventListener('click', () => {
      void handleInteract(item, 'share', slide.querySelector('.share-count'));
    });
    reelsTrack.appendChild(slide);
    if (idx === 0) preloadMediaBatch(list, 1, 3);
  });
  refreshIcons();
}

async function loadPublicFeed(reset = false) {
  if (isLoadingFeed || (!reset && !feedHasMore)) return;
  isLoadingFeed = true;
  if (reset) {
    feedOffset = 0;
    feedHasMore = true;
    feedItems = [];
    feedStatus.textContent = 'Loading feed...';
    feedStatus.classList.remove('hidden');
  }

  try {
    const data = await postJson('/api/getPublicFeed', { limit: PAGE_SIZE, offset: feedOffset });
    feedStatus.classList.add('hidden');
    const batch = Array.isArray(data.items) ? data.items : [];
    feedItems = reset ? batch : [...feedItems, ...batch];
    feedOffset += batch.length;
    feedHasMore = Boolean(data.hasMore);
    renderFeed(reset);
    if (activeTab === 'reels') renderReels();

    if (reset && paramMediaId) {
      const target = feedItems.find((x) => String(x.id) === String(paramMediaId));
      if (target) openMediaModal(target, feedItems, 0);
    }
  } catch (err) {
    feedStatus.textContent = `Failed to load feed: ${err.message}`;
  } finally {
    isLoadingFeed = false;
  }
}

const infiniteObserver = new IntersectionObserver(
  (entries) => {
    if (entries.some((e) => e.isIntersecting) && activeTab === 'feed') {
      void loadPublicFeed(false);
    }
  },
  { rootMargin: '400px' },
);
infiniteObserver.observe(feedSentinel);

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
          <span class="ig-tile-badge">${formatCount(item.likes)} likes</span>
        </div>
      `;
    })
    .join('');

  for (const tile of profileGrid.querySelectorAll('.ig-tile')) {
    tile.addEventListener('click', () => {
      const i = Number(tile.dataset.idx);
      openMediaModal(profileItems[i], profileItems, i);
    });
  }
  preloadMediaBatch(profileItems, 0, 6);
}

async function loadProfile() {
  if (!activeTargetUserId) {
    igProfileCard.classList.add('hidden');
    profileStatus.textContent = 'Enter a Telegram user ID above to load a profile.';
    profileStatus.classList.remove('hidden');
    profileGrid.innerHTML = '';
    return;
  }

  tgIdInput.value = String(activeTargetUserId);
  profileStatus.textContent = 'Loading profile...';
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
    refreshIcons();
  } catch (err) {
    const isPinReq =
      err.parameters?.code === 'PIN_REQUIRED' || String(err.message || '').includes('PIN required');
    const isBadPin =
      err.parameters?.code === 'INVALID_PIN' || String(err.message || '').includes('Incorrect PIN');
    if (isPinReq || isBadPin) {
      clearPinSession(activeTargetUserId);
      profileStatus.classList.add('hidden');
      igProfileCard.classList.add('hidden');
      profileGrid.innerHTML = '<div class="empty">Profile is PIN protected.</div>';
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

navFeed.addEventListener('click', () => switchTab('feed'));
navReels.addEventListener('click', () => switchTab('reels'));
navProfile.addEventListener('click', () => {
  switchTab('profile');
  void loadProfile();
});
navUpload.addEventListener('click', () => {
  mainHeader.classList.remove('header-hidden');
  uploadUidInput.value = activeTargetUserId ? String(activeTargetUserId) : '';
  uploadFileInput.value = '';
  uploadError.classList.add('hidden');
  uploadProgressWrap.classList.add('hidden');
  uploadProgress.value = 0;
  uploadProgressLabel.textContent = '0%';
  uploadModal.classList.remove('hidden');
});

refreshBtn.addEventListener('click', () => {
  if (activeTab === 'profile') void loadProfile();
  else void loadPublicFeed(true);
});

for (const chip of filterChips) {
  chip.addEventListener('click', () => {
    activeFeedFilter = chip.dataset.type || 'all';
    for (const c of filterChips) c.classList.toggle('active', c === chip);
    renderFeed(true);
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
  if (activeModalItem) {
    void handleInteract(activeModalItem, 'like').then(() => {
      modalLikeBtn.textContent = `Like (${formatCount(activeModalItem.likes)})`;
    });
  }
});
modalShareBtn.addEventListener('click', () => {
  if (activeModalItem) {
    void handleInteract(activeModalItem, 'share').then(() => {
      modalShareBtn.textContent = `Share (${formatCount(activeModalItem.shares)})`;
    });
  }
});

uploadCancelBtn.addEventListener('click', () => uploadModal.classList.add('hidden'));
uploadSubmitBtn.addEventListener('click', async () => {
  uploadError.classList.add('hidden');
  const uid = Number(uploadUidInput.value.trim());
  const file = uploadFileInput.files?.[0];
  if (!Number.isSafeInteger(uid) || uid <= 0) {
    uploadError.textContent = 'Enter a valid Telegram user ID.';
    uploadError.classList.remove('hidden');
    return;
  }
  if (!file) {
    uploadError.textContent = 'Please select an image or video file.';
    uploadError.classList.remove('hidden');
    return;
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    uploadError.textContent = 'File exceeds 20 MB limit.';
    uploadError.classList.remove('hidden');
    return;
  }

  uploadSubmitBtn.disabled = true;
  uploadProgressWrap.classList.remove('hidden');
  uploadProgress.value = 0;
  uploadProgressLabel.textContent = '0% • Uploading';

  try {
    const uploaded = await new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', MEDIA_HOSTING_UPLOAD_URL);
      xhr.setRequestHeader('X-API-Key', MEDIA_HOSTING_API_KEY);
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable) {
          const pct = Math.round((ev.loaded / ev.total) * 100);
          uploadProgress.value = pct;
          uploadProgressLabel.textContent = `${pct}% • Uploading`;
        }
      };
      xhr.onload = () => {
        try {
          const json = JSON.parse(xhr.responseText || '{}');
          if (xhr.status >= 200 && xhr.status < 300 && json.success && json.url) {
            resolve(json);
          } else {
            reject(new Error(json.error || `Upload failed (${xhr.status})`));
          }
        } catch {
          reject(new Error('Invalid server response'));
        }
      };
      xhr.onerror = () => reject(new Error('Network error during upload'));
      const form = new FormData();
      form.append('file', file, file.name);
      xhr.send(form);
    });

    uploadProgress.value = 100;
    uploadProgressLabel.textContent = '100% • Publishing';
    await postJson('/api/publishUpload', {
      telegramUserId: uid,
      url: uploaded.url,
      filename: uploaded.filename || file.name,
      sizeFormatted: uploaded.size_formatted || '',
      mimeType: uploaded.mime_type || file.type || 'application/octet-stream',
    });

    activeTargetUserId = uid;
    localStorage.setItem(STORAGE_ID_KEY, String(uid));
    uploadModal.classList.add('hidden');
    switchTab('feed');
    await loadPublicFeed(true);
  } catch (err) {
    uploadError.textContent = err.message || 'Upload failed.';
    uploadError.classList.remove('hidden');
  } finally {
    uploadSubmitBtn.disabled = false;
  }
});

if (window.Telegram?.WebApp) {
  window.Telegram.WebApp.ready();
  window.Telegram.WebApp.expand();
}

refreshIcons();

if (Number.isSafeInteger(paramUid) && paramUid > 0 && !paramMediaId) {
  switchTab('profile');
  void loadProfile();
} else {
  switchTab('feed');
  void loadPublicFeed(true);
}
