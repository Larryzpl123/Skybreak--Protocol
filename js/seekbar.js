// js/seekbar.js: the song's progress bar (the Music window and the pause menu each have one) and the music keys that
// work there: left / right arrow = 5 s back / forward, A / D = previous / next song.

import { Music } from './music.js';

export const SEEK_STEP = 5;
export function clock(s) {
  s = Math.max(0, Math.floor(Number.isFinite(s) ? s : 0));
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, two = n => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}

// bar: a range input; nowEl / endEl: the times left and right of it.
// While it is dragged only the time shown follows; the song jumps when it is let go (a click is a very short drag).
export function wireSeek(bar, nowEl, endEl) {
  let dragging = null;                                  // the song being dragged in, or null
  const song = () => Music.tracks[Music.list.current];
  const show = t => { nowEl.textContent = clock(t); if (bar.setAttribute) bar.setAttribute('aria-valuetext', clock(t)); };
  const render = () => {
    const len = Music.duration();
    bar.disabled = !len;
    endEl.textContent = len ? clock(len) : '-:--';
    if (dragging && dragging === song()) return;
    dragging = null;
    bar.max = len || 1;
    bar.value = len ? Math.min(len, Music.position()) : 0;
    show(Music.position());
  };
  const commit = () => {
    if (!dragging) return;
    const same = dragging === song();                   // (the next song may have started during the drag)
    dragging = null;
    if (same) Music.seek(+bar.value, true); else render();
  };
  bar.oninput = () => { if (!dragging) dragging = song(); show(+bar.value); };
  bar.onchange = commit;
  // dragged away and back to the same spot: browsers send no change event then
  for (const ev of ['pointerup', 'pointercancel']) bar.addEventListener(ev, () => setTimeout(commit, 0));
  Music.onChange(render);
  Music.onTick(render);
  render();
}

// a volume slider lets go of the keyboard after the mouse, so the arrow keys move in the song again
export function releaseKeys(slider) { slider.addEventListener('pointerup', () => setTimeout(() => slider.blur(), 0)); }

// a key pressed while the Music window or the pause menu is open -> true if it was one of the music keys
let held = null;
export function musicKey(e) {
  if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return false;
  const k = e.key.toLowerCase(), arrow = k === 'arrowleft' || k === 'arrowright';
  if (!arrow && k !== 'a' && k !== 'd') return false;
  const t = e.target || {}, tag = t.tagName || '';
  if (tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable || (tag === 'INPUT' && t.type !== 'range' && t.type !== 'checkbox')) return false;   // typing
  if (arrow && t.type === 'range' && !/Seek$/.test(t.id)) return false;      // a volume slider picked with the keyboard
  if (e.preventDefault) e.preventDefault();
  // a key still held from steering when the game paused must not wind the song: only repeats of a press made here count
  if (!e.repeat) held = k;
  else if (!arrow || held !== k) return true;
  if (k === 'arrowleft') Music.seekBy(-SEEK_STEP);
  else if (k === 'arrowright') Music.seekBy(SEEK_STEP);
  else if (k === 'a') Music.prev(true);
  else Music.next();
  return true;
}
