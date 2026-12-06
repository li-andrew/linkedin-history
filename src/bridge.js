// Runs in the extension's isolated world: receives posts from main-world.js
// and keeps the newest 100 in chrome.storage.local. Each post's picture is
// stored under its own key (avatar:<post key>) so that the `posts` list, which
// is rewritten whole on every save, stays small.
(() => {
  const MAX_POSTS = 100;
  const AVATAR_PREFIX = 'avatar:';
  const AVATAR_MAX = 20000;
  const AVATAR_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;
  const URN_RE = /^urn:li:(share|ugcPost|activity):\d+$/;

  const str = (v, max) => (typeof v === 'string' && v.length <= max ? v : null);

  function sanitize(p) {
    if (!p || typeof p !== 'object') return null;
    const urn = typeof p.urn === 'string' && URN_RE.test(p.urn) ? p.urn : null;
    const post = {
      key: str(p.key, 1000), // link-less posts use "<author>|<snippet>"
      urn,
      url: urn ? `https://www.linkedin.com/feed/update/${urn}/` : null,
      author: str(p.author, 200),
      // 40 visible characters can be far more than 40 UTF-16 units (emoji).
      first25: str(p.first25, 800),
      context: str(p.context, 80),
      seenAt: Number.isFinite(p.seenAt) ? p.seenAt : Date.now(),
    };
    if (!post.key || (!post.urn && !post.author && !post.first25)) return null;
    return post;
  }

  const sanitizeAvatar = (a) => (typeof a === 'string' && a.length <= AVATAR_MAX && AVATAR_RE.test(a) ? a : null);

  let queue = Promise.resolve();

  function save(post, avatar) {
    queue = queue.then(async () => {
      const store = chrome.storage.local;
      const { posts = [] } = await store.get('posts');
      // Same post: same key, or a link-less copy of it that this one can upgrade.
      const isSame = (p) => p.key === post.key ||
        (!p.urn && post.urn && p.author === post.author && p.first25 === post.first25);
      const existing = posts.find(isSame);
      const merged = existing
        ? { ...existing, ...Object.fromEntries(Object.entries(post).filter(([, v]) => v != null)) }
        : post;
      // Pictures are fetched first, so posts can arrive slightly out of order.
      const next = [merged, ...posts.filter((p) => !isSame(p))]
        .sort((a, b) => b.seenAt - a.seenAt)
        .slice(0, MAX_POSTS);
      const kept = new Set(next.map((p) => AVATAR_PREFIX + p.key));
      const avatarKey = AVATAR_PREFIX + merged.key;

      // A link-less entry upgraded to its URN key brings its picture along.
      let picture = avatar;
      if (!picture && existing && existing.key !== merged.key) {
        picture = (await store.get(AVATAR_PREFIX + existing.key))[AVATAR_PREFIX + existing.key] || null;
      }
      const update = { posts: next };
      if (picture && kept.has(avatarKey)) update[avatarKey] = picture;
      try {
        await store.set(update);
      } catch (err) {
        if (!update[avatarKey]) throw err;
        console.warn('[LinkedIn Feed History] could not store picture; saving post without it', err);
        await store.set({ posts: next });
      }

      // Drop pictures of posts that are no longer kept (fell out of the 100,
      // were re-keyed above, or were left behind by a Clear during a save).
      const keys = store.getKeys
        ? await store.getKeys()
        : posts.map((p) => AVATAR_PREFIX + p.key);
      const stale = keys.filter((k) => k.startsWith(AVATAR_PREFIX) && !kept.has(k));
      if (stale.length) await store.remove(stale);
    }).catch((err) => console.warn('[LinkedIn Feed History] save failed', err));
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== location.origin) return;
    const data = event.data;
    if (!data || data.source !== 'li-history') return;
    const post = sanitize(data.post);
    if (post) save(post, sanitizeAvatar(data.post.avatar));
  });
})();
