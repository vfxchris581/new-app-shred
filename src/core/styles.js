// Broad stylistic characteristics (no transcriptions of existing solos).
export const TECHNIQUES = {
  alternate: { label: 'Alternate picking', subs: [2, 3, 4, 5, 6, 7, 8] },
  down: { label: 'Down picking', subs: [2, 4] },
  economy: { label: 'Economy picking', subs: [3, 4, 6] },
  sweep: { label: 'Sweep picking', subs: [3, 6] },
  '3nps': { label: 'Three-note-per-string', subs: [3, 6, 4] },
  '4nps': { label: 'Four-note-per-string', subs: [4, 8] },
  legato: { label: 'Legato', subs: [3, 4, 5, 6, 7] },
  hammer: { label: 'Hammer-ons & pull-offs', subs: [4, 6] },
  tapping: { label: 'Tapping', subs: [3, 6] },
  'string-skip': { label: 'String skipping', subs: [4, 6] },
  arpeggio: { label: 'Arpeggios', subs: [3, 4, 6] },
  pentatonic: { label: 'Pentatonic sequences', subs: [3, 4, 6] },
  chromatic: { label: 'Chromatic runs', subs: [4, 6, 8] },
  neoclassical: { label: 'Neoclassical sequences', subs: [4, 6] },
};

export const STYLES = {
  neoclassical: {
    label: 'Neoclassical (Malmsteen-inspired)',
    techniques: ['neoclassical', 'alternate', 'sweep', 'arpeggio'],
    subs: [4, 6], progression: 'i-iv-V-i', bendChance: 0.1, shiftChance: 0.5,
    suggestedScales: ['harmonic-minor', 'phrygian-dominant', 'diminished-hw'],
  },
  '80s-shred': {
    label: '80s shred metal',
    techniques: ['alternate', 'legato', 'tapping', 'pentatonic'],
    subs: [4, 6, 3], progression: 'i-bVI-bVII-i', bendChance: 0.5, shiftChance: 0.4,
    suggestedScales: ['natural-minor', 'minor-pentatonic', 'harmonic-minor'],
  },
  'prog-metal': {
    label: 'Modern progressive metal',
    techniques: ['legato', '4nps', 'string-skip', 'economy', 'sweep'],
    subs: [4, 5, 6, 7], progression: 'i-bVI-bIII-bVII', bendChance: 0.15, shiftChance: 0.6,
    suggestedScales: ['natural-minor', 'mode-major-lydian', 'whole-tone'],
  },
  thrash: {
    label: 'Thrash metal',
    techniques: ['down', 'alternate', 'chromatic'],
    subs: [4, 2], progression: 'i-bII', bendChance: 0.3, shiftChance: 0.3,
    suggestedScales: ['mode-major-phrygian', 'locrian', 'minor-pentatonic'],
  },
  'tech-death': {
    label: 'Technical death metal',
    techniques: ['sweep', 'chromatic', 'alternate', 'string-skip'],
    subs: [6, 4, 8, 7], progression: 'i-bII', bendChance: 0.05, shiftChance: 0.6,
    suggestedScales: ['diminished-hw', 'harmonic-minor', 'locrian'],
  },
  'melodic-metal': {
    label: 'Melodic metal',
    techniques: ['alternate', 'legato', 'arpeggio'],
    subs: [4, 3, 2], progression: 'i-bVI-bIII-bVII', bendChance: 0.6, shiftChance: 0.35,
    suggestedScales: ['natural-minor', 'harmonic-minor'],
  },
  fusion: {
    label: 'Fusion',
    techniques: ['legato', 'economy', 'chromatic', 'arpeggio'],
    subs: [4, 3, 5, 6], progression: 'ii-V-I', bendChance: 0.2, shiftChance: 0.5,
    suggestedScales: ['mode-major-dorian', 'melodic-minor', 'altered'],
  },
  'blues-rock': {
    label: 'Blues rock',
    techniques: ['pentatonic', 'hammer', 'alternate'],
    subs: [3, 2, 6, 4], progression: 'I-IV-I-V (blues)', bendChance: 0.8, shiftChance: 0.3,
    suggestedScales: ['minor-pentatonic', 'blues', 'major-pentatonic'],
  },
  'heavy-metal': {
    label: 'Traditional heavy metal',
    techniques: ['alternate', 'pentatonic', 'legato'],
    subs: [4, 2, 3], progression: 'i-bVII-bVI-V', bendChance: 0.6, shiftChance: 0.35,
    suggestedScales: ['natural-minor', 'minor-pentatonic', 'harmonic-minor'],
  },
};

export const SWITCH_MODES = {
  beat: 'Every beat',
  '2beats': 'Every two beats',
  bar: 'Every bar',
  phrase: 'At phrase boundaries',
  random: 'Random intelligent',
  ai: 'AI-selected transitions',
};

/** Max sustained picked notes per second we will generate for each difficulty (1-5). */
export const SPEED_CAP = [7, 10, 13, 16, 20];
/** Largest subdivision allowed per difficulty. */
export const MAX_SUB = [3, 4, 6, 7, 8];
