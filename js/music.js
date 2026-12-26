// js/music.js: music while you play, from the player's own songs. The files stay on the player's computer: the browser
// reads them in place and nothing is uploaded or copied anywhere.
//   - Chrome / Edge: pick a folder (showDirectoryPicker). The folder is remembered (IndexedDB); on the next visit the
//     browser either still allows it (Chrome's "allow on every visit") or asks once with one click.
//   - Safari / Firefox: pick a folder through a file input (webkitdirectory). Browsers do not let a page remember it, so
//     it is picked again on each visit.
//   - Phones (no folder picking): pick songs (several at once).
// Modes: 'one' (repeat this song), 'order' (the folder's order, then from the top), 'shuffle' (every song once per
// round, in a random order, then a new round). Music has its own volume and play / pause; the Sound button only
// mutes the game's sound effects.
// The keys on a keyboard, headset or speaker (next / previous / play / pause) work too, through the browser's Media
// Session, which also shows the song's name in the system's player.

// After a refresh the same song goes on where it was: this browser's storage keeps which song, how far in, and the last
// few before it (NOW_KEY; not in save.txt and never sent anywhere). .mp4 videos work too: only their sound is played.
// Every song is played about equally loud (loudness.js): the player's volume times a factor for the song.
// iPhones and iPads ignore an <audio>'s volume, so there the sound goes through Web Audio, which has a volume of its own
// (route). When iOS takes the audio away (another app plays), both are made new at the next touch (renew).
// Skip silence (settings().trim, a check box): the player's songs start at their first sound and end after their last one.
// Until the player picks their own songs, the game's own theme plays (music/theme.mp3, made by music/theme.js), on a
// loop. Once they pick their own, those are remembered (settings().src = 'mine'); while a remembered folder can't be
// read yet (Chrome wants a click, other browsers want it picked again), the theme plays meanwhile. Going to the theme
// keeps the player's songs: My songs goes back to them (same visit: as they were; after a refresh: Chrome's folder).

import { Save } from './save.js';
import { Sound, isIOS } from './sound.js';
import { gainFor, measure, known, keep, knownQuiet, keepQuiet, canMeasure } from './loudness.js';

export const AUDIO_EXT = /\.(mp3|mp4|m4a|aac|wav|ogg|oga|opus|flac|webm)$/i;
export const MODES = ['one', 'order', 'shuffle'];
export const MODE_LABEL = { one: 'Repeat one', order: 'In order', shuffle: 'Shuffle' };
export const MAX_TRACKS = 10000;
export const THEME = { name: 'Skybreak Protocol (Main Theme)', url: './music/theme.mp3?v=1' };   // bump v when the file changes
let themeFile = null;
const themeTrack = () => ({ name: THEME.name, path: 'theme.mp3', theme: true, handle: { getFile() {
  if (!themeFile) themeFile = fetch(THEME.url).then(r => { if (!r.ok) throw new Error(r.status); return r.blob(); })
    .then(b => new File([b], 'skybreak-theme.mp3', { type: 'audio/mpeg' }))
    .catch(e => { themeFile = null; throw e; });
  return themeFile;
} } });
const MAX_DEPTH = 4;
const NOW_KEY = 'skybreak_now', KEEP_BEFORE = 30;
export const trackName = file => String(file || '').replace(/^.*[\\/]/, '').replace(AUDIO_EXT, '');

// Search: the positions of the songs that have every word of q in their name or folder, names first. Capitals and
// accents don't matter (a Mac also stores accents in file names differently from how they are typed).
const fold = s => String(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function searchTracks(tracks, q) {
  const words = fold(q || '').split(/\s+/).filter(Boolean);
  if (!words.length) return tracks.map((t, i) => i);
  const byName = [], byFolder = [];
  tracks.forEach((t, i) => {
    if (t.key === undefined) { t.key = fold(t.name); t.keyAll = fold(trackFolder(t)) + ' ' + t.key; }
    if (words.every(w => t.key.includes(w))) byName.push(i);
    else if (words.every(w => t.keyAll.includes(w))) byFolder.push(i);
  });
  return byName.concat(byFolder);
}
// the folders a song is in, inside the chosen one ("" at the top)
export const trackFolder = t => String(t.path || '').split('/').slice(t.file && t.path.includes('/') ? 1 : 0, -1).join(' / ');

// Does an mp4 / m4a have a sound track at all? Some downloaders save only the picture: the browser then "plays" it in
// silence. Walks the file's boxes to its table of contents (moov) and looks for a track of the sound kind.
// (Anything it can't read counts as yes: then the browser decides.)
export async function hasSound(file) {
  if (!/\.(mp4|m4a)$/i.test(file.name || '') || !file.slice) return true;
  try {
    for (let at = 0, n = 0; at + 8 <= file.size && n < 200; n++) {
      const head = new DataView(await file.slice(at, at + 16).arrayBuffer());
      let size = head.getUint32(0);
      if (size === 1) size = Number(head.getBigUint64(8));
      if (size === 0) size = file.size - at;             // (the last box may leave its size out)
      if (size < 8) return true;
      if (head.getUint32(4) === 0x6d6f6f76) {            // 'moov'
        const text = new TextDecoder('latin1').decode(await file.slice(at, at + size).arrayBuffer());
        return !/hdlr/.test(text) || /hdlr[\s\S]{8}soun/.test(text);
      }
      at += size;
    }
  } catch {}
  return true;
}

// Which song comes next. Pure (no audio, no DOM), so it can be tested on its own.
export class Playlist {
  constructor(count = 0, rand = Math.random) { this.rand = rand; this.reset(count); }
  reset(count) {
    this.count = count;
    this.current = -1;
    this.played = new Set();      // songs already played in this shuffle round (the current one included)
    this.history = [];            // what played before, for "previous"
    this.queued = -1;             // shuffle: the next song, when peek() has already drawn it
  }
  // shuffle: the songs that can come next. All played = a new round, never the same song twice in a row
  pool() {
    const all = [...Array(this.count).keys()], left = all.filter(i => !this.played.has(i));
    return left.length ? left : all.filter(i => i !== this.current || this.count === 1);
  }
  // which song Next would play, without playing it
  peek(mode) {
    if (!this.count || this.current < 0) return -1;
    if (mode !== 'shuffle') return (this.current + 1) % this.count;
    const pool = this.pool();
    if (!pool.includes(this.queued)) this.queued = pool[Math.floor(this.rand() * pool.length)];
    return this.queued;
  }
  // carry on after a refresh: this song, and the ones that played before it
  restore(i, before = []) {
    this.current = i;
    this.history = before.slice();
    this.played = new Set([...before, i]);
  }
  start(i) {
    if (this.current >= 0 && this.current !== i) this.history.push(this.current);
    if (this.history.length > 200) this.history.shift();
    this.current = i;
    this.played.add(i);
    return i;
  }
  // the next song: after one ends (ended = true) or when the player skips (ended = false)
  next(mode, ended = false) {
    const n = this.count;
    if (!n) return -1;
    if (this.current < 0) return this.start(mode === 'shuffle' ? Math.floor(this.rand() * n) : 0);
    if (mode === 'one' && ended) return this.current;                    // repeat this song (skipping still moves on)
    if (mode === 'shuffle') {
      const pool = this.pool();
      const i = pool.includes(this.queued) ? this.queued : pool[Math.floor(this.rand() * pool.length)];
      if (this.played.size >= n) this.played.clear();                     // the round is over: a new round
      this.queued = -1;
      return this.start(i);
    }
    return this.start((this.current + 1) % n);
  }
  // "previous". In order / Repeat one: the song above this one in the list, and from the first one round to the last.
  // Shuffle: the song that really played before this one; with none left to go back to, another random one.
  prev(mode = 'shuffle') {
    const n = this.count;
    if (!n) return -1;
    if (mode !== 'shuffle') {
      this.current = this.current < 0 ? n - 1 : (this.current - 1 + n) % n;
    } else {
      while (this.history.length && this.history[this.history.length - 1] === this.current) this.history.pop();
      if (this.history.length) this.current = this.history.pop();
      else if (n > 1) {
        const others = [...Array(n).keys()].filter(i => i !== this.current);
        const fresh = others.filter(i => !this.played.has(i));
        const pool = fresh.length ? fresh : others;
        this.current = pool[Math.floor(this.rand() * pool.length)];
      } else this.current = 0;
    }
    this.played.add(this.current);
    return this.current;
  }
}

/* ---------- the remembered folder (Chrome / Edge): one FileSystemDirectoryHandle in IndexedDB ---------- */
const DB = 'skybreak', STORE = 'music';
function idb() {
  return new Promise((ok, bad) => {
    if (typeof indexedDB === 'undefined') { bad(new Error('no IndexedDB')); return; }
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => bad(r.error);
  });
}
async function idbDo(mode, fn) {
  const db = await idb();
  return new Promise((ok, bad) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => { db.close(); ok(req && req.result); };
    tx.onerror = () => { db.close(); bad(tx.error); };
  });
}
const saveHandle = h => idbDo('readwrite', s => s.put(h, 'folder')).catch(() => {});
const loadHandle = () => idbDo('readonly', s => s.get('folder')).catch(() => null);

async function scanDir(dir, out, onFound, depth = 0, path = '') {
  if (depth > MAX_DEPTH || out.length >= MAX_TRACKS) return;
  const entries = [];
  for await (const e of dir.values()) entries.push(e);
  entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  for (const e of entries) {
    if (out.length >= MAX_TRACKS) return;
    if (e.kind === 'file' && AUDIO_EXT.test(e.name)) { out.push({ name: trackName(e.name), path: path + e.name, handle: e }); onFound(out.length); }
    else if (e.kind === 'directory') await scanDir(e, out, onFound, depth + 1, path + e.name + '/');
  }
}

export const volumeLocked = isIOS;

export const Music = {
  tracks: [],                 // [{ name, path, file? , handle? }]
  list: new Playlist(),
  folder: '',                 // the folder's name, for the "24 songs from Gaming" line
  isTheme: false,             // the game's theme is loaded (not the player's own songs)
  mineName: '',               // the player's remembered folder, while the theme plays until it can be read
  saved: null,                // the player's songs while the theme plays (this visit only): { tracks, folder }
  state: 'none',              // 'none' | 'loading' (reading the folder) | 'ready' | 'allow' (Chrome remembered the folder but wants a click) | 'again' (pick it again)
  audio: null,
  handle: null,
  url: null,
  fails: 0,
  silent: 0,                  // how many songs turned out to have no sound (track.silent)
  picked: null,               // the song picked from the list by hand
  onSkip: null,               // main.js shows the "has no sound" message
  dir: 1,                     // which way the last skip went, so a file that can't play is passed in the same direction
  loads: 0,                   // counts play() calls: only the newest one may start its song
  scans: 0,                   // the same for reading folders
  found: 0,                   // songs found so far while a folder is being read
  pendingAt: null,            // seconds into the song where it will start, until the audio has got there (then null)
  from: 0,                    // where in the song listening started (not 0 after a refresh)
  soundFrom: 0,               // where the check for a silent sound track counts from (moves with every jump)
  len: { path: '', secs: 0 }, // how long the current song is, also while it is not opened yet (after a refresh)
  savedT: 0,
  gain: 1,                    // the factor for the song playing now (loudness.js)
  file: null,                 // the file playing now
  quiet: null,                // the silence at its start and end, in seconds: [start, end]; null = not measured (yet)
  fade: 0,                    // timer while the factor is moving
  node: null,                 // iPhone: the way through Web Audio { ctx, gain, tap }
  tries: 0,                   // iPhone: how often the audio was made new without the song moving on since
  back: false, stale: false,  // iPhone: another app was in front since the last touch / since the audio was made (cameBack)
  sought: false,              // iPhone: the song was opened again to start where the progress bar was let go (reopen)
  noLength: false,            // the browser does not know how long the song is yet (lateLength)
  hushed: false, hushT: 0,    // iPhone: silent while the song jumps (hush)
  plain: false,               // iPhone: Web Audio let us down, so the plain player (its volume is the phone's buttons)
  job: Promise.resolve(),     // songs are measured one after the other
  listeners: [],
  tickers: [],

  canPickFolder() { return typeof globalThis.showDirectoryPicker === 'function'; },
  settings() { return Save.data.music || (Save.data.music = { mode: 'shuffle', vol: 0.6, playing: true, had: false, src: 'theme', trim: false }); },
  onChange(fn) { this.listeners.push(fn); },
  onTick(fn) { this.tickers.push(fn); },             // the song moved on (about 4 times a second)
  emit() { this.showInSystem(); for (const f of this.listeners) { try { f(); } catch {} } },
  playing() { return !!(this.audio && !this.audio.paused && this.list.current >= 0 && !(this.node && Sound.lost)); },     // (lost: it stands still)
  nowName() { const t = this.tracks[this.list.current]; return t ? t.name : ''; },

  ensureAudio() {
    if (this.audio || typeof Audio === 'undefined') return this.audio;
    const a = this.audio = new Audio();
    a.preload = 'auto';
    this.applyVol();
    a.onended = () => {
      if (this.pendingAt !== null) return;     // (skipSilence already went on: the next song is being opened)
      this.dir = 1; this.play(this.list.next(this.settings().mode, true));
    };
    a.onerror = () => {                         // a file the browser can't play: skip it (and stop if none play)
      if (++this.fails >= Math.min(this.tracks.length, 8)) { this.fails = 0; this.emit(); return; }
      this.goOn();
    };
    a.onseeked = () => this.land();
    a.ondurationchange = () => this.lateLength();
    a.onplaying = () => { this.fails = 0; this.emit(); };
    a.onpause = () => { this.remember(); this.emit(); };
    a.onloadedmetadata = () => {                // go to where the song was before a refresh
      this.noLength = a.duration === 0;         // not known yet: a jump would land on 0:00 (lateLength)
      if (this.noLength) return;
      const t = this.tracks[this.list.current];
      if (t) this.len = { path: t.path, secs: Number.isFinite(a.duration) ? a.duration : 0 };
      const at = this.pendingAt || 0;
      const to = Math.max(at > 0 && (this.sought || !(at > a.duration - 2)) ? at : 0, this.ends()[0]);
      if (to) a.currentTime = to; else this.land();
      this.soundFrom = to;
      this.from = this.sought ? this.ends()[0] : to;
      this.sought = false;
      this.pendingAt = null;
      this.emit();
    };
    a.ontimeupdate = () => {
      this.lateLength();
      this.skipSilence();
      if (this.pendingAt === null) { this.from = Math.min(this.from, a.currentTime); this.soundFrom = Math.min(this.soundFrom, a.currentTime); }
      for (const f of this.tickers) { try { f(); } catch {} }
      if (Math.abs(Date.now() - this.savedT) > 2000) this.remember();
      // a sound track in a format this browser can't decode (AC-3, ALAC...) also "plays" in silence; Chrome and Safari
      // say how much sound they decoded
      const t = this.tracks[this.list.current];
      if (t && this.pendingAt === null && a.currentTime - this.soundFrom > 2 && a.webkitAudioDecodedByteCount === 0 && /\.(mp4|m4a|webm)$/i.test(t.path)) this.skipSilent(t);
    };
    if (!this.wired) {
      this.wired = true;
      if (typeof addEventListener === 'function') addEventListener('pagehide', () => this.remember());
      this.wireMediaKeys();
      if (volumeLocked()) {
        Sound.onRunning(() => { this.route(); if (this.back) { this.back = false; this.session(true); } });
        if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('visibilitychange', () => { if (!document.hidden) this.cameBack(); });
        Sound.onRenewed(() => { this.tries++; this.renew(this.tries > 2); });
        Sound.onLost(() => this.emit());
        Sound.onWoken(() => {                    // back from another app, and the audio runs: go on without a touch, if iOS lets us
          if (this.settings().playing && this.url && this.audio && this.audio.paused) this.audio.play().catch(() => this.waitForInput());
          this.emit();
        });
      }
    }
    this.route();
    return a;
  },

  // some browsers know the length only later, and do not always say so
  lateLength() { const a = this.audio; if (this.noLength && a.duration > 0) a.onloadedmetadata(); },

  // Skip silence: how much to leave out at the start and the end of this song
  ends() {
    const [a, b] = this.settings().trim && !this.isTheme && this.quiet || [0, 0];
    return a + b < this.duration() - 1 ? [a, b] : [0, 0];
  },
  // (as the song plays: this also catches a song that was measured only after it had started, and Repeat one)
  skipSilence() {
    const a = this.audio, [start, end] = this.ends();
    if (this.pendingAt !== null || a.paused || !(start || end)) return;
    if (a.currentTime < start - 0.1) this.jump(start);
    else if (end && a.currentTime >= this.duration() - end) { if (a.loop) this.jump(start); else a.onended(); }
  },
  jump(to) { this.audio.currentTime = this.soundFrom = to; },
  // iPhone: no sound until the jump has landed (land) and what was still in store is through
  hush() {
    if (!this.node) return;
    clearTimeout(this.hushT);
    this.hushed = true; this.applyVol();
    this.hushT = setTimeout(() => this.unhush(), 2000);      // (whatever happens)
  },
  land() { if (this.hushed) { clearTimeout(this.hushT); this.hushT = setTimeout(() => this.unhush(), 300); } },
  unhush() { clearTimeout(this.hushT); this.hushed = false; this.applyVol(); },

  // iPhone: send the sound through Web Audio, as soon as that runs (it needs a touch first; now: do not wait for it)
  route(now = false) {
    const ctx = Sound.context();
    if (this.node || this.plain || !this.audio || !volumeLocked() || !ctx || !(now || ctx.state === 'running')) return;
    this.session();
    try {
      const src = ctx.createMediaElementSource(this.audio), gain = ctx.createGain(), tap = ctx.createAnalyser();
      src.connect(tap); tap.connect(gain); gain.connect(ctx.destination);
      this.node = { ctx, gain, tap, heard: new Float32Array(tap.fftSize), t: -1, bad: 0, stuck: 0 };
    } catch { this.plain = true; return; }
    this.applyVol();
    clearInterval(this.watching);
    this.watching = setInterval(() => this.watch(), 1000);
  },
  // (Web Audio alone would be muted by the phone's silent switch and stop in the background; music players are not)
  // again: after another app used the sound, iOS can forget that this is music and keep everything silent, while the song
  // runs on and every value looks fine (WebKit bug 323104). Setting the same type once more is ignored, so it goes to
  // another one and back.
  session(again = false) {
    try {
      const s = navigator.audioSession, type = this.settings().playing ? 'playback' : 'auto';
      if (!s) return;
      if (again && type === 'playback') { s.type = 'ambient'; setTimeout(() => this.session(), 0); } else s.type = type;
    } catch {}
  },
  // iPhone: back from another app. The page can't tell whether it is silent now, so always: at once, at the next touch,
  // and Play after a pause makes the audio new.
  cameBack() { this.back = this.stale = true; this.session(true); },
  // Once a second, while a song should be playing:
  // - it does not move on: iOS took the audio away (Sound.lost: all new at the next touch; when that did not help twice,
  //   the plain player);
  // - nothing comes through for 8 s (not counting the silence at the song's ends): back to the plain player.
  watch() {
    const n = this.node, a = this.audio;
    if (!n || a.paused || Sound.lost || this.pendingAt !== null || (typeof document !== 'undefined' && document.hidden)) { if (n) n.bad = n.stuck = 0; return; }
    const t = a.currentTime;
    n.stuck = t === n.t ? n.stuck + 1 : 0;
    if (t > n.t && n.t >= 0) this.tries = 0;
    let silent = false;
    if (n.ctx.state === 'running') {
      n.tap.getFloatTimeDomainData(n.heard);
      const [start, end] = this.quiet || [30, 30];
      silent = t > n.t && t > start + 1 && t < this.duration() - end - 1 && n.heard.every(x => x === 0);
    }
    n.t = t;
    n.bad = silent ? n.bad + 1 : 0;
    if (n.bad >= 8) {
      this.renew(true);
    } else if (n.stuck >= 2) Sound.lose();
  },
  // A new player that goes on where this one is (one that went through Web Audio never leaves it, so it can't be kept).
  // plain: without Web Audio
  renew(plain = false) {
    const old = this.audio;
    if (!old) return;
    const at = this.pendingAt !== null ? this.pendingAt : old.currentTime;
    clearInterval(this.watching);
    if (this.node) try { this.node.gain.disconnect(); } catch {}      // (what it still had in store)
    this.plain = plain; this.node = null; this.audio = null;
    for (const k of ['onended', 'onerror', 'onseeked', 'ondurationchange', 'onplaying', 'onpause', 'onloadedmetadata', 'ontimeupdate']) old[k] = null;
    old.pause();
    const a = this.ensureAudio();
    this.route(true);
    this.hush();                                // (it runs from 0:00 until it knows the song and can jump)
    this.sought = this.noLength = this.stale = false;
    this.session(true);
    this.renewedAt = Date.now();
    if (this.url) {
      this.pendingAt = at;
      a.src = this.url; a.loop = old.loop;
      if (this.settings().playing) a.play().catch(() => this.waitForInput());
      try { old.removeAttribute('src'); old.load(); } catch {}      // (iPhones keep few players)
    }
    if (plain && this.onSkip) this.onSkip("Use the phone's buttons for the music volume: the slider stopped working");
    this.emit();
  },

  // The same player opens the same song again, at another place: that empties what it had in store. Not a new player: an
  // iPhone lets one play only after a tap, and the end of a drag is none. This one may, as when the next song starts.
  reopen(at) {
    const a = this.audio, on = this.settings().playing, n = this.opens = (this.opens || 0) + 1;
    this.hush();                                // (it runs from 0:00 until it knows the song and can jump)
    this.sought = true; this.noLength = false;
    this.pendingAt = at;
    a.src = this.url;
    if (on) a.play().catch(() => { if (n === this.opens && a.src === this.url) this.waitForInput(); });
  },

  // on past a file that can't play, the way the last skip went
  goOn() {
    const mode = this.settings().mode === 'one' ? 'order' : this.settings().mode;
    this.play(this.dir < 0 ? this.list.prev(mode) : this.list.next(mode));
  },
  // a file without sound: say so (once, or again when it was picked by hand), mark it in the list, and go on
  skipSilent(t) {
    if (!t.silent || this.picked === t) { if (this.onSkip) this.onSkip(`"${t.name}" has no sound: skipped`); }
    if (!t.silent) { t.silent = true; this.silent++; }
    this.picked = null;
    if (++this.fails >= this.tracks.length * 2) {       // nothing in the folder has sound: stop
      this.fails = 0; this.stop(); this.setPlaying(false); this.emit(); return;
    }
    this.goOn();
  },

  // next / previous / play / pause from a keyboard, headset, speaker or the system's player. Without these handlers the
  // browser only does play / pause itself and ignores next and previous.
  wireMediaKeys() {
    const ms = typeof navigator !== 'undefined' ? navigator.mediaSession : null;
    if (!ms) return;
    const on = (action, fn) => { try { ms.setActionHandler(action, fn); } catch {} };   // (an action this browser doesn't know)
    on('nexttrack', () => this.next());
    on('previoustrack', () => this.prev());
    on('play', () => { if (!this.playing()) this.toggle(); });
    on('pause', () => { if (this.playing()) this.toggle(); });
  },
  showInSystem() {
    const ms = typeof navigator !== 'undefined' ? navigator.mediaSession : null;
    if (!ms || !this.audio) return;
    try {
      ms.playbackState = this.playing() ? 'playing' : this.nowName() ? 'paused' : 'none';
      const title = this.nowName();
      if (title !== this.shownTitle && typeof MediaMetadata !== 'undefined') {
        this.shownTitle = title;
        ms.metadata = title ? new MediaMetadata({ title, artist: this.isTheme ? 'Skybreak Protocol' : this.folder, album: 'Skybreak Protocol' }) : null;
      }
    } catch {}
  },

  // the volume: the player's times the song's factor. (It can't go over 1, so near 100 % a very quiet song stays quieter.)
  applyVol() {
    const v = Math.max(0, Math.min(1, this.settings().vol * this.gain));
    if (this.node) this.node.gain.gain.value = this.hushed ? 0 : v;
    else if (this.audio) this.audio.volume = v;
  },
  setGain(to, smooth = false) {
    clearInterval(this.fade);
    if (!smooth || !this.playing()) { this.gain = to; this.applyVol(); return; }
    let left = 20;                              // a song measured while it already plays: slide there within a second
    const k = (to / this.gain) ** (1 / left);
    this.fade = setInterval(() => {
      this.gain = --left > 0 ? this.gain * k : to;
      this.applyVol();
      if (left <= 0) clearInterval(this.fade);
    }, 50);
  },
  // Set the factor for the song that starts (measured before: at once; otherwise a typical one until it is measured),
  // then measure the song that comes next, so that one starts right. The silence at the ends is found on the way.
  level(file, load) {
    if (!canMeasure()) return;
    const mine = () => load === this.loads;
    this.setGain(gainFor(known(file)));
    const trim = () => !!this.settings().trim && !this.isTheme || volumeLocked();      // (iPhone: watch() has to know, too)
    const look = async f => {                   // -> its loudness, if that is new
      const loud = known(f) === null;
      if (!loud && !(trim() && !knownQuiet(f))) return null;
      const m = await measure(f, mine, trim());
      if (m.quiet) keepQuiet(f, m.quiet);
      if (loud && m.lufs !== null) keep(f, m.lufs);
      return loud ? m.lufs : null;
    };
    this.job = this.job.then(async () => {
      if (!mine()) return;
      const l = await look(file);
      if (mine()) { this.quiet = knownQuiet(file); if (l !== null) this.setGain(gainFor(l), true); }
      const t = mine() && this.tracks[this.list.peek(this.settings().mode)];
      if (!t) return;
      await look(t.file || await t.handle.getFile());
    }).catch(() => {});
  },

  // which song, and how far in, for after a refresh
  position() { return this.pendingAt !== null ? this.pendingAt : this.audio ? this.audio.currentTime || 0 : 0; },
  // the current song's length in seconds, 0 when it isn't known (yet)
  duration() {
    const t = this.tracks[this.list.current];
    return t && this.len.path === t.path ? this.len.secs : 0;
  },
  // jump to a place in the current song (playing or paused). iPhone: a player that goes through Web Audio first plays on
  // from its old place for a while (WebKit bug 294248), so it opens the song again and starts there (reopen).
  seek(to) {
    const len = this.duration();
    if (!len || !Number.isFinite(to)) return;
    const [start, end] = this.ends();
    to = Math.max(start, Math.min(len - end - 0.1, to));
    if (this.pendingAt !== null || !this.url) this.pendingAt = to;      // not opened yet: it will start there
    else if (this.node && !Sound.lost) this.reopen(to);
    else { this.jump(to); this.from = start; }
    this.remember();
    this.emit();
  },
  seekBy(d) { this.seek(this.position() + d); },
  remember() {
    const t = this.tracks[this.list.current];
    if (!t) return;
    this.savedT = Date.now();
    const before = this.list.history.slice(-KEEP_BEFORE).map(i => this.tracks[i].path);
    // one entry for the theme and one for the player's songs, so going back to either finds its place
    const key = this.nowKey(), all = this.nowAll();
    if (key !== '#theme') for (const k of Object.keys(all)) if (k !== key && k !== '#theme') delete all[k];   // (one folder of the player's)
    all[key] = { path: t.path, at: Math.round(this.position() * 10) / 10, len: Math.round(this.duration() * 10) / 10, before };
    try { localStorage.setItem(NOW_KEY, JSON.stringify(all)); } catch {}
  },
  nowAll() {
    let o = null;
    try { o = JSON.parse(localStorage.getItem(NOW_KEY)); } catch {}
    if (!o || typeof o !== 'object' || Array.isArray(o)) return {};
    if (typeof o.folder === 'string') return { [o.folder]: o };      // (saved by build 2026-12-18a and before: one entry)
    return o;
  },
  recall() {
    const o = this.nowAll()[this.nowKey()];
    if (!o || typeof o !== 'object') return null;
    const where = new Map(this.tracks.map((t, i) => [t.path, i]));
    if (!where.has(o.path)) return null;         // another folder, or the song is gone
    const before = (Array.isArray(o.before) ? o.before : []).filter(p => where.has(p)).map(p => where.get(p));
    return { i: where.get(o.path), at: Number.isFinite(o.at) && o.at > 0 ? o.at : 0, len: Number.isFinite(o.len) && o.len > 0 ? o.len : 0, before };
  },

  nowKey() { return this.isTheme ? '#theme' : this.folder; },

  // on load: the theme, or the player's own folder if they picked one (Chrome remembers it)
  async init() {
    const s = this.settings();
    if (s.src !== 'mine') {
      this.useTheme(s.playing);
      const h = this.canPickFolder() ? await loadHandle() : null;          // (for My songs)
      if (h && !this.handle) { this.handle = h; this.mineName = h.name; this.emit(); }
      return;
    }
    const h = this.canPickFolder() ? await loadHandle() : null;
    if (!h) { this.useTheme(s.playing, 'again'); return; }
    this.handle = h; this.mineName = h.name;
    let perm = 'prompt';
    try { perm = await h.queryPermission({ mode: 'read' }); } catch {}
    if (perm === 'granted') await this.useHandle(h, s.playing);
    else this.useTheme(s.playing, 'allow');
  },
  // the game's theme. state: 'ready', or 'allow' / 'again' when it only plays until the player's folder can be read
  useTheme(autoplay, state = 'ready') { this.load([themeTrack()], '', autoplay, state); },
  // the "Game theme" button: back to the theme for good (until the player picks songs again)
  theme() {
    if (!this.isTheme && this.tracks.length) { this.remember(); this.saved = { tracks: this.tracks, folder: this.folder }; }
    this.settings().src = 'theme'; Save.write();
    this.useTheme(true);
  },
  // the "My songs" button (while the theme plays): back to the player's songs without picking them again
  canGoBack() { return this.isTheme && this.settings().src === 'theme' && !!(this.saved || this.handle); },
  async backToMine() {
    if (this.saved) {
      const { tracks, folder } = this.saved;
      this.mine();
      this.load(tracks, folder, true);
      return true;
    }
    const h = this.handle;
    if (!h) return false;
    let perm = 'prompt';
    try { perm = await h.queryPermission({ mode: 'read' }); } catch {}
    if (perm !== 'granted') { try { perm = await h.requestPermission({ mode: 'read' }); } catch {} }
    if (perm !== 'granted') return false;
    this.mineName = h.name;
    this.mine();
    await this.useHandle(h, true);
    return true;
  },
  mine() { if (this.settings().src !== 'mine') { this.settings().src = 'mine'; Save.write(); } },
  // Chrome: one click to let the game read the remembered folder again
  async allow() {
    if (!this.handle) return;
    let perm = 'denied';
    try { perm = await this.handle.requestPermission({ mode: 'read' }); } catch {}
    if (perm === 'granted') await this.useHandle(this.handle, true);
  },
  // the "Choose music folder" button. Returns false when the page has to use the file input instead.
  async pickFolder() {
    if (!this.canPickFolder()) return false;
    let h;
    try { h = await globalThis.showDirectoryPicker({ id: 'skybreak-music', mode: 'read' }); } catch { return true; }   // (cancelled)
    this.handle = h; this.mineName = h.name;
    this.mine();
    await saveHandle(h);
    await this.useHandle(h, true);
    return true;
  },
  async useHandle(h, autoplay) {
    const out = [], scan = ++this.scans;
    let shown = Date.now();
    this.state = 'loading'; this.found = 0; this.emit();
    const onFound = n => {                      // a big folder takes a while: show that it is being read
      if (scan !== this.scans || Date.now() - shown < 200) return;
      shown = Date.now(); this.found = n; this.emit();
    };
    try { await scanDir(h, out, onFound); } catch { if (scan === this.scans) { this.state = 'allow'; this.emit(); } return; }
    if (scan !== this.scans) return;            // another folder was picked meanwhile
    this.load(out, h.name, autoplay);
  },
  // songs from the file input (a folder in Safari / Firefox, or songs picked on a phone)
  fromFiles(files) {
    const list = [...(files || [])].filter(f => AUDIO_EXT.test(f.name) || /^audio\//.test(f.type || ''));
    list.sort((a, b) => (a.webkitRelativePath || a.name).localeCompare(b.webkitRelativePath || b.name, undefined, { numeric: true }));
    const top = list[0] && list[0].webkitRelativePath ? list[0].webkitRelativePath.split('/')[0] : '';
    this.handle = null;
    if (list.length) { this.mine(); saveHandle(null); }   // (the newest choice; a folder Chrome remembered from before is not it)
    this.load(list.slice(0, MAX_TRACKS).map(f => ({ name: trackName(f.name), path: f.webkitRelativePath || f.name, file: f })), top, true);
  },
  load(tracks, folder, autoplay, state = 'ready') {
    this.scans++;
    this.stop();
    this.tracks = tracks;
    this.folder = folder || '';
    this.isTheme = tracks.length === 1 && tracks[0].theme === true;
    if (!this.isTheme) this.saved = null;
    this.list.reset(tracks.length);
    this.state = tracks.length ? state : 'none';
    this.pendingAt = null;
    const back = this.recall();
    if (back) { this.list.restore(back.i, back.before); this.pendingAt = back.at; this.len = { path: tracks[back.i].path, secs: back.len }; }
    if (tracks.length && !this.isTheme) { this.settings().had = true; Save.write(); }
    this.emit();
    if (!tracks.length || !autoplay) return;    // (paused before the refresh: the same song is ready, still paused)
    if (back) this.play(back.i, back.at); else this.play(this.list.next(this.settings().mode));
  },
  // a song picked from the list
  playAt(i) {
    if (!this.tracks[i]) return;
    this.dir = 1;
    this.picked = this.tracks[i];
    this.play(this.list.start(i));
  },

  async play(i, at = 0) {
    const t = this.tracks[i];
    const a = this.ensureAudio();
    if (!t || !a) return;
    const load = ++this.loads;
    this.pendingAt = at; this.sought = this.noLength = false;
    this.remember();
    let file = t.file;
    if (!file && t.handle) { try { file = await t.handle.getFile(); } catch { file = null; } }
    if (load !== this.loads) return;            // skipped again while this file was being opened
    if (!file) { a.onerror && a.onerror(); return; }
    const sound = !t.silent && await hasSound(file);
    if (load !== this.loads) return;
    if (!sound) { this.skipSilent(t); return; }
    this.picked = null;
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = URL.createObjectURL(file);
    this.file = file;
    this.quiet = knownQuiet(file);
    a.src = this.url;
    this.level(file, load);
    a.loop = this.settings().mode === 'one' || this.tracks.length === 1;    // (the theme loops)
    this.setPlaying(true);
    try { await a.play(); } catch { if (load === this.loads) this.waitForInput(); }    // no click yet (autoplay rules): start on the first input
    this.emit();
  },
  waitForInput() {
    if (this.waiting || typeof addEventListener !== 'function') return;
    this.waiting = true;
    const go = e => {
      // (the music's own buttons start or change the song themselves; starting it here first made Play pause it again)
      if (e && e.target && e.target.closest && e.target.closest('#hgMusicPrev,#hgMusicPlay,#hgMusicNext,#hgMusicList,#pmPrev,#pmPlay,#pmNext')) return;
      this.waiting = false;
      for (const ev of ['pointerdown', 'keydown', 'touchend']) removeEventListener(ev, go, true);
      if (this.settings().playing && this.audio && this.audio.paused) this.audio.play().catch(() => this.waitForInput());      // (iPhones: not yet when a finger goes down)
    };
    for (const ev of ['pointerdown', 'keydown', 'touchend']) addEventListener(ev, go, true);
  },
  setPlaying(on) { if (this.settings().playing !== on) { this.settings().playing = on; Save.write(); } if (this.node) this.session(); },
  toggle() {
    if (!this.tracks.length) return;
    const a = this.ensureAudio();
    if (this.list.current < 0) { this.play(this.list.next(this.settings().mode)); return; }
    if (this.node && a.paused && this.stale) Sound.lose();
    if (this.node && Sound.lost) { this.setPlaying(true); Sound.unlock(); return; }      // (from the lock screen)
    if (!a.paused && Date.now() - (this.renewedAt || 0) < 700) return;        // the touch on Play already started it again
    if (!this.url) { this.play(this.list.current, this.position()); return; }   // after a refresh, paused: not opened yet
    if (a.paused) { this.setPlaying(true); a.play().catch(() => this.waitForInput()); }
    else { this.setPlaying(false); a.pause(); }
    this.emit();
  },
  next() { if (this.tracks.length && !this.isTheme) { this.dir = 1; this.play(this.list.next(this.settings().mode)); } },
  prev(straight = false) {      // straight (the A key): the previous song at once, also from the middle of this one
    if (!this.tracks.length || this.isTheme) return;
    // like any player: more than 3 s into a song, start it again first (3 s of listening: not right after a refresh)
    if (!straight && this.audio && this.url && this.pendingAt === null && this.audio.currentTime - this.from > 3) { this.seek(0); return; }
    this.dir = -1;
    this.play(this.list.prev(this.settings().mode));
  },
  stop() {
    this.loads++;                               // (a song still being opened must not start after this)
    if (this.audio) { this.audio.pause(); this.audio.removeAttribute('src'); }
    if (this.url) { URL.revokeObjectURL(this.url); this.url = null; }
  },
  setMode(m) {
    if (!MODES.includes(m)) return;
    this.settings().mode = m; Save.write();
    if (this.audio) this.audio.loop = m === 'one' || this.tracks.length === 1;
    this.emit();
  },
  setTrim(on) {
    this.settings().trim = !!on; Save.write();
    if (on && this.url && !this.isTheme) this.level(this.file, this.loads);     // look at the song playing now, and the next one
    this.emit();
  },
  setVol(v) {
    v = Math.max(0, Math.min(1, Number(v) || 0));
    this.settings().vol = v; Save.commit();
    this.applyVol();
    this.emit();
  },
};
