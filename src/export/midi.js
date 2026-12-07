// Standard MIDI File (type 1) export with tempo, time signature, pitch-bend bends and
// marker text for techniques. Also a minimal reader for round-trip tests.
import { ByteWriter, ByteReader } from './binary.js';
import { layoutScore } from './score.js';
import { PPQ } from '../core/rhythm.js';

function chunk(w, id, data) {
  w.latin1(id).u32be(data.length).bytes(data);
}

export function writeMIDI(score) {
  const laid = layoutScore(score);
  const [num, den] = score.timeSignature;
  const out = new ByteWriter();
  const h = new ByteWriter();
  h.u16be(1).u16be(laid.length + 1).u16be(PPQ);
  chunk(out, 'MThd', h.toBytes());

  // Conductor track
  const c = new ByteWriter();
  const usPerQ = Math.round(60000000 / score.tempo);
  c.varLen(0).bytes([0xff, 0x03]).varLen(score.title.length).latin1(score.title);
  c.varLen(0).bytes([0xff, 0x51, 0x03, (usPerQ >> 16) & 0xff, (usPerQ >> 8) & 0xff, usPerQ & 0xff]);
  c.varLen(0).bytes([0xff, 0x58, 0x04, num, Math.log2(den), 24, 8]);
  c.varLen(0).bytes([0xff, 0x2f, 0x00]);
  chunk(out, 'MTrk', c.toBytes());

  laid.forEach((l, ti) => {
    const ch = ti >= 9 ? ti + 1 : ti; // skip drum channel
    const ev = [];
    const name = l.track.name;
    ev.push({ t: 0, o: 0, b: [0xff, 0x03, name.length, ...[...name].map((x) => x.charCodeAt(0) & 0x7f)] });
    ev.push({ t: 0, o: 1, b: [0xc0 | ch, l.track.program ?? 30] });
    // Pitch-bend range = 2 semitones (RPN 0)
    ev.push({ t: 0, o: 2, b: [0xb0 | ch, 101, 0] }, { t: 0, o: 3, b: [0xb0 | ch, 100, 0] }, { t: 0, o: 4, b: [0xb0 | ch, 6, 2] }, { t: 0, o: 5, b: [0xb0 | ch, 38, 0] });
    let lastTech = null;
    for (const bar of l.bars) {
      for (const bt of bar) {
        const n = bt.note;
        if (!n || n.tie) continue;
        const t0 = Math.round(bt.start);
        const t1 = Math.round(bt.start + bt.dur);
        if (n.technique && n.technique !== lastTech) {
          const txt = n.technique;
          ev.push({ t: t0, o: 6, b: [0xff, 0x06, txt.length, ...[...txt].map((x) => x.charCodeAt(0))] });
          lastTech = n.technique;
        }
        const vel = n.legato ? 78 : n.tap ? 96 : n.accent ? 115 : 100;
        ev.push({ t: t0, o: 10, b: [0x90 | ch, n.midi, vel] });
        if (n.bend) {
          const target = 8192 + Math.round((n.bend.semitones / 2) * 8191);
          const steps = 8;
          for (let s = 1; s <= steps; s++) {
            const v = Math.round(8192 + ((target - 8192) * s) / steps);
            const t = t0 + Math.round(((t1 - t0) * 0.5 * s) / steps);
            ev.push({ t, o: 9, b: [0xe0 | ch, v & 0x7f, (v >> 7) & 0x7f] });
          }
          ev.push({ t: t1, o: 11, b: [0xe0 | ch, 0x00, 0x40] });
        }
        ev.push({ t: t1, o: 0, b: [0x80 | ch, n.midi, 0] });
      }
    }
    ev.sort((a, b) => a.t - b.t || a.o - b.o);
    const tw = new ByteWriter();
    let last = 0;
    for (const e of ev) { tw.varLen(e.t - last).bytes(e.b); last = e.t; }
    tw.varLen(0).bytes([0xff, 0x2f, 0x00]);
    chunk(out, 'MTrk', tw.toBytes());
  });
  return out.toBytes();
}

/** Parse an SMF into { format, ppq, tracks: [[{tick, type, ...}]] } (enough for tests). */
export function readMIDI(bytes) {
  const r = new ByteReader(bytes);
  if (r.str(4) !== 'MThd') throw new Error('Not a MIDI file');
  const hl = r.u32be();
  const format = r.u16be();
  const ntr = r.u16be();
  const ppq = r.u16be();
  r.skip(hl - 6);
  const tracks = [];
  for (let i = 0; i < ntr; i++) {
    if (r.str(4) !== 'MTrk') throw new Error('Bad track chunk');
    const end = r.u32be() + r.p;
    const evs = [];
    let tick = 0;
    let status = 0;
    while (r.p < end) {
      tick += r.varLen();
      let b = r.u8();
      if (b === 0xff) {
        const type = r.u8();
        const len = r.varLen();
        const data = [];
        for (let k = 0; k < len; k++) data.push(r.u8());
        evs.push({ tick, type: 'meta', meta: type, data });
        continue;
      }
      if (b < 0x80) { r.p--; b = status; } else status = b;
      const kind = b & 0xf0;
      const d1 = r.u8();
      const d2 = kind === 0xc0 || kind === 0xd0 ? null : r.u8();
      evs.push({ tick, type: kind, channel: b & 0x0f, d1, d2 });
    }
    tracks.push(evs);
  }
  return { format, ppq, tracks };
}
