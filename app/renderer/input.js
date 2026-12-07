// Guitar / microphone input: device selection, live tuner and recorded takes for analysis.
import { yin } from '../../src/core/analysis.js';
import { freqToMidi } from '../../src/core/notes.js';

export class InputEngine {
  constructor(engine) {
    this.engine = engine;
    this.stream = null;
    this.deviceId = null;
    this.chunks = [];
    this.recording = false;
    this.level = 0;
    this.channel = 0; // which input channel the guitar is on (interfaces often have 2+)
  }

  async devices() {
    try {
      if (!this.stream) {
        const s = await navigator.mediaDevices.getUserMedia({ audio: true });
        s.getTracks().forEach((t) => t.stop());
      }
    } catch { /* permission denied: still list */ }
    const all = await navigator.mediaDevices.enumerateDevices();
    return all.filter((d) => d.kind === 'audioinput');
  }

  async open(deviceId) {
    this.close();
    const ctx = this.engine.ensure();
    if (ctx.state === 'suspended') await ctx.resume();
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: deviceId ? { exact: deviceId } : undefined,
        echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 },
      },
    });
    this.deviceId = deviceId;
    this.src = ctx.createMediaStreamSource(this.stream);
    this.splitter = ctx.createChannelSplitter(2);
    this.src.connect(this.splitter);
    this.proc = ctx.createScriptProcessor(2048, 1, 1);
    this.splitter.connect(this.proc, Math.min(this.channel, 1));
    const sink = ctx.createGain(); sink.gain.value = 0;
    this.proc.connect(sink).connect(ctx.destination);
    this.proc.onaudioprocess = (e) => {
      const d = e.inputBuffer.getChannelData(0);
      let s = 0;
      for (let i = 0; i < d.length; i++) s += d[i] * d[i];
      this.level = Math.sqrt(s / d.length);
      this.last = new Float32Array(d);
      if (this.recording) this.chunks.push(new Float32Array(d));
    };
    return this.stream;
  }

  close() {
    if (this.proc) { this.proc.disconnect(); this.proc.onaudioprocess = null; }
    if (this.src) this.src.disconnect();
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    this.stream = null; this.proc = null; this.src = null;
  }

  get isOpen() { return !!this.stream; }

  /** Current pitch for the tuner. */
  pitch() {
    if (!this.last || this.level < 0.004) return null;
    const p = yin(this.last, this.engine.ctx.sampleRate);
    if (!p || p.confidence < 0.8) return null;
    const midi = freqToMidi(p.freq);
    return { freq: p.freq, midi, cents: Math.round((midi - Math.round(midi)) * 100), note: Math.round(midi) };
  }

  startTake() {
    this.chunks = [];
    this.recording = true;
    this.takeStart = this.engine.ctx.currentTime;
    return this.takeStart;
  }

  stopTake() {
    this.recording = false;
    const n = this.chunks.reduce((a, c) => a + c.length, 0);
    const out = new Float32Array(n);
    let o = 0;
    for (const c of this.chunks) { out.set(c, o); o += c.length; }
    this.chunks = [];
    return { samples: out, sampleRate: this.engine.ctx.sampleRate, startTime: this.takeStart };
  }
}
