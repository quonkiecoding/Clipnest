importScripts('common.js');
let queue = Promise.resolve();
const serial = fn => (queue = queue.then(fn).catch(console.error));

chrome.webRequest.onBeforeRequest.addListener(d => {
  if (d.tabId >= 0) serial(async () => {
    await chrome.storage.session.remove('t' + d.tabId);
    await chrome.action.setBadgeText({ tabId: d.tabId, text: '' });
  });
}, { urls: ['<all_urls>'], types: ['main_frame'] });

chrome.webRequest.onHeadersReceived.addListener(d => {
  if (d.tabId < 0 || d.statusCode >= 400 || d.initiator?.startsWith('chrome-extension:')) return;
  const u = new URL(d.url);
  if (/(^|\.)(youtube|googlevideo)\.com$/.test(u.hostname)) return;
  const h = Object.fromEntries((d.responseHeaders || []).map(x => [x.name.toLowerCase(), x.value || '']));
  const type = (h['content-type'] || '').split(';')[0].toLowerCase();
  const path = u.pathname.toLowerCase();
  if (/\.(ts|m4s|aac|vtt)$/.test(path) || /mp2t|iso\.segment/.test(type)) return;
  const hls = /mpegurl/.test(type) || path.endsWith('.m3u8');
  const file = /^(video|audio)\//.test(type) || /\.(mp4|webm|mkv|mov|flv|mp3|m4a)$/.test(path);
  if (!hls && !file) return;
  const size = +(h['content-range']?.split('/')[1] || h['content-length'] || 0);
  if (!hls && size && size < 100000) return;
  serial(async () => {
    const key = 't' + d.tabId;
    const list = (await chrome.storage.session.get(key))[key] || [];
    if (list.some(i => i.url === d.url) || list.length >= 50) return;
    list.push({ url: d.url, hls, size: hls ? 0 : size, type, ref: d.initiator && d.initiator !== 'null' ? d.initiator + '/' : '' });
    await chrome.storage.session.set({ [key]: list });
    await chrome.action.setBadgeBackgroundColor({ color: '#6b4eff' });
    await chrome.action.setBadgeText({ tabId: d.tabId, text: String(list.length) });
  });
}, { urls: ['http://*/*', 'https://*/*'], types: ['media', 'xmlhttprequest', 'object', 'other'] }, ['responseHeaders']);

chrome.tabs.onRemoved.addListener(id => serial(() => chrome.storage.session.remove('t' + id)));

const wanted = new Map();
let doc;
chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
  const filename = item.byExtensionId === chrome.runtime.id && wanted.get(item.url);
  suggest(filename ? { filename, conflictAction: 'uniquify' } : undefined);
});

async function save(url, filename, secret) {
  wanted.set(url, filename);
  const id = await chrome.downloads.download({ url, filename });
  await chrome.storage.session.set({ ['d' + id]: { name: filename, secret: !!secret } });
}

chrome.downloads.onChanged.addListener(d => d.state?.current === 'complete' && serial(async () => {
  const item = (await chrome.storage.session.get('d' + d.id))['d' + d.id];
  if (!item) return;
  const set = await getSettings();
  const entry = { id: d.id, name: item.name, when: Date.now() };
  const { done = [] } = await chrome.storage.session.get('done');
  await chrome.storage.session.set({ done: [entry, ...done].slice(0, 50) });
  if (set.history && !item.secret) {
    const { history = [] } = await chrome.storage.local.get('history');
    await chrome.storage.local.set({ history: [entry, ...history].slice(0, 200) });
  }
  if (item.secret ? set.notifyPrivate : set.notify)
    await chrome.notifications.create({ type: 'basic', iconUrl: 'icon.png', title: 'Download complete', message: item.name });
}));

async function handle(m) {
  if (m.type === 'headers' && /^https?:/.test(m.ref)) {
    // one rule per media host, so parallel downloads do not overwrite each other
    const host = new URL(m.url).hostname;
    const id = [...host].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 1000000, 7) + 1;
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [id], addRules: [{ id,
      condition: { tabIds: [-1], requestDomains: [host], initiatorDomains: [chrome.runtime.id], resourceTypes: ['xmlhttprequest', 'media'] },
      action: { type: 'modifyHeaders', requestHeaders: [
        { header: 'referer', operation: 'set', value: m.ref },
        { header: 'origin', operation: 'set', value: new URL(m.ref).origin }] } }] });
  } else if (m.type === 'start') {
    await (doc ||= chrome.offscreen.createDocument({ url: 'offscreen.html', reasons: ['BLOBS'], justification: 'Assemble video files' })
      .catch(e => { if (!/single/i.test(e.message)) { doc = null; throw e; } }));
    await chrome.runtime.sendMessage({ to: 'offscreen', job: m.job });
  } else if (m.type === 'progress') {
    await serial(async () => {
      const { jobs = {} } = await chrome.storage.session.get('jobs');
      jobs[m.id] = { text: m.text, value: m.value };
      await chrome.storage.session.set({ jobs });
    });
  } else if (m.type === 'save') await save(m.url, m.filename, m.secret);
}
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (m.to !== 'bg') return;
  handle(m).then(() => reply({}), e => reply({ error: e.message }));
  return true;
});

// Right-click commands and popup/sidebar choice
const apply = () => serial(async () => {
  const set = await getSettings(), side = set.panel === 'side';
  await chrome.action.setPopup({ popup: side ? '' : 'popup.html' });
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: side });
  await chrome.contextMenus.removeAll();
  if (!set.menu) return;
  chrome.contextMenus.create({ id: 'media', title: 'Download with Clipnest', contexts: ['video', 'audio'] });
  chrome.contextMenus.create({ id: 'panel', title: 'Open Clipnest sidebar', contexts: ['page'] });
});
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'panel' || !/^https?:/.test(info.srcUrl)) return void chrome.sidePanel.open({ windowId: tab.windowId });
  getSettings().then(set => {
    const { folder, name } = naming(set, tab.title, tab.url);
    const ext = new URL(info.srcUrl).pathname.match(/\.(mp4|webm|mkv|mov|mp3|m4a)$/i)?.[1] || (info.mediaType === 'audio' ? 'mp3' : 'mp4');
    return save(info.srcUrl, `${folder ? folder + '/' : ''}${name}.${ext}`, tab.incognito);
  });
});
chrome.runtime.onInstalled.addListener(apply);
chrome.runtime.onStartup.addListener(apply);
chrome.storage.onChanged.addListener((c, area) => area === 'local' && c.settings && apply());
