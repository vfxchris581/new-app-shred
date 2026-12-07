// Deterministic rhythm & tempo math. PPQ 840 is divisible by 1..8, so every
// subdivision (incl. quintuplets and septuplets) lands on an integer tick.
export const PPQ = 840;

/** Subdivision (notes per beat) -> notation value + tuplet ratio. */
export const SUBDIVISIONS = {
  1: { label: 'Quarter notes', value: 4, tuplet: null },
  2: { label: 'Eighth notes', value: 8, tuplet: null },
  3: { label: 'Eighth-note triplets', value: 8, tuplet: { enters: 3, times: 2 } },
  4: { label: 'Sixteenth notes', value: 16, tuplet: null },
  5: { label: 'Quintuplets', value: 16, tuplet: { enters: 5, times: 4 } },
  6: { label: 'Sextuplets', value: 16, tuplet: { enters: 6, times: 4 } },
  7: { label: 'Septuplets', value: 16, tuplet: { enters: 7, times: 4 } },
  8: { label: 'Thirty-second notes', value: 32, tuplet: null },
};

export function ticksPerNote(sub) {
  if (!SUBDIVISIONS[sub]) throw new Error(`Unsupported subdivision ${sub}`);
  return PPQ / sub;
}

/** Milliseconds per beat (quarter note) at a tempo. */
export function msPerBeat(bpm) {
  if (!(bpm > 0)) throw new Error('BPM must be positive');
  return 60000 / bpm;
}

export function msPerNote(bpm, sub) {
  return msPerBeat(bpm) / sub;
}

export function notesPerSecond(bpm, sub) {
  return (bpm / 60) * sub;
}

export function ticksToSeconds(ticks, bpm) {
  return (ticks / PPQ) * (60 / bpm);
}

/** Beats in a bar for an x/4 or x/8 time signature, in quarter notes. */
export function quartersPerBar([num, den]) {
  return (num * 4) / den;
}

/** Equivalent BPM when changing subdivision but keeping the same note speed. */
export function equivalentBpm(bpm, fromSub, toSub) {
  return (bpm * fromSub) / toSub;
}
