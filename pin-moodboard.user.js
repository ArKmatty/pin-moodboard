// ==UserScript==
// @name         Pin Moodboard
// @namespace    https://github.com/ArKmatty/pin-moodboard
// @version      1.6.0
// @description  Download every pin of a board in one click, in full resolution.
// @match        https://*.pinterest.com/*
// @grant        GM_download
// @grant        GM_xmlhttpRequest
// @grant        GM_info
// @connect      i.pinimg.com
// @connect      v1.pinimg.com
// @noframes
// @downloadURL  https://raw.githubusercontent.com/ArKmatty/pin-moodboard/main/pin-moodboard.user.js
// @updateURL    https://raw.githubusercontent.com/ArKmatty/pin-moodboard/main/pin-moodboard.user.js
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

  const STYLES = {
    scrapbook: { label: 'Scrapbook', paper: '#f3efe6', ink: '#1c1b22', gap: 56, frame: 18, tilt: true, tape: true, level: true,
      title: 'italic 900 170px "Arial Black", system-ui, sans-serif', meta: '"Courier New", monospace' },
    chrome: { label: 'Chrome Y2K', paper: '#07070b', ink: '#e9ecf5', gap: 44, frame: 6, level: true, chrome: true,
      title: 'italic 900 170px "Arial Black", system-ui, sans-serif', meta: '"Courier New", monospace' },
    lookbook: { label: 'Lookbook', paper: '#ffffff', ink: '#111111', gap: 32, frame: 0,
      title: '300 150px "Helvetica Neue", Arial, sans-serif', meta: 'Arial, sans-serif' }
  };

  // height 0 = as tall as the pins need
  const FORMATS = {
    free: { label: 'Free', width: 2400, height: 0 },
    story: { label: 'Story 9:16', width: 2160, height: 3840 },
    post: { label: 'Post 4:5', width: 2160, height: 2700 },
    a4: { label: 'A4', width: 2480, height: 3508 }
  };

  // Fills the shortest column first.
  function arrange(images, cols, colW, gap, frame) {
    const columns = Array.from({ length: cols }, () => ({ items: [], height: 0 }));
    for (const img of images) {
      const column = columns.reduce((a, b) => (b.height < a.height ? b : a));
      const h = (colW - frame * 2) * (img.height / img.width) + frame * 2;
      column.items.push({ img, h });
      column.height += h + gap;
    }
    return { colW, columns, body: Math.max(...columns.map((c) => c.height)) - gap };
  }

  // For a fixed page: the column count that lets the prints be as big as possible.
  function fit(images, width, height, gap, frame) {
    let best;
    for (let cols = 1; cols <= Math.min(images.length, 14); cols++) {
      let low = frame * 2 + 1;
      let high = (width - gap * (cols - 1)) / cols;
      if (arrange(images, cols, high, gap, frame).body > height) {
        for (let i = 0; i < 20; i++) {
          const mid = (low + high) / 2;
          if (arrange(images, cols, mid, gap, frame).body > height) high = mid;
          else low = mid;
        }
        high = low;
      }
      if (!best || high > best.colW) best = arrange(images, cols, high, gap, frame);
    }
    return best;
  }

  function collage(name, images, style, format) {
    const W = format.width, PAD = 110, HEAD = 360, FOOT = 320;
    const { gap: GAP, frame: FRAME, ink: INK, paper: PAPER } = style;
    // Repeatable "random": the same board always gives the same picture.
    let seed = images.length * 7919;
    const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;

    let layout;
    if (format.height) {
      layout = fit(images, W - PAD * 2, format.height - HEAD - FOOT, GAP, FRAME);
    } else {
      const cols = Math.min(images.length, Math.max(2, Math.min(8, Math.round(Math.sqrt(images.length * 1.5)))));
      layout = arrange(images, cols, Math.min(820, (W - PAD * 2 - GAP * (cols - 1)) / cols), GAP, FRAME);
    }
    const { colW, columns } = layout;
    const cols = columns.length;
    const left = (W - cols * colW - GAP * (cols - 1)) / 2;
    const body = format.height ? format.height - HEAD - FOOT : layout.body;

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = format.height || Math.ceil(HEAD + body + FOOT);
    const x = canvas.getContext('2d');
    x.fillStyle = PAPER;
    x.fillRect(0, 0, W, canvas.height);
    // Paper grain (scrapbook) or a field of stars (chrome).
    if (style.tape) {
      for (let i = 0; i < (W * canvas.height) / 260; i++) {
        x.fillStyle = rand() < 0.5 ? '#0000000d' : '#ffffff80';
        x.fillRect(rand() * W, rand() * canvas.height, 3, 3);
      }
    }

    const sparkle = (cx, cy, r, color) => {
      x.fillStyle = color;
      x.beginPath();
      x.moveTo(cx, cy - r);
      for (const [dx, dy] of [[r, 0], [0, r], [-r, 0], [0, -r]]) x.quadraticCurveTo(cx, cy, cx + dx, cy + dy);
      x.fill();
    };

    if (style.chrome) {
      for (let i = 0; i < (W * canvas.height) / 30000; i++) {
        sparkle(rand() * W, rand() * canvas.height, 4 + rand() ** 3 * 34, '#cfd8ff99');
      }
    }

    // Shorter columns get more space between prints, so they all end level.
    const prints = [];
    columns.forEach((column, c) => {
      const spare = body - (column.height - GAP);
      const extra = style.level ? spare / (column.items.length + 1) : 0;
      let y = HEAD + (style.level ? extra : spare / 2);
      for (const item of column.items) {
        prints.push({ ...item, cx: left + c * (colW + GAP) + colW / 2, cy: y + item.h / 2 });
        y += item.h + GAP + extra;
      }
    });

    function silver(from, to) {
      const g = x.createLinearGradient(0, from, 0, to);
      ['#ffffff', '#9aa3b8', '#f4f6ff', '#596078', '#e3e7f5'].forEach((c, i) => g.addColorStop(i / 4, c));
      return g;
    }

    const tapes = ['#ffd23fcc', '#8fd3ffcc', '#ff9ecfcc', '#c8f27ecc'];
    prints.forEach(({ img, h, cx, cy }, n) => {
      x.save();
      x.translate(cx, cy);
      if (style.tilt) x.rotate(((n % 2 ? 1 : -1) * (0.6 + rand() * 1.6) * Math.PI) / 180);
      if (style.tape) {
        x.shadowColor = '#0000002e';
        x.shadowBlur = 30;
        x.shadowOffsetY = 14;
      } else if (style.chrome) {
        x.shadowColor = '#8fa8ff';
        x.shadowBlur = 36;
      }
      x.fillStyle = style.chrome ? silver(-h / 2, h / 2) : '#fff';
      x.fillRect(-colW / 2, -h / 2, colW, h);
      x.shadowColor = 'transparent';
      x.drawImage(img, -colW / 2 + FRAME, -h / 2 + FRAME, colW - FRAME * 2, h - FRAME * 2);
      if (style.tape && n % 3 === 0) {
        x.translate((rand() - 0.5) * colW * 0.3, -h / 2);
        x.rotate((rand() - 0.5) * 0.24);
        x.fillStyle = tapes[(n / 3) % tapes.length];
        x.fillRect(-colW * 0.18, -24, colW * 0.36, 48);
      }
      x.restore();
    });

    const colors = palette(images);
    const accent = colors[0] || INK;
    x.fillStyle = style.chrome ? silver(100, 245) : INK;
    x.font = style.title;
    x.fillText(style.tape || style.chrome ? name.toLowerCase() : name.toUpperCase(), PAD, 235, W - PAD * 2 - 160);
    if (style.tape || style.chrome) {
      sparkle(W - PAD - 70, 160, 90, style.chrome ? '#fff' : accent);
      sparkle(W - PAD - 160, 250, 40, INK);
    }
    x.fillStyle = INK;
    x.fillRect(PAD, 290, W - PAD * 2, style.tape ? 5 : 2);
    x.font = `30px ${style.meta}`;
    x.fillText(`MOODBOARD  /  ${images.length} PINS  /  ${new Date().toISOString().slice(0, 10)}`, PAD, 92);

    // Colour strip.
    const top = canvas.height - FOOT + 80;
    const sw = (W - PAD * 2) / Math.max(colors.length, 1);
    colors.forEach((hex, i) => {
      x.fillStyle = hex;
      x.fillRect(PAD + i * sw, top, sw + 1, 120);
      x.fillStyle = INK;
      x.fillText(hex, PAD + i * sw, top + 165);
    });
    return canvas;
  }

  // One PNG with the board title, every pin in columns and the main colours.
  // Small menu above the buttons; resolves to null if dismissed.
  function pickOptions() {
    return new Promise((resolve) => {
      const menu = document.createElement('div');
      menu.style.cssText =
        'position:absolute;left:0;bottom:calc(100% + 10px);display:flex;flex-direction:column;min-width:180px;padding:6px;' +
        'border-radius:16px;background:#fff;box-shadow:0 6px 24px #0004';
      const close = (value) => {
        menu.remove();
        document.removeEventListener('click', outside, true);
        document.removeEventListener('keydown', escape, true);
        resolve(value);
      };
      const outside = (e) => { if (!menu.contains(e.target)) close(null); };
      const escape = (e) => { if (e.key === 'Escape') close(null); };
      let format = FORMATS[localStorage.getItem('pinMoodboardFormat')] || FORMATS.free;
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;gap:4px;padding:4px 4px 8px;border-bottom:1px solid #ddd;margin-bottom:4px;white-space:nowrap';
      const chips = Object.entries(FORMATS).map(([key, f]) => {
        const chip = document.createElement('button');
        chip.textContent = f.label;
        chip.style.cssText = 'padding:6px 10px;border:0;border-radius:999px;font:600 13px system-ui,sans-serif;cursor:pointer';
        chip.addEventListener('click', () => {
          format = f;
          localStorage.setItem('pinMoodboardFormat', key);
          paint();
        });
        row.append(chip);
        return [chip, f];
      });
      const paint = () => chips.forEach(([chip, f]) => {
        chip.style.background = f === format ? '#1c1b22' : '#eee';
        chip.style.color = f === format ? '#fff' : '#111';
        chip.setAttribute('aria-pressed', f === format);
      });
      paint();
      menu.append(row);

      for (const style of Object.values(STYLES)) {
        const item = document.createElement('button');
        item.textContent = style.label;
        item.style.cssText =
          'padding:10px 14px;border:0;border-radius:10px;background:none;color:#111;text-align:left;' +
          'font:600 15px system-ui,sans-serif;cursor:pointer';
        item.onmouseenter = () => (item.style.background = '#eee');
        item.onmouseleave = () => (item.style.background = 'none');
        item.addEventListener('click', () => close({ style, format }));
        menu.append(item);
      }
      bar.append(menu);
      document.addEventListener('click', outside, true);
      document.addEventListener('keydown', escape, true);
    });
  }

  async function moodboard(status) {
    const choice = await pickOptions();
    if (!choice) return false;
    const { style, format } = choice;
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
    const canvas = collage(name, images, style, format);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('Board too large to draw');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${name} - moodboard ${style.label.toLowerCase()} ${format.label.split(' ')[0].toLowerCase()}.png`;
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
        // false = cancelled, ready again straight away
        if ((await action((text) => (button.textContent = text))) === false) {
          busy = false;
          return;
        }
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
