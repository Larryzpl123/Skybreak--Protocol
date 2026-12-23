// js/i18n.js: the game in Chinese. The code writes English everywhere; on its way to the screen every text is looked up
// in js/zh.js and replaced. So the save, the leaderboard server, shared planes and the tests only ever see English, and
// a text that has no translation yet simply stays English.
//   - Which language: the one picked with the button in the hangar's top bar (kept in this browser), else the system's.
//   - How: a MutationObserver sees every text the game puts on the page before it is drawn. The English original is kept
//     for each piece, so the language can be switched at any moment.
//   - Not translated: anything inside [data-raw] (song names, codes), text boxes, and names marked {0!} in zh.js.
// New text in the game: add it to js/zh.js too (test/i18n.mjs lists what is missing).

import { ZH } from './zh.js';

const KEY = 'skybreak_lang';
const systemLang = () => {
  const l = typeof navigator !== 'undefined' ? (navigator.languages && navigator.languages[0]) || navigator.language : '';
  return /^zh\b/i.test(l || '') ? 'zh' : 'en';
};
const LIVE = typeof MutationObserver === 'function' && typeof document !== 'undefined' && !!document.body;
let lang = 'en';
if (LIVE) { try { lang = localStorage.getItem(KEY); } catch {} if (lang !== 'zh' && lang !== 'en') lang = systemLang(); }
export const getLang = () => lang;
export const dateLocale = () => (lang === 'zh' ? 'zh-CN' : 'en-US');

/* ---------- looking a text up ---------- */
// zh.js keys: {0} {1} = something that changes (translated too if it can be; {0!} = a name, left alone;
// {0#} = only a number),
// <1>...</1> and <1/> = the tags in the text, in order.
const clean = s => s.replace(/&nbsp;|\u00a0/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const exact = new Map(), upper = new Map(), patterns = [];
for (const [en, zh] of ZH) {
  const key = clean(en).trim();
  if (!/\{\d+[!#]?\}|<\d+\/?>/.test(key)) { exact.set(key, zh); upper.set(key.toUpperCase(), zh); continue; }
  const raw = new Set();
  let len = 0;
  const re = key.split(/(\{\d+[!#]?\}|<\/?\d+\/?>)/).map(p => {
    let m;
    if ((m = /^\{(\d+)([!#]?)\}$/.exec(p))) { if (m[2]) raw.add(m[1]); return `(?<v${m[1]}>${m[2] === '#' ? '[-+\\d.,]+' : m[2] && key.startsWith(p) ? '(?:(?!: | \u00b7 ).)*?' : '.*?'})`; }
    if ((m = /^<(\d+)\/>$/.exec(p))) return `<(?<t${m[1]}>\\d+)\\/>`;
    if ((m = /^<(\d+)>$/.exec(p))) return `<(?<t${m[1]}>\\d+)>`;
    if ((m = /^<\/(\d+)>$/.exec(p))) return `<\\/\\k<t${m[1]}>>`;
    len += p.length;
    return p.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&');
  }).join('');
  patterns.push({ re: new RegExp(`^${re}$`), zh, raw, len: len + (key.match(/<\d/g) || []).length });
}
patterns.sort((a, b) => b.len - a.len);               // the most specific one first

const seen = new Map();
const SIGNS = /^((?:[\p{Extended_Pictographic}\uFE0F\u25a0-\u25ff\u2660-\u2669\u266b-\u266f\u2715\u274c\u275a\u21a9]\s*)+)(.*)$|^(.*?)((?:\s*[\p{Extended_Pictographic}\uFE0F\u25a0-\u25ff])+)$/u;
// -> the Chinese text, or null when there is none. s: text, with tags as <1>...</1>
export function lookup(s) {
  const lead = /^\s*/.exec(s)[0], tail = /\s*$/.exec(s.slice(lead.length))[0];
  const core = clean(s.slice(lead.length, s.length - tail.length));
  if (!/[A-Za-z]/.test(core)) return null;
  let r = seen.get(core);
  if (r === undefined) {
    r = find(core);
    if (seen.size > 3000) seen.clear();
    seen.set(core, r);
  }
  return r === null ? null : lead + r + tail;
}
const pieces = x => lookup(x) ?? (/<\d/.test(x) ? x.split(/(<\/?\d+\/?>)/).map(y => lookup(y) ?? y).join('') : x);
function find(s) {
  if (exact.has(s)) return exact.get(s);
  if (upper.has(s)) return upper.get(s);               // (plane names and such in the big messages)
  const low = s[0].toLowerCase() + s.slice(1);         // a description that starts a line gets a capital letter
  if (exact.has(low)) return exact.get(low);
  for (const p of patterns) {
    const m = p.re.exec(s);
    if (!m) continue;
    return p.zh.replace(/\{(\d+)\}|<(\/?)(\d+)(\/?)>/g, (_, v, close, t, self) => {
      if (v !== undefined) { const x = m.groups['v' + v] || ''; return p.raw.has(v) ? x.replace('>not locked<', `>${exact.get('not locked')}<`) : pieces(x); }
      return `<${close}${m.groups['t' + t]}${self}>`;
    });
  }
  const m = SIGNS.exec(s);                             // an icon before or after the words
  if (m) { const x = lookup(m[1] ? m[2] : m[3]); if (x !== null) return m[1] ? m[1] + x : x + m[4]; }
  return null;
}
// for prompt() and confirm()
export const t = s => (lang === 'zh' ? lookup(s) ?? s : s);

/* ---------- the page ---------- */
// a piece of HTML <-> the same with numbered tags
export function encode(html) {
  const tags = [], open = [];
  const s = html.replace(/<!--.*?-->/gs, '').replace(/<(\/?)([a-z]+)([^>]*)>/gi, (tag, close, name) => {
    if (close) return `</${open.pop()}>`;
    tags.push(tag);
    if (/^br$/i.test(name)) return `<${tags.length}/>`;
    open.push(tags.length);
    return `<${tags.length}>`;
  });
  return { s, tags };
}
const decode = (s, tags) => s.replace(/<(\/?)(\d+)(\/?)>/g, (_, close, n) => (close ? `</${/^<([a-z]+)/i.exec(tags[n - 1])[1]}>` : tags[n - 1]));

const INLINE = new Set(['B', 'I', 'EM', 'SMALL', 'SPAN', 'BR']);
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CANVAS']);
const ATTRS = ['title', 'placeholder', 'aria-label'];
const plainInside = el => { for (const c of el.childNodes) if (c.nodeType === 1 && (!INLINE.has(c.tagName) || c.id || !plainInside(c))) return false; return true; };
// a sentence with bold words and the like in it: translated as a whole (never with ids inside: the code holds on to those)
export const isSentence = el => {
  let text = false, tag = false;
  for (const c of el.childNodes) { if (c.nodeType === 1) tag = true; else if (c.nodeType === 3 && /\S/.test(c.data)) text = true; }
  return text && tag && plainInside(el);
};
const was = new WeakMap();                             // text node or element -> { en, out }: what was put there
const attrWas = new WeakMap();

function doAttrs(el) {
  for (const a of ATTRS) {
    const now = el.getAttribute(a);
    if (!now) continue;
    let rec = attrWas.get(el);
    if (!rec) attrWas.set(el, rec = {});
    const en = rec[a] && rec[a].out === now ? rec[a].en : now;
    const out = lang === 'zh' ? lookup(en) ?? en : en;
    rec[a] = { en, out };
    if (out !== now) el.setAttribute(a, out);
  }
}
// data-zh="...": the Chinese for this one element, where the same English word means something else elsewhere
const own = n => { const el = n.parentElement; return el && el.childNodes.length === 1 ? el.getAttribute('data-zh') : null; };
// the English HTML of an element whose text the code reads back
export const sourceHTML = el => (was.has(el) ? was.get(el).en : el.innerHTML);
function doNode(n) {
  if (n.nodeType === 3) {
    const rec = was.get(n), en = rec && rec.out === n.data ? rec.en : n.data;
    const out = lang === 'zh' ? own(n) ?? lookup(en) ?? en : en;
    if (out === en && !rec) return;
    was.set(n, { en, out });
    if (out !== n.data) n.data = out;
    return;
  }
  if (n.tagName === 'TEXTAREA') doAttrs(n);
  if (n.nodeType !== 1 || SKIP.has(n.tagName) || n.hasAttribute('data-raw')) return;
  doAttrs(n);
  if (isSentence(n) || was.has(n)) {
    const now = n.innerHTML, rec = was.get(n), en = rec && rec.out === now ? rec.en : now;
    const e = encode(en), zh = lang === 'zh' ? lookup(e.s) : null;
    if (zh !== null || (rec && rec.out === now)) {
      const out = zh !== null ? decode(zh, e.tags) : en;
      if (out !== now) n.innerHTML = out;
      if (zh !== null) was.set(n, { en, out: n.innerHTML }); else was.delete(n);
      if (zh !== null) return;
    } else was.delete(n);
  }
  for (const c of [...n.childNodes]) doNode(c);
}
const isRaw = n => { const el = n.nodeType === 1 ? n : n.parentElement; return !el || !!el.closest('[data-raw],script,style,textarea'); };

let observer = null;
function onChange(records) {
  if (lang === 'en') return;
  const todo = new Set();
  for (const r of records) {
    if (r.type === 'attributes') { if (!isRaw(r.target)) doAttrs(r.target); } else todo.add(r.target);
  }
  for (const n of todo) if (n.isConnected && !isRaw(n)) doNode(n);
  observer.takeRecords();                              // (what this just wrote itself)
}
const listeners = [];
export const onLang = fn => listeners.push(fn);
export function setLang(l, remember = true) {
  lang = l === 'zh' ? 'zh' : 'en';
  if (remember) { try { localStorage.setItem(KEY, lang); } catch {} }
  if (LIVE) {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    doNode(document.body);
    observer.takeRecords();
  }
  for (const f of listeners) f(lang);
}
if (LIVE) {
  observer = new MutationObserver(onChange);
  observer.observe(document.body, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ATTRS });
  setLang(lang, false);
}
