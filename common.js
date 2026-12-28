const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const clean = s => (s || '').replace(/[\\/:*?"<>|~\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').replace(/^[\s.]+|[\s.]+$/g, '').slice(0, 120) || 'video';
const attrs = line => Object.fromEntries([...line.slice(line.indexOf(':') + 1).matchAll(/([A-Z0-9-]+)=("[^"]*"|[^,]*)/g)].map(m => [m[1], m[2].replace(/"/g, '')]));
function parse(text, base) {
  const abs = u => new URL(u, base).href;
  const out = { variants: [], audio: [], parts: [], live: !text.includes('#EXT-X-ENDLIST') };
  let key = null, seq = 0, range = null, variant = null, next = 0;
  const span = v => {
    const [len, off] = v.split('@').map(Number);
    const start = off ?? next;
    next = start + len;
    return `bytes=${start}-${next - 1}`;
  };
  for (const line of text.split('\n').map(s => s.trim()).filter(Boolean)) {
    if (line.startsWith('#EXT-X-STREAM-INF')) variant = attrs(line);
    else if (line.startsWith('#EXT-X-MEDIA:')) {
      const a = attrs(line);
      if (a.TYPE === 'AUDIO' && a.URI) out.audio.push({ url: abs(a.URI), label: a.NAME || a.LANGUAGE || 'audio', group: a['GROUP-ID'], lang: a.LANGUAGE?.toLowerCase(), isDefault: a.DEFAULT === 'YES', original: /original/i.test(a.NAME + a.CHARACTERISTICS) });
    } else if (line.startsWith('#EXT-X-MEDIA-SEQUENCE')) seq = Number(line.split(':')[1]);
    else if (line.startsWith('#EXT-X-KEY') || line.startsWith('#EXT-X-SESSION-KEY')) {
      const a = attrs(line);
      if (a.METHOD === 'NONE') key = null;
      else if (a.METHOD !== 'AES-128' || (a.KEYFORMAT && a.KEYFORMAT !== 'identity')) throw new Error('This video is DRM protected, so it can’t be saved.');
      else key = { url: abs(a.URI), iv: a.IV };
    } else if (line.startsWith('#EXT-X-MAP')) {
      const a = attrs(line);
      out.parts.push({ url: abs(a.URI), range: a.BYTERANGE && span(a.BYTERANGE), key: key?.iv ? key : null, init: true });
    } else if (line.startsWith('#EXT-X-BYTERANGE')) range = span(line.split(':')[1]);
    else if (!line.startsWith('#')) {
      if (variant) out.variants.push({ url: abs(line), ...variant });
      else out.parts.push({ url: abs(line), range, key, seq: seq++ });
      variant = range = null;
    }
  }
  return out;
}

const ask = async m => {
  const r = await chrome.runtime.sendMessage({ to: 'bg', ...m });
  if (r?.error) throw new Error(r.error);
};
const keys = new Map();

async function get(url, range, as = 'arrayBuffer') {
  for (let tries = 1; ; tries++) {
    try {
      const r = await fetch(url, { credentials: 'include', headers: range ? { Range: range } : {} });
      if (!r.ok) throw new Error(`Server answered ${r.status}.`);
      if (range && r.status !== 206) throw new Error('Server ignored the byte range.');
      return await r[as]();
    } catch (e) {
      if (tries >= 3) throw e;
      await new Promise(done => setTimeout(done, tries * 1000));
    }
  }
}

async function fetchPart(p) {
  const data = await get(p.url, p.range);
  if (!p.key) {
    const first = new Uint8Array(data, 0, 1)[0];
    if (first === 60 || first === 123) throw new Error('The site sent a page instead of a piece of the video.');
    return new Blob([data]);
  }
  if (!keys.has(p.key.url)) keys.set(p.key.url, get(p.key.url).then(k => crypto.subtle.importKey('raw', k, 'AES-CBC', false, ['decrypt'])).catch(e => { keys.delete(p.key.url); throw e; }));
  const iv = new Uint8Array(16);
  if (p.key.iv) {
    const hex = p.key.iv.slice(2).padStart(32, '0');
    iv.forEach((_, i) => (iv[i] = parseInt(hex.substr(i * 2, 2), 16)));
  } else new DataView(iv.buffer).setUint32(12, p.seq);
  return new Blob([await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, await keys.get(p.key.url), data)]);
}

const DEFAULTS = { mkv: false, notify: true, max: 6, quality: 1080, subdir: '', template: '{title}', rules: '', original: true, notifyPrivate: false,
  showDone: true, history: false, preview: 'video', theme: 'dark', size: 400, text: 1, panel: 'popup', menu: true, sort: 'smart' };
const getSettings = async () => ({ ...DEFAULTS, ...(await chrome.storage.local.get('settings')).settings });
const folderPath = s => (s || '').split(/[\\/]/).filter(p => p.trim() && !/^\.+$/.test(p.trim())).map(clean).join('/');
// Smart naming: file name template plus an optional folder per website
const naming = (set, title, url) => {
  const site = new URL(url).hostname.replace(/^www\./, '');
  const rule = set.rules.split('\n').map(l => l.split('=')).find(([d, f]) => f && (site === d.trim() || site.endsWith('.' + d.trim())));
  return { folder: folderPath(rule ? rule[1] : set.subdir),
    name: clean(set.template.replaceAll('{title}', title || 'video').replaceAll('{site}', site).replaceAll('{date}', new Date().toISOString().slice(0, 10))) };
};
