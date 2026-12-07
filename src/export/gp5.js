// Guitar Pro 5 (.gp5, "FICHIER GUITAR PRO v5.00") binary writer and reader.
// Byte layout follows the GP5 structure as implemented by PyGuitarPro / alphaTab importers.
// Guitar Pro 6, 7 and 8 all open .gp5 files natively.
import { ByteWriter, ByteReader } from './binary.js';
import { layoutScore, legatoOrigins } from './score.js';

const VERSION = 'FICHIER GUITAR PRO v5.00';
const VALUE_TO_GP = { 1: -2, 2: -1, 4: 0, 8: 1, 16: 2, 32: 3, 64: 4 };
const GP_TO_VALUE = Object.fromEntries(Object.entries(VALUE_TO_GP).map(([k, v]) => [v, Number(k)]));

function byteSizeString(w, s, size) {
  const str = (s || '').slice(0, size ?? 255);
  w.u8(str.length).latin1(str);
  if (size != null) w.zeros(size - str.length);
}
function intByteSizeString(w, s) {
  const str = (s || '').slice(0, 254);
  w.i32le(str.length + 1);
  byteSizeString(w, str);
}
function intSizeString(w, s) {
  w.i32le((s || '').length).latin1(s || '');
}
const channelShort = (v) => Math.max(-128, Math.min(127, (v >> 3) - 1)) + 1;

/** Write a score (see score.js) to GP5 bytes. */
export function writeGP5(score) {
  if (score.tracks.length > 8) throw new Error('GP5 export supports up to 8 tracks');
  const laid = layoutScore(score);
  const nBars = laid[0].bars.length;
  const [num, den] = score.timeSignature;
  const w = new ByteWriter();

  byteSizeString(w, VERSION, 30);
  // Song information
  for (const s of [score.title, '', score.artist || 'Shred Master AI', '', '', '', '', 'Shred Master AI', '']) intByteSizeString(w, s);
  w.i32le(0); // notice lines
  // Lyrics
  w.i32le(0);
  for (let i = 0; i < 5; i++) { w.i32le(0); intSizeString(w, ''); }
  // Page setup
  [210, 297, 10, 10, 15, 10, 100].forEach((v) => w.i32le(v));
  w.i16le(0x01ff);
  for (const s of ['%TITLE%', '%SUBTITLE%', '%ARTIST%', '%ALBUM%', 'Words by %WORDS%', 'Music by %MUSIC%',
    'Words & Music by %WORDSMUSIC%', 'Copyright %COPYRIGHT%', 'All Rights Reserved - International Copyright Secured',
    'Page %N%/%P%']) intByteSizeString(w, s);
  intByteSizeString(w, 'Moderate');
  w.i32le(Math.round(score.tempo));
  w.i8(0); // key signature
  w.i32le(0); // octave
  // 64 MIDI channels (4 ports x 16)
  for (let i = 0; i < 64; i++) {
    const ti = Math.floor(i / 2);
    const tr = score.tracks[ti];
    const isDrum = i % 16 === 9;
    w.i32le(tr ? tr.program ?? 30 : isDrum ? 0 : 25);
    w.i8(channelShort(104)); w.i8(channelShort(64)); w.i8(0); w.i8(0); w.i8(0); w.i8(0);
    w.zeros(2);
  }
  for (let i = 0; i < 19; i++) w.i16le(-1); // musical directions (none)
  w.i32le(0); // master reverb
  w.i32le(nBars);
  w.i32le(score.tracks.length);

  // Measure headers
  for (let b = 0; b < nBars; b++) {
    if (b > 0) w.u8(0);
    let flags = 0;
    if (b === 0) flags |= 0x01 | 0x02 | 0x40;
    w.u8(flags);
    if (flags & 0x01) w.i8(num);
    if (flags & 0x02) w.i8(den);
    if (flags & 0x40) { w.i8(0); w.i8(0); }
    if (flags & 0x03) { const beams = num % 3 === 0 && den === 8 ? [3, 3, 0, 0] : [2, 2, 2, 2]; beams.forEach((x) => w.u8(x)); }
    w.u8(0); // no alternate ending -> blank byte
    w.u8(0); // triplet feel: none
  }

  // Tracks
  score.tracks.forEach((tr, ti) => {
    w.u8(0); // blank byte before every track in v5.00
    w.u8(0x08); // flags: visible
    byteSizeString(w, tr.name || `Guitar ${ti + 1}`, 40);
    const strings = tr.tuning.midi;
    if (strings.length > 7) throw new Error('GP5 supports at most 7 strings');
    w.i32le(strings.length);
    for (let i = 0; i < 7; i++) w.i32le(i < strings.length ? strings[i] : 0);
    w.i32le(1); // port
    w.i32le(ti * 2 + 1); // channel (1-based)
    w.i32le(ti * 2 + 2); // effect channel
    w.i32le(24); // frets
    w.i32le(0); // capo
    w.u8(200).u8(30).u8(30).u8(0); // colour
    w.i16le(0x0003); // show tablature + standard notation
    w.u8(0); // RSE auto-accentuation
    w.u8(0); // MIDI bank
    w.u8(0); // RSE humanize
    w.i32le(0); w.i32le(0); w.i32le(100);
    w.zeros(12);
    w.i32le(-1); w.i32le(0); w.i32le(-1); // RSE instrument, unknown, sound bank
    w.i16le(-1); w.u8(0); // RSE effect number (v5.00)
  });
  w.zeros(2); // v5.00 has two blank bytes after the tracks

  // Measures: for each bar, for each track
  const origins = laid.map((l) => legatoOrigins(l.track.notes));
  const slideOrigins = laid.map((l) => new Set(l.track.notes.filter((n) => n.slide)));
  for (let b = 0; b < nBars; b++) {
    laid.forEach((l, ti) => {
      const beats = l.bars[b];
      w.i32le(beats.length);
      for (const bt of beats) writeBeat(w, bt, origins[ti], slideOrigins[ti]);
      w.i32le(0); // voice 2: empty
      w.u8(0); // line break
    });
  }
  return w.toBytes();
}

function writeBeat(w, bt, origins, slides) {
  const n = bt.note;
  let flags = 0;
  if (bt.dotted) flags |= 0x01;
  const hasEffects = n && (n.pick || n.tap);
  if (hasEffects) flags |= 0x08;
  if (bt.tuplet) flags |= 0x20;
  if (!n) flags |= 0x40;
  w.u8(flags);
  if (flags & 0x40) w.u8(0x02); // rest
  w.i8(VALUE_TO_GP[bt.value]);
  if (flags & 0x20) w.i32le(bt.tuplet.enters);
  if (flags & 0x08) {
    let f1 = 0;
    let f2 = 0;
    if (n.tap) f1 |= 0x20;
    if (n.pick) f2 |= 0x02;
    w.i8(f1); w.i8(f2);
    if (f1 & 0x20) w.i8(1); // tapping
    if (f2 & 0x02) w.i8(n.pick === 'U' ? 1 : 2); // 1 = up, 2 = down
  }
  if (!n) { w.u8(0); w.i16le(0); return; }
  w.u8(1 << (7 - n.string));
  // Note
  const finger = typeof n.finger === 'number' && n.finger > 0;
  let nf = 0x20;
  if (n.accent) nf |= 0x40;
  if (finger) nf |= 0x80;
  const hammer = origins.has(n);
  const slide = slides.has(n);
  const fx = hammer || slide || n.bend || n.vibrato;
  if (fx) nf |= 0x08;
  w.u8(nf);
  w.u8(n.tie ? 2 : 1); // note type
  w.i8(n.tie ? 0 : n.fret);
  if (finger) { w.i8(n.finger); w.i8(-1); }
  w.u8(0); // flags2
  if (fx) {
    let f1 = 0;
    let f2 = 0;
    if (n.bend) f1 |= 0x01;
    if (hammer) f1 |= 0x02;
    if (slide) f2 |= 0x08;
    if (n.vibrato) f2 |= 0x40;
    w.i8(f1); w.i8(f2);
    if (n.bend) {
      const v = n.bend.semitones * 50; // 100 = one whole tone
      w.i8(1); // bend
      w.i32le(v);
      w.i32le(3);
      [[0, 0], [30, v], [60, v]].forEach(([p, val]) => { w.i32le(p); w.i32le(val); w.bool(false); });
    }
    if (slide) w.u8(0x01); // shift slide
  }
  w.i16le(0); // beat flags2
}

/* ---------------------------------------------------------------- reader */

function readByteSizeString(r, size) {
  const len = r.u8();
  const s = r.str(size != null ? size : len);
  return s.slice(0, len);
}
function readIntByteSizeString(r) { const n = r.i32le(); return readByteSizeString(r, n - 1); }
function readIntSizeString(r) { return r.str(r.i32le()); }

/** Parse a GP5 file into { title, tempo, timeSignature, tracks:[{name, tuning, bars:[[beat]]}] }. */
export function readGP5(bytes) {
  const r = new ByteReader(bytes);
  const version = readByteSizeString(r, 30);
  if (!version.startsWith('FICHIER GUITAR PRO v5')) throw new Error(`Not a GP5 file: ${version}`);
  const minor = version.endsWith('5.10') ? 10 : 0;
  const info = Array.from({ length: 9 }, () => readIntByteSizeString(r));
  const notice = r.i32le();
  for (let i = 0; i < notice; i++) readIntByteSizeString(r);
  r.i32le();
  for (let i = 0; i < 5; i++) { r.i32le(); readIntSizeString(r); }
  if (minor) { r.i32le(); r.i32le(); r.skip(11); }
  r.skip(7 * 4); r.i16le();
  for (let i = 0; i < 10; i++) readIntByteSizeString(r);
  readIntByteSizeString(r);
  const tempo = r.i32le();
  if (minor) r.bool();
  r.i8(); r.i32le();
  const channels = [];
  for (let i = 0; i < 64; i++) { channels.push(r.i32le()); r.skip(6); r.skip(2); }
  for (let i = 0; i < 19; i++) r.i16le();
  r.i32le();
  const nBars = r.i32le();
  const nTracks = r.i32le();
  const headers = [];
  let ts = [4, 4];
  for (let b = 0; b < nBars; b++) {
    if (b > 0) r.skip(1);
    const flags = r.u8();
    const t = [...ts];
    if (flags & 0x01) t[0] = r.i8();
    if (flags & 0x02) t[1] = r.i8();
    if (flags & 0x08) r.i8();
    if (flags & 0x20) { readIntByteSizeString(r); r.skip(4); }
    if (flags & 0x40) { r.i8(); r.i8(); }
    if (flags & 0x10) r.u8();
    if (flags & 0x03) r.skip(4);
    if (!(flags & 0x10)) r.skip(1);
    r.u8();
    headers.push({ timeSignature: t });
    ts = t;
  }
  const tracks = [];
  for (let t = 0; t < nTracks; t++) {
    if (t === 0 || !minor) r.skip(1);
    r.u8();
    const name = readByteSizeString(r, 40);
    const nStrings = r.i32le();
    const tun = [];
    for (let i = 0; i < 7; i++) tun.push(r.i32le());
    r.i32le();
    const ch = r.i32le();
    r.i32le(); r.i32le(); r.i32le(); r.skip(4);
    r.i16le(); r.u8(); r.u8(); r.u8(); r.skip(12); r.skip(12); r.skip(12);
    if (minor) { r.i32le(); r.skip(16); readIntByteSizeString(r); readIntByteSizeString(r); } else { r.i16le(); r.skip(1); }
    tracks.push({ name, tuning: tun.slice(0, nStrings), program: channels[ch - 1], bars: [] });
  }
  r.skip(minor ? 1 : 2);
  for (let b = 0; b < nBars; b++) {
    for (const tr of tracks) {
      const voices = [];
      for (let v = 0; v < 2; v++) {
        const nBeats = r.i32le();
        const beats = [];
        for (let i = 0; i < nBeats; i++) beats.push(readBeat(r));
        voices.push(beats);
      }
      r.u8();
      tr.bars.push(voices[0]);
    }
  }
  return { version, title: info[0], tempo, timeSignature: headers[0]?.timeSignature, headers, tracks };
}

function readBeat(r) {
  const flags = r.u8();
  const beat = { rest: false, notes: [] };
  if (flags & 0x40) beat.rest = r.u8() === 2;
  beat.value = GP_TO_VALUE[r.i8()];
  beat.dotted = !!(flags & 0x01);
  if (flags & 0x20) beat.tuplet = r.i32le();
  if (flags & 0x02) throw new Error('chord diagrams not supported by this reader');
  if (flags & 0x04) readIntByteSizeString(r);
  if (flags & 0x08) {
    const f1 = r.i8();
    const f2 = r.i8();
    if (f1 & 0x20) beat.tap = r.i8() === 1;
    if (f2 & 0x04) throw new Error('tremolo bar not supported by this reader');
    if (f1 & 0x40) { r.i8(); r.i8(); }
    if (f2 & 0x02) beat.pick = r.i8() === 1 ? 'U' : 'D';
  }
  if (flags & 0x10) throw new Error('mix table not supported by this reader');
  const sf = r.u8();
  for (let i = 6; i >= 0; i--) {
    if (!(sf & (1 << i))) continue;
    const note = { string: 7 - i };
    const nf = r.u8();
    if (nf & 0x20) note.type = r.u8();
    if (nf & 0x10) r.i8();
    if (nf & 0x20) note.fret = r.i8();
    if (nf & 0x80) { note.finger = r.i8(); r.i8(); }
    if (nf & 0x01) r.f64le();
    r.u8();
    if (nf & 0x08) {
      const f1 = r.i8();
      const f2 = r.i8();
      note.hammer = !!(f1 & 0x02);
      note.vibrato = !!(f2 & 0x40);
      if (f1 & 0x01) {
        r.i8(); note.bend = r.i32le();
        const n = r.i32le();
        for (let k = 0; k < n; k++) { r.i32le(); r.i32le(); r.bool(); }
      }
      if (f1 & 0x10) r.skip(5);
      if (f2 & 0x04) r.i8();
      if (f2 & 0x08) note.slide = r.u8();
      if (f2 & 0x10) { const ht = r.i8(); if (ht === 2) r.skip(3); else if (ht === 3) r.skip(1); }
      if (f2 & 0x20) r.skip(2);
    }
    beat.notes.push(note);
  }
  const f2 = r.i16le();
  if (f2 & 0x0800) r.u8();
  return beat;
}
