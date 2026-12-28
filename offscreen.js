const waiting = [];
let running = 0, limit = 6;
function pump() {
  while (running < limit && waiting.length) {
    running++;
    run(waiting.shift()).finally(() => { running--; pump(); });
  }
}

// Name the file after what is really inside it, and refuse error pages
async function save(parts, name, fallback, audio, secret) {
  const head = new Uint8Array(await new Blob(parts).slice(0, 16).arrayBuffer());
  const text = String.fromCharCode(...head);
  if (/^\s*(<|\{|#EXTM3U)/.test(text)) throw new Error('The site sent a text page instead of the video.');
  let ext = fallback;
  if (/^(ftyp|styp|moof|sidx)/.test(text.slice(4))) ext = audio ? 'm4a' : /^(m4a|m4v|mov)$/.test(fallback) ? fallback : 'mp4';
  else if (head[0] === 0x47) ext = 'ts';
  else if (text.startsWith('\x1aE\xdf\xa3')) ext = fallback === 'mkv' ? 'mkv' : 'webm';
  const type = { mp4: 'video/mp4', m4a: 'audio/mp4', ts: 'video/mp2t', webm: 'video/webm', mkv: 'video/x-matroska', mp3: 'audio/mpeg' }[ext] || 'application/octet-stream';
  await ask({ type: 'save', url: URL.createObjectURL(new Blob(parts, { type })), filename: `${name}.${ext}`, secret });
}

async function run(job) {
  const report = (text, value) => ask({ type: 'progress', id: job.id, text, value });
  try {
    await ask({ type: 'headers', ref: job.ref, url: job.url });
    await report('Starting…', 0);
    if (job.file) await save([await get(job.url, null, 'blob')], job.name, job.file, false, job.secret);
    else {
      const tracks = [];
      for (const track of [{ url: job.url, suffix: '' }, ...(job.sound ? [{ url: job.sound, suffix: ' (sound)' }] : [])]) {
        await ask({ type: 'headers', ref: job.ref, url: track.url });
        const list = parse(await get(track.url, null, 'text'), track.url);
        const hosts = new Map(list.parts.flatMap(p => [p.url, p.key?.url].filter(Boolean)).map(u => [new URL(u).hostname, u]));
        for (const url of hosts.values()) await ask({ type: 'headers', ref: job.ref, url });
        if (!list.parts.length) throw new Error('The playlist is empty.');
        const done = new Array(list.parts.length);
        let next = 0, count = 0, failed = false;
        await Promise.all(Array.from({ length: 6 }, async () => {
          while (next < done.length && !failed) {
            const i = next++;
            done[i] = await fetchPart(list.parts[i]).catch(e => { failed = true; throw e; });
            await report(`Part ${++count} of ${done.length}${track.suffix}`, count / done.length);
          }
        }));
        tracks.push({ ...track, done, fmp4: list.parts.some(p => p.init) });
      }
      let mp4 = null;
      if (tracks.every(t => !t.fmp4)) {
        await report('Converting…', 0.99);
        mp4 = await remux(tracks.flatMap(t => t.done), job.mkv).catch(() => null);
      }
      if (mp4) await save([mp4], job.name, job.mkv ? 'mkv' : 'mp4', false, job.secret);
      else for (const t of tracks) await save(t.done, job.name + t.suffix, t.fmp4 ? 'mp4' : 'ts', !!t.suffix, job.secret);
    }
    await report('Sent to your downloads', 1);
  } catch (e) {
    await report(`Couldn’t download: ${e.message}`);
  }
}
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (m.to !== 'offscreen') return;
  limit = m.job.max || 6;
  waiting.push(m.job);
  pump();
  reply({});
});
