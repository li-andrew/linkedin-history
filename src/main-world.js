// Runs in the page's MAIN world so it can read React's fiber properties on DOM
// nodes. It has no access to chrome.* APIs; it hands each post to bridge.js
// (isolated world) via window.postMessage.
(() => {
  if (window.__liHistoryLoaded) return;
  window.__liHistoryLoaded = true;

  // ---- Everything that depends on LinkedIn's markup lives here. ----------
  // If recording breaks after a LinkedIn update, one of these has changed.
  const POST_SELECTOR = '[role="listitem"][componentkey^="update-card-focus"]';
  const URN_PROP_PATH = ['duplicateDetection', 'dedupeId']; // on a fiber ancestor's memoizedProps
  const FIBER_MAX_DEPTH = 60;
  const AUTHOR_LABEL_PREFIXES = ['Open control menu for post by ', 'Hide post by '];
  const BODY_SELECTOR = '[data-testid="expandable-text-box"]';
  const PERMALINK_PREFIX = 'https://www.linkedin.com/feed/update/';
  // Only the feed, not single-post pages (/feed/update/...), which have no feed ID data.
  const isFeedPage = () => /^\/feed(\/|$)/.test(location.pathname) && !location.pathname.startsWith('/feed/update/');
  // ------------------------------------------------------------------------

  const URN_RE = /^urn:li:(share|ugcPost|activity):\d+$/;
  const SNIPPET_LEN = 25;
  const VISIBLE_RATIO = 0.5;

  const getPath = (obj, path) => path.reduce((o, k) => (o == null ? undefined : o[k]), obj);

  // Returns { urn } for a normal post, { skip: true } when the ID field exists
  // but holds a non-post value (ads have a number, the "Recommended for you"
  // carousel an opaque token), or {} when the field can't be found at all,
  // e.g. after a LinkedIn change; those are still saved without a link.
  function idOf(li) {
    try {
      const fiberKey = Object.keys(li).find((k) => k.startsWith('__reactFiber$'));
      let fiber = fiberKey && li[fiberKey];
      for (let d = 0; fiber && d < FIBER_MAX_DEPTH; d++, fiber = fiber.return) {
        const id = getPath(fiber.memoizedProps, URN_PROP_PATH);
        if (id != null) return typeof id === 'string' && URN_RE.test(id) ? { urn: id } : { skip: true };
      }
    } catch (_) { /* fall through */ }
    return {};
  }

  function authorOf(li) {
    try {
      for (const prefix of AUTHOR_LABEL_PREFIXES) {
        const el = li.querySelector(`[aria-label^="${prefix}"]`);
        const name = el && el.getAttribute('aria-label').slice(prefix.length).trim();
        if (name) return name;
      }
    } catch (_) { /* fall through */ }
    return null;
  }

  // Cut by visible characters, not UTF-16 units: "fancy" italic/bold text
  // (𝘍𝘳𝘰𝘮) and emoji take 2+ units each, and String#slice would split one in
  // half and leave a broken "�".
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  const firstChars = (text, n) => {
    let out = '';
    let count = 0;
    for (const { segment } of segmenter.segment(text)) {
      if (count++ === n) break;
      out += segment;
    }
    return out;
  };

  function snippetOf(li) {
    try {
      const el = li.querySelector(BODY_SELECTOR);
      const text = el && el.innerText.replace(/\s+/g, ' ').trim();
      if (text) return firstChars(text, SNIPPET_LEN);
    } catch (_) { /* fall through */ }
    return null;
  }

  // "James Ko likes this", "Google commented", or just the poster's name.
  function contextOf(li) {
    try {
      const lines = li.innerText.split('\n').map((s) => s.trim()).filter(Boolean);
      const line = lines[0] === 'Feed post' ? lines[1] : lines[0];
      return line ? line.slice(0, 80) : null;
    } catch (_) { return null; }
  }

  const sentKeys = new Set();

  // Returns 'done' once the post is handled (sent or deliberately skipped),
  // 'retry' when its ID isn't available yet, 'wait' when nothing is readable yet.
  // With final=true a post without an ID is saved anyway (name + snippet only).
  function record(li, final = false) {
    const { urn = null, skip } = idOf(li);
    if (skip) return 'done';
    if (!urn && !final) return 'retry';
    const author = authorOf(li);
    const first25 = snippetOf(li);
    if (!urn && !author && !first25) return 'wait'; // nothing worth keeping (yet)
    const key = urn || `${author || ''}|${first25 || ''}`;
    if (sentKeys.has(key)) return 'done';
    sentKeys.add(key);
    const context = contextOf(li);
    window.postMessage({
      source: 'li-history',
      post: {
        key,
        urn,
        url: urn ? `${PERMALINK_PREFIX}${urn}/` : null,
        author,
        first25,
        context: context && context !== author ? context : null,
        seenAt: Date.now(),
      },
    }, location.origin);
    return 'done';
  }

  // The ID can appear a moment after the post is on screen; try a few more
  // times before falling back to saving it without a link.
  const RETRY_DELAYS_MS = [500, 1500, 3000];
  function retry(li, attempt = 0) {
    setTimeout(() => {
      const last = attempt === RETRY_DELAYS_MS.length - 1;
      if (record(li, last) === 'retry') retry(li, attempt + 1);
    }, RETRY_DELAYS_MS[attempt]);
  }

  // "Seen" = half the post is visible, or (for posts taller than twice the
  // screen, which can never be half visible) it fills half the screen.
  const isSeen = (entry) => {
    if (!entry.isIntersecting) return false;
    const viewH = entry.rootBounds ? entry.rootBounds.height : window.innerHeight;
    const needed = Math.min(entry.boundingClientRect.height, viewH) * VISIBLE_RATIO;
    return entry.intersectionRect.height >= needed;
  };

  const io = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!isSeen(entry) || !isFeedPage()) continue;
      const result = record(entry.target);
      // 'wait': keep observing; a later intersection change will try again.
      if (result === 'wait') continue;
      io.unobserve(entry.target);
      if (result === 'retry') retry(entry.target);
    }
  }, { threshold: Array.from({ length: 21 }, (_, i) => i / 20) });

  const watched = new WeakSet();
  function scan() {
    for (const li of document.querySelectorAll(POST_SELECTOR)) {
      if (watched.has(li)) continue;
      watched.add(li);
      io.observe(li);
    }
  }

  let scheduled = false;
  new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => { scheduled = false; scan(); });
  }).observe(document.body, { childList: true, subtree: true });
  scan();
})();
