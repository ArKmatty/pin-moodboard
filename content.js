// "Download board" button: reads the pin list using your own session
// (so private boards work too) and hands the files to background.js.
(() => {
  async function api(resource, options) {
    const data = encodeURIComponent(JSON.stringify({ options, context: {} }));
    const src = encodeURIComponent(location.pathname);
    const res = await fetch(`/resource/${resource}/get/?source_url=${src}&data=${data}`, {
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
        Accept: 'application/json',
        'X-Pinterest-PWS-Handler': 'www/[username]/[slug].js'
      }
    });
    if (!res.ok) throw new Error(`Pinterest returned ${res.status}`);
    return (await res.json()).resource_response;
  }

  // Walks through every page of a list.
  async function all(resource, options) {
    const out = [];
    let bookmarks;
    do {
      const r = await api(resource, { ...options, page_size: 100, ...(bookmarks && { bookmarks }) });
      out.push(...(r.data || []));
      bookmarks = r.bookmark && r.bookmark !== '-end-' ? [r.bookmark] : null;
    } while (bookmarks);
    return out;
  }

  // Candidate URLs for an image we only have resized versions of.
  function fromSizes(images) {
    if (!images) return null;
    const exact = images.orig || images.originals;
    if (exact) return [exact.url];
    const best = Object.values(images).sort((a, b) => (b.width || 0) - (a.width || 0))[0];
    if (!best) return null;
    const base = best.url.replace(/\.com\/[^/]+\//, '.com/originals/');
    const guesses = ['png', 'gif', 'webp', 'jpg'].map((e) => base.replace(/\.\w+$/, `.${e}`));
    return [...guesses, best.url];
  }

  // A pin can hold a video, several images (carousel) or a single image.
  function files(pin) {
    const video = pin.videos?.video_list?.V_720P?.url;
    if (video && video.endsWith('.mp4')) return [[video]];

    const slots = pin.carousel_data?.carousel_slots;
    if (slots?.length) return slots.map((s) => fromSizes(s.images)).filter(Boolean);

    const pages = (pin.story_pin_data?.pages || [])
      .flatMap((p) => p.blocks || [])
      .map((b) => fromSizes(b.image?.images))
      .filter(Boolean);
    if (pages.length > 1) return pages;

    const single = fromSizes(pin.images);
    return single ? [single] : [];
  }

  const clean = (s) =>
    String(s).replace(/[<>:"/\\|?*~\u0000-\u001f]/g, '').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 60) || 'untitled';

  async function run(status) {
    const [username, slug] = location.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    if (!username || !slug) throw new Error('Open a board first');

    status('Reading board...');
    const board = (await api('BoardResource', { username, slug, field_set_key: 'detailed' })).data;
    if (!board?.id) throw new Error('This page is not a board');

    const root = `Pinterest/${clean(board.name)}`;
    const groups = [{ dir: root, pins: await all('BoardFeedResource', { board_id: board.id, board_url: board.url }) }];
    if (board.section_count) {
      for (const s of await all('BoardSectionsResource', { board_id: board.id })) {
        groups.push({ dir: `${root}/${clean(s.title)}`, pins: await all('BoardSectionPinsResource', { section_id: s.id }) });
      }
    }

    const jobs = [];
    for (const { dir, pins } of groups) {
      for (const pin of pins.filter((p) => p.type === 'pin')) {
        const list = files(pin);
        list.forEach((urls, i) =>
          jobs.push({ urls, path: `${dir}/${pin.id}${list.length > 1 ? `_${i + 1}` : ''}` })
        );
      }
    }
    if (!jobs.length) throw new Error('No pins found');

    let done = 0;
    let failed = 0;
    for (const job of jobs) {
      status(`Downloading ${done + failed + 1} of ${jobs.length}...`);
      const r = await chrome.runtime.sendMessage({ type: 'download', ...job });
      if (r?.ok) done++;
      else { failed++; console.warn('Not downloaded:', job.urls.at(-1), r?.error); }
    }
    status(failed ? `${done} downloaded, ${failed} failed` : `Done: ${done} files${typeof doneNote === 'string' ? doneNote : ''}`);
  }

  // Board pages are /user/board/ (or /user/board/section/).
  function onBoard() {
    const [user, slug] = location.pathname.split('/').filter(Boolean);
    const notUsers = ['pin', 'search', 'ideas', 'settings', 'business', 'today', 'news_hub', 'resource'];
    const notBoards = ['_saved', '_created', '_drafts', '_shop', '_profile', 'pins', 'followers', 'following'];
    return Boolean(user && slug) && !notUsers.includes(user) && !notBoards.includes(slug);
  }

  const button = document.createElement('button');
  const LABEL = '⬇ Download board';
  button.textContent = LABEL;
  button.style.cssText =
    'position:fixed;left:24px;bottom:24px;z-index:2147483647;padding:14px 20px;border:0;border-radius:999px;' +
    'background:#e60023;color:#fff;font:700 15px system-ui,sans-serif;cursor:pointer;box-shadow:0 4px 14px #0004';
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      await run((text) => (button.textContent = text));
    } catch (e) {
      button.textContent = e.message;
    }
    setTimeout(() => { button.textContent = LABEL; button.disabled = false; }, 5000);
  });
  document.body.append(button);

  // Pinterest changes page without reloading, so keep checking the address.
  // A running download keeps the button visible.
  const refresh = () => { button.hidden = !button.disabled && !onBoard(); };
  refresh();
  setInterval(refresh, 500);
})();
