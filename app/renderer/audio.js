// Web Audio engine: Karplus-Strong guitar, amp-style drive, metronome, drums, chord backing,
// sample-accurate scheduling with looping and variable speed.
import { midiToFreq } from '../../src/core/notes.js';
import { PPQ } from '../../src/core/rhythm.js';

const LOOKAHEAD = 0.12;
const TICK_MS = 25;

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.cache = new Map();
    this.tone = 'lead';
    this.volume = 0.8;
    this.clickVolume = 0.6;
    this.playing = null;
    this.listeners = new Set();
  }

  ensure() {
    if (this.ctx) return this.ctx;
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    this.ctx = new AC({ latencyHint: 'interactive' });
    const c = this.ctx;
    this.master = c.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(c.destination);
    // Guitar chain: pre-gain -> waveshaper -> cab filters -> master
    this.gIn = c.createGain();
    this.shaper = c.createWaveShaper();
    this.shaper.oversample = '4x';
    this.hp = c.createBiquadFilter(); this.hp.type = 'highpass'; this.hp.frequency.value = 90;
    this.mid = c.createBiquadFilter(); this.mid.type = 'peaking'; this.mid.frequency.value = 800; this.mid.gain.value = 3; this.mid.Q.value = 0.8;
    this.cab = c.createBiquadFilter(); this.cab.type = 'lowpass'; this.cab.frequency.value = 5200; this.cab.Q.value = 0.7;
    this.gOut = c.createGain();
    this.gIn.connect(this.shaper).connect(this.hp).connect(this.mid).connect(this.cab).connect(this.gOut).connect(this.master);
    // Simple room reverb
    this.verb = c.createConvolver();
    this.verb.buffer = this.impulse(1.6);
    this.verbGain = c.createGain(); this.verbGain.gain.value = 0.12;
    this.gOut.connect(this.verb).connect(this.verbGain).connect(this.master);
    this.clickBus = c.createGain(); this.clickBus.gain.value = this.clickVolume; this.clickBus.connect(this.master);
    this.drumBus = c.createGain(); this.drumBus.gain.value = 0.55; this.drumBus.connect(this.master);
    this.backBus = c.createGain(); this.backBus.gain.value = 0.22; this.backBus.connect(this.master);
    this.setTone(this.tone);
    return c;
  }

  impulse(sec) {
    const c = this.ctx;
    const len = Math.floor(c.sampleRate * sec);
    const b = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    }
    return b;
  }

  setTone(tone) {
    this.tone = tone;
    if (!this.ctx) return;
    const drive = { clean: 1, crunch: 12, lead: 40 }[tone] ?? 40;
    const n = 2048;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = tone === 'clean' ? x : Math.tanh(x * drive) / Math.tanh(drive);
    }
    this.shaper.curve = curve;
    this.gIn.gain.value = tone === 'clean' ? 0.9 : 0.6;
    this.gOut.gain.value = tone === 'clean' ? 0.9 : 0.32;
    this.cab.frequency.value = tone === 'clean' ? 9000 : 4800;
  }

  setVolume(v) { this.volume = v; if (this.master) this.master.gain.value = v; }
  setClickVolume(v) { this.clickVolume = v; if (this.clickBus) this.clickBus.gain.value = v; }

  /** Karplus-Strong plucked string buffer (cached per MIDI note). */
  pluck(midi) {
    if (this.cache.has(midi)) return this.cache.get(midi);
    const c = this.ensure();
    const sr = c.sampleRate;
    const f = midiToFreq(midi);
    const len = Math.floor(sr * 1.8);
    const buf = c.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    const period = sr / f;
    const N = Math.floor(period);
    const frac = period - N;
    const line = new Float32Array(N + 2);
    // Pick excitation: noise shaped toward the pick position (bright, slightly hollow).
    for (let i = 0; i < N + 2; i++) line[i] = (Math.random() * 2 - 1) * (0.6 + 0.4 * Math.sin((Math.PI * i) / N));
    const decay = 0.996 - Math.max(0, (midi - 64)) * 0.00012;
    let p = 0;
    let last = 0;
    for (let i = 0; i < len; i++) {
      const a = line[p];
      const b = line[(p + 1) % N];
      const out = a + frac * (b - a) * 0.0; // fractional delay approximated
      const v = decay * 0.5 * (out + last);
      last = out;
      line[p] = v;
      d[i] = out;
      p = (p + 1) % N;
    }
    // Normalise
    let peak = 0;
    for (let i = 0; i < 2000 && i < len; i++) peak = Math.max(peak, Math.abs(d[i]));
    if (peak > 0) for (let i = 0; i < len; i++) d[i] /= peak;
    const result = { buf, tune: 1200 * Math.log2(period / N) };
    this.cache.set(midi, result);
    return result;
  }

  /** Schedule one guitar note. */
  note(midi, when, dur, { velocity = 1, legato = false, bend = null, slideTo = null, vibrato = false } = {}) {
    const c = this.ensure();
    const { buf, tune } = this.pluck(midi);
    const src = c.createBufferSource();
    src.buffer = buf;
    src.detune.setValueAtTime(-tune, when);
    if (bend) {
      src.detune.setValueAtTime(-tune, when + dur * 0.15);
      src.detune.linearRampToValueAtTime(-tune + bend * 100, when + dur * 0.45);
    }
    if (slideTo != null) {
      src.detune.setValueAtTime(-tune, when + dur * 0.5);
      src.detune.linearRampToValueAtTime(-tune + (slideTo - midi) * 100, when + dur * 0.98);
    }
    if (vibrato && dur > 0.2) {
      const lfo = c.createOscillator();
      const lg = c.createGain();
      lfo.frequency.value = 5.5; lg.gain.value = 0;
      lg.gain.setValueAtTime(0, when + 0.12);
      lg.gain.linearRampToValueAtTime(28, when + Math.min(dur, 0.5));
      lfo.connect(lg).connect(src.detune);
      lfo.start(when); lfo.stop(when + dur + 0.05);
    }
    const g = c.createGain();
    const v = (legato ? 0.62 : 1) * velocity;
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(v, when + (legato ? 0.006 : 0.002));
    g.gain.setValueAtTime(v, when + Math.max(0.01, dur - 0.02));
    g.gain.linearRampToValueAtTime(0, when + dur + 0.04);
    src.connect(g).connect(this.gIn);
    src.start(when);
    src.stop(when + dur + 0.06);
  }

  click(when, level = 1) {
    const c = this.ensure();
    const o = c.createOscillator();
    const g = c.createGain();
    o.frequency.value = level >= 1 ? 1760 : level >= 0.6 ? 1320 : 990;
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(0.9 * level, when + 0.001);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 0.05);
    o.connect(g).connect(this.clickBus);
    o.start(when); o.stop(when + 0.06);
  }

  drum(kind, when) {
    const c = this.ensure();
    if (kind === 'kick') {
      const o = c.createOscillator(); const g = c.createGain();
      o.frequency.setValueAtTime(140, when); o.frequency.exponentialRampToValueAtTime(42, when + 0.12);
      g.gain.setValueAtTime(1, when); g.gain.exponentialRampToValueAtTime(0.001, when + 0.25);
      o.connect(g).connect(this.drumBus); o.start(when); o.stop(when + 0.3);
      return;
    }
    const len = kind === 'snare' ? 0.18 : 0.05;
    const b = c.createBuffer(1, Math.floor(c.sampleRate * len), c.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const s = c.createBufferSource(); s.buffer = b;
    const f = c.createBiquadFilter();
    f.type = kind === 'snare' ? 'bandpass' : 'highpass';
    f.frequency.value = kind === 'snare' ? 1800 : 7000;
    const g = c.createGain();
    g.gain.setValueAtTime(kind === 'snare' ? 0.9 : 0.35, when);
    g.gain.exponentialRampToValueAtTime(0.001, when + len);
    s.connect(f).connect(g).connect(this.drumBus);
    if (kind === 'snare') {
      const o = c.createOscillator(); const og = c.createGain();
      o.frequency.value = 190; og.gain.setValueAtTime(0.5, when); og.gain.exponentialRampToValueAtTime(0.001, when + 0.08);
      o.connect(og).connect(this.drumBus); o.start(when); o.stop(when + 0.1);
    }
    s.start(when);
  }

  chord(pcs, rootPc, when, dur) {
    // Low power-chord pad (root + fifth + octave) through its own saw/lowpass voice.
    const c = this.ensure();
    const base = 40 + ((rootPc - 4 + 12) % 12);
    const notes = [base, base + 7, base + 12];
    if (pcs.length >= 3) notes.push(base + 12 + ((pcs[1] - rootPc + 12) % 12));
    for (const m of notes) {
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = midiToFreq(m);
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
      const g = c.createGain();
      g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(0.18, when + 0.02);
      g.gain.setValueAtTime(0.18, when + dur - 0.05); g.gain.linearRampToValueAtTime(0, when + dur);
      o.connect(f).connect(g).connect(this.backBus); o.start(when); o.stop(when + dur + 0.01);
    }
  }

  onEvent(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(e) { for (const fn of this.listeners) fn(e); }

  /**
   * Play a lick/exercise.
   * opts: { bpm, speed (0.25-2), loop: {fromBar, toBar}|null, metronome, sub (click subdivision),
   *         countIn (beats), drums (style), backing (bool), guitar (bool), startTick }
   */
  play(lick, opts = {}) {
    this.stop();
    const c = this.ensure();
    if (c.state === 'suspended') c.resume();
    const bpm = (opts.bpm || lick.tempo || 120) * (opts.speed || 1);
    const spt = 60 / bpm / PPQ; // seconds per tick
    const [num] = lick.timeSignature || [4, 4];
    const barTicks = num * PPQ;
    const fromTick = opts.loop ? opts.loop.fromBar * barTicks : (opts.startTick || 0);
    const toTick = opts.loop ? (opts.loop.toBar + 1) * barTicks : lick.totalTicks;
    const countIn = opts.countIn ?? 0;
    const t0 = c.currentTime + 0.12 + countIn * PPQ * spt;
    const notes = lick.notes.filter((n) => n.start >= fromTick && n.start < toTick);
    const state = { lick, opts, t0, spt, fromTick, toTick, len: (toTick - fromTick) * spt, cycle: 0, nextIdx: 0, nextBeat: 0, notes, stopped: false };
    // Count-in clicks
    for (let b = 0; b < countIn; b++) this.click(c.currentTime + 0.12 + b * PPQ * spt, b === 0 ? 1 : 0.6);
    const schedule = () => {
      if (state.stopped) return;
      const now = c.currentTime;
      const horizon = now + LOOKAHEAD;
      for (;;) {
        const base = state.t0 + state.cycle * state.len;
        // Notes
        while (state.nextIdx < notes.length) {
          const n = notes[state.nextIdx];
          const when = base + (n.start - fromTick) * spt;
          if (when > horizon) break;
          if (opts.guitar !== false && !n.tie) {
            const next = notes[state.nextIdx + 1];
            this.note(n.midi, Math.max(when, now), n.dur * spt, {
              legato: !!n.legato || !!n.tap, bend: n.bend?.semitones, vibrato: n.vibrato,
              slideTo: n.slide && next ? next.midi : null, velocity: n.accent ? 1.15 : 1,
            });
          }
          state.nextIdx++;
        }
        // Metronome, drums, backing per subdivision tick
        const sub = opts.sub || 1;
        const totalSubs = Math.round(((toTick - fromTick) / PPQ) * sub);
        while (state.nextBeat < totalSubs) {
          const when = base + (state.nextBeat / sub) * PPQ * spt;
          if (when > horizon) break;
          const beatInBar = Math.floor(state.nextBeat / sub + fromTick / PPQ) % num;
          const onBeat = state.nextBeat % sub === 0;
          if (opts.metronome) this.click(when, onBeat ? (beatInBar === 0 ? 1 : 0.6) : 0.3);
          if (onBeat && opts.drums) this.drumPattern(opts.drums, beatInBar, when, PPQ * spt);
          if (onBeat && opts.backing && beatInBar === 0 && lick.chords?.length) {
            const bar = Math.floor((fromTick / PPQ + state.nextBeat / sub) / num);
            const ch = this.chordInfo?.(lick, bar);
            if (ch) this.chord(ch.pcs, ch.rootPc, when, num * PPQ * spt);
          }
          state.nextBeat++;
        }
        const done = state.nextIdx >= notes.length && state.nextBeat >= totalSubs;
        if (done && opts.loop) {
          if (base + state.len > horizon) break;
          state.cycle++; state.nextIdx = 0; state.nextBeat = 0;
          continue;
        }
        if (done && !opts.loop && now > base + state.len + 0.1) { this.stop(); this.emit({ type: 'end' }); return; }
        break;
      }
    };
    state.timer = setInterval(schedule, TICK_MS);
    schedule();
    const frame = () => {
      if (state.stopped) return;
      const elapsed = c.currentTime - state.t0;
      if (elapsed >= 0) {
        const within = opts.loop ? elapsed % state.len : elapsed;
        const tick = fromTick + within / spt;
        let idx = -1;
        for (let i = 0; i < notes.length; i++) { if (notes[i].start <= tick) idx = i; else break; }
        this.emit({ type: 'position', tick, note: idx >= 0 ? notes[idx] : null, index: idx >= 0 ? lick.notes.indexOf(notes[idx]) : -1 });
      }
      state.raf = requestAnimationFrame(frame);
    };
    state.raf = requestAnimationFrame(frame);
    this.playing = state;
    this.emit({ type: 'start' });
    return state;
  }

  drumPattern(style, beat, when, beatDur) {
    const metal = ['thrash', 'tech-death', 'neoclassical', '80s-shred', 'heavy-metal', 'prog-metal', 'melodic-metal'].includes(style);
    if (style === 'blues-rock') {
      if (beat % 2 === 0) this.drum('kick', when); else this.drum('snare', when);
      this.drum('hat', when); this.drum('hat', when + beatDur * 2 / 3);
      return;
    }
    if (metal && (style === 'thrash' || style === 'tech-death')) {
      for (let k = 0; k < 4; k++) this.drum('kick', when + (k * beatDur) / 4);
      if (beat % 2 === 1) this.drum('snare', when);
      this.drum('hat', when);
      return;
    }
    this.drum('kick', when);
    if (beat % 2 === 1) this.drum('snare', when);
    else this.drum('kick', when + beatDur / 2);
    this.drum('hat', when); this.drum('hat', when + beatDur / 2);
  }

  /** Metronome only. */
  metronome({ bpm, sub = 1, beats = 4, accent = true }) {
    const fake = { notes: [], totalTicks: beats * PPQ * 10000, timeSignature: [beats, 4], tempo: bpm };
    return this.play(fake, { bpm, metronome: true, sub, guitar: false, loop: { fromBar: 0, toBar: 0 }, accent });
  }

  stop() {
    if (!this.playing) return;
    this.playing.stopped = true;
    clearInterval(this.playing.timer);
    cancelAnimationFrame(this.playing.raf);
    this.playing = null;
    // Silence anything already scheduled
    if (this.ctx) {
      const old = this.master;
      old.gain.setTargetAtTime(0, this.ctx.currentTime, 0.01);
      setTimeout(() => old.disconnect(), 200);
      const c = this.ctx;
      this.master = c.createGain(); this.master.gain.value = this.volume; this.master.connect(c.destination);
      for (const n of [this.gOut, this.verbGain, this.clickBus, this.drumBus, this.backBus]) { n.disconnect(); }
      this.gOut.connect(this.master); this.gOut.connect(this.verb); this.verbGain.connect(this.master);
      this.clickBus.connect(this.master); this.drumBus.connect(this.master); this.backBus.connect(this.master);
    }
    this.emit({ type: 'stop' });
  }

  /** Audition a single note (fretboard clicks, note stepping). */
  audition(midi, dur = 0.6) {
    const c = this.ensure();
    if (c.state === 'suspended') c.resume();
    this.note(midi, c.currentTime + 0.01, dur);
  }
}

export const engine = new AudioEngine();
