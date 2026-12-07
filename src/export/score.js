// Converts licks / exercises into a neutral multi-track score used by every exporter.
import { PPQ } from '../core/rhythm.js';
import { getTuning } from '../core/tunings.js';

const BASE = { 1: PPQ * 4, 2: PPQ * 2, 4: PPQ, 8: PPQ / 2, 16: PPQ / 4, 32: PPQ / 8, 64: PPQ / 16 };
const TUPLETS = [null, { enters: 3, times: 2 }, { enters: 5, times: 4 }, { enters: 6, times: 4 }, { enters: 7, times: 4 }];

/** Find a notation for a duration in ticks: { value, dotted, tuplet }. */
export function durToNotation(dur, hint) {
  if (hint?.value && Math.abs(BASE[hint.value] * (hint.tuplet ? hint.tuplet.times / hint.tuplet.enters : 1) - dur) < 1e-6) {
    return { value: hint.value, dotted: false, tuplet: hint.tuplet || null };
  }
  for (const tuplet of TUPLETS) {
    for (const value of [1, 2, 4, 8, 16, 32, 64]) {
      for (const dotted of [false, true]) {
        let t = BASE[value] * (dotted ? 1.5 : 1);
        if (tuplet) t = (t * tuplet.times) / tuplet.enters;
        if (Math.abs(t - dur) < 1e-6) return { value, dotted, tuplet };
      }
    }
  }
  return null;
}

/** Split a rest of `ticks` into notatable rests (largest first). */
function restPieces(ticks) {
  const out = [];
  let r = ticks;
  for (const value of [1, 2, 4, 8, 16, 32, 64]) {
    while (r >= BASE[value] - 1e-6) { out.push({ value, dotted: false, tuplet: null, dur: BASE[value] }); r -= BASE[value]; }
  }
  if (r > 1e-6) throw new Error(`Cannot notate rest of ${ticks} ticks`);
  return out;
}

export function lickToTrack(lick, name) {
  const t = getTuning(lick.tuning);
  return { name: name || 'Lead Guitar', tuning: { name: t.name, midi: [...t.midi] }, notes: lick.notes.map((n) => ({ ...n })), program: 30 };
}

export function lickToScore(lick, { title } = {}) {
  return {
    title: title || lick.title || 'Shred Master AI Lick',
    tempo: lick.tempo || 120,
    timeSignature: lick.timeSignature || [4, 4],
    bars: lick.bars,
    tracks: [lickToTrack(lick)],
    meta: { key: lick.key, style: lick.style, chords: lick.chords },
  };
}

/** Join several licks one after another into a single score (same time signature). */
export function concatLicks(licks, { title = 'Shred Master AI Collection' } = {}) {
  if (!licks.length) throw new Error('No licks');
  const ts = licks[0].timeSignature || [4, 4];
  const barTicks = (ts[0] * 4 * PPQ) / ts[1];
  let bar = 0;
  const notes = [];
  for (const l of licks) {
    if (l.timeSignature && (l.timeSignature[0] !== ts[0] || l.timeSignature[1] !== ts[1])) throw new Error('All licks must share a time signature');
    for (const n of l.notes) notes.push({ ...n, start: n.start + bar * barTicks, bar: n.bar + bar });
    bar += l.bars;
  }
  const track = lickToTrack(licks[0]);
  track.notes = notes;
  return { title, tempo: licks[0].tempo, timeSignature: ts, bars: bar, tracks: [track] };
}

/**
 * Lay out every track as bars of beats. Each beat: { start, dur, value, dotted, tuplet, note|null }.
 * Gaps are filled with rests so every bar is complete.
 */
export function layoutScore(score) {
  const [num, den] = score.timeSignature;
  const barTicks = (num * 4 * PPQ) / den;
  const bars = score.bars || Math.max(1, ...score.tracks.map((t) => Math.ceil(Math.max(0, ...t.notes.map((n) => n.start + n.dur)) / barTicks)));
  return score.tracks.map((track) => {
    const sorted = [...track.notes].sort((a, b) => a.start - b.start);
    const out = Array.from({ length: bars }, () => []);
    let cursor = 0;
    const pushRest = (from, to) => {
      let t = from;
      while (t < to - 1e-6) {
        const b = Math.floor(t / barTicks + 1e-9);
        const end = Math.min(to, (b + 1) * barTicks);
        for (const p of restPieces(end - t)) { out[b].push({ start: t, dur: p.dur, value: p.value, dotted: false, tuplet: null, note: null }); t += p.dur; }
      }
    };
    for (const n of sorted) {
      if (n.start < cursor - 1e-6) throw new Error('Overlapping notes in a single voice');
      if (n.start > cursor + 1e-6) pushRest(cursor, n.start);
      const b = Math.floor(n.start / barTicks + 1e-9);
      if (b >= bars) break;
      const nt = durToNotation(n.dur, n);
      if (!nt) throw new Error(`Cannot notate duration ${n.dur}`);
      out[b].push({ start: n.start, dur: n.dur, ...nt, note: n });
      cursor = n.start + n.dur;
    }
    pushRest(cursor, bars * barTicks);
    return { track, bars: out };
  });
}

/**
 * For each note, which effect starts on it: GP marks hammer-on/pull-off and slides on the
 * ORIGIN note, while our model marks legato on the TARGET note.
 */
export function legatoOrigins(notes) {
  const origin = new Set();
  for (let i = 1; i < notes.length; i++) if (notes[i].legato && notes[i - 1].string === notes[i].string) origin.add(notes[i - 1]);
  return origin;
}
