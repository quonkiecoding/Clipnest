const $ = id => document.getElementById(id);
const list = $('list');
const side = location.search.includes('side');
const EXT = { mpeg: 'mp3', 'x-matroska': 'mkv', quicktime: 'mov', 'x-m4v': 'm4v', 'x-flv': 'flv', ogg: 'ogg', webm: 'webm', 'x-m4a': 'm4a' };
const cards = new Map();
let turn = 0, view = 'main', set, tab;
const clock = s => (isFinite(s) && s > 0 ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '');
const button = (textContent, onclick, className = '') => el('button', { textContent, onclick, className });

function look() {
  document.documentElement.dataset.theme = set.theme === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : set.theme;
  document.body.style.width = side ? 'auto' : set.size + 'px';
  document.body.style.zoom = set.text;
}

async function preview(it, screen, video, time) {
  try {
    if (!it.hls) return void (video.src = it.url + '#t=1');
    const read = async url => { await ask({ type: 'headers', ref: it.ref || tab.url, url }); return [await (await fetch(url, { credentials: 'include' })).text(), url]; };
    let [text, url] = await read(it.url);
    const master = parse(text, url);
    if (master.variants.length) [text, url] = await read(master.variants.sort((a, b) => a.BANDWIDTH - b.BANDWIDTH)[0].url);
    time.textContent = clock([...text.matchAll(/#EXTINF:([\d.]+)/g)].reduce((n, m) => n + +m[1], 0));
    const parts = parse(text, url).parts;
    const data = await Promise.all(parts.slice(0, parts.findIndex(p => !p.init) + 1).map(fetchPart));
    const blob = parts[0].init ? new Blob(data, { type: 'video/mp4' }) : await remux(data);
    video.src = URL.createObjectURL(blob) + '#t=0.5';
  } catch { screen.classList.add('none'); }
}

function card(it, i) {
  const file = new URL(it.url).pathname.split('/').pop();
  let ext = file.match(/\.(mp4|webm|mkv|mov|flv|mp3|m4a)$/i)?.[1].toLowerCase() || EXT[it.type.split('/')[1]] || 'mp4';
  if (it.type === 'audio/mp4') ext = 'm4a';
  const audio = !it.hls && /^(mp3|m4a|ogg)$/.test(ext);
  const smart = naming(set, tab.title, tab.url);
  const name = el('input', { value: smart.name + (i ? ` ${i + 1}` : ''), ariaLabel: 'File name' });
  const path = () => (smart.folder ? smart.folder + '/' : '') + clean(name.value);
  const status = el('div', { className: 'meta' }), bar = el('progress', { max: 1, hidden: true }), choices = el('div', { className: 'choices' });
  const ref = it.ref || tab.url;
  const fail = e => (status.textContent = `Couldn’t download: ${e.message}`);
  const start = async extra => {
    choices.replaceChildren();
    status.textContent = 'Queued…';
    await ask({ type: 'start', job: { id: it.url, url: it.url, ref, name: path(), mkv: set.mkv, max: +set.max, secret: tab.incognito, ...extra } });
  };
  const stream = async pick => {
    await ask({ type: 'headers', ref, url: it.url });
    const r = await fetch(it.url, { credentials: 'include' });
    if (!r.ok) throw new Error(`Server answered ${r.status}.`);
    const p = parse(await r.text(), it.url);
    if (!p.variants.length) return start();
    const height = v => +(v.RESOLUTION || '').split('x')[1] || 0;
    const all = p.variants.sort((a, b) => height(b) - height(a) || b.BANDWIDTH - a.BANDWIDTH);
    const go = v => {
      const tracks = p.audio.filter(a => a.group === v.AUDIO);
      const original = tracks.find(a => a.original) || tracks.find(a => a.isDefault);
      const local = tracks.find(a => a.lang?.startsWith(navigator.language.slice(0, 2)));
      return start({ url: v.url, sound: ((set.original ? original : local || original) || tracks[0])?.url });
    };
    if (!pick) return go((+set.quality && all.find(v => height(v) <= +set.quality)) || (+set.quality ? all.at(-1) : all[0]));
    choices.replaceChildren(...all.map(v => button(`${v.RESOLUTION || 'Unknown size'}, ${Math.round(v.BANDWIDTH / 1000)} kbps`, () => go(v).catch(fail))));
  };
  const direct = async () => {
    await ask({ type: 'headers', ref, url: it.url });
    const stop = new AbortController();
    const r = await fetch(it.url, { credentials: 'include', signal: stop.signal });
    const first = r.ok && (await r.body.getReader().read()).value;
    stop.abort();
    if (!first || /^\s*(<|\{|#EXTM3U)/.test(new TextDecoder().decode(first.slice(0, 16)))) return start({ file: ext });
    await ask({ type: 'save', url: it.url, filename: `${path()}.${ext}`, secret: tab.incognito });
    status.textContent = 'Sent to your downloads';
  };
  const actions = el('div', { className: 'actions' },
    ...(it.hls && it.count > 1 ? [button('Quality', () => stream(true).catch(fail), 'ghost')] : []),
    button('Download', () => (it.hls ? stream() : direct()).catch(fail)));
  const info = it.hls ? (it.count ? `${it.count} ${it.count > 1 ? 'qualities' : 'quality'}` : 'Stream') : it.size ? `${(it.size / 1048576).toFixed(1)} MB` : 'Size unknown';
  const video = el('video', { muted: true, preload: 'auto', playsInline: true });
  const time = el('span', { className: 'time' });
  const screen = el('div', { className: 'screen' }, video, el('span', { className: 'kind', textContent: it.hls ? 'HLS' : ext.toUpperCase() }), time);
  video.onloadeddata = () => { screen.classList.add('ready'); if (!it.hls) time.textContent = clock(video.duration); };
  video.onerror = () => screen.classList.add('none');
  if (set.preview === 'video') {
    let from = 0;
    screen.onmouseenter = () => { from = video.currentTime; video.play().catch(() => {}); };
    screen.onmouseleave = () => video.pause();
    video.ontimeupdate = () => { if (video.currentTime > from + 5) video.currentTime = from; };
  }
  if (audio) screen.classList.add('none');
  else if (set.preview !== 'off') preview(it, screen, video, time);
  const box = el('div', { className: 'item' }, ...(set.preview === 'off' ? [] : [screen]),
    el('div', { className: 'body' }, name, el('div', { className: 'row' }, el('span', { className: 'meta', textContent: info, title: file }), actions), choices, bar, status));
  box.style.setProperty('--c', it.hls ? '#b36bff' : audio ? '#fb5bc5' : '#1ed760');
  box.job = { url: it.url, bar, status };
  return box;
}

const listing = (entries, title) => el('section', {}, el('h2', { textContent: title }), ...entries.map(e =>
  el('div', { className: 'done' }, el('span', { textContent: e.name, title: new Date(e.when).toLocaleString() }), button('Show', () => chrome.downloads.show(e.id), 'ghost'))));

async function render() {
  const mine = ++turn;
  if (view === 'settings') return;
  if (view === 'help') return list.replaceChildren(el('section', {}, el('h2', { textContent: 'Help' }),
    el('p', { textContent: 'Play a video, then press Download. If nothing shows, reload the page. DRM-protected videos and YouTube are not supported.' })));
  if (view === 'history') {
    const { history = [] } = await chrome.storage.local.get('history');
    $('count').textContent = '';
    return list.replaceChildren(listing(history, 'History'), history.length ? button('Clear history', () => chrome.storage.local.remove('history').then(render), 'ghost')
      : el('p', { className: 'meta', textContent: set.history ? 'Nothing yet.' : 'Turn on history in settings.' }));
  }
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const key = 't' + tab.id;
  const stored = await chrome.storage.session.get([key, 'done']);
  const items = (stored[key] || []).map((i, n) => ({ ...i, n }));
  const children = new Set();
  await Promise.all(items.filter(i => i.hls).map(async i => {
    try {
      await ask({ type: 'headers', ref: i.ref || tab.url, url: i.url });
      const p = parse(await (await fetch(i.url, { credentials: 'include' })).text(), i.url);
      i.count = p.variants.length;
      [...p.variants, ...p.audio].forEach(v => children.add(v.url));
    } catch {}
  }));
  if (mine !== turn) return;
  const order = { smart: (a, b) => b.hls - a.hls || b.size - a.size, new: (a, b) => b.n - a.n, old: (a, b) => a.n - b.n }[set.sort];
  const shown = items.filter(i => !children.has(i.url)).sort(order);
  $('count').textContent = shown.length ? `${shown.length} found` : '';
  list.replaceChildren(...shown.map((it, n) => {
    if (!cards.has(it.url)) cards.set(it.url, card(it, n));
    return cards.get(it.url);
  }));
  if (!shown.length) list.append(el('p', { className: 'empty' }, el('strong', { textContent: 'No videos yet' }), 'Press play on the page, or reload it.'));
  if (set.showDone && stored.done?.length) list.append(listing(stored.done, 'Completed'));
  progress();
}

async function progress() {
  const { jobs = {} } = await chrome.storage.session.get('jobs');
  for (const { job } of list.querySelectorAll('.item')) {
    const j = jobs[job.url];
    if (!j) continue;
    job.status.textContent = j.text;
    job.bar.hidden = j.value === undefined || j.value === 1;
    job.bar.value = j.value || 0;
  }
}

const show = name => {
  view = view === name ? 'main' : name;
  if (view === 'settings') { turn++; $('count').textContent = ''; settingsPanel(list); } else render();
};
$('settings').onclick = () => show('settings');
$('history').onclick = () => show('history');
$('help').onclick = () => show('help');
$('folder').onclick = () => chrome.downloads.showDefaultFolder();
$('clear').onclick = () => chrome.storage.session.remove(['done', 'jobs']).then(() => { cards.clear(); render(); });
$('sidebar').hidden = side;
let windowId;
chrome.windows.getCurrent().then(w => (windowId = w.id));
$('sidebar').onclick = () => chrome.sidePanel.open({ windowId }).then(() => window.close());
if (side) chrome.tabs.onActivated.addListener(() => { cards.clear(); render(); });

getSettings().then(s => { set = s; look(); render(); });
chrome.storage.onChanged.addListener((c, area) => {
  if (c.settings) getSettings().then(s => { set = s; look(); cards.clear(); render(); });
  else if (area === 'session' && c.jobs) progress();
  else if (area === 'session') render();
});
const avatar = $('avatar');
const spare = () => { avatar.onerror = null; avatar.src = 'icon.png'; };
avatar.onerror = spare;
if (avatar.complete && !avatar.naturalWidth) spare();
$('version').textContent = `Clipnest v${chrome.runtime.getManifest().version}`;
