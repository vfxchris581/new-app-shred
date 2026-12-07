// Local AI practice coach. Runs fully offline: recommendations come from the player's
// statistics and the theory engine; questions are answered from a built-in knowledge
// base plus live calculations. (The app can optionally forward open questions to a
// local LLM such as Ollama, but nothing here needs a cloud subscription.)
import { listScales, buildScale, getScale, compareScales } from './scales.js';
import { numeralToChord, diatonicTriads, makeChord, CHORD_TYPES } from './harmony.js';
import { parsePitchClass, mod12, pcName, prefersFlats, intervalName } from './notes.js';
import { TECHNIQUES } from './styles.js';
import { EXERCISES } from './trainer.js';

const TECH_EXERCISE = {
  alternate: 'chromatic-1234', down: 'tremolo', economy: 'scale-3nps', sweep: 'sweep-triad',
  '3nps': 'scale-3nps', '4nps': 'scale-4nps', legato: 'scale-3nps', hammer: 'chromatic-perm',
  'string-skip': 'inside-outside', pentatonic: 'pentatonic-6s', chromatic: 'chromatic-perm',
  neoclassical: 'sequence-4s', arpeggio: 'sweep-triad', tapping: 'scale-3nps',
};

/** Find weak areas from computeStats() output. */
export function findWeaknesses(stats) {
  const out = [];
  const techs = Object.entries(stats.byTechnique || {});
  if (!stats.sessions) return [{ area: 'getting-started', reason: 'No practice history yet', priority: 1 }];
  const best = Math.max(0, ...techs.map(([, t]) => t.maxCleanNps));
  for (const [tech, t] of techs) {
    if (t.accuracy < 0.85) out.push({ area: tech, reason: `${TECHNIQUES[tech]?.label || tech} accuracy is ${Math.round(t.accuracy * 100)}%`, priority: 1 - t.accuracy });
    else if (best && t.maxCleanNps < best * 0.75) out.push({ area: tech, reason: `${TECHNIQUES[tech]?.label || tech} is ${Math.round((1 - t.maxCleanNps / best) * 100)}% slower than your fastest technique`, priority: 0.5 * (1 - t.maxCleanNps / best) });
  }
  for (const tech of ['alternate', 'sweep', 'legato', 'economy', 'string-skip']) {
    if (!stats.byTechnique?.[tech]) out.push({ area: tech, reason: `You haven't practised ${TECHNIQUES[tech].label.toLowerCase()} yet`, priority: 0.3 });
  }
  if (stats.timingStdMs != null && stats.timingStdMs > 15) out.push({ area: 'timing', reason: `Timing spread averages ±${Math.round(stats.timingStdMs)} ms`, priority: Math.min(0.7, 0.2 + (stats.timingStdMs - 15) / 30) });
  if (stats.consistency < 0.7) out.push({ area: 'consistency', reason: 'Session-to-session accuracy varies a lot', priority: 0.6 });
  return out.sort((a, b) => b.priority - a.priority);
}

/** A daily routine (~minutes) built around the player's weaknesses and current speed. */
export function dailyRoutine(stats, { minutes = 30, key = 'A', scale = 'natural-minor' } = {}) {
  const weak = findWeaknesses(stats);
  const baseBpm = Math.max(60, Math.round((stats.maxCleanBpm || 90) * 0.8));
  const items = [
    { title: 'Warm-up: chromatic spider', exercise: 'chromatic-1234', sub: 4, bpm: Math.round(baseBpm * 0.75), minutes: 4, why: 'Synchronise both hands before pushing speed.' },
  ];
  const targets = weak.filter((w) => TECH_EXERCISE[w.area]).slice(0, 2);
  for (const w of targets) {
    const t = stats.byTechnique?.[w.area];
    const bpm = t?.maxCleanBpm ? Math.round(t.maxCleanBpm * 0.9) : baseBpm;
    items.push({ title: `Weak spot: ${TECHNIQUES[w.area].label}`, exercise: TECH_EXERCISE[w.area], technique: w.area, sub: 4, bpm, minutes: 7, why: w.reason });
  }
  items.push({
    title: 'Speed burst ladder', exercise: 'scale-3nps', sub: 6, bpm: Math.round(baseBpm * 0.85), minutes: 6,
    why: 'Short bursts above your comfort speed, then back down — builds speed without tension.',
    progression: { startBpm: Math.round(baseBpm * 0.85), targetBpm: Math.round(baseBpm * 1.1), step: 3 },
  });
  items.push({ title: `Lick vocabulary in ${key} ${getScale(scale).name}`, exercise: null, generator: { key, scales: [{ scale }], bars: 2 }, minutes: 6, why: 'Turn technique into phrases: learn one generated lick and vary it.' });
  items.push({ title: 'Cool-down: slow perfect reps', exercise: 'sequence-4s', sub: 4, bpm: Math.round(baseBpm * 0.6), minutes: 3, why: 'End slow and clean to reinforce accurate motion.' });
  const total = items.reduce((a, i) => a + i.minutes, 0);
  const scaleF = minutes / total;
  return items.map((i) => ({ ...i, minutes: Math.max(2, Math.round(i.minutes * scaleF)), exerciseName: i.exercise ? EXERCISES[i.exercise] : null }));
}

/** Which scales to learn next, given the ones already practised. */
export function recommendScales(known = []) {
  const path = ['minor-pentatonic', 'blues', 'natural-minor', 'major', 'harmonic-minor', 'mode-major-dorian', 'phrygian-dominant',
    'melodic-minor', 'mode-major-phrygian', 'mode-major-lydian', 'mode-major-mixolydian', 'diminished-hw', 'whole-tone',
    'hungarian-minor', 'altered', 'lydian-dominant', 'double-harmonic-major', 'neapolitan-minor', 'hirajoshi'];
  return path.filter((s) => !known.includes(s)).slice(0, 3).map((s) => ({ scale: s, name: getScale(s).name, why: SCALE_TIPS[s] || '' }));
}

const SCALE_TIPS = {
  'minor-pentatonic': 'The backbone of rock and metal soloing; five notes, two per string — perfect for speed sequences.',
  blues: 'Minor pentatonic plus the b5 "blue note" for grit and tension.',
  'natural-minor': 'Adds the 2 and b6 to the pentatonic: the core metal minor sound.',
  major: 'The reference scale every mode is measured against.',
  'harmonic-minor': 'Raised 7th creates the leading tone and the exotic augmented second — the neoclassical sound.',
  'mode-major-dorian': 'Minor with a bright natural 6th — fusion and melodic rock.',
  'phrygian-dominant': '5th mode of harmonic minor: b2 + major 3rd, the Spanish/Middle-Eastern metal flavour.',
  'melodic-minor': 'Minor with natural 6 and 7 — the parent of the altered and lydian dominant sounds.',
  'mode-major-phrygian': 'Dark b2 — thrash and death metal riffing.',
  'mode-major-lydian': 'Major with a #4 — dreamy prog and Vai-style melodies.',
  'mode-major-mixolydian': 'Major with b7 — dominant, bluesy rock.',
  'diminished-hw': 'Symmetrical half-whole scale over dominant 7b9 chords; repeats every minor third.',
  'whole-tone': 'Symmetrical, dreamy, unresolved — great for tension runs.',
  'hungarian-minor': 'Harmonic minor with a #4: two augmented seconds, very exotic.',
  altered: 'All the tensions over a dominant chord: b9, #9, #11, b13.',
};

/** Why does a note work (or not) over a chord? */
export function explainNoteOverChord(note, chordName) {
  const ch = parseChord(chordName);
  const pc = parsePitchClass(note);
  const iv = mod12(pc - ch.rootPc);
  const name = pcName(pc, prefersFlats(note));
  const ivName = { 0: 'root', 1: 'b9', 2: '9th', 3: ch.pcs.includes(mod12(ch.rootPc + 3)) ? 'minor 3rd' : '#9', 4: 'major 3rd', 5: '11th (4th)', 6: '#11 / b5', 7: '5th', 8: 'b13 / #5', 9: '13th (6th)', 10: 'b7', 11: 'major 7th' }[iv];
  if (ch.pcs.includes(pc)) {
    return `${name} is the ${ivName} of ${ch.name} — a chord tone. It sounds stable and is a safe note to land on, hold, or bend into.`;
  }
  const clash = ch.pcs.some((p) => mod12(pc - p) === 1);
  let s = `${name} is the ${ivName} over ${ch.name}. It is not in the chord, so it creates tension`;
  s += clash ? `, and it sits a half step above a chord tone (${ch.pcs.filter((p) => mod12(pc - p) === 1).map((p) => pcName(p)).join(', ')}), so it wants to resolve down — use it as a passing or approach note rather than a long sustained note.` : ' — use it as a colour tone or passing note and resolve to a nearby chord tone on a strong beat.';
  const homes = listScales().filter((sc) => sc.intervals.length === 7 && [iv, ...ch.pcs.map((p) => mod12(p - ch.rootPc))].every((x) => sc.intervals.includes(x))).slice(0, 4);
  if (homes.length) s += ` Scales from ${pcName(ch.rootPc)} that contain this sound: ${homes.map((h) => h.name).join(', ')}.`;
  return s;
}

export function parseChord(name) {
  const m = /^\s*([A-Ga-g][#b]?)(.*)$/.exec(name);
  if (!m) throw new Error(`Unknown chord ${name}`);
  const rootPc = parsePitchClass(m[1]);
  const q = m[2].trim();
  const map = { '': 'maj', maj: 'maj', M: 'maj', m: 'min', min: 'min', '-': 'min', dim: 'dim', o: 'dim', '+': 'aug', aug: 'aug', 7: 'dom7', m7: 'min7', maj7: 'maj7', M7: 'maj7', dim7: 'dim7', m7b5: 'm7b5', sus2: 'sus2', 5: 'power' };
  const type = map[q];
  if (!type) throw new Error(`Unknown chord quality "${q}"`);
  return makeChord(rootPc, type, prefersFlats(m[1]));
}

/** Scales (in the chord's root) that contain every chord tone, best fits first. */
export function scalesForChord(chordName) {
  const ch = parseChord(chordName);
  const ivs = ch.pcs.map((p) => mod12(p - ch.rootPc));
  return listScales().filter((s) => ivs.every((i) => s.intervals.includes(i)) && s.intervals.length <= 8)
    .sort((a, b) => a.intervals.length - b.intervals.length).map((s) => `${pcName(ch.rootPc, prefersFlats(chordName))} ${s.name}`);
}

const TIPS = [
  [/sweep/, 'Sweep picking: let the pick fall through the strings in ONE motion (a "rake" with intent), mute each note as soon as the next one sounds — fretting-hand fingers roll and lift, the picking-hand palm mutes the lower strings. Practise 3-string shapes at 60 BPM sextuplets until every note is separate, then grow to 5 strings. The app\'s Sweep generator and "Three-string sweep triads" exercise target this.'],
  [/alternate|picking speed|faster|speed/, 'Alternate picking: keep the motion small and from the wrist/forearm, the pick slightly angled (edge picking) so it glides. Use a speed ladder: find your clean BPM, work 2 passes clean then +4 BPM, and do short bursts 10–15% above your clean speed. Synchronisation matters more than raw pick speed — use chromatic 1-2-3-4 and accent the first note of each group.'],
  [/legato|hammer|pull/, 'Legato: hammer-ons come from the fingertip dropping from a small height with force; pull-offs flick slightly downward (toward the floor) to pluck the string. Keep the volume of every note even — record yourself and compare hammered notes to picked ones. Mute unused strings with the picking-hand palm and the underside of the fretting index finger.'],
  [/tap/, 'Tapping: tap with the middle finger so you can keep the pick in hand, pull off slightly downward to sound the fretted note, and mute the strings behind with the fretting hand. Start with triplets (tap–pull–hammer) and lock them to the metronome before adding position shifts.'],
  [/economy/, 'Economy picking: alternate on a string, but when crossing to the next string in the direction you are already moving, sweep through in one stroke. Odd-note-per-string patterns (3NPS) are where it shines. Keep timing even — the sweep stroke tends to rush.'],
  [/string skip/, 'String skipping: arc the pick over the skipped string with minimal motion and keep the skipped string muted. Practise "inside/outside" crossing exercises slowly; the goal is the same time between every note.'],
  [/mute|noise/, 'Muting: the picking-hand palm covers the lower strings you are not playing, the fretting-hand index finger lightly touches the higher strings. Extra attacks detected by the analyser usually come from unmuted open strings.'],
  [/sync|synchron/, 'Synchronisation: the fretting finger must land just BEFORE the pick strikes. Play slowly and exaggerate; the chromatic permutations exercise with accents is the classic fix.'],
  [/tremolo|down ?pick|thrash/, 'Down-picking stamina: anchor lightly, pick from the wrist with a short stroke, and build endurance with 2-minute sets of straight 8ths then 16ths on one string at steadily increasing tempo.'],
];

/** Answer a guitar theory / technique question. Returns { answer, source }. */
export function answerQuestion(q) {
  const text = q.trim();
  const lower = text.toLowerCase();
  const notePat = '([A-Ga-g](?:#|b)?)';
  const bare = (x) => x.name.toLowerCase().replace(/\s*\(.*\)/, '');
  const allScales = listScales().sort((a, b) => bare(b).length - bare(a).length);
  const reEsc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const has = (s, phrase) => new RegExp(`(^|[^a-z#])${reEsc(phrase)}($|[^a-z])`).test(s);
  const scaleName = (x) => x.name.toLowerCase().replace(/\s*\(.*\)/, '');
  const findScale = (s) => allScales.find((x) => has(s, scaleName(x)) || has(s, x.id.replace(/-/g, ' ')));

  // "Why does X work over Y" / "X over Ym"
  let m = new RegExp(`\\b${notePat}\\s+(?:note\\s+)?(?:work|sound|fit)?s?\\s*(?:good|well)?\\s*over\\s+(?:an?\\s+)?${notePat}([a-z0-9#+]*)`, 'i').exec(text);
  if (m) {
    const cap = (x) => x[0].toUpperCase() + x.slice(1);
    try { return { answer: explainNoteOverChord(cap(m[1]), cap(m[2]) + m[3]), source: 'theory-engine' }; } catch { /* fallthrough */ }
  }
  // "What scale over Am7" / "scales for E7"
  m = new RegExp(`(?:scale|scales|play)\\s+(?:over|for|on)\\s+(?:an?\\s+)?${notePat}([a-z0-9#+]*)`, 'i').exec(text);
  if (m) {
    try {
      const chord = m[1].toUpperCase() + m[2];
      const list = scalesForChord(chord);
      return { answer: `Scales that contain every note of ${chord}: ${list.slice(0, 8).join(', ')}. Land on chord tones (${parseChord(chord).pcs.map((p) => pcName(p)).join(' ')}) on strong beats and use the other scale notes as passing tones.`, source: 'theory-engine' };
    } catch { /* fallthrough */ }
  }
  // Compare two scales
  m = new RegExp(`(?:difference|compare|vs\\.?|versus)`, 'i').exec(text);
  const scaleMentions = [];
  let rest = lower;
  for (const s of allScales) {
    const n = scaleName(s);
    if (has(rest, n)) { scaleMentions.push(s); rest = rest.replace(n, ' '); }
  }
  const rootM = /\b([A-G][#b]?)(?=\s+[A-Za-z])/.exec(text);
  const root = rootM ? rootM[1] : 'E';
  if (m && scaleMentions.length === 2) {
    const [a, b] = scaleMentions;
    const cmp = compareScales({ root, scale: a.id }, { root, scale: b.id });
    const nm = (ps) => ps.map((p) => pcName(p, prefersFlats(root))).join(' ') || '—';
    return { answer: `${root} ${a.name} vs ${root} ${b.name}: shared notes ${nm(cmp.common)}. Only in ${a.name}: ${nm(cmp.onlyA)}. Only in ${b.name}: ${nm(cmp.onlyB)}. Those differing notes are the "colour" notes — when you switch scales mid-lick, target them on strong beats so the change is audible.`, source: 'theory-engine' };
  }
  // Notes / formula of a scale
  const sc = findScale(lower);
  if (sc && /(note|formula|what is|what's|spell|interval|scale)/.test(lower)) {
    const b = buildScale(root, sc.id);
    let ans = `${root} ${sc.name}: ${b.names.join(' ')} (formula ${b.degrees.join(' ')}).`;
    if (SCALE_TIPS[sc.id]) ans += ` ${SCALE_TIPS[sc.id]}`;
    const triads = diatonicTriads(root, sc.id);
    if (triads.length) ans += ` Chords built from it: ${triads.map((t) => t.name).join(', ')}.`;
    return { answer: ans, source: 'theory-engine' };
  }
  // Mode relationships
  if (/mode/.test(lower) && /(relat|parent|come from|derive)/.test(lower)) {
    return { answer: 'Modes are the same set of notes started from a different degree. The 7 modes of major (Ionian, Dorian, Phrygian, Lydian, Mixolydian, Aeolian, Locrian) share one parent key: D Dorian = C major notes from D. Melodic minor and harmonic minor have their own 7 modes — e.g. Phrygian Dominant is the 5th mode of harmonic minor (E Phrygian Dominant = A harmonic minor from E), and the Altered scale is the 7th mode of melodic minor. Use the Scale Relationship Explorer to see them side by side.', source: 'knowledge-base' };
  }
  for (const [re, tip] of TIPS) if (re.test(lower)) return { answer: tip, source: 'knowledge-base' };
  if (/chord|triad|arpeggio/.test(lower)) {
    return { answer: `Arpeggios are chord tones played one at a time. Over each chord, the root, 3rd and 5th are the strongest landing notes. Available chord types: ${Object.entries(CHORD_TYPES).map(([, v]) => v.suffix || 'major').join(', ')}. Ask e.g. "What scale over B7?" or "Why does C work over Am?".`, source: 'knowledge-base' };
  }
  return { answer: null, source: 'none' };
}

/** Explain how two scales relate (used by the Scale Relationship Explorer). */
export function relateScales(root, a, b) {
  const A = buildScale(root, a);
  const B = buildScale(root, b);
  const diffs = A.pcs.map((p, i) => {
    const q = B.pcs[i];
    return q !== undefined && p !== q ? `${A.degrees[i]}→${B.degrees[i]}` : null;
  }).filter(Boolean);
  return { a: A, b: B, changedDegrees: diffs, intervalsA: A.scale.intervals.map(intervalName), intervalsB: B.scale.intervals.map(intervalName) };
}

export { numeralToChord };
