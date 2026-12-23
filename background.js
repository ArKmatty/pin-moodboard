// Receives one file at a time from the page and saves it to Downloads/Pinterest/...
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.type !== 'download') return;
  save(msg.urls, msg.path).then(
    () => reply({ ok: true }),
    (error) => reply({ ok: false, error: String(error.message || error) })
  );
  return true; // async reply
});

// urls = candidates sorted by quality: use the first one that exists.
async function save(urls, path) {
  let url = urls[urls.length - 1];
  for (const candidate of urls.slice(0, -1)) {
    const res = await fetch(candidate, { method: 'HEAD' });
    if (res.ok) { url = candidate; break; }
  }
  const ext = new URL(url).pathname.split('.').pop();
  await chrome.downloads.download({
    url,
    filename: `${path}.${ext}`,
    conflictAction: 'overwrite',
    saveAs: false
  });
}
