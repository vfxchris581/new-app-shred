// Picking speed trainer: exercise builder, tempo progression and long-term statistics.
import { getTuning, normalizeStrings } from './tunings.js';
import { notesPerStringPattern, scaleNotesOnFretboard } from './fretboard.js';
import { PPQ, SUBDIVISIONS } from './rhythm.js';
import { assignPicking, assignFingers, validateLick } from './playability.js';
import { buildScale } from './scales.js';
import { mod12 } from './notes.js';

export const EXERCISES = {
  'tremolo': 'Single-note tremolo picking',
  'chromatic-1234': 'Chromatic 1-2-3-4 (spider)',
  'chromatic-perm': 'Chromatic finger permutations',
  'scale-3nps': '3-notes-per-string scale run',
  'scale-4nps': '4-notes-per-string scale run',
  'inside-outside': 'String crossing (inside / outside picking)',
  'pentatonic-6s': 'Pentatonic sixes',
  'sweep-triad': 'Three-string sweep triads',
  'sequence-4s': 'Scale in groups of four',
};

const PERMS = [[1, 2, 3, 4], [1, 3, 2, 4], [1, 4, 3, 2], [2, 4, 1, 3], [1, 2, 4, 3], [4, 3, 2, 1]];

/**
 * Build a speed exercise in the same format as a generated lick so it can be played,
 * displayed on the fretboard and exported.
 */
export function buildExercise({
  type = 'chromatic-1234', root = 'A', scale = 'natural-minor', tuning = 'standard', strings,
  startFret = 5, sub = 4, bars = 0, tempo = 100, timeSignature = [4, 4], permutation = 0,
} = {}) {
  const t = getTuning(tuning);
  const sel = normalizeStrings(strings, t);
  const order = [...sel].sort((a, b) => t.midi[a - 1] - t.midi[b - 1]);
  const at = (s, f) => ({ string: s, fret: f, midi: t.midi[s - 1] + f });
  let cycle = [];
  let technique = 'alternate';
  switch (type) {
    case 'tremolo': cycle = [at(order[order.length - 1], Math.max(1, startFret + 2))]; break;
    case 'chromatic-1234':
    case 'chromatic-perm': {
      const p = type === 'chromatic-1234' ? PERMS[0] : PERMS[permutation % PERMS.length];
      const up = order.flatMap((s) => p.map((f) => at(s, startFret + f - 1)));
      const down = [...order].reverse().flatMap((s) => [...p].reverse().map((f) => at(s, startFret + f - 1)));
      cycle = [...up, ...down];
      break;
    }
    case 'scale-3nps':
    case 'scale-4nps': {
      const up = notesPerStringPattern({ root, scale, tuning: t, strings: sel, startFret, notesPerString: type === 'scale-3nps' ? 3 : 4 });
      cycle = [...up, ...[...up].reverse().slice(1, -1)];
      break;
    }
    case 'sequence-4s': {
      const lad = notesPerStringPattern({ root, scale, tuning: t, strings: sel, startFret, notesPerString: 3 });
      for (let i = 0; i + 3 < lad.length; i++) cycle.push(...lad.slice(i, i + 4));
      for (let i = lad.length - 1; i - 3 >= 0; i--) cycle.push(...[0, 1, 2, 3].map((k) => lad[i - k]));
      break;
    }
    case 'inside-outside': {
      const [a, b] = order.length >= 2 ? [order[order.length - 2], order[order.length - 1]] : [order[0], order[0]];
      cycle = [at(a, startFret + 2), at(b, startFret), at(a, startFret + 4), at(b, startFret + 2)];
      break;
    }
    case 'pentatonic-6s': {
      const box = scaleNotesOnFretboard({ root, scale: 'minor-pentatonic', tuning: t, strings: sel, fretMin: startFret, fretMax: startFret + 3 })
        .sort((x, y) => x.midi - y.midi);
      const uniq = box.filter((n, i) => i === 0 || n.midi !== box[i - 1].midi);
      for (let i = uniq.length - 1; i - 5 >= 0; i -= 2) for (let k = 0; k < 6; k++) cycle.push(uniq[i - k]);
      if (!cycle.length) cycle = uniq;
      break;
    }
    case 'sweep-triad': {
      technique = 'sweep';
      const three = order.slice(-3);
      const sc = buildScale(root, 'natural-minor');
      const triad = [sc.pcs[0], sc.pcs[2], sc.pcs[4]];
      const shape = [];
      for (const s of three) {
        for (let f = startFret; f <= startFret + 4; f++) {
          const m = t.midi[s - 1] + f;
          if (triad.includes(mod12(m)) && (!shape.length || m > shape[shape.length - 1].midi)) { shape.push(at(s, f)); break; }
        }
      }
      cycle = [...shape, ...[...shape].reverse().slice(1, -1)];
      break;
    }
    default: throw new Error(`Unknown exercise ${type}`);
  }
  if (!cycle.length) throw new Error('Exercise has no notes for that selection');
  // bars = 0 -> just long enough to play the whole cycle once.
  if (!bars) bars = Math.max(1, Math.ceil(cycle.length / (timeSignature[0] * sub)));
  const total = bars * timeSignature[0] * sub;
  const { value, tuplet } = SUBDIVISIONS[sub];
  const notes = [];
  for (let i = 0; i < total; i++) {
    const c = cycle[i % cycle.length];
    const beat = Math.floor(i / sub);
    notes.push({
      ...c, start: i * (PPQ / sub), dur: PPQ / sub, sub, value, tuplet, beat,
      bar: Math.floor(beat / timeSignature[0]), technique, legato: null, tap: false, role: 'scale',
    });
  }
  notes[0].restartPick = true;
  assignPicking(notes);
  assignFingers(notes);
  const ex = {
    format: 'shred-master-lick', version: 1, kind: 'exercise', exercise: type,
    title: `${EXERCISES[type]} – ${SUBDIVISIONS[sub].label}`, key: root, scales: [{ root, scale }],
    tempo, timeSignature, bars, tuning: { name: t.name, midi: [...t.midi], notes: t.notes }, strings: sel,
    fretMin: 0, fretMax: 24, ppq: PPQ, totalTicks: bars * timeSignature[0] * PPQ, notes, chords: [], scaleTimeline: [],
  };
  ex.validation = validateLick(ex);
  return ex;
}

/**
 * Tempo progression ("speed ladder"). After each completed pass, call `advance` with the
 * measured accuracy (0-1). Clean passes move the tempo up; sloppy passes hold or back off.
 */
export function createProgression({ startBpm = 80, targetBpm = 160, step = 4, passesPerStep = 2, threshold = 0.9, backoff = 0.95 } = {}) {
  if (startBpm <= 0 || targetBpm < startBpm) throw new Error('Target BPM must be at or above the starting BPM');
  return { startBpm, targetBpm, step, passesPerStep, threshold, backoff, bpm: startBpm, cleanPasses: 0, fails: 0, history: [], done: false };
}

export function advance(p, accuracy) {
  const s = { ...p, history: [...p.history, { bpm: p.bpm, accuracy, at: Date.now() }] };
  if (accuracy >= s.threshold) {
    s.cleanPasses += 1;
    s.fails = 0;
    if (s.cleanPasses >= s.passesPerStep) {
      s.cleanPasses = 0;
      if (s.bpm >= s.targetBpm) s.done = true;
      s.bpm = Math.min(s.targetBpm, s.bpm + s.step);
    }
  } else {
    s.cleanPasses = 0;
    s.fails += 1;
    if (s.fails >= 2) {
      s.bpm = Math.max(s.startBpm, Math.round(s.bpm * s.backoff));
      s.fails = 0;
    }
  }
  return s;
}

/**
 * Practice statistics from session records:
 * { date (ISO), seconds, exercise, technique, bpm, sub, accuracy (0-1), timingErrorMs, timingStdMs }
 */
export function computeStats(sessions, { cleanThreshold = 0.9 } = {}) {
  const clean = sessions.filter((s) => (s.accuracy ?? 0) >= cleanThreshold);
  const nps = (s) => (s.bpm / 60) * (s.sub || 4);
  const maxBy = (arr, f) => arr.reduce((m, x) => Math.max(m, f(x)), 0);
  const byDay = new Map();
  for (const s of sessions) {
    const d = s.date.slice(0, 10);
    if (!byDay.has(d)) byDay.set(d, []);
    byDay.get(d).push(s);
  }
  const days = [...byDay.keys()].sort();
  const daily = days.map((d) => {
    const ss = byDay.get(d);
    const c = ss.filter((s) => (s.accuracy ?? 0) >= cleanThreshold);
    return {
      date: d,
      seconds: ss.reduce((a, s) => a + (s.seconds || 0), 0),
      maxCleanBpm: maxBy(c, (s) => s.bpm),
      maxCleanNps: maxBy(c, nps),
      accuracy: ss.reduce((a, s) => a + (s.accuracy ?? 0), 0) / ss.length,
    };
  });
  const accs = sessions.map((s) => s.accuracy ?? 0);
  const mean = accs.length ? accs.reduce((a, b) => a + b, 0) / accs.length : 0;
  const timing = sessions.filter((s) => s.timingStdMs != null).map((s) => s.timingStdMs);
  // Linear trend of the daily best clean speed (notes/sec per day).
  let trend = 0;
  const pts = daily.filter((d) => d.maxCleanNps > 0).map((d, i) => [i, d.maxCleanNps]);
  if (pts.length >= 2) {
    const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
    const my = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    const num = pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0);
    const den = pts.reduce((a, p) => a + (p[0] - mx) ** 2, 0);
    trend = den ? num / den : 0;
  }
  let streak = 0;
  if (days.length) {
    const one = 86400000;
    let d = new Date(days[days.length - 1] + 'T00:00:00Z').getTime();
    const set = new Set(days);
    while (set.has(new Date(d).toISOString().slice(0, 10))) { streak++; d -= one; }
  }
  const byTech = {};
  for (const s of sessions) {
    const k = s.technique || 'alternate';
    byTech[k] = byTech[k] || { sessions: 0, accuracy: 0, maxCleanBpm: 0, maxCleanNps: 0 };
    const b = byTech[k];
    b.sessions++;
    b.accuracy += ((s.accuracy ?? 0) - b.accuracy) / b.sessions;
    if ((s.accuracy ?? 0) >= cleanThreshold) { b.maxCleanBpm = Math.max(b.maxCleanBpm, s.bpm); b.maxCleanNps = Math.max(b.maxCleanNps, nps(s)); }
  }
  return {
    sessions: sessions.length,
    totalSeconds: sessions.reduce((a, s) => a + (s.seconds || 0), 0),
    maxCleanBpm: maxBy(clean, (s) => s.bpm),
    maxCleanNps: maxBy(clean, nps),
    accuracy: mean,
    consistency: accs.length > 1 ? Math.max(0, 1 - Math.sqrt(accs.reduce((a, x) => a + (x - mean) ** 2, 0) / accs.length) * 2) : (accs.length ? 1 : 0),
    timingStdMs: timing.length ? timing.reduce((a, b) => a + b, 0) / timing.length : null,
    improvementNpsPerDay: trend,
    streakDays: streak,
    daily,
    byTechnique: byTech,
  };
}
