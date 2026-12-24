// js/loudness.js: how loud a song is, so music.js can play every song about equally loud.
// The measure is the one radio and streaming use (ITU-R BS.1770, in LUFS): the sound goes through a filter that hears
// roughly like an ear does, its power is averaged over 0.4 s blocks, and quiet blocks (intros, pauses) are left out.
// Each song is decoded once, in the background, and the result is kept in this browser's storage.
// The same decoding also finds the silence at the start and the end of the song, for the Music window's "Skip silence".

const RATE = 48000;                     // the filter numbers below are for this rate (the browser converts while decoding)
const KEY = 'skybreak_loud', KEY_QUIET = 'skybreak_quiet', MAX_KEPT = 5000;
const MAX_MINUTES = 12;                 // a decoded song takes about 23 MB a minute, so longer ones are not decoded whole
const MP3_PART = 4e6;                   // ... except mp3: any piece of the file can be decoded on its own (bytes)
const MP3_END = 2.5e6;                  // the piece at each end that is looked through for silence (about a minute, or more)
export const TARGET = -14;              // LUFS every song is brought to (the usual level of streaming services)
const TYPICAL = -11;                    // what a song is taken for until it has been measured

// the volume factor for a song this loud (above 1 for quiet songs)
export const gainFor = lufs => Math.max(0.05, Math.min(4, 10 ** ((TARGET - (Number.isFinite(lufs) ? lufs : TYPICAL)) / 20)));

// Power of 0.4 s blocks spread over the song (about 250 are enough), one per step so the caller can take breaks.
function* blockPowers(channels) {
  const len = channels[0].length, size = Math.round(0.4 * RATE), warm = Math.round(0.05 * RATE);
  const step = Math.max(size, Math.floor(len / 250));
  for (let start = 0; start + size <= len; start += step) {
    let sum = 0;
    for (const d of channels) {
      let x1 = 0, x2 = 0, y1 = 0, y2 = 0, z1 = 0, z2 = 0, s = 0;
      for (let i = Math.max(0, start - warm); i < start + size; i++) {     // (a short run-up lets the filter settle)
        const x = d[i];
        const y = 1.53512485958697 * x - 2.69169618940638 * x1 + 1.19839281085285 * x2 + 1.69065929318241 * y1 - 0.73248077421585 * y2;
        const z = y - 2 * y1 + y2 + 1.99004745483398 * z1 - 0.99007225036621 * z2;
        x2 = x1; x1 = x; y2 = y1; y1 = y; z2 = z1; z1 = z;
        if (i >= start) s += z * z;
      }
      sum += s / size;
    }
    yield channels.length === 1 ? sum * 2 : sum;       // a mono song comes out of both speakers
  }
}
const toLufs = p => -0.691 + 10 * Math.log10(p);
const mean = a => a.reduce((t, v) => t + v, 0) / a.length;
// blocks under -70 LUFS are silence; blocks 10 under the average of the rest don't count either
function gated(powers) {
  const heard = powers.filter(p => toLufs(p) > -70);
  if (!heard.length) return null;
  const gate = toLufs(mean(heard)) - 10;
  return toLufs(mean(heard.filter(p => toLufs(p) > gate)));
}
export const loudness = channels => gated([...blockPowers(channels)]);

// How much of the start and the end is silent, in seconds: [start, end]. Silent = under -60 dB, far below anything heard
// next to a song. A little is left on both sides, so no first note or last echo is cut. null: all of it is silent.
const HUSH = 10 ** (-60 / 20), WINDOW = Math.round(0.02 * RATE);
export function silentEnds(channels, rate = RATE) {
  const len = channels[0].length, n = Math.ceil(len / WINDOW);
  const heard = w => channels.some(d => {
    const from = w * WINDOW, to = Math.min(len, from + WINDOW);
    let s = 0, q = 0;
    for (let i = from; i < to; i++) { s += d[i]; q += d[i] * d[i]; }
    return q / (to - from) - (s / (to - from)) ** 2 > HUSH * HUSH;      // (without a constant offset, which is not a sound)
  });
  let a = 0, b = n - 1;
  while (a < n && !heard(a)) a++;
  if (a === n) return null;
  while (!heard(b)) b--;
  const trim = (s, leave) => (s - leave < 0.2 ? 0 : Math.round((s - leave) * 100) / 100);
  return [trim(a * WINDOW / rate, 0.1), trim((len - Math.min(len, (b + 1) * WINDOW)) / rate, 0.3)];
}

export const canMeasure = () => typeof OfflineAudioContext === 'function';

function minutesOf(file) {
  return new Promise(done => {
    const a = new Audio(), url = URL.createObjectURL(file);
    const end = v => { clearTimeout(timer); a.onloadedmetadata = a.onerror = null; a.removeAttribute('src'); URL.revokeObjectURL(url); done(v); };
    const timer = setTimeout(() => end(Infinity), 8000);
    a.preload = 'metadata';
    a.onloadedmetadata = () => end(a.duration / 60);
    a.onerror = () => end(Infinity);
    a.src = url;
  });
}
async function decode(part) {
  const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await part.arrayBuffer());
  const channels = [];
  for (let c = 0; c < Math.min(2, audio.numberOfChannels); c++) channels.push(audio.getChannelData(c));
  return channels;
}
// where the sound of an mp3 starts: after the ID3 tag, which can hold a cover picture of several MB
async function mp3Start(file) {
  const b = new Uint8Array(await file.slice(0, 10).arrayBuffer());
  return b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33 ? 10 + (b[6] << 21 | b[7] << 14 | b[8] << 7 | b[9]) : 0;
}
// -> { lufs, quiet }: the loudness and the silence at both ends ([start, end] in seconds). Each is null when it can't be
// told (too long, can't be decoded, all silent). ends: also look at a big mp3's ends (they are decoded separately).
// wanted() false = stop, nobody needs it.
export async function measure(file, wanted = () => true, ends = false) {
  const none = { lufs: null, quiet: null };
  if (!canMeasure()) return none;
  try {
    let part = file, quiet = null;
    const big = /\.mp3$/i.test(file.name) && file.size > MP3_PART * 2;
    if (big) {
      const at = Math.floor((file.size - MP3_PART) / 2);
      part = file.slice(at, at + MP3_PART);
      if (ends) {
        const from = await mp3Start(file);
        const first = silentEnds(await decode(file.slice(from, from + MP3_END)));
        if (!wanted()) return none;
        const last = silentEnds(await decode(file.slice(-MP3_END)));
        quiet = [first ? first[0] : 0, last ? last[1] : 0];
      }
    } else if (!(await minutesOf(file) <= MAX_MINUTES)) return none;
    if (!wanted()) return none;
    const channels = await decode(part);
    if (!big) quiet = silentEnds(channels) || [0, 0];
    const powers = [];
    let t = performance.now();
    for (const p of blockPowers(channels)) {
      powers.push(p);
      if (performance.now() - t > 3) {                 // at most 3 ms at a time, so the game doesn't stutter
        await new Promise(r => setTimeout(r, 0));
        if (!wanted()) return none;
        t = performance.now();
      }
    }
    return { lufs: gated(powers), quiet };
  } catch { return none; }
}

/* ---------- results, kept in this browser's storage: { "file name|size": LUFS } and { "file name|size": [start, end] } ---------- */
const kept = {};
const load = key => {
  if (!kept[key]) {
    let o = null;
    try { o = JSON.parse(localStorage.getItem(key)); } catch {}
    kept[key] = o && typeof o === 'object' && !Array.isArray(o) ? o : {};
  }
  return kept[key];
};
const keyOf = file => `${file.name}|${file.size}`;
function put(key, file, v) {
  const all = load(key);
  all[keyOf(file)] = v;
  const names = Object.keys(all);
  for (const n of names.slice(0, Math.max(0, names.length - MAX_KEPT))) delete all[n];
  try { localStorage.setItem(key, JSON.stringify(all)); } catch {}
}
export function known(file) { const v = load(KEY)[keyOf(file)]; return Number.isFinite(v) ? v : null; }
export const keep = (file, lufs) => put(KEY, file, Math.round(lufs * 10) / 10);
export function knownQuiet(file) { const v = load(KEY_QUIET)[keyOf(file)]; return Array.isArray(v) && v.length === 2 && v.every(x => Number.isFinite(x) && x >= 0) ? v : null; }
export const keepQuiet = (file, ends) => put(KEY_QUIET, file, ends);
