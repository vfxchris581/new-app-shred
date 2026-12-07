// Writes a set of generated licks in every export format plus a JSON manifest of the
// expected content, used by scripts/validate_external.py and scripts/validate-alphatab.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { generateLick } from '../src/core/generator.js';
import { TECHNIQUES } from '../src/core/styles.js';
import { exportScore } from '../src/export/index.js';

const outDir = process.argv[2] || 'out/fixtures';
fs.mkdirSync(outDir, { recursive: true });
const manifest = [];
Object.keys(TECHNIQUES).forEach((tech, i) => {
  const lick = generateLick({
    seed: 500 + i, techniques: [tech], bars: 2, difficulty: 1 + (i % 5),
    tuning: ['standard', 'drop-c', 'd-standard', 'seven-standard'][i % 4],
    strings: i % 4 === 3 ? [1, 2, 3, 4, 5, 6, 7] : i % 2 ? [1, 2, 4] : undefined,
    timeSignature: [[4, 4], [3, 4], [7, 4], [5, 4]][i % 4],
    scales: [{ scale: 'harmonic-minor' }, { scale: 'minor-pentatonic' }], switchMode: 'ai',
  });
  const name = `lick-${String(i).padStart(2, '0')}-${tech}`;
  for (const f of ['gp5', 'musicxml', 'midi']) {
    const { bytes, ext } = exportScore(lick, f);
    fs.writeFileSync(path.join(outDir, `${name}.${ext}`), bytes);
  }
  manifest.push({
    name, tempo: lick.tempo, timeSignature: lick.timeSignature, tuning: lick.tuning.midi, bars: lick.bars,
    notes: lick.notes.map((n) => ({ string: n.string, fret: n.fret, midi: n.midi, value: n.value, tuplet: n.tuplet?.enters ?? null, pick: n.pick, tap: n.tap, legato: n.legato, bend: n.bend?.semitones ?? null, slide: !!n.slide })),
  });
});
fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 1));
console.log(`Wrote ${manifest.length} licks x 3 formats to ${outDir}`);
