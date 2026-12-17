// js/loudness.js: how loud a song is, so music.js can play every song about equally loud.
// The measure is the one radio and streaming use (ITU-R BS.1770, in LUFS): the sound goes through a filter that hears
// roughly like an ear does, its power is averaged over 0.4 s blocks, and quiet blocks (intros, pauses) are left out.
// Each song is decoded once, in the background, and the result is kept in this browser's storage.

const RATE = 48000;                     // the filter numbers below are for this rate (the browser converts while decoding)
const KEY = 'skybreak_loud', MAX_KEPT = 5000;
const MAX_MINUTES = 12;                 // a decoded song takes about 23 MB a minute, so longer ones are not decoded whole
const MP3_PART = 4e6;                   // ... except mp3: any piece of the file can be decoded on its own (bytes)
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
// -> LUFS, or null when it can't be told (too long, can't be decoded, silent). wanted() false = stop, nobody needs it.
export async function measure(file, wanted = () => true) {
  if (!canMeasure()) return null;
  try {
    let part = file;
    if (/\.mp3$/i.test(file.name) && file.size > MP3_PART * 2) {
      const at = Math.floor((file.size - MP3_PART) / 2);
      part = file.slice(at, at + MP3_PART);
    } else if (!(await minutesOf(file) <= MAX_MINUTES)) return null;
    if (!wanted()) return null;
    const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await part.arrayBuffer());
    const channels = [];
    for (let c = 0; c < Math.min(2, audio.numberOfChannels); c++) channels.push(audio.getChannelData(c));
    const powers = [];
    let t = performance.now();
    for (const p of blockPowers(channels)) {
      powers.push(p);
      if (performance.now() - t > 3) {                 // at most 3 ms at a time, so the game doesn't stutter
        await new Promise(r => setTimeout(r, 0));
        if (!wanted()) return null;
        t = performance.now();
      }
    }
    return gated(powers);
  } catch { return null; }
}

/* ---------- results, kept in this browser's storage: { "file name|size": LUFS } ---------- */
let kept = null;
const load = () => { if (!kept) { try { kept = JSON.parse(localStorage.getItem(KEY)); } catch {} if (!kept || typeof kept !== 'object' || Array.isArray(kept)) kept = {}; } return kept; };
const keyOf = file => `${file.name}|${file.size}`;
export function known(file) { const v = load()[keyOf(file)]; return Number.isFinite(v) ? v : null; }
export function keep(file, lufs) {
  const all = load();
  all[keyOf(file)] = Math.round(lufs * 10) / 10;
  const names = Object.keys(all);
  for (const n of names.slice(0, Math.max(0, names.length - MAX_KEPT))) delete all[n];
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch {}
}
