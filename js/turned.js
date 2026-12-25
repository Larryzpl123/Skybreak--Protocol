// js/turned.js: menus and sliders while the game is drawn turned (view.js: a phone locked to portrait).
// The browser draws a <select>'s list itself, upright on the SCREEN, so in the turned game it lay on its side: while
// turned, a tap on a select opens the list drawn here instead. The sliders are moved here too: a finger on one also
// scrolled the window it is in, and that kept the slider from following.

import { View } from './view.js';

// a screen rectangle -> the same in game coordinates
export function gameRect(r) {
  const a = View.toView(r.left, r.top), b = View.toView(r.right, r.bottom);
  return { left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), right: Math.max(a.x, b.x), bottom: Math.max(a.y, b.y) };
}
// where the list goes: below the select if there is room for it (or more than above), never off the game area
export function placeMenu(r, w, h, vw, vh) {
  const M = 6, below = vh - M - (r.bottom + 4), above = r.top - 4 - M;
  const down = h <= below || below >= above, max = Math.max(60, down ? below : above), high = Math.min(h, max);
  return { left: Math.max(M, Math.min(vw - M - w, r.left)), top: down ? r.bottom + 4 : r.top - 4 - high, max };
}
// the value of a slider for a finger at x (game coordinates)
export const sliderValue = (r, x, min, max) => min + Math.max(0, Math.min(1, (x - r.left) / Math.max(1, r.right - r.left))) * (max - min);

let menu = null;
export function closeMenu() { if (menu) { menu.remove(); menu = null; } }
function openMenu(sel) {
  closeMenu();
  const doc = sel.ownerDocument, host = sel.closest('#hangar') || doc.getElementById('app');
  menu = doc.createElement('div');
  menu.className = 'tMenu';
  menu.onclick = closeMenu;                              // (beside the list: just close it)
  const list = doc.createElement('div');
  list.className = 'tList';
  let picked = null;
  for (const o of sel.options) {
    if (o.hidden || o.disabled) continue;
    const b = doc.createElement('button');
    b.className = 'tOpt' + (o.selected ? ' on' : '');
    b.textContent = o.textContent;
    b.onclick = e => {
      e.stopPropagation();
      const other = !o.selected;
      closeMenu();
      if (other) { sel.value = o.value; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    };
    if (o.selected) picked = b;
    list.appendChild(b);
  }
  menu.appendChild(list);
  host.appendChild(menu);
  const r = gameRect(sel.getBoundingClientRect());
  list.style.minWidth = Math.round(r.right - r.left) + 'px';
  const p = placeMenu(r, list.offsetWidth, list.offsetHeight, View.w, View.h);
  list.style.left = p.left + 'px'; list.style.top = p.top + 'px'; list.style.maxHeight = p.max + 'px';
  if (picked) list.scrollTop = picked.offsetTop - list.clientHeight / 2 + picked.offsetHeight / 2;
}

export function installTurnedControls(doc = globalThis.document) {
  if (!doc || !doc.addEventListener) return;
  const at = t => View.toView(t.clientX, t.clientY);
  let tap = null, slide = null;
  const move = (t, type) => {
    const s = slide.el, r = gameRect(s.getBoundingClientRect());
    s.value = sliderValue(r, at(t).x, +s.min || 0, s.max === '' ? 100 : +s.max);
    s.dispatchEvent(new Event(type, { bubbles: true }));
  };
  doc.addEventListener('touchstart', e => {
    tap = slide = null;
    if (!View.rot || e.touches.length !== 1) return;
    const t = e.touches[0], el = e.target;
    if (el.tagName === 'INPUT' && el.type === 'range') { if (!el.disabled) { slide = { el }; e.preventDefault(); move(t, 'input'); } return; }
    // (while turned the selects take no touches themselves, see index.html, so the browser's own list never opens:
    // the touch lands on what is around the select)
    const sel = [...doc.querySelectorAll('select')].find(s => {
      if (s.disabled || !el.contains(s)) return false;
      const r = s.getBoundingClientRect();
      return r.width > 0 && t.clientX >= r.left && t.clientX <= r.right && t.clientY >= r.top && t.clientY <= r.bottom;
    });
    if (sel) tap = { sel, x: t.clientX, y: t.clientY };
  }, { passive: false });
  doc.addEventListener('touchmove', e => {
    const t = e.touches[0];
    if (slide) { e.preventDefault(); move(t, 'input'); }
    else if (tap && Math.hypot(t.clientX - tap.x, t.clientY - tap.y) > 8) tap = null;      // scrolling, not a tap
  }, { passive: false });
  doc.addEventListener('touchend', e => {
    if (slide) { e.preventDefault(); move(e.changedTouches[0], 'change'); slide = null; }
    else if (tap) { e.preventDefault(); openMenu(tap.sel); tap = null; }
  }, { passive: false });
  doc.addEventListener('touchcancel', () => { if (slide) slide.el.dispatchEvent(new Event('change', { bubbles: true })); tap = slide = null; });
  if (typeof addEventListener === 'function') addEventListener('resize', closeMenu);
}
