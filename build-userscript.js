// Builds pin-board-downloader.user.js from content.js, so the logic lives in one place.
// Run after editing content.js: node build-userscript.js
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8').replace(/\r\n/g, '\n');

const { version } = JSON.parse(read('manifest.json'));
const RAW = 'https://raw.githubusercontent.com/ArKmatty/pin-board-downloader/main/pin-board-downloader.user.js';

const header = `// ==UserScript==
// @name         Board Downloader for Pinterest
// @namespace    https://github.com/ArKmatty/pin-board-downloader
// @version      ${version}
// @description  Download every pin of a board in one click, in full resolution.
// @match        https://*.pinterest.com/*
// @grant        GM_download
// @grant        GM_xmlhttpRequest
// @grant        GM_info
// @connect      i.pinimg.com
// @connect      v1.pinimg.com
// @noframes
// @downloadURL  ${RAW}
// @updateURL    ${RAW}
// ==/UserScript==

// GENERATED FILE: edit content.js, then run node build-userscript.js
`;

// Stands in for background.js: same message in, same reply out.
const shim = `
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
`;

fs.writeFileSync(path.join(__dirname, 'pin-board-downloader.user.js'), `${header}${shim}\n${read('content.js')}`);
