// MPEG-TS (H.264 + AAC) to a regular, seekable MP4. Returns null for other codecs.
const RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
const join = a => { const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let o = 0; for (const x of a) { out.set(x, o); o += x.length; } return out; };
const u32 = (...v) => { const out = new Uint8Array(v.length * 4), d = new DataView(out.buffer); v.forEach((x, i) => d.setUint32(i * 4, x >>> 0)); return out; };
const u16 = (...v) => new Uint8Array(v.flatMap(x => [x >> 8 & 255, x & 255]));
const str = s => new TextEncoder().encode(s);
const box = (type, ...kids) => { const body = join(kids); return join([u32(body.length + 8), str(type), body]); };
const stamp = (b, i) => (b[i] & 14) * 536870912 + (b[i + 1] << 22) + ((b[i + 2] & 254) << 14) + (b[i + 3] << 7) + (b[i + 4] >> 1);
const gap = (a, b) => { let d = a - b; if (d > 2 ** 32) d -= 2 ** 33; if (d < -(2 ** 32)) d += 2 ** 33; return d; };

function size(sps) {
  const b = sps.filter((x, i) => !(x === 3 && !sps[i - 1] && !sps[i - 2]));
  let p = 32;
  const bits = n => { let v = 0; while (n--) { v = v * 2 + (b[p >> 3] >> (7 - p % 8) & 1); p++; } return v; };
  const ue = () => { let z = 0; while (!bits(1) && z < 31) z++; return 2 ** z - 1 + bits(z); };
  const se = () => { const v = ue(); return v % 2 ? (v + 1) / 2 : -v / 2; };
  let chroma = 1;
  ue();
  if ([100, 110, 122, 244, 44, 83, 86, 118, 128].includes(b[1])) {
    chroma = ue(); if (chroma === 3) bits(1);
    ue(); ue(); bits(1);
    if (bits(1)) for (let i = 0; i < (chroma === 3 ? 12 : 8); i++) if (bits(1)) for (let j = 0, last = 8, next = 8; j < (i < 6 ? 16 : 64); j++) { if (next) next = (last + se() + 256) % 256; last = next || last; }
  }
  ue();
  const poc = ue();
  if (poc === 0) ue(); else if (poc === 1) { bits(1); se(); se(); for (let n = ue(); n; n--) se(); }
  ue(); bits(1);
  let w = (ue() + 1) * 16; const mapH = ue() + 1; const frames = bits(1);
  let h = (2 - frames) * mapH * 16;
  if (!frames) bits(1);
  bits(1);
  if (bits(1)) { const l = ue(), r = ue(), t = ue(), bt = ue(); w -= (l + r) * (chroma && chroma < 3 ? 2 : 1); h -= (t + bt) * (chroma === 1 ? 2 : 1) * (2 - frames); }
  return [w, h];
}

async function remux(blobs, mkv) {
  const video = [], audio = [];
  const sets = [];
  let cfg = 0, conf, rest = new Uint8Array(0), audioNext = null, unsupported = false;

  // Reads the whole video stream of one segment, so pictures may be split or packed across packets
  const onVideo = (data, marks) => {
    let units = [], vcl = false, key = false, sps = [], pps = [], next = 0, mark = null, stampNow = null, begun = false;
    const emit = () => {
      if (vcl) {
        if (sps.length && pps.length) {
          const id = [...sps, '|', ...pps].join();
          cfg = sets.findIndex(c => c.id === id);
          if (cfg < 0) cfg = sets.push({ id, sps: sps[0], pps: [...pps] }) - 1;
        }
        const prev = video.at(-1);
        const dts = stampNow?.[2] ?? (prev ? prev.dts + 3000 : 0);
        video.push({ data: join(units), dts, pts: stampNow?.[1] ?? dts, key, cfg });
      }
      units = []; begun = vcl = key = false; sps = []; pps = [];
    };
    const starts = [];
    for (let i = 0; i + 2 < data.length; i++) if (!data[i] && !data[i + 1] && data[i + 2] === 1) { starts.push(i + 3); i += 2; }
    starts.forEach((s, n) => {
      let e = n + 1 < starts.length ? starts[n + 1] - 3 : data.length;
      while (e > s && !data[e - 1]) e--;
      const nal = data.subarray(s, e), type = nal[0] & 31, slice = type >= 1 && type <= 5;
      while (next < marks.length && marks[next][0] <= s - 3) mark = marks[next++];
      if (vcl && ((type >= 6 && type <= 9) || (slice && nal[1] & 128))) emit();
      if (!begun) { begun = true; stampNow = mark; mark = null; }
      if (type === 7) sps.push(nal); else if (type === 8) pps.push(nal);
      if (type === 5 || (type === 6 && nal[1] === 6)) key = true;
      if (slice) vcl = true;
      if (type !== 9) units.push(u32(nal.length), nal);
    });
    emit();
  };

  const onAudio = (data, pts) => {
    if (audioNext !== null && pts !== null && audio.length) {
      const hole = gap(pts, audioNext) * conf.rate / 90000; // keeps sound in step across gaps
      if (hole > conf.rate / 20 && hole < conf.rate * 5) audio.at(-1).dur += Math.round(hole);
    }
    const b = join([rest, data]);
    let i = 0, count = 0;
    while (i + 7 <= b.length) {
      if (b[i] !== 255 || (b[i + 1] & 246) !== 240) { i++; continue; }
      const len = (b[i + 3] & 3) << 11 | b[i + 4] << 3 | b[i + 5] >> 5, head = b[i + 1] & 1 ? 7 : 9;
      if (len <= head) { i++; continue; }
      if (i + len > b.length) break;
      const idx = b[i + 2] >> 2 & 15;
      conf ||= { type: (b[i + 2] >> 6) + 1, idx, rate: RATES[idx], ch: (b[i + 2] & 1) << 2 | b[i + 3] >> 6, first: pts };
      audio.push({ data: b.slice(i + head, i + len), dur: 1024 });
      i += len; count++;
    }
    rest = b.slice(i);
    if (pts !== null && conf) audioNext = pts + count * 1024 * 90000 / conf.rate;
  };

  for (const blob of blobs) {
    const b = new Uint8Array(await blob.arrayBuffer());
    if (b[0] !== 0x47) { // packed AAC audio segment
      let o = 0;
      if (b[0] === 73 && b[1] === 68 && b[2] === 51) o = 10 + (b[6] << 21 | b[7] << 14 | b[8] << 7 | b[9]);
      if (b[o] !== 255 || (b[o + 1] & 246) !== 240) return null;
      onAudio(b.subarray(o), null);
      continue;
    }
    let pmt = -1;
    const streams = new Map();
    const es = [], marks = [];
    let esLength = 0;
    const flush = s => {
      if (!s.chunks.length) return;
      const d = join(s.chunks);
      s.chunks = [];
      if (d[0] || d[1] || d[2] !== 1) return;
      const pts = d[7] & 128 ? stamp(d, 9) : null, dts = d[7] & 64 ? stamp(d, 14) : pts;
      const body = d.subarray(9 + d[8]);
      if (s.type !== 27) return onAudio(body, pts);
      if (pts !== null) marks.push([esLength, pts, dts]);
      es.push(body);
      esLength += body.length;
    };
    for (let o = 0; o + 188 <= b.length; o += 188) {
      if (b[o] !== 0x47) continue;
      const pid = (b[o + 1] & 31) << 8 | b[o + 2], start = b[o + 1] & 64;
      let p = o + 4;
      if (b[o + 3] & 32) p += 1 + b[p];
      if (!(b[o + 3] & 16) || p >= o + 188) continue;
      if (start && (pid === 0 || pid === pmt)) {
        const s = p + 1 + b[p], end = s + 3 + ((b[s + 1] & 15) << 8 | b[s + 2]) - 4;
        if (pid === 0) {
          for (let i = s + 8; i < end; i += 4) if (b[i] << 8 | b[i + 1]) pmt = (b[i + 2] & 31) << 8 | b[i + 3];
        } else {
          for (let i = s + 12 + ((b[s + 10] & 15) << 8 | b[s + 11]); i < end; i += 5 + ((b[i + 3] & 15) << 8 | b[i + 4])) {
            const type = b[i], id = (b[i + 1] & 31) << 8 | b[i + 2];
            if (type === 27 || type === 15) { if (!streams.has(id)) streams.set(id, { type, chunks: [] }); }
            else if ([1, 2, 3, 4, 36, 129].includes(type)) unsupported = true;
          }
        }
        continue;
      }
      const s = streams.get(pid);
      if (!s) continue;
      if (start) flush(s);
      if (start || s.chunks.length) s.chunks.push(b.subarray(p, o + 188));
    }
    streams.forEach(flush);
    if (es.length) onVideo(join(es), marks);
  }
  if (unsupported || (!video.length && !audio.length) || (video.length && !sets.length)) return null;
  video.splice(0, Math.max(0, video.findIndex(f => f.key))); // start on a full picture

  // Frame durations; a jump in the timestamps reuses the previous duration
  let last = 3000, time = 0;
  video.forEach((s, i) => {
    const d = i + 1 < video.length ? gap(video[i + 1].dts, s.dts) : last;
    s.dur = last = d > 0 && d < 450000 ? d : last;
    s.off = Math.max(0, gap(s.pts, s.dts));
    s.time = time / 90000; time += s.dur;
  });
  let t = 0;
  audio.forEach(s => { s.time = t / conf.rate; t += s.dur; });
  let skew = video.length && audio.length && conf.first !== null ? gap(conf.first, video[0].pts) / 90000 : 0;
  if (Math.abs(skew) > 5) skew = 0;

  if (mkv) return matroska(video, audio, conf, sets, skew);

  const ftyp = box('ftyp', str('isom'), u32(512), str('isomiso2avc1mp41'));
  let offset = ftyp.length + 8;
  const all = [...video, ...audio].sort((a, b) => a.time - b.time); // interleaved for smooth playback
  for (const s of all) { s.at = offset; offset += s.data.length; }

  const matrix = u32(65536, 0, 0, 0, 65536, 0, 0, 0, 1073741824);
  const full = (type, flags, ...kids) => box(type, u32(flags), ...kids);
  const runs = values => { const r = []; for (const v of values) r.length && r.at(-1)[1] === v ? r.at(-1)[0]++ : r.push([1, v]); return join([u32(r.length), ...r.map(x => u32(...x))]); };
  let length = 0;
  const track = (id, list, scale, isVideo, delay, skip) => {
    const media = list.reduce((n, s) => n + s.dur, 0), ms = Math.round(media * 1000 / scale), wait = Math.round(delay * 1000);
    length = Math.max(length, ms + wait);
    const [w, h] = isVideo ? size(sets[0].sps) : [0, 0];
    const entries = isVideo
      ? sets.map(({ sps, pps }) => {
          const [wide, high] = size(sps);
          return box('avc1', u32(0), u16(0, 1), u32(0, 0, 0, 0), u16(wide, high), u32(0x480000, 0x480000, 0), u16(1), new Uint8Array(32), u16(24, 0xffff),
            box('avcC', new Uint8Array([1, sps[1], sps[2], sps[3], 255, 225]), u16(sps.length), sps, new Uint8Array([pps.length]), ...pps.flatMap(p => [u16(p.length), p])));
        })
      : [box('mp4a', u32(0), u16(0, 1), u32(0, 0), u16(conf.ch, 16, 0, 0), u32(conf.rate * 65536),
          full('esds', 0, new Uint8Array([3, 25, 0, 0, 0, 4, 17, 64, 21, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5, 2, conf.type << 3 | conf.idx >> 1, (conf.idx & 1) << 7 | conf.ch << 3, 6, 1, 2])))];
    const changes = [];
    list.forEach((f, i) => { if (!i || f.cfg !== list[i - 1].cfg) changes.push(u32(i + 1, 1, (f.cfg || 0) + 1)); });
    const stbl = [full('stsd', 0, u32(entries.length), ...entries), full('stts', 0, runs(list.map(s => s.dur))),
      ...(isVideo ? [full('ctts', 0, runs(list.map(s => s.off))), full('stss', 0, u32(list.filter(s => s.key).length, ...[]), join(list.flatMap((s, i) => (s.key ? [u32(i + 1)] : []))))] : []),
      full('stsc', 0, u32(changes.length), ...changes), full('stsz', 0, u32(0, list.length), join(list.map(s => u32(s.data.length)))),
      full('stco', 0, u32(list.length), join(list.map(s => u32(s.at))))];
    return box('trak',
      full('tkhd', 3, u32(0, 0, id, 0, ms + wait, 0, 0, 0), u16(isVideo ? 0 : 256, 0), matrix, u32(w * 65536, h * 65536)),
      box('edts', full('elst', 0, u32(wait ? 2 : 1), ...(wait ? [u32(wait, -1, 65536)] : []), u32(ms, skip, 65536))),
      box('mdia', full('mdhd', 0, u32(0, 0, scale, media), u16(0x55c4, 0)),
        full('hdlr', 0, u32(0), str(isVideo ? 'vide' : 'soun'), u32(0, 0, 0), new Uint8Array(1)),
        box('minf', isVideo ? full('vmhd', 1, u32(0, 0)) : full('smhd', 0, u32(0)),
          box('dinf', full('dref', 0, u32(1), full('url ', 1))), box('stbl', ...stbl))));
  };
  const traks = [];
  if (video.length) traks.push(track(1, video, 90000, true, Math.max(0, -skew), video[0].off));
  if (audio.length) traks.push(track(2, audio, conf.rate, false, Math.max(0, skew), 0));
  const moov = box('moov', full('mvhd', 0, u32(0, 0, 1000, length, 65536), u16(256, 0), u32(0, 0), matrix, u32(0, 0, 0, 0, 0, 0, 3)), ...traks);
  return new Blob([ftyp, u32(offset - ftyp.length), str('mdat'), ...all.map(s => s.data), moov], { type: 'video/mp4' });
}
function matroska(video, audio, conf, sets, skew) {
  const num = n => { const a = []; do { a.unshift(n % 256); n = Math.floor(n / 256); } while (n); return new Uint8Array(a); };
  const el = (id, ...kids) => { const body = join(kids); return join([num(id), new Uint8Array([1, 0, 0, 0]), u32(body.length), body]); };
  const float = x => { const a = new Uint8Array(8); new DataView(a.buffer).setFloat64(0, x); return a; };
  // keep video in decoding order, merged with audio
  const order = [];
  const vs = video.map(s => ({ track: 1, data: s.data, key: s.key, dec: s.time + Math.max(0, -skew), t: Math.max(0, Math.round((s.time + (s.off - video[0].off) / 90000 + Math.max(0, -skew)) * 1000)) }));
  const as = audio.map(s => ({ track: 2, data: s.data, key: true, dec: s.time + Math.max(0, skew), t: Math.round((s.time + Math.max(0, skew)) * 1000) }));
  order.push(...[...vs, ...as].sort((a, b) => a.dec - b.dec));
  const clusters = [];
  let now;
  for (const b of order) {
    if (!now || b.t - now.t > 30000 || (b.track === 1 && b.key && b.t - now.t >= 1000)) clusters.push(now = { t: b.t, blocks: [] });
    const rel = b.t - now.t;
    now.blocks.push(el(0xa3, new Uint8Array([128 | b.track, rel >> 8 & 255, rel & 255, b.key ? 128 : 0]), b.data));
  }
  const tracks = [];
  if (video.length) {
    const { sps, pps } = sets[0], [w, h] = size(sps);
    const avcc = join([new Uint8Array([1, sps[1], sps[2], sps[3], 255, 225]), u16(sps.length), sps, new Uint8Array([pps.length]), ...pps.flatMap(p => [u16(p.length), p])]);
    tracks.push(el(0xae, el(0xd7, num(1)), el(0x73c5, num(1)), el(0x83, num(1)), el(0x86, str('V_MPEG4/ISO/AVC')), el(0x63a2, avcc), el(0xe0, el(0xb0, num(w)), el(0xba, num(h)))));
  }
  if (audio.length) tracks.push(el(0xae, el(0xd7, num(2)), el(0x73c5, num(2)), el(0x83, num(2)), el(0x86, str('A_AAC')),
    el(0x63a2, new Uint8Array([conf.type << 3 | conf.idx >> 1, (conf.idx & 1) << 7 | conf.ch << 3])), el(0xe1, el(0xb5, float(conf.rate)), el(0x9f, num(conf.ch)))));
  const end = order.reduce((n, b) => Math.max(n, b.t), 0) + 40;
  const info = el(0x1549a966, el(0x2ad7b1, num(1000000)), el(0x4489, float(end)), el(0x4d80, str('Clipnest')), el(0x5741, str('Clipnest')));
  const trackList = el(0x1654ae6b, ...tracks);
  const bodies = clusters.map(c => el(0x1f43b675, el(0xe7, num(c.t)), ...c.blocks));
  const cues = base => { let at = base; return el(0x1c53bb6b, ...clusters.map((c, i) => { const point = el(0xbb, el(0xb3, u32(c.t)), el(0xb7, el(0xf7, num(video.length ? 1 : 2)), el(0xf1, u32(at)))); at += bodies[i].length; return point; })); };
  const index = cues(info.length + trackList.length + cues(0).length);
  const parts = [info, trackList, index, ...bodies];
  const total = parts.reduce((n, p) => n + p.length, 0);
  return new Blob([el(0x1a45dfa3, el(0x4282, str('matroska')), el(0x4287, num(4)), el(0x4285, num(2))),
    num(0x18538067), new Uint8Array([1, 0, 0, 0]), u32(total), ...parts], { type: 'video/x-matroska' });
}
if (typeof module !== 'undefined') module.exports = remux;
