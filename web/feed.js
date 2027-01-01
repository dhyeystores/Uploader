const feedGrid = document.getElementById('feed-grid');
const feedCount = document.getElementById('feed-count');
const feedStatus = document.getElementById('feed-status');
const refreshFeedBtn = document.getElementById('refresh-feed-btn');
const filterTabs = document.querySelectorAll('.filter-tab');

let allFeedItems = [];
let activeFilter = 'all';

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
    return `<video src="${safeUrl}" controls playsinline preload="metadata"></video>`;
  }
  return '<span class="preview-icon">📄</span>';
}

function renderFeed() {
  const filtered = allFeedItems.filter((item) => {
    const mime = (item.mimeType || '').toLowerCase();
    if (activeFilter === 'video') return mime.startsWith('video/');
    if (activeFilter === 'image') return mime.startsWith('image/');
    return true;
  });

  feedCount.textContent = `${filtered.length} item${filtered.length === 1 ? '' : 's'}`;
  if (filtered.length === 0) {
    feedGrid.innerHTML = '<div class="empty">No media in this feed yet.</div>';
    return;
  }

  feedGrid.innerHTML = filtered
    .map((item) => {
      const uploader = item.username
        ? `@${item.username}`
        : item.firstName || `User ${item.telegramUserId}`;
      const dateLabel = item.createdAt ? new Date(item.createdAt).toLocaleString() : '';
      const meta = [uploader, item.sizeFormatted, dateLabel].filter(Boolean).join(' • ');
      return `
        <article class="card">
          <div class="preview">${renderPreview(item)}</div>
          <div class="card-body">
            <div class="filename">${escapeHtml(item.filename)}</div>
            <div class="meta">${escapeHtml(meta)}</div>
            <div class="actions">
              <a class="btn btn-primary" href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">Open</a>
              <button class="btn btn-secondary copy-btn" type="button" data-url="${escapeHtml(item.url)}">Copy URL</button>
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  for (const btn of feedGrid.querySelectorAll('.copy-btn')) {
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

async function loadFeed() {
  feedStatus.textContent = 'Loading public feed…';
  feedStatus.classList.remove('hidden');

  try {
    const res = await fetch('/api/getPublicFeed', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ limit: 60 }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    feedStatus.classList.add('hidden');
    allFeedItems = Array.isArray(data.items) ? data.items : [];
    renderFeed();
  } catch (err) {
    feedStatus.textContent = `Failed to load feed: ${err.message}`;
  }
}

for (const tab of filterTabs) {
  tab.addEventListener('click', () => {
    activeFilter = tab.getAttribute('data-type') || 'all';
    for (const t of filterTabs) {
      t.classList.toggle('btn-primary', t === tab);
      t.classList.toggle('btn-secondary', t !== tab);
    }
    renderFeed();
  });
}

refreshFeedBtn.addEventListener('click', () => void loadFeed());
void loadFeed();
