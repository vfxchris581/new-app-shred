// Shred lick generator. The "intelligence" (phrasing, tension/resolution, technique
// figures, scale switching) lives here; every pitch and fret comes from the deterministic
// theory engine, and every result passes the playability validator.
import { buildScale, getScale } from './scales.js';
import { getTuning, normalizeStrings } from './tunings.js';
import { scaleNotesOnFretboard, notesPerStringPattern } from './fretboard.js';
import { mod12, parsePitchClass, pcName, prefersFlats } from './notes.js';
import { progressionChords, makeChord } from './harmony.js';
import { PPQ, SUBDIVISIONS } from './rhythm.js';
import { STYLES, TECHNIQUES, SPEED_CAP, MAX_SUB } from './styles.js';
import { assignPicking, assignFingers, validateLick, HandTracker } from './playability.js';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const MAX_STRETCH = 5;

/* ------------------------------------------------------------------ ladders */

function dedupeByPitch(notes, center) {
  const best = new Map();
  for (const n of notes) {
    const b = best.get(n.midi);
    if (!b || Math.abs(n.fret - center) < Math.abs(b.fret - center)) best.set(n.midi, n);
  }
  return [...best.values()].sort((a, b) => a.midi - b.midi);
}

function groupStretchOk(notes) {
  const by = new Map();
  for (const n of notes) {
    if (!by.has(n.string)) by.set(n.string, []);
    by.get(n.string).push(n.fret);
  }
  for (const fr of by.values()) {
    const f = fr.filter((x) => x > 0);
    if (f.length && Math.max(...f) - Math.min(...f) > MAX_STRETCH) return false;
  }
  return true;
}

/** Build a pitch-ordered "ladder" of playable notes for one scale in one hand position. */
function buildLadder(kind, { root, scale, tuning, strings, pos, fretMin, fretMax, span, forcedNps = 0 }) {
  const sc = buildScale(root, scale);
  const base = { root, scale, tuning, strings };
  const wide = strings.length <= 2;
  if (!wide && kind.startsWith('nps')) {
    let nps = forcedNps || (kind === 'nps4' ? 4 : 3);
    if (!forcedNps && sc.pcs.length <= 5) nps = 2;
    if (!forcedNps && sc.pcs.length >= 12) nps = 4;
    if (nps === 2 && sc.pcs.length > 5) {
      // Two notes per string inside the position window (skips scale tones, stays in place).
      const lo = Math.max(fretMin, pos === 0 ? 0 : pos - 1);
      const win = scaleNotesOnFretboard({ ...base, fretMin: lo, fretMax: Math.min(fretMax, lo + 5) });
      const per = [];
      for (const st of strings) {
        per.push(...win.filter((n) => n.string === st).sort((x, y) => Math.abs(x.fret - pos - 1.5) - Math.abs(y.fret - pos - 1.5)).slice(0, 2));
      }
      const lad = dedupeByPitch(per, pos + 1.5);
      if (lad.length >= 4) return lad;
    }
    const lad = notesPerStringPattern({ ...base, startFret: pos, notesPerString: nps, fretMin, fretMax });
    if (lad.length >= 4 && groupStretchOk(lad)) return lad;
  }
  let lo = Math.max(fretMin, pos === 0 ? 0 : pos - 1);
  let hi = Math.min(fretMax, lo + span);
  if (wide) { lo = Math.max(fretMin, pos - 5); hi = Math.min(fretMax, pos + 9); }
  let notes = scaleNotesOnFretboard({ ...base, fretMin: lo, fretMax: hi });
  if (notes.length < 4) notes = scaleNotesOnFretboard({ ...base, fretMin, fretMax });
  return dedupeByPitch(notes, pos + 1.5);
}

function nearestIndex(ladder, midi) {
  let bi = 0;
  for (let i = 1; i < ladder.length; i++) {
    if (Math.abs(ladder[i].midi - midi) < Math.abs(ladder[bi].midi - midi)) bi = i;
  }
  return bi;
}

/* ---------------------------------------------------------------- streams */
// Each stream is an infinite iterator of note specs: { n: ladderNote, legato?, tap?, role? }

function* sequenceStream(L, i0, dir, pattern, step, legatoMode) {
  let prev = null;
  const emit = (n) => {
    let legato = null;
    if (legatoMode && prev && prev.string === n.string && prev.midi !== n.midi) legato = n.midi > prev.midi ? 'hammer' : 'pull';
    prev = n;
    return { n, legato };
  };
  const width = Math.max(...pattern) - Math.min(...pattern);
  let base = clamp(i0, 0, L.length - 1);
  let d = dir >= 0 ? 1 : -1;
  if (L.length <= width + 1) {
    // Ladder too short for the pattern: plain bounce.
    for (;;) {
      yield emit(L[base]);
      if (L.length === 1) continue;
      if (base + d < 0 || base + d >= L.length) d = -d;
      base += d;
    }
  }
  for (;;) {
    let rel = d > 0 ? pattern : pattern.map((x) => -x);
    if (base + Math.min(...rel) < 0 || base + Math.max(...rel) >= L.length) {
      d = -d;
      rel = d > 0 ? pattern : pattern.map((x) => -x);
      base = clamp(base, -Math.min(...rel), L.length - 1 - Math.max(...rel));
    }
    for (const r of rel) yield emit(L[base + r]);
    base += step * d;
  }
}

function* chromaticStream(ctx, start, dir) {
  const { tuning, order, fretLo, fretHi } = ctx; // order: thick -> thin
  let si = order.indexOf(start.string);
  let f = clamp(start.fret, Math.max(1, fretLo), fretHi - 3);
  let d = dir;
  for (;;) {
    const s = order[si];
    const frets = d > 0 ? [f, f + 1, f + 2, f + 3] : [f + 3, f + 2, f + 1, f];
    for (const fr of frets) yield { n: noteAt(tuning, s, fr), role: 'chromatic' };
    const nsi = si + d;
    if (nsi < 0 || nsi >= order.length) d = -d; else si = nsi;
  }
}

function noteAt(tuning, string, fret) {
  return { string, fret, midi: tuning.midi[string - 1] + fret };
}

/** Choose a playable chord shape: one chord tone per string, ascending pitch, small span. */
function chordShape(ctx, strings, chordPcs, nearFret) {
  const { tuning, fretLo, fretHi } = ctx;
  let best = null;
  for (let a = fretLo; a <= fretHi; a++) {
    const shape = [];
    let last = -Infinity;
    let ok = true;
    for (const s of strings) { // thick -> thin
      let cand = null;
      for (let f = a; f <= Math.min(fretHi, a + 4); f++) {
        const m = tuning.midi[s - 1] + f;
        if (chordPcs.includes(mod12(m)) && m > last) { cand = noteAt(tuning, s, f); break; }
      }
      if (!cand) { ok = false; break; }
      shape.push(cand);
      last = cand.midi;
    }
    if (!ok) continue;
    const frets = shape.map((x) => x.fret);
    const span = Math.max(...frets) - Math.min(...frets);
    if (span > 4) continue;
    const cost = span * 2 + Math.abs(a - nearFret);
    if (!best || cost < best.cost) best = { shape, cost };
  }
  return best?.shape || null;
}

function adjacentRuns(order) {
  const runs = [];
  let cur = [order[0]];
  for (let i = 1; i < order.length; i++) {
    if (Math.abs(order[i] - order[i - 1]) === 1) cur.push(order[i]);
    else { runs.push(cur); cur = [order[i]]; }
  }
  runs.push(cur);
  return runs;
}

function* sweepStream(ctx, chordPcs, cursor) {
  const runs = adjacentRuns(ctx.order).filter((r) => r.length >= 2);
  if (!runs.length) { yield* arpeggioStream(ctx, chordPcs, cursor, 1); return; }
  const want = [3, 3, 4, 5, 5][ctx.difficulty - 1];
  let run = runs.find((r) => r.includes(cursor.string)) || runs.sort((a, b) => b.length - a.length)[0];
  if (run.length > want) {
    const idx = Math.max(0, Math.min(run.length - want, run.indexOf(cursor.string) - 1));
    run = run.slice(idx, idx + want);
  }
  const shape = chordShape(ctx, run, chordPcs, cursor.fret);
  if (!shape) { yield* arpeggioStream(ctx, chordPcs, cursor, 1); return; }
  // Optional extra chord tone on the top string (hammer-on / pull-off turnaround).
  const top = shape[shape.length - 1];
  let extra = null;
  for (let f = top.fret + 1; f <= Math.min(ctx.fretHi, top.fret + 5); f++) {
    const n = noteAt(ctx.tuning, top.string, f);
    const lo = Math.min(...shape.map((x) => x.fret));
    if (chordPcs.includes(mod12(n.midi)) && f - lo <= MAX_STRETCH) { extra = n; break; }
  }
  const up = shape.map((n) => ({ n, role: 'chord' }));
  const cycle = [...up];
  if (extra) cycle.push({ n: extra, legato: 'hammer', role: 'chord' }, { n: top, legato: 'pull', role: 'chord' });
  for (let i = shape.length - 2; i >= 1; i--) cycle.push({ n: shape[i], role: 'chord' });
  for (;;) for (const c of cycle) yield c;
}

function* arpeggioStream(ctx, chordPcs, cursor, mode = 0) {
  const tones = ctx.box.filter((n) => chordPcs.includes(mod12(n.midi)));
  if (tones.length < 3) { yield* sequenceStream(ctx.box, nearestIndex(ctx.box, cursor.midi), 1, [0], 1, false); return; }
  const i0 = nearestIndex(tones, cursor.midi);
  const pattern = mode === 1 ? [0, 1, 2] : [0, 1, 2, 1];
  yield* sequenceStream(tones, i0, i0 > tones.length / 2 ? -1 : 1, pattern, 1, false);
}

function* tappingStream(ctx, chordPcs, cursor) {
  const { tuning, order } = ctx;
  const thin = [...order].reverse();
  const strs = [cursor.string, ...thin.filter((s) => s !== cursor.string)];
  for (const s of strs) {
    const onString = ctx.box.filter((n) => n.string === s);
    const frets = onString.map((n) => n.fret).filter((f) => f > 0);
    if (frets.length < 2) continue;
    const a = onString.find((n) => n.fret > 0);
    const b = onString.find((n) => n.fret > a.fret && n.fret - a.fret <= 4) || onString[onString.length - 1];
    if (!b || b.fret <= a.fret) continue;
    let tap = null;
    for (let f = b.fret + 3; f <= Math.min(24, ctx.tapHi); f++) {
      const m = tuning.midi[s - 1] + f;
      if (chordPcs.includes(mod12(m)) || ctx.scale.pcSet.has(mod12(m)) && f - b.fret >= 5) { tap = noteAt(tuning, s, f); if (chordPcs.includes(mod12(m))) break; }
    }
    if (!tap) continue;
    for (;;) {
      yield { n: tap, tap: true, role: 'chord' };
      yield { n: a, legato: 'pull' };
      yield { n: b, legato: 'hammer' };
    }
  }
  yield* sequenceStream(ctx.ladder, nearestIndex(ctx.ladder, cursor.midi), 1, [0, 1, 2], 1, true);
}

function* stringSkipStream(ctx, chordPcs, cursor) {
  const o = ctx.order; // thick -> thin
  let pair = null;
  for (let i = 0; i < o.length && !pair; i++) {
    for (let j = i + 1; j < o.length; j++) if (Math.abs(o[j] - o[i]) >= 2) { pair = [o[i], o[j]]; break; }
  }
  if (!pair) { yield* arpeggioStream(ctx, chordPcs, cursor); return; }
  const [lowS, highS] = pair;
  const inv = [];
  for (let a = ctx.fretLo; a <= ctx.fretHi - 2; a++) {
    const low = chordShape(ctx, [lowS], chordPcs, a);
    if (!low) continue;
    const hiTones = [];
    for (let f = Math.max(ctx.fretLo, low[0].fret - 2); f <= Math.min(ctx.fretHi, low[0].fret + 4); f++) {
      const n = noteAt(ctx.tuning, highS, f);
      if (chordPcs.includes(mod12(n.midi)) && n.midi > low[0].midi) hiTones.push(n);
    }
    if (hiTones.length >= 2 && hiTones[1].fret - hiTones[0].fret <= 4) {
      const key = `${low[0].fret}-${hiTones[0].fret}`;
      if (!inv.some((x) => x.key === key)) inv.push({ key, low: low[0], h1: hiTones[0], h2: hiTones[1] });
    }
  }
  if (!inv.length) { yield* arpeggioStream(ctx, chordPcs, cursor); return; }
  let i = clamp(inv.findIndex((x) => x.low.fret >= cursor.fret - 2), 0, inv.length - 1);
  let d = 1;
  for (;;) {
    const { low, h1, h2 } = inv[i];
    yield { n: low, role: 'chord' };
    yield { n: h1, role: 'chord' };
    yield { n: h2, legato: 'hammer', role: 'chord' };
    yield { n: h1, legato: 'pull', role: 'chord' };
    if (inv.length > 1) {
      if (i + d < 0 || i + d >= inv.length) d = -d;
      const ni = i + d;
      // Keep the move between inversions inside a shift the hand can make.
      if (Math.abs(inv[ni].low.fret - low.fret) <= 5) i = ni;
    }
  }
}

function* pullOffStream(ctx, cursor, dir) {
  const L = ctx.ladder;
  const strs = ctx.order;
  let si = strs.indexOf(cursor.string);
  if (si < 0) si = 0;
  let d = dir > 0 ? 1 : -1;
  let guard = 0;
  for (;;) {
    const on = L.filter((n) => n.string === strs[si]);
    if (on.length >= 3) {
      const [lo, mid, top] = on.slice(-3);
      for (let r = 0; r < 2; r++) {
        yield { n: top, restart: r === 0 };
        yield { n: mid, legato: 'pull' };
        yield { n: lo, legato: 'pull' };
        yield { n: mid, legato: 'hammer' };
      }
    } else if (on.length === 2) {
      const [lo, hi] = on;
      yield { n: hi }; yield { n: lo, legato: 'pull' }; yield { n: hi, legato: 'hammer' }; yield { n: lo, legato: 'pull' };
    } else if (++guard > strs.length * 2) {
      yield* sequenceStream(L, nearestIndex(L, cursor.midi), 1, [0], 1, false);
      return;
    }
    if (si + d < 0 || si + d >= strs.length) d = -d;
    si += d;
  }
}

function* downPickStream(ctx, cursor) {
  const { order, tuning } = ctx;
  const low = order[0];
  // Pedal: lowest scale tone on the lowest selected string (open string if it is in the scale).
  const openOk = ctx.allowOpen && ctx.scale.pcSet.has(mod12(tuning.midi[low - 1]));
  const pedal = openOk ? noteAt(tuning, low, 0) : (ctx.box.find((n) => n.string === low) || ctx.box[0]);
  const mel = ctx.box.filter((n) => n.midi > pedal.midi && (n.string === low || n.string === order[1]) && Math.abs(n.fret - pedal.fret) <= (pedal.fret === 0 ? 24 : 4));
  const line = mel.length ? mel : ctx.box.slice(1, 5);
  let i = 0;
  let d = 1;
  for (;;) {
    yield { n: pedal, role: 'chord' };
    yield { n: line[i] };
    if (line.length > 1) { if (i + d < 0 || i + d >= line.length) d = -d; i += d; }
  }
}

/* --------------------------------------------------------- scale scheduling */

function tensionOf(sc, home) {
  return sc.pcs.filter((p) => !home.pcSet.has(p)).length;
}

function scheduleScales({ scales, mode, totalBeats, beatsPerBar, phraseBeats, chords, rng }) {
  const k = scales.length;
  const out = new Array(totalBeats).fill(0);
  if (k === 1) return out;
  const home = scales[0];
  const tension = scales.map((s) => tensionOf(s, home));
  const fits = (si, chord) => chord.pcs.filter((p) => scales[si].pcSet.has(p)).length / chord.pcs.length;
  if (mode === 'beat') return out.map((_, b) => b % k);
  if (mode === '2beats') return out.map((_, b) => Math.floor(b / 2) % k);
  if (mode === 'bar') return out.map((_, b) => Math.floor(b / beatsPerBar) % k);
  if (mode === 'phrase') return out.map((_, b) => Math.floor(b / phraseBeats) % k);
  if (mode === 'random') {
    let cur = 0;
    for (let b = 0; b < totalBeats;) {
      const len = pick(rng, [1, 2, 2, 4]);
      const chord = chords[Math.floor(b / beatsPerBar) % chords.length];
      // Weighted by how well each scale fits the chord, never the same scale twice in a row.
      const cands = scales.map((_, i) => i).filter((i) => i !== cur);
      const w = cands.map((i) => 0.2 + fits(i, chord));
      let r = rng() * w.reduce((a, c) => a + c, 0);
      cur = cands[w.findIndex((x) => (r -= x) < 0)] ?? cands[0];
      for (let j = 0; j < len && b < totalBeats; j++, b++) out[b] = cur;
    }
    return out;
  }
  // 'ai': tension arc per phrase + chord fit.
  const maxT = Math.max(...tension, 1);
  for (let b = 0; b < totalBeats; b++) {
    const inPhrase = (b % phraseBeats) / Math.max(1, phraseBeats - 1);
    const isCadence = b % phraseBeats === phraseBeats - 1;
    // Arc: start home, rise to peak tension around 70% of phrase, resolve at the cadence.
    const target = isCadence ? 0 : maxT * Math.sin(Math.PI * Math.min(1, inPhrase / 0.85)) ** 1.2;
    const chord = chords[Math.floor(b / beatsPerBar) % chords.length];
    let best = 0;
    let bestScore = -Infinity;
    for (let i = 0; i < k; i++) {
      let score = -Math.abs(tension[i] - target) + fits(i, chord) * 2.5;
      if (isCadence && i === 0) score += 2;
      if (b > 0 && i === out[b - 1] && b % 2 === 1) score += 0.6; // avoid jittery switching
      if (score > bestScore) { bestScore = score; best = i; }
    }
    out[b] = best;
  }
  // Every scale the player chose should be heard: give each unused scale the non-cadence
  // beat where it fits the chord best (taken from a scale that is used elsewhere too).
  for (let i = 0; i < k; i++) {
    if (out.includes(i)) continue;
    let bestBeat = -1;
    let bestFit = -Infinity;
    for (let b = 1; b < totalBeats; b++) {
      if (b % phraseBeats === phraseBeats - 1 || b % phraseBeats === 0) continue;
      if (out.filter((x) => x === out[b]).length < 2) continue;
      const chord = chords[Math.floor(b / beatsPerBar) % chords.length];
      const f = fits(i, chord) + (b % phraseBeats) / phraseBeats * 0.1;
      if (f > bestFit) { bestFit = f; bestBeat = b; }
    }
    if (bestBeat >= 0) out[bestBeat] = i;
  }
  return out;
}

/* --------------------------------------------------------------- main API */

export function defaultOptions() {
  return {
    key: 'E', scales: [{ scale: 'harmonic-minor' }], tempo: 120, difficulty: 3, bars: 2,
    timeSignature: [4, 4], strings: [1, 2, 3, 4, 5, 6], tuning: 'standard',
    position: 0, fretMin: 0, fretMax: 22, techniques: null, style: 'neoclassical',
    switchMode: 'ai', seed: null, progression: null, endOnRoot: true, notesPerString: 0, lockPosition: false,
  };
}

function chordForScale(chord, sc, key) {
  if (chord.pcs.every((p) => sc.pcSet.has(p))) return chord;
  // Use the diatonic triad of the active scale on the same root, else the tonic triad.
  const root = sc.pcSet.has(chord.rootPc) ? chord.rootPc : sc.rootPc;
  const i = sc.pcs.indexOf(root);
  if (sc.pcs.length >= 6) {
    const pcs = [0, 2, 4].map((k) => sc.pcs[(i + k) % sc.pcs.length]);
    return { ...makeChord(root, 'maj', prefersFlats(key)), pcs, name: chord.name + '*', implied: true };
  }
  const fifth = mod12(root + 7);
  const pcs = [root, ...sc.pcs.filter((p) => p !== root && (mod12(p - root) === 3 || mod12(p - root) === 4)).slice(0, 1), ...(sc.pcSet.has(fifth) ? [fifth] : [])];
  return { ...chord, pcs, implied: true };
}

export function generateLick(userOptions = {}) {
  const o = { ...defaultOptions(), ...userOptions };
  const seed = o.seed ?? Math.floor(Math.random() * 2 ** 31);
  const rng = mulberry32(seed);
  const tuning = getTuning(o.tuning);
  const strings = normalizeStrings(o.strings, tuning);
  const style = STYLES[o.style] || STYLES['80s-shred'];
  const techniques = (o.techniques && o.techniques.length ? o.techniques : style.techniques).filter((t) => TECHNIQUES[t]);
  if (!techniques.length) throw new Error('No valid techniques selected');
  const difficulty = clamp(Math.round(o.difficulty), 1, 5);
  const [num, den] = o.timeSignature;
  if (den !== 4) throw new Error('Only x/4 time signatures are supported by the generator');
  const beatsPerBar = num;
  const bars = clamp(Math.round(o.bars), 1, 32);
  const totalBeats = bars * beatsPerBar;
  const phraseBars = bars === 1 ? 1 : 2;
  const phraseBeats = phraseBars * beatsPerBar;
  const fretMin = clamp(o.fretMin ?? 0, 0, 24);
  const fretMax = clamp(o.fretMax ?? 22, fretMin + 3, 24);
  const span = difficulty >= 3 ? 5 : 4;
  const scaleDefs = (o.scales?.length ? o.scales : [{ scale: 'natural-minor' }]).map((s) => ({ root: s.root || o.key, scale: s.scale }));
  const scales = scaleDefs.map((s) => buildScale(s.root, s.scale));
  const chords = progressionChords(o.progression || style.progression, o.key);
  const order = [...strings].sort((a, b) => tuning.midi[a - 1] - tuning.midi[b - 1]); // thick -> thin
  const schedule = scheduleScales({ scales, mode: o.switchMode, totalBeats, beatsPerBar, phraseBeats, chords, rng });

  let pos = clamp(o.position ?? fretMin, fretMin, Math.max(fretMin, fretMax - span));
  const forcedNps = [2, 3, 4].includes(Number(o.notesPerString)) ? Number(o.notesPerString) : 0;
  const ladderCache = new Map();
  const getLadders = (si, p) => {
    const key = `${si}:${p}`;
    if (!ladderCache.has(key)) {
      const args = { ...scaleDefs[si], tuning, strings, pos: p, fretMin, fretMax, span };
      ladderCache.set(key, {
        nps3: buildLadder('nps3', args), nps4: buildLadder('nps4', args), box: buildLadder('box', args),
        fixed: forcedNps ? buildLadder('nps', { ...args, forcedNps }) : null,
      });
    }
    return ladderCache.get(key);
  };

  const notes = [];
  let cursor = null;
  let lastTech = null;
  let dir = 1;
  let beat = 0;

  const hand = new HandTracker();
  const addNote = (spec, extra) => {
    const n = spec.n;
    const note = {
      string: n.string, fret: n.fret, midi: n.midi,
      legato: spec.legato || null, tap: !!spec.tap, role: spec.role || null,
      restartPick: !!spec.restart, ...extra,
    };
    const res = hand.check(note, PPQ);
    if (res.shift && !note.tap && note.fret > 0) note.shift = true;
    hand.push(note, res);
    notes.push(note);
    cursor = n;
  };

  while (beat < totalBeats) {
    const bar = Math.floor(beat / beatsPerBar);
    const chordRaw = chords[bar % chords.length];
    const phraseEnd = (Math.floor(beat / phraseBeats) + 1) * phraseBeats;
    const isLast = phraseEnd >= totalBeats;
    const cadenceLen = Math.min(isLast && difficulty <= 3 && beatsPerBar >= 4 ? 2 : 1, phraseEnd - Math.floor(beat / phraseBeats) * phraseBeats - 1 || 1);
    const cadenceStart = Math.min(phraseEnd, totalBeats) - cadenceLen;

    // Position shift at the start of a bar (not the first).
    if (!o.lockPosition && beat % beatsPerBar === 0 && beat > 0 && difficulty >= 2 && rng() < style.shiftChance && strings.length > 1) {
      const moves = difficulty >= 4 ? [-5, -3, -2, 2, 3, 5, 7] : [-3, -2, 2, 3];
      pos = clamp(pos + pick(rng, moves), fretMin, Math.max(fretMin, fretMax - span));
    }

    const si = schedule[beat];
    const sc = scales[si];
    const chord = chordForScale(chordRaw, sc, o.key);
    const lad = getLadders(si, pos);

    if (beat >= cadenceStart) {
      // ---- Cadence: resolve on a chord tone (the root on the final phrase).
      const pool = lad.box.length ? lad.box : lad.nps3;
      const homePc = isLast && o.endOnRoot ? scales[0].rootPc : null;
      const targets = pool.filter((n) => (homePc != null ? mod12(n.midi) === homePc : chord.pcs.includes(mod12(n.midi))));
      const from = cursor || pool[Math.floor(pool.length / 2)];
      const reach = (n) => Math.abs(n.fret - from.fret) <= 5 || n.fret === 0;
      let target = (targets.filter(reach).length ? targets.filter(reach) : (targets.length ? targets : pool))
        .reduce((b, n) => (Math.abs(n.midi - from.midi) < Math.abs(b.midi - from.midi) ? n : b));
      const len = Math.min(cadenceLen, totalBeats - beat);
      const extra = {
        start: beat * PPQ, dur: len * PPQ, sub: 1, value: len === 2 ? 2 : 4, tuplet: null,
        beat, bar, technique: notes.length ? notes[notes.length - 1].technique : techniques[0], scaleIdx: si, chord: chord.name, cadence: true, vibrato: true,
      };
      let spec = { n: target, role: 'chord' };
      // Bend into the target from a whole/half step below on the same string.
      if (rng() < style.bendChance && target.fret - 2 >= Math.max(1, fretMin)) {
        for (const st of [2, 1]) {
          const f = target.fret - st;
          const below = noteAt(tuning, target.string, f);
          if (sc.pcSet.has(mod12(below.midi)) && Math.abs(f - from.fret) <= 5) {
            spec = { n: below, role: 'scale' };
            extra.bend = { semitones: st, target: target.midi };
            extra.vibrato = false;
            break;
          }
        }
      }
      addNote(spec, extra);
      beat += len;
      lastTech = null;
      dir = rng() < 0.5 ? 1 : -1;
      continue;
    }

    // ---- Segment: choose technique, subdivision and length.
    let tech = techniques.length === 1 ? techniques[0] : pick(rng, techniques.filter((t) => t !== lastTech));
    let segLen = difficulty >= 3 ? pick(rng, [1, 2, 2]) : 2;
    segLen = Math.min(segLen, cadenceStart - beat);
    for (let j = 1; j < segLen; j++) if (schedule[beat + j] !== si) { segLen = j; break; }

    const allowed = TECHNIQUES[tech].subs.filter((s) => s <= MAX_SUB[difficulty - 1]);
    let subs = allowed.filter((s) => style.subs.includes(s));
    if (!subs.length) subs = allowed.length ? allowed : [2];
    let sub = pick(rng, subs);
    const cap = SPEED_CAP[difficulty - 1] * (tech === 'legato' || tech === 'tapping' || tech === 'hammer' ? 1.25 : 1) * (tech === 'down' ? 0.65 : 1);
    while (sub > 1 && (o.tempo / 60) * sub > cap) {
      const lower = Object.keys(SUBDIVISIONS).map(Number).filter((s) => s < sub);
      sub = Math.max(...lower.filter((s) => TECHNIQUES[tech].subs.includes(s)), lower[lower.length - 1]);
    }

    const ctx = {
      tuning, order, difficulty, scale: sc,
      ladder: lad.fixed && !['3nps', '4nps'].includes(tech) ? lad.fixed : tech === '4nps' ? lad.nps4 : lad.nps3, box: lad.box,
      fretLo: Math.max(fretMin, pos === 0 ? 0 : pos - 1), fretHi: Math.min(fretMax, pos + span + 1),
      tapHi: fretMax, allowOpen: fretMin === 0,
    };
    if (!cursor) {
      // Phrase opening: a chord tone low in the position for rising lines, high for falling.
      dir = rng() < 0.6 ? 1 : -1;
      const tones = ctx.ladder.filter((n) => chord.pcs.includes(mod12(n.midi)));
      const pool = tones.length ? tones : ctx.ladder;
      cursor = dir > 0 ? pool[Math.min(1, pool.length - 1)] : pool[Math.max(0, pool.length - 2)];
    }
    // Snap the segment's first note to a nearby chord tone (strong-beat emphasis).
    const L = ctx.ladder;
    let i0 = nearestIndex(L, cursor.midi + dir);
    for (const off of [0, 1, -1, 2, -2]) {
      const j = i0 + off * dir;
      if (j >= 0 && j < L.length && chord.pcs.includes(mod12(L[j].midi))) { i0 = j; break; }
    }
    if (i0 <= 0) dir = 1;
    if (i0 >= L.length - 1) dir = -1;

    let stream;
    const seqs = difficulty <= 1 ? [[[0], 1]] : [[[0], 1], [[0, 1, 2, 3], 1], [[0, 1, 2], 1], [[0, 1, 2, 3], 2], [[0, -1, 1, 2], 1]];
    switch (tech) {
      case 'alternate': case 'economy': case '3nps': case '4nps': {
        const [pat, step] = pick(rng, seqs);
        stream = sequenceStream(L, i0, dir, pat, step, false);
        break;
      }
      case 'legato': {
        const [pat, step] = pick(rng, [[[0], 1], [[0, 1, 2, 3], 2], [[0, 1, 2], 1]]);
        stream = sequenceStream(L, i0, dir, pat, step, true);
        break;
      }
      case 'neoclassical': {
        const pedalOrRoll = rng() < 0.5;
        stream = pedalOrRoll
          ? sequenceStream(L, Math.max(3, i0), -1, [0, -1, 0, -2, 0, -3], 2, false)
          : sequenceStream(L, i0, dir, [0, 1, 2, 1, 2, 3], 2, false);
        break;
      }
      case 'pentatonic': {
        const minorish = sc.pcSet.has(mod12(sc.rootPc + 3));
        const pent = (minorish ? [0, 3, 5, 7, 10] : [0, 2, 4, 7, 9]).map((x) => mod12(sc.rootPc + x)).filter((p) => sc.pcSet.has(p));
        let P = ctx.box.filter((n) => pent.includes(mod12(n.midi)));
        if (P.length < 4) P = ctx.box;
        const [pat, step] = pick(rng, [[[0, -1, -2, -3], 1], [[0, 1, 2], 1], [[0, -1, -2, -3, -4, -5], 2], [[0, 1, 2, 3], 1]]);
        stream = sequenceStream(P, nearestIndex(P, L[i0].midi), dir, pat, step, false);
        break;
      }
      case 'chromatic': stream = chromaticStream(ctx, L[i0], dir); break;
      case 'sweep': stream = sweepStream(ctx, chord.pcs, L[i0]); break;
      case 'arpeggio': stream = arpeggioStream(ctx, chord.pcs, L[i0]); break;
      case 'tapping': stream = tappingStream(ctx, chord.pcs, L[i0]); break;
      case 'string-skip': stream = stringSkipStream(ctx, chord.pcs, L[i0]); break;
      case 'hammer': stream = pullOffStream(ctx, L[i0], dir); break;
      case 'down': stream = downPickStream(ctx, L[i0]); break;
      default: stream = sequenceStream(L, i0, dir, [0], 1, false);
    }

    const { value, tuplet } = SUBDIVISIONS[sub];
    for (let b = 0; b < segLen; b++) {
      for (let k = 0; k < sub; k++) {
        const prevN = cursor;
        const spec = stream.next().value;
        // Chromatic runs must land back on a scale tone on the beat.
        if (tech === 'chromatic' && k === 0 && !sc.pcSet.has(mod12(spec.n.midi))) {
          const alt = [spec.n.fret + 1, spec.n.fret - 1].map((f) => noteAt(tuning, spec.n.string, f)).find((x) => sc.pcSet.has(mod12(x.midi)) && x.fret >= Math.max(fretMin, 0) && x.fret <= fretMax);
          if (alt) spec.n = alt;
        }
        const start = (beat + b) * PPQ + k * (PPQ / sub);
        if (!spec.tap && !hand.check({ ...spec.n, start }, PPQ).ok) {
          // Unreachable at speed: substitute the closest-pitched reachable note of the position.
          const pool = [...ctx.ladder, ...ctx.box].filter((x) => x.midi !== spec.n.midi)
            .sort((x, y) => Math.abs(x.midi - spec.n.midi) - Math.abs(y.midi - spec.n.midi));
          const alt = pool.find((x) => hand.check({ ...x, start }, PPQ).ok);
          if (alt) spec.n = alt;
          else if (notes.length && notes[notes.length - 1].string === spec.n.string && notes[notes.length - 1].fret > 0) notes[notes.length - 1].slide = true;
          spec.legato = spec.legato && notes.length && notes[notes.length - 1].string === spec.n.string ? spec.legato : null;
        }
        const role = spec.role === 'chromatic' ? (sc.pcSet.has(mod12(spec.n.midi)) ? 'scale' : 'chromatic')
          : chord.pcs.includes(mod12(spec.n.midi)) ? 'chord' : 'scale';
        // A legato note needs a sounding previous note on its string, else it is picked.
        if (spec.legato && (!prevN || prevN.string !== spec.n.string || (b === 0 && k === 0))) spec.legato = null;
        if (spec.legato === 'hammer' && prevN && spec.n.midi <= prevN.midi) spec.legato = null;
        if (spec.legato === 'pull' && prevN && spec.n.midi >= prevN.midi) spec.legato = null;
        addNote({ ...spec, role }, {
          start, dur: PPQ / sub, sub, value, tuplet,
          beat: beat + b, bar: Math.floor((beat + b) / beatsPerBar), technique: tech, scaleIdx: si, chord: chord.name,
        });
      }
    }
    dir = cursor.midi >= (L[i0]?.midi ?? cursor.midi) ? 1 : -1;
    if (rng() < 0.35) dir = -dir;
    lastTech = tech;
    beat += segLen;
  }

  notes[0].restartPick = true;
  assignPicking(notes);
  assignFingers(notes);

  const flats = prefersFlats(o.key);
  const lick = {
    format: 'shred-master-lick', version: 1,
    title: `${o.key} ${scaleDefs.map((s) => getScale(s.scale).name).join(' + ')} – ${style.label}`,
    created: new Date().toISOString(),
    key: o.key, scales: scaleDefs.map((s) => ({ ...s, name: getScale(s.scale).name })),
    style: o.style, techniques, tempo: o.tempo, timeSignature: [num, den], difficulty, bars, seed,
    switchMode: o.switchMode,
    tuning: { name: tuning.name, midi: [...tuning.midi], notes: tuning.notes },
    strings, fretMin, fretMax, position: o.position ?? fretMin, notesPerString: forcedNps || 'auto', lockPosition: !!o.lockPosition,
    chords: Array.from({ length: bars }, (_, b) => chords[b % chords.length].name),
    scaleTimeline: schedule,
    ppq: PPQ, totalTicks: totalBeats * PPQ,
    notes,
  };
  lick.validation = validateLick(lick);
  lick.noteNames = notes.map((n) => pcName(n.midi, flats));
  return lick;
}

/** Generate, retrying with new seeds if a rare edge case fails validation. */
export function generatePlayableLick(options = {}, attempts = 12) {
  let seed = options.seed ?? Math.floor(Math.random() * 2 ** 31);
  let last;
  for (let i = 0; i < attempts; i++) {
    last = generateLick({ ...options, seed });
    if (last.validation.ok) return last;
    seed = (seed * 1103515245 + 12345) >>> 0;
  }
  return last;
}

/** Plain-language explanation of why the notes work (used by the coach). */
export function explainLick(lick) {
  const lines = [];
  const byBar = new Map();
  for (const n of lick.notes) {
    if (!byBar.has(n.bar)) byBar.set(n.bar, []);
    byBar.get(n.bar).push(n);
  }
  const flats = prefersFlats(lick.key);
  for (const [bar, ns] of byBar) {
    const strong = ns.filter((n) => n.start % PPQ === 0);
    const ct = strong.filter((n) => n.role === 'chord').length;
    const used = [...new Set(ns.map((n) => n.scaleIdx))].map((i) => `${lick.scales[i].root} ${lick.scales[i].name}`);
    const chrom = ns.filter((n) => n.role === 'chromatic').length;
    lines.push(`Bar ${bar + 1} over ${ns[0].chord}: ${ct}/${strong.length} downbeats land on chord tones; scale${used.length > 1 ? 's' : ''}: ${used.join(' → ')}${chrom ? `; ${chrom} chromatic passing notes` : ''}.`);
  }
  const last = lick.notes[lick.notes.length - 1];
  const lastPc = last.bend ? last.bend.target : last.midi;
  lines.push(`Resolves on ${pcName(lastPc, flats)}${last.bend ? ` (bent up ${last.bend.semitones === 2 ? 'a whole step' : 'a half step'})` : ''}${mod12(lastPc) === parsePitchClass(lick.key) ? ', the tonic' : ''}.`);
  return lines;
}
