// Little/big-endian binary writer & reader used by the GP5 and MIDI exporters.
export class ByteWriter {
  constructor() { this.buf = new Uint8Array(1024); this.len = 0; }
  ensure(n) {
    if (this.len + n <= this.buf.length) return;
    let cap = this.buf.length * 2;
    while (cap < this.len + n) cap *= 2;
    const nb = new Uint8Array(cap);
    nb.set(this.buf.subarray(0, this.len));
    this.buf = nb;
  }
  u8(v) { this.ensure(1); this.buf[this.len++] = v & 0xff; return this; }
  i8(v) { return this.u8(v < 0 ? 256 + v : v); }
  bool(v) { return this.u8(v ? 1 : 0); }
  i16le(v) { const x = v & 0xffff; return this.u8(x).u8(x >> 8); }
  i32le(v) { this.ensure(4); new DataView(this.buf.buffer).setInt32(this.len, v, true); this.len += 4; return this; }
  f64le(v) { this.ensure(8); new DataView(this.buf.buffer).setFloat64(this.len, v, true); this.len += 8; return this; }
  u16be(v) { return this.u8(v >> 8).u8(v); }
  u32be(v) { return this.u8(v >>> 24).u8(v >>> 16).u8(v >>> 8).u8(v); }
  bytes(arr) { this.ensure(arr.length); this.buf.set(arr, this.len); this.len += arr.length; return this; }
  zeros(n) { for (let i = 0; i < n; i++) this.u8(0); return this; }
  latin1(s) { for (const ch of s) this.u8(ch.charCodeAt(0) < 256 ? ch.charCodeAt(0) : 63); return this; }
  varLen(v) {
    const out = [v & 0x7f];
    while ((v >>= 7)) out.unshift((v & 0x7f) | 0x80);
    return this.bytes(out);
  }
  toBytes() { return this.buf.slice(0, this.len); }
}

export class ByteReader {
  constructor(bytes) { this.b = bytes; this.p = 0; this.dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); }
  u8() { if (this.p >= this.b.length) throw new Error(`Unexpected end of file at ${this.p}`); return this.b[this.p++]; }
  i8() { const v = this.u8(); return v > 127 ? v - 256 : v; }
  bool() { return this.u8() !== 0; }
  i16le() { const v = this.dv.getInt16(this.p, true); this.p += 2; return v; }
  i32le() { if (this.p + 4 > this.b.length) throw new Error(`Unexpected end of file at ${this.p}`); const v = this.dv.getInt32(this.p, true); this.p += 4; return v; }
  f64le() { const v = this.dv.getFloat64(this.p, true); this.p += 8; return v; }
  u16be() { return (this.u8() << 8) | this.u8(); }
  u32be() { return ((this.u8() << 24) >>> 0) + (this.u8() << 16) + (this.u8() << 8) + this.u8(); }
  skip(n) { this.p += n; }
  str(n) { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(this.u8()); return s; }
  varLen() { let v = 0; let c; do { c = this.u8(); v = (v << 7) | (c & 0x7f); } while (c & 0x80); return v; }
  get eof() { return this.p >= this.b.length; }
}
