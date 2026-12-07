// Single entry point for all export formats.
import { writeGP5 } from './gp5.js';
import { writeMusicXML } from './musicxml.js';
import { writeMIDI } from './midi.js';
import { lickToScore, concatLicks } from './score.js';

export const EXPORT_FORMATS = {
  gp5: { label: 'Guitar Pro 5 (.gp5) — opens in Guitar Pro 5, 6, 7 and 8', ext: 'gp5', mime: 'application/x-guitar-pro' },
  musicxml: { label: 'MusicXML (.musicxml) — Guitar Pro, MuseScore, Sibelius, Dorico', ext: 'musicxml', mime: 'application/vnd.recordare.musicxml+xml' },
  midi: { label: 'Standard MIDI (.mid)', ext: 'mid', mime: 'audio/midi' },
};

/** Export one lick, a list of licks (joined), or a prepared score. Returns { bytes, ext, mime }. */
export function exportScore(input, format, opts = {}) {
  const score = input.tracks ? input : Array.isArray(input) ? concatLicks(input, opts) : lickToScore(input, opts);
  const f = EXPORT_FORMATS[format];
  if (!f) throw new Error(`Unknown export format ${format}`);
  let bytes;
  if (format === 'gp5') bytes = writeGP5(score);
  else if (format === 'midi') bytes = writeMIDI(score);
  else bytes = new TextEncoder().encode(writeMusicXML(score));
  return { bytes, ext: f.ext, mime: f.mime };
}

export { lickToScore, concatLicks };
