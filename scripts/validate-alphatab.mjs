// Loads every exported GP5 and MusicXML with alphaTab (an independent Guitar Pro / MusicXML importer).
import fs from 'node:fs';
import path from 'node:path';
import * as alphaTab from '@coderline/alphatab';

const dir = process.argv[2] || 'out/fixtures';
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
let fail = 0;
const settings = new alphaTab.Settings();
for (const item of manifest) {
  for (const ext of ['gp5', 'musicxml']) {
    try {
      const data = new Uint8Array(fs.readFileSync(path.join(dir, `${item.name}.${ext}`)));
      const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(data, settings);
      const staff = score.tracks[0].staves[0];
      const notes = staff.bars.flatMap((b) => b.voices[0].beats).filter((b) => !b.isRest).flatMap((b) => b.notes);
      if (notes.length !== item.notes.length) throw new Error(`note count ${notes.length} vs ${item.notes.length}`);
      notes.forEach((n, i) => {
        const e = item.notes[i];
        // alphaTab numbers strings from the lowest (1) upward.
        const str = staff.tuning.length - n.string + 1;
        if (str !== e.string || n.fret !== e.fret) throw new Error(`#${i} ${str}/${n.fret} vs ${e.string}/${e.fret}`);
      });
      if (score.tempo !== item.tempo) throw new Error(`tempo ${score.tempo}`);
    } catch (err) {
      fail++;
      console.log(`FAIL ${item.name}.${ext}: ${err.message}`);
    }
  }
}
console.log(`alphaTab validated ${manifest.length * 2} files; failures: ${fail}`);
process.exit(fail ? 1 : 0);
