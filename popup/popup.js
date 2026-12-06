const listEl = document.getElementById('list');
const emptyEl = document.getElementById('empty');
const countEl = document.getElementById('count');
const searchEl = document.getElementById('search');

let posts = [];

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

function renderRow(p) {
  const row = p.url ? el('a', 'row') : el('div', 'row nolink');
  if (p.url) {
    row.href = p.url;
    row.target = '_blank';
    row.rel = 'noopener noreferrer';
  }
  const top = el('div', 'top');
  top.append(el('span', 'author', p.author || 'Unknown poster'), el('span', 'time', timeAgo(p.seenAt)));
  row.append(top);
  if (p.first25) row.append(el('div', 'snippet', `${p.first25}…`));
  if (p.context) row.append(el('div', 'context', p.context));
  if (!p.url) row.append(el('div', 'note', 'link unavailable — search the feed for this poster'));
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
  ({ posts = [] } = await chrome.storage.local.get('posts'));
  render();
}

searchEl.addEventListener('input', render);
document.getElementById('clear').addEventListener('click', async () => {
  if (!confirm('Forget all saved posts?')) return;
  await chrome.storage.local.set({ posts: [] });
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.posts) {
    posts = changes.posts.newValue || [];
    render();
  }
});

load();
