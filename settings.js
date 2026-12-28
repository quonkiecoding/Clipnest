const SCHEMA = {
  Downloads: [['check', 'mkv', 'Download as MKV when possible'], ['check', 'notify', 'Show notification when download is complete'],
    ['number', 'max', 'Max concurrent downloads'],
    ['radio', 'quality', 'Preferred video quality', [[0, 'Highest (slow download, high resolution)'], [1080, '1080p (good default)'], [720, '720p (fast download, low resolution)'], [480, '480p (faster download, lower resolution)']]],
    ['button', 'Change browser download directory', () => chrome.tabs.create({ url: 'chrome://settings/downloads' })],
    ['text', 'subdir', 'Download subdirectory', 'MyVideos/'], ['text', 'template', 'Smartnaming: {title}, {site}, {date}', '{title}'],
    ['textarea', 'rules', 'Smartnaming: folder per website', 'example.com = Videos/Example']],
  Languages: [['check', 'original', 'Prefer original audio']],
  'Private browsing': [['button', 'Change private browsing setting', () => chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` })],
    ['check', 'notifyPrivate', 'Show notification for private downloads']],
  History: [['check', 'showDone', 'Show complete downloads in panel'], ['check', 'history', 'Enable history']],
  Appearance: [['radio', 'preview', 'Media preview', [['off', 'Disabled'], ['video', 'Short video preview'], ['image', 'Image']]],
    ['radio', 'theme', 'Theme', [['system', 'System'], ['dark', 'Dark'], ['light', 'Light']]],
    ['radio', 'size', 'Window size', [[340, 'Small'], [400, 'Medium'], [520, 'Big']]],
    ['radio', 'text', 'Text size', [[1, 'Default'], [1.15, 'Large'], [1.3, 'Very large']]],
    ['radio', 'panel', 'Panel position', [['popup', 'Show in popup'], ['side', 'Show in sidebar']]]],
  Behavior: [['check', 'menu', 'Access commands from right-click in page'],
    ['radio', 'sort', 'Media sorting strategy', [['smart', 'Smart (recommended)'], ['new', 'Newest first'], ['old', 'Oldest first']]]],
  Controls: [['button', 'Reload extension', () => chrome.runtime.reload()], ['button', 'Reset settings', () => chrome.storage.local.remove('settings').then(() => getSettings()).then(() => settingsPanel(document.getElementById('list')))]],
};

async function settingsPanel(root) {
  const values = await getSettings();
  const write = async (key, value) => { values[key] = value; await chrome.storage.local.set({ settings: values }); };
  const field = ([type, key, label, extra]) => {
    if (type === 'button') return el('button', { className: 'ghost', textContent: key, onclick: label });
    if (type === 'radio') return el('fieldset', {}, el('legend', { textContent: label }), ...extra.map(([v, text]) =>
      el('label', {}, el('input', { type: 'radio', name: key, checked: values[key] === v, onchange: () => write(key, v) }), text)));
    const input = el(type === 'textarea' ? 'textarea' : 'input', type === 'textarea' ? { placeholder: extra } : { type: type === 'check' ? 'checkbox' : type, placeholder: extra || '' });
    if (type === 'check') input.checked = values[key]; else input.value = values[key];
    input.onchange = () => write(key, type === 'check' ? input.checked : type === 'number' ? Math.min(12, Math.max(1, +input.value || 6)) : input.value);
    return type === 'check' ? el('label', {}, input, label) : el('label', { className: 'stack' }, label, input);
  };
  const version = chrome.runtime.getManifest().version;
  const section = (title, ...kids) => el('section', {}, el('h2', { textContent: title }), ...kids);
  root.replaceChildren(section('Version', el('p', { textContent: `Clipnest v${version}. Every feature is free.` }),
    el('button', { className: 'ghost', textContent: 'Copy information to clipboard', onclick: () => navigator.clipboard.writeText(`Clipnest v${version}\n${navigator.userAgent}\n${JSON.stringify(values)}`) })),
    ...Object.entries(SCHEMA).map(([title, fields]) => section(title, ...fields.map(field))));
  const allowed = await chrome.extension.isAllowedIncognitoAccess();
  if (!allowed) [...root.querySelectorAll('h2')].find(h => h.textContent === 'Private browsing').after(el('p', { className: 'warn', textContent: 'Clipnest is not enabled in Incognito windows. Turn it on manually if you want it there (not required).' }));
}
