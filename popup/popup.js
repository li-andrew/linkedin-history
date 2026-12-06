const listEl = document.getElementById('list');
const emptyEl = document.getElementById('empty');
const countEl = document.getElementById('count');
const searchEl = document.getElementById('search');

const AVATAR_PREFIX = 'avatar:';

let posts = [];
let avatars = {}; // post key -> data URL

function timeAgo(ts) {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function initials(name) {
  const words = (name || '').split(/\s+/).filter((w) => /^\p{L}/u.test(w));
  if (!words.length) return '?';
  const first = (w) => Array.from(w)[0].toUpperCase();
  return words.length === 1 ? first(words[0]) : first(words[0]) + first(words[words.length - 1]);
}

function avatarEl(p) {
  const fallback = () => el('span', 'avatar initials', initials(p.author));
  const src = avatars[p.key];
  if (!src) return fallback();
  const img = el('img', 'avatar');
  img.alt = '';
  img.src = src;
  img.addEventListener('error', () => img.replaceWith(fallback()), { once: true });
  return img;
}

function renderRow(p) {
  const row = p.url ? el('a', 'row') : el('div', 'row nolink');
  if (p.url) {
    row.href = p.url;
    row.target = '_blank';
    row.rel = 'noopener noreferrer';
  }
  const text = el('div', 'text');
  const top = el('div', 'top');
  top.append(el('span', 'author', p.author || 'Unknown poster'), el('span', 'time', timeAgo(p.seenAt)));
  text.append(top);
  if (p.first25) text.append(el('div', 'snippet', `${p.first25}…`));
  if (p.context) text.append(el('div', 'context', p.context));
  if (!p.url) text.append(el('div', 'note', 'link unavailable — search the feed for this poster'));
  row.append(avatarEl(p), text);
  const li = el('li');
  li.append(row);
  return li;
}

function render() {
  const q = searchEl.value.trim().toLowerCase();
  const shown = q
    ? posts.filter((p) => [p.author, p.first25, p.context].some((f) => f && f.toLowerCase().includes(q)))
    : posts;
  listEl.replaceChildren(...shown.map(renderRow));
  countEl.textContent = q ? `${shown.length} of ${posts.length}` : `${posts.length} / 100`;
  emptyEl.hidden = posts.length > 0;
  if (posts.length > 0 && shown.length === 0) {
    listEl.append(el('li', 'row', 'No matches.'));
  }
}

async function load() {
  const all = await chrome.storage.local.get(null);
  posts = all.posts || [];
  avatars = {};
  for (const [k, v] of Object.entries(all)) {
    if (k.startsWith(AVATAR_PREFIX)) avatars[k.slice(AVATAR_PREFIX.length)] = v;
  }
  render();
}

searchEl.addEventListener('input', render);
document.getElementById('clear').addEventListener('click', async () => {
  if (!confirm('Forget all saved posts?')) return;
  await chrome.storage.local.set({ posts: [] });
  const all = await chrome.storage.local.get(null);
  await chrome.storage.local.remove(Object.keys(all).filter((k) => k.startsWith(AVATAR_PREFIX)));
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  let changed = false;
  for (const [k, { newValue }] of Object.entries(changes)) {
    if (k === 'posts') {
      posts = newValue || [];
      changed = true;
    } else if (k.startsWith(AVATAR_PREFIX)) {
      const key = k.slice(AVATAR_PREFIX.length);
      if (newValue) avatars[key] = newValue;
      else delete avatars[key];
      changed = true;
    }
  }
  if (changed) render();
});

load();
