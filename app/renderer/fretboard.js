// Interactive SVG fretboard.
import { midiName, pcName } from '../../src/core/notes.js';

const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, parent) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
};

/**
 * opts: {
 *   tuning: [midi...] (string 1 first), frets: 24, from: 0, to: 24,
 *   markers: [{ string, fret, label, kind, title }], lick: notes[] (drawn as a numbered path),
 *   activeIndex, selectedStrings: [..], onClick(string, fret, midi), showPicks, flats
 * }
 */
export function renderFretboard(host, opts) {
  const tuning = opts.tuning;
  const nStr = tuning.length;
  const from = opts.from ?? 0;
  const to = Math.max(from + 4, opts.to ?? opts.frets ?? 24);
  const nutW = 46;
  const fretW = (f) => 64 * Math.pow(0.975, f);
  const xs = [nutW];
  const cols = from === 0 ? to : to - from + 1;
  for (let f = 1; f <= cols; f++) xs.push(xs[f - 1] + fretW(from + f - 1));
  const W = xs[xs.length - 1] + 14;
  const top = 26;
  const gap = 30;
  const H = top + gap * (nStr - 1) + 40;
  host.innerHTML = '';
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'fretboard', role: 'img', 'aria-label': 'Guitar fretboard' }, host);
  // Never scale up past ~1.35x natural size, so short ranges don't produce giant markers.
  svg.style.maxWidth = `${Math.round(W * 1.35)}px`;
  const y = (s) => top + (s - 1) * gap;
  // fret index mapping: column k spans xs[k]..xs[k+1] and holds fret from+k (+1 when from==0)
  const colX = (fret) => {
    if (from === 0) return fret === 0 ? nutW / 2 : (xs[fret - 1] + xs[fret]) / 2;
    const k = fret - from;
    return (xs[k] + xs[k + 1]) / 2;
  };
  el('rect', { x: nutW, y: top - 12, width: xs[xs.length - 1] - nutW, height: gap * (nStr - 1) + 24, class: 'fb-wood', rx: 4 }, svg);
  // inlays
  const inlays = [3, 5, 7, 9, 15, 17, 19, 21];
  const lastFret = from === 0 ? xs.length - 1 : from + xs.length - 2;
  for (let f = Math.max(1, from); f <= lastFret; f++) {
    const cx = colX(f);
    if (inlays.includes(f)) el('circle', { cx, cy: top + (gap * (nStr - 1)) / 2, r: 6, class: 'fb-inlay' }, svg);
    if (f === 12 || f === 24) {
      el('circle', { cx, cy: top + gap * (nStr - 1) * 0.25, r: 6, class: 'fb-inlay' }, svg);
      el('circle', { cx, cy: top + gap * (nStr - 1) * 0.75, r: 6, class: 'fb-inlay' }, svg);
    }
    const t = el('text', { x: cx, y: H - 8, class: 'fb-fretnum' }, svg);
    t.textContent = f;
  }
  // frets
  xs.forEach((x, i) => el('line', { x1: x, x2: x, y1: top - 12, y2: top + gap * (nStr - 1) + 12, class: i === 0 && from === 0 ? 'fb-nut' : 'fb-fret' }, svg));
  // strings
  const sel = new Set(opts.selectedStrings || tuning.map((_, i) => i + 1));
  for (let s = 1; s <= nStr; s++) {
    el('line', { x1: nutW, x2: xs[xs.length - 1], y1: y(s), y2: y(s), class: `fb-string${sel.has(s) ? '' : ' fb-string-off'}`, 'stroke-width': 1 + (s - 1) * 0.45 }, svg);
    const lab = el('text', { x: 12, y: y(s) + 4, class: `fb-strlabel${sel.has(s) ? ' on' : ''}` }, svg);
    lab.textContent = `${s} ${pcName(tuning[s - 1], opts.flats)}`;
  }
  // click targets
  if (opts.onClick) {
    for (let s = 1; s <= nStr; s++) {
      for (let f = from; f <= lastFret; f++) {
        const r = el('rect', { x: colX(f) - 16, y: y(s) - gap / 2, width: 32, height: gap, class: 'fb-hit' }, svg);
        r.addEventListener('click', () => opts.onClick(s, f, tuning[s - 1] + f));
        const tt = el('title', {}, r); tt.textContent = `String ${s}, fret ${f}: ${midiName(tuning[s - 1] + f, opts.flats)}`;
      }
    }
  }
  const inRange = (f) => f >= from && f <= lastFret;
  // Lick path
  if (opts.lick?.length) {
    const ns = opts.lick.filter((n) => inRange(n.fret));
    for (let i = 1; i < ns.length; i++) {
      const a = ns[i - 1];
      const b = ns[i];
      const x1 = colX(a.fret); const y1 = y(a.string); const x2 = colX(b.fret); const y2 = y(b.string);
      if (b.legato && a.string === b.string) {
        const mx = (x1 + x2) / 2;
        el('path', { d: `M${x1} ${y1 - 10} Q${mx} ${y1 - 26} ${x2} ${y2 - 10}`, class: 'fb-legato' }, svg);
      } else if (a.slide) {
        el('line', { x1, y1, x2, y2, class: 'fb-slide' }, svg);
      } else {
        const skip = Math.abs(a.string - b.string) >= 2;
        el('line', { x1, y1, x2, y2, class: skip ? 'fb-path fb-skip' : 'fb-path' }, svg);
      }
    }
  }
  // Markers
  for (const m of opts.markers || []) {
    if (!inRange(m.fret)) continue;
    const g = el('g', { class: `fb-mark ${m.kind || 'scale'}`, transform: `translate(${colX(m.fret)} ${y(m.string)})` }, svg);
    el('circle', { r: m.kind === 'active' ? 13 : 11 }, g);
    const t = el('text', { y: 4 }, g);
    t.textContent = m.label ?? '';
    if (m.title) { const tt = el('title', {}, g); tt.textContent = m.title; }
    if (m.badge) {
      const b = el('text', { x: 12, y: -10, class: 'fb-badge' }, g);
      b.textContent = m.badge;
    }
    if (m.bend) el('path', { d: 'M0 -12 q 6 -10 2 -20', class: 'fb-bend' }, g);
    if (opts.onClick) g.addEventListener('click', () => opts.onClick(m.string, m.fret, tuning[m.string - 1] + m.fret));
  }
  return svg;
}
