// ==UserScript==
// @name         Board Downloader for Pinterest
// @namespace    https://github.com/ArKmatty/pin-board-downloader
// @version      1.3.0
// @description  Download every pin of a board in one click, in full resolution.
// @match        https://*.pinterest.com/*
// @grant        GM_download
// @grant        GM_xmlhttpRequest
// @grant        GM_info
// @connect      i.pinimg.com
// @connect      v1.pinimg.com
// @noframes
// @downloadURL  https://raw.githubusercontent.com/ArKmatty/pin-board-downloader/main/pin-board-downloader.user.js
// @updateURL    https://raw.githubusercontent.com/ArKmatty/pin-board-downloader/main/pin-board-downloader.user.js
// ==/UserScript==

// GENERATED FILE: edit content.js, then run node build-userscript.js

const exists = (url) => new Promise((resolve) => GM_xmlhttpRequest({
  method: 'HEAD', url,
  onload: (r) => resolve(r.status === 200),
  onerror: () => resolve(false),
  ontimeout: () => resolve(false)
}));

async function save({ urls, path }) {
  let url = urls[urls.length - 1];
  for (const candidate of urls.slice(0, -1)) {
    if (await exists(candidate)) { url = candidate; break; }
  }
  // Subfolders only work in Tampermonkey's "Browser API" download mode.
  const folders = GM_info.downloadMode === 'browser';
  const name = (folders ? path : path.split('/').slice(1).join(' - ')) + '.' + new URL(url).pathname.split('.').pop();
  return new Promise((resolve) => GM_download({
    url, name, saveAs: false, conflictAction: 'overwrite',
    onload: () => resolve({ ok: true }),
    onerror: (e) => resolve({ ok: false, error: e.error }),
    ontimeout: () => resolve({ ok: false, error: 'timeout' })
  }));
}

const chrome = { runtime: { sendMessage: save } };
const doneNote = GM_info.downloadMode === 'browser' ? '' : ' (no folders: set Download Mode to Browser API)';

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

  // Returns the board name and its pins, grouped by folder.
  async function readBoard(status) {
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
    for (const g of groups) g.pins = g.pins.filter((p) => p.type === 'pin');
    return { name: clean(board.name), groups };
  }

  async function download(status) {
    const { groups } = await readBoard(status);
    const jobs = [];
    for (const { dir, pins } of groups) {
      for (const pin of pins) {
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

  // Most used colours, skipping near-white backgrounds and near-duplicates.
  function palette(images) {
    const c = document.createElement('canvas');
    c.width = c.height = 48;
    const x = c.getContext('2d', { willReadFrequently: true });
    const buckets = new Map();
    for (const img of images) {
      x.clearRect(0, 0, 48, 48);
      x.drawImage(img, 0, 0, 48, 48);
      const d = x.getImageData(0, 0, 48, 48).data;
      for (let i = 0; i < d.length; i += 4) {
        const [r, g, b, a] = d.slice(i, i + 4);
        if (a < 200 || Math.min(r, g, b) > 225) continue;
        const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
        const e = buckets.get(key) || [0, 0, 0, 0];
        e[0]++; e[1] += r; e[2] += g; e[3] += b;
        buckets.set(key, e);
      }
    }
    const picked = [];
    for (const [n, r, g, b] of [...buckets.values()].sort((p, q) => q[0] - p[0])) {
      const rgb = [r, g, b].map((v) => Math.round(v / n));
      if (picked.every((p) => Math.hypot(...p.map((v, i) => v - rgb[i])) > 80)) picked.push(rgb);
      if (picked.length === 6) break;
    }
    return picked.map((p) => '#' + p.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase());
  }

  // One PNG with the board title, every pin in columns and the main colours.
  async function moodboard(status) {
    const MAX = 100;
    const { name, groups } = await readBoard(status);
    const pins = groups.flatMap((g) => g.pins);
    const images = [];
    for (const [i, pin] of pins.slice(0, MAX).entries()) {
      status(`Loading ${i + 1} of ${Math.min(pins.length, MAX)}...`);
      const url = pin.images?.['736x']?.url || pin.images?.orig?.url;
      if (!url) continue;
      try {
        const res = await fetch(url, { cache: 'no-cache' });
        if (!res.ok) throw new Error(res.status);
        images.push(await createImageBitmap(await res.blob()));
      } catch (e) {
        console.warn('Not loaded:', url, e);
      }
    }
    if (!images.length) throw new Error('No images found');

    status('Drawing...');
    const W = 2400, PAD = 60, GAP = 24, HEAD = 170, FOOT = 190;
    const cols = Math.min(images.length, Math.max(2, Math.min(8, Math.round(Math.sqrt(images.length * 1.5)))));
    const colW = (W - PAD * 2 - GAP * (cols - 1)) / cols;
    const heights = Array(cols).fill(HEAD);
    const places = images.map((img) => {
      const col = heights.indexOf(Math.min(...heights));
      const h = colW * (img.height / img.width);
      const place = { img, x: PAD + col * (colW + GAP), y: heights[col], h };
      heights[col] += h + GAP;
      return place;
    });

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = Math.ceil(Math.max(...heights) + FOOT);
    const x = canvas.getContext('2d');
    x.fillStyle = '#fff';
    x.fillRect(0, 0, W, canvas.height);
    x.fillStyle = '#111';
    x.font = '700 80px system-ui, sans-serif';
    x.fillText(name, PAD, 120, W - PAD * 2);
    for (const p of places) x.drawImage(p.img, p.x, p.y, colW, p.h);

    x.font = '26px system-ui, sans-serif';
    palette(images).forEach((hex, i) => {
      const left = PAD + i * 190;
      x.fillStyle = hex;
      x.fillRect(left, canvas.height - FOOT + 20, 166, 90);
      x.fillStyle = '#111';
      x.fillText(hex, left, canvas.height - FOOT + 146);
    });

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('Board too large to draw');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${name} - moodboard.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    status(pins.length > images.length ? `Done: ${images.length} of ${pins.length} pins` : 'Moodboard saved');
  }

  // Board pages are /user/board/ (or /user/board/section/).
  function onBoard() {
    const [user, slug] = location.pathname.split('/').filter(Boolean);
    const notUsers = ['pin', 'search', 'ideas', 'settings', 'business', 'today', 'news_hub', 'resource'];
    const notBoards = ['_saved', '_created', '_drafts', '_shop', '_profile', 'pins', 'followers', 'following'];
    return Boolean(user && slug) && !notUsers.includes(user) && !notBoards.includes(slug);
  }

  const bar = document.createElement('div');
  bar.style.cssText = 'position:fixed;left:24px;bottom:24px;z-index:2147483647;display:flex;gap:10px';
  let busy = false;

  function addButton(label, color, action) {
    const button = document.createElement('button');
    button.textContent = label;
    button.style.cssText =
      `padding:14px 20px;border:0;border-radius:999px;background:${color};color:#fff;` +
      'font:700 15px system-ui,sans-serif;cursor:pointer;box-shadow:0 4px 14px #0004';
    button.addEventListener('click', async () => {
      if (busy) return;
      busy = true;
      try {
        await action((text) => (button.textContent = text));
      } catch (e) {
        button.textContent = e.message;
      }
      setTimeout(() => { button.textContent = label; busy = false; }, 5000);
    });
    bar.append(button);
  }

  addButton('⬇ Download board', '#e60023', download);
  addButton('▦ Moodboard', '#1c1b22', moodboard);
  document.body.append(bar);

  // Pinterest changes page without reloading, so keep checking the address.
  // A running job keeps the buttons visible.
  const refresh = () => { bar.style.display = busy || onBoard() ? 'flex' : 'none'; };
  refresh();
  setInterval(refresh, 500);
})();
