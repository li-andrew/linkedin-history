// Runs in the extension's isolated world: receives posts from main-world.js
// and keeps the newest 100 in chrome.storage.local.
(() => {
  const MAX_POSTS = 100;
  const URN_RE = /^urn:li:(share|ugcPost|activity):\d+$/;

  const str = (v, max) => (typeof v === 'string' && v.length <= max ? v : null);

  function sanitize(p) {
    if (!p || typeof p !== 'object') return null;
    const urn = typeof p.urn === 'string' && URN_RE.test(p.urn) ? p.urn : null;
    const post = {
      key: str(p.key, 400),
      urn,
      url: urn ? `https://www.linkedin.com/feed/update/${urn}/` : null,
      author: str(p.author, 200),
      // 25 visible characters can be far more than 25 UTF-16 units (emoji).
      first25: str(p.first25, 400),
      context: str(p.context, 80),
      seenAt: Number.isFinite(p.seenAt) ? p.seenAt : Date.now(),
    };
    if (!post.key || (!post.urn && !post.author && !post.first25)) return null;
    return post;
  }

  let queue = Promise.resolve();

  function save(post) {
    queue = queue.then(async () => {
      const { posts = [] } = await chrome.storage.local.get('posts');
      // Same post: same key, or a link-less copy of it that this one can upgrade.
      const isSame = (p) => p.key === post.key ||
        (!p.urn && post.urn && p.author === post.author && p.first25 === post.first25);
      const existing = posts.find(isSame);
      const merged = existing
        ? { ...existing, ...Object.fromEntries(Object.entries(post).filter(([, v]) => v != null)) }
        : post;
      const next = [merged, ...posts.filter((p) => !isSame(p))].slice(0, MAX_POSTS);
      await chrome.storage.local.set({ posts: next });
    }).catch((err) => console.warn('[LinkedIn Feed History] save failed', err));
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== location.origin) return;
    const data = event.data;
    if (!data || data.source !== 'li-history') return;
    const post = sanitize(data.post);
    if (post) save(post);
  });
})();
