// Deterministic post-processing: picking directions, fingerings and a strict playability check.
import { getTuning, normalizeStrings } from './tunings.js';
import { fingerFor } from './fretboard.js';

/**
 * Assign pick strokes ('D' / 'U' / null for legato/tap) according to each note's technique.
 * Notes must be in time order.
 */
export function assignPicking(notes) {
  let last = null; // last stroke
  let prev = null;
  for (const n of notes) {
    if (n.tie) { n.pick = null; continue; }
    if (n.legato || n.tap) { n.pick = null; prev = n; continue; }
    const tech = n.technique;
    let stroke;
    if (tech === 'down') stroke = 'D';
    else if (tech === 'sweep' || tech === 'economy') {
      if (prev && prev.string !== n.string) {
        // Toward thinner string (lower number) = downstroke, toward thicker = upstroke.
        stroke = n.string < prev.string ? 'D' : 'U';
      } else stroke = last === 'D' ? 'U' : 'D';
    } else if (n.restartPick) stroke = 'D';
    else stroke = last === 'D' ? 'U' : 'D'; // strict alternate picking
    n.pick = stroke;
    last = stroke;
    prev = n;
  }
  return notes;
}

/** Assign fretting-hand fingers (0 = open, 1-4 = index..pinky, 'T' = right-hand tap). */
export function assignFingers(notes) {
  let hand = null;
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    if (n.tap) { n.finger = 'T'; continue; }
    if (n.fret === 0) { n.finger = 0; continue; }
    // Hand position = lowest fretted fret among this note and the next few non-tap notes.
    const look = notes.slice(i, i + 4).filter((x) => !x.tap && x.fret > 0 && !x.tie);
    const lo = Math.min(...look.map((x) => x.fret));
    const hi = Math.max(...look.map((x) => x.fret));
    if (hand === null || n.fret < hand || n.fret > hand + 4 || hi - lo <= 3) hand = hi - lo <= 4 ? lo : n.fret;
    n.finger = fingerFor(n.fret, hand);
  }
  return notes;
}

export const HAND_SPAN = 5; // frets covered without shifting (index to stretched pinky)

/**
 * Fretting-hand model. Tracks the frets used since the last position shift and
 * decides whether a new note can be reached, needs a legal shift, or is unplayable.
 * A shift is legal when it is marked (shift/slide), happens along one string by
 * at most 5 frets, or happens on a beat boundary (time to move the hand).
 */
export class HandTracker {
  constructor(span = HAND_SPAN) { this.span = span; this.win = []; this.prev = null; }
  static exempt(n) { return n.tap || n.fret === 0 || n.tie; }
  check(n, ppq = 840) {
    if (HandTracker.exempt(n)) return { ok: true };
    const p = this.prev;
    const frets = [...this.win, n.fret];
    if (Math.max(...frets) - Math.min(...frets) <= this.span) return { ok: true };
    const jump = p ? Math.abs(n.fret - p.fret) : 0;
    if (n.shift || p?.slide || p?.cadence) return { ok: jump <= 12, shift: true, jump };
    if (p && p.string === n.string && jump <= 5) return { ok: true, shift: true, jump };
    if (n.start % ppq === 0 && jump <= 12) return { ok: true, shift: true, jump };
    return { ok: false, shift: true, jump, span: Math.max(...frets) - Math.min(...frets) };
  }
  push(n, res) {
    if (HandTracker.exempt(n)) return;
    this.win = res?.shift ? [n.fret] : [...this.win, n.fret];
    this.prev = n;
  }
}

/**
 * Validate a generated lick. Returns { ok, errors: [...], warnings: [...] }.
 * Checks: allowed strings only, fret range, consistent MIDI, legato/slide on one string,
 * hand stretch, unrealistic jumps and picking speed.
 */
export function validateLick(lick, { maxStretch = HAND_SPAN } = {}) {
  const errors = [];
  const warnings = [];
  const t = getTuning(lick.tuning);
  const allowed = new Set(normalizeStrings(lick.strings, t));
  const notes = lick.notes;
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    const where = `note ${i} (bar ${n.bar + 1})`;
    if (!allowed.has(n.string)) errors.push(`${where}: string ${n.string} not selected`);
    if (n.fret < 0 || n.fret > 24) errors.push(`${where}: fret ${n.fret} out of range`);
    if (lick.fretMin != null && n.fret < lick.fretMin && n.fret !== 0) errors.push(`${where}: fret ${n.fret} below start fret ${lick.fretMin}`);
    if (lick.fretMax != null && n.fret > lick.fretMax) errors.push(`${where}: fret ${n.fret} above end fret ${lick.fretMax}`);
    if (t.midi[n.string - 1] + n.fret !== n.midi) errors.push(`${where}: MIDI ${n.midi} does not match string/fret`);
    const p = notes[i - 1];
    if (!p) continue;
    if (n.start < p.start) errors.push(`${where}: notes out of order`);
    if (n.legato) {
      if (p.string !== n.string) errors.push(`${where}: ${n.legato} across strings`);
      if (n.legato === 'hammer' && n.midi <= p.midi && !p.tap) errors.push(`${where}: hammer-on must go up`);
      if (n.legato === 'pull' && n.midi >= p.midi) errors.push(`${where}: pull-off must go down`);
    }
    if (p.slide && p.string !== n.string) errors.push(`${where}: slide across strings`);
    if (n.tap || p.tap || n.fret === 0 || p.fret === 0 || n.tie) continue;
    const jump = Math.abs(n.fret - p.fret);
    if (jump > 12 && !n.shift && !p.slide) errors.push(`${where}: ${jump}-fret leap`);
  }
  const hand = new HandTracker(maxStretch);
  notes.forEach((n, i) => {
    const r = hand.check(n, lick.ppq || 840);
    if (!r.ok) errors.push(`note ${i} (bar ${n.bar + 1}): needs an unplayable ${r.jump}-fret position shift mid-figure`);
    hand.push(n, r);
  });
  if (lick.tempo) {
    const fastest = Math.max(0, ...notes.filter((n) => n.pick).map((n) => n.sub || 0));
    const nps = (lick.tempo / 60) * fastest;
    if (nps > 22) warnings.push(`Picked passages reach ${nps.toFixed(1)} notes/sec — elite territory`);
  }
  return { ok: errors.length === 0, errors, warnings };
}
