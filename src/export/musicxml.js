// MusicXML 3.1 partwise export with a TAB staff (string/fret), techniques and tuplets.
import { layoutScore, legatoOrigins } from './score.js';
import { PPQ } from '../core/rhythm.js';
import { prefersFlats } from '../core/notes.js';

const TYPE = { 1: 'whole', 2: 'half', 4: 'quarter', 8: 'eighth', 16: '16th', 32: '32nd', 64: '64th' };
const SHARP = [['C', 0], ['C', 1], ['D', 0], ['D', 1], ['E', 0], ['F', 0], ['F', 1], ['G', 0], ['G', 1], ['A', 0], ['A', 1], ['B', 0]];
const FLAT = [['C', 0], ['D', -1], ['D', 0], ['E', -1], ['E', 0], ['F', 0], ['G', -1], ['G', 0], ['A', -1], ['A', 0], ['B', -1], ['B', 0]];
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function pitchXml(midi, flats) {
  const [step, alter] = (flats ? FLAT : SHARP)[((midi % 12) + 12) % 12];
  const octave = Math.floor(midi / 12) - 1;
  return `<pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${octave}</octave></pitch>`;
}

export function writeMusicXML(score) {
  const laid = layoutScore(score);
  const [num, den] = score.timeSignature;
  const flats = prefersFlats(score.meta?.key || 'E');
  const parts = laid.map((l, i) => `<score-part id="P${i + 1}"><part-name>${esc(l.track.name)}</part-name>` +
    `<score-instrument id="P${i + 1}-I1"><instrument-name>Electric Guitar</instrument-name></score-instrument>` +
    `<midi-instrument id="P${i + 1}-I1"><midi-channel>${i + 1}</midi-channel><midi-program>${(l.track.program ?? 30) + 1}</midi-program></midi-instrument></score-part>`).join('');
  let body = '';
  laid.forEach((l, pi) => {
    const tun = l.track.tuning.midi;
    const origins = legatoOrigins(l.track.notes);
    body += `<part id="P${pi + 1}">`;
    let tupletOpen = false;
    l.bars.forEach((beats, bi) => {
      body += `<measure number="${bi + 1}">`;
      if (bi === 0) {
        body += `<attributes><divisions>${PPQ}</divisions><key><fifths>0</fifths></key><time><beats>${num}</beats><beat-type>${den}</beat-type></time>` +
          `<clef><sign>TAB</sign><line>5</line></clef><staff-details><staff-lines>${tun.length}</staff-lines>`;
        // staff-tuning line 1 = lowest-pitched string
        [...tun].reverse().forEach((m, li) => {
          const [step, alter] = (flats ? FLAT : SHARP)[m % 12];
          body += `<staff-tuning line="${li + 1}"><tuning-step>${step}</tuning-step>${alter ? `<tuning-alter>${alter}</tuning-alter>` : ''}<tuning-octave>${Math.floor(m / 12) - 1}</tuning-octave></staff-tuning>`;
        });
        body += `</staff-details></attributes>`;
        body += `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${Math.round(score.tempo)}</per-minute></metronome></direction-type><sound tempo="${Math.round(score.tempo)}"/></direction>`;
      }
      const chord = score.meta?.chords?.[bi % (score.meta?.chords?.length || 1)];
      if (chord) body += `<direction placement="above"><direction-type><words>${esc(chord)}</words></direction-type></direction>`;
      beats.forEach((bt, k) => {
        const n = bt.note;
        const dur = Math.round(bt.dur);
        let x = '<note>';
        x += n ? pitchXml(n.midi, flats) : '<rest/>';
        x += `<duration>${dur}</duration>`;
        if (n?.tie) x += '<tie type="stop"/>';
        x += `<type>${TYPE[bt.value]}</type>`;
        if (bt.dotted) x += '<dot/>';
        if (bt.tuplet) x += `<time-modification><actual-notes>${bt.tuplet.enters}</actual-notes><normal-notes>${bt.tuplet.times}</normal-notes></time-modification>`;
        const nots = [];
        const tech = [];
        if (bt.tuplet) {
          const posInBeat = Math.round((bt.start % PPQ) / bt.dur);
          const groupSize = bt.tuplet.enters * (bt.value === 8 ? 1 : 1);
          if (posInBeat === 0 && !tupletOpen) { nots.push('<tuplet type="start" bracket="yes"/>'); tupletOpen = true; }
          const next = beats[k + 1];
          if (posInBeat === groupSize - 1 || !next || !next.tuplet || next.start % PPQ === 0) {
            if (tupletOpen) { nots.push('<tuplet type="stop"/>'); tupletOpen = false; }
          }
        }
        if (n) {
          const prev = l.track.notes[l.track.notes.indexOf(n) - 1];
          if (n.pick === 'D') tech.push('<down-bow/>');
          if (n.pick === 'U') tech.push('<up-bow/>');
          if (n.legato) tech.push(`<${n.legato === 'hammer' ? 'hammer-on' : 'pull-off'} type="stop"/>`);
          if (origins.has(n)) {
            const next = l.track.notes[l.track.notes.indexOf(n) + 1];
            const kind = next.legato === 'hammer' ? 'hammer-on' : 'pull-off';
            tech.push(`<${kind} type="start">${kind === 'hammer-on' ? 'H' : 'P'}</${kind}>`);
          }
          if (n.tap) tech.push('<tap>T</tap>');
          if (typeof n.finger === 'number' && n.finger > 0) tech.push(`<fingering>${n.finger}</fingering>`);
          tech.push(`<string>${n.string}</string><fret>${n.fret}</fret>`);
          if (n.bend) tech.push(`<bend><bend-alter>${n.bend.semitones}</bend-alter></bend>`);
          if (n.slide) nots.push('<slide type="start" line-type="solid"/>');
          if (prev?.slide && prev.string === n.string) nots.push('<slide type="stop" line-type="solid"/>');
          if (n.vibrato) nots.push('<ornaments><wavy-line type="start"/><wavy-line type="stop"/></ornaments>');
          if (n.accent) nots.push('<articulations><accent/></articulations>');
        }
        if (tech.length) nots.push(`<technical>${tech.join('')}</technical>`);
        if (nots.length) x += `<notations>${nots.join('')}</notations>`;
        x += '</note>';
        body += x;
      });
      body += '</measure>';
    });
    body += '</part>';
  });
  return `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="3.1"><work><work-title>${esc(score.title)}</work-title></work><identification><creator type="composer">Shred Master AI</creator><encoding><software>Shred Master AI</software></encoding></identification><part-list>${parts}</part-list>${body}</score-partwise>
`;
}
