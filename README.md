# LinkedIn Feed History

A Chrome extension that remembers the last 100 posts you scrolled past in your LinkedIn feed, so a surprise feed refresh doesn't lose the post you were reading.

Each saved post has:
- a link to the post
- the poster's name
- the poster's profile picture (a small copy, stored with the post, so it doesn't expire like LinkedIn's image links do)
- the first 40 characters of the post
- why it was in your feed ("X likes this"), when shown

Click the extension icon to see the list, search it, or clear it. Nothing leaves your browser: posts are kept in the extension's local storage, and the only permission it asks for is `storage`.

## Install

1. Download or clone this repo.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick this folder.
4. Scroll your LinkedIn feed, then click the extension's icon.

## How it works

LinkedIn's feed doesn't put post links in the page. Each post's ID (`urn:li:share:…` / `urn:li:ugcPost:…`) is only in React's internal data, so [`src/main-world.js`](src/main-world.js) runs in the page and reads it from there. The link is then `https://www.linkedin.com/feed/update/<id>/`.

- A post is saved once at least half of it is on screen, or once it fills half the screen (for very tall posts).
- Ads and the "Recommended for you" carousel are skipped.
- Only the feed itself is recorded, not single-post pages.
- [`src/bridge.js`](src/bridge.js) stores posts in `chrome.storage.local`, newest first, keeping the newest 100. Each picture (a 72px JPEG of about 3 KB) is stored under its own `avatar:<post>` key and deleted when its post drops out of the 100.

## When LinkedIn changes something

This relies on LinkedIn internals that can change without notice. Everything LinkedIn-specific is listed at the top of [`src/main-world.js`](src/main-world.js).

- If the post ID can't be found, posts are still saved with name and text but no link. The popup shows them as "link unavailable" so you can search the feed by hand. In this mode ads can't be told apart from posts, so they get saved too.
- The poster's name is read from an English accessibility label, so it is blank if LinkedIn is set to another language. The picture is found the same way, so in another language the popup shows initials or "?" instead.
