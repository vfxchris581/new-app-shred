// Audio analysis for picking practice: onset detection, YIN pitch detection and
// scoring a performance against the expected notes. Pure functions over Float32Arrays
// so they run identically in the app (Web Audio) and in tests.
import { freqToMidi } from './notes.js';

/** YIN fundamental frequency estimate. Returns { freq, confidence } or null. */
export function yin(buf, sampleRate, { minFreq = 60, maxFreq = 1500, threshold = 0.15 } = {}) {
  const maxTau = Math.min(Math.floor(sampleRate / minFreq), Math.floor(buf.length / 2));
  const minTau = Math.max(2, Math.floor(sampleRate / maxFreq));
  if (maxTau <= minTau) return null;
  const d = new Float32Array(maxTau + 1);
  const W = buf.length - maxTau;
  for (let tau = 1; tau <= maxTau; tau++) {
    let s = 0;
    for (let i = 0; i < W; i++) { const x = buf[i] - buf[i + tau]; s += x * x; }
    d[tau] = s;
  }
  // Cumulative mean normalised difference
  const c = new Float32Array(maxTau + 1);
  c[0] = 1;
  let run = 0;
  for (let tau = 1; tau <= maxTau; tau++) { run += d[tau]; c[tau] = run ? (d[tau] * tau) / run : 1; }
  let tau = -1;
  for (let t = minTau; t <= maxTau; t++) {
    if (c[t] < threshold) {
      while (t + 1 <= maxTau && c[t + 1] < c[t]) t++;
      tau = t;
      break;
    }
  }
  if (tau < 0) {
    let best = minTau;
    for (let t = minTau; t <= maxTau; t++) if (c[t] < c[best]) best = t;
    if (c[best] > 0.35) return null;
    tau = best;
  }
  // Parabolic interpolation
  const x0 = tau > 1 ? c[tau - 1] : c[tau];
  const x2 = tau < maxTau ? c[tau + 1] : c[tau];
  const denom = 2 * (2 * c[tau] - x2 - x0);
  const betterTau = denom ? tau + (x2 - x0) / denom : tau;
  return { freq: sampleRate / betterTau, confidence: 1 - c[tau] };
}

/**
 * Onset detection: high-passed energy envelope, positive flux and an adaptive threshold.
 * Returns [{ time (s), strength }].
 */
export function detectOnsets(samples, sampleRate, { hop = 128, win = 512, sensitivity = 1.5, minGapMs = 35, floor = 0.002 } = {}) {
  const frames = Math.max(0, Math.floor((samples.length - win) / hop));
  const env = new Float32Array(frames);
  let prevX = 0;
  const hp = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) { hp[i] = samples[i] - 0.97 * prevX; prevX = samples[i]; }
  for (let f = 0; f < frames; f++) {
    let s = 0;
    const o = f * hop;
    for (let i = 0; i < win; i++) s += hp[o + i] * hp[o + i];
    env[f] = Math.sqrt(s / win);
  }
  const flux = new Float32Array(frames);
  for (let f = 1; f < frames; f++) flux[f] = Math.max(0, env[f] - env[f - 1]);
  const out = [];
  const gap = Math.ceil(((minGapMs / 1000) * sampleRate) / hop);
  let last = -Infinity;
  const W = 12;
  for (let f = 1; f < frames - 1; f++) {
    let m = 0;
    let n = 0;
    for (let k = Math.max(0, f - W); k <= Math.min(frames - 1, f + W); k++) { m += flux[k]; n++; }
    const thr = Math.max(floor, (m / n) * sensitivity);
    if (flux[f] > thr && flux[f] >= flux[f - 1] && flux[f] >= flux[f + 1] && f - last >= gap) {
      out.push({ time: ((f * hop) + win / 2) / sampleRate, strength: flux[f], level: env[f + 1] });
      last = f;
    }
  }
  return out;
}

/** Detect onsets and the pitch just after each one. */
export function transcribe(samples, sampleRate, opts = {}) {
  const ons = detectOnsets(samples, sampleRate, opts);
  return ons.map((o, i) => {
    const start = Math.floor((o.time + 0.008) * sampleRate);
    const nextT = ons[i + 1] ? ons[i + 1].time : o.time + 0.2;
    const len = Math.min(Math.floor(sampleRate * 0.06), Math.max(256, Math.floor((nextT - o.time - 0.008) * sampleRate)));
    const seg = samples.subarray(start, Math.min(samples.length, start + len));
    const p = seg.length >= 128 ? yin(seg, sampleRate) : null;
    return { ...o, midi: p ? freqToMidi(p.freq) : null, confidence: p ? p.confidence : 0 };
  });
}

/**
 * Score detected notes against expected notes.
 * expected: [{ time (s), midi }]; detected: [{ time, midi|null, strength, level }]
 * Returns accuracy metrics plus human-readable feedback.
 */
export function scorePerformance(expected, detected, { latencyMs = 0, toleranceMs, bpm, sub } = {}) {
  const det = detected.map((d) => ({ ...d, time: d.time - latencyMs / 1000 }));
  const spacing = expected.length > 1 ? Math.min(...expected.slice(1).map((e, i) => e.time - expected[i].time).filter((x) => x > 0)) : 0.25;
  const tol = (toleranceMs ?? Math.min(90, (spacing * 1000) / 2)) / 1000;
  const used = new Set();
  const matches = expected.map((e) => {
    let best = -1;
    let bd = Infinity;
    det.forEach((d, j) => {
      if (used.has(j)) return;
      const dt = Math.abs(d.time - e.time);
      if (dt <= tol && dt < bd) { bd = dt; best = j; }
    });
    if (best < 0) return { expected: e, hit: false };
    used.add(best);
    const d = det[best];
    const pitchOk = d.midi == null ? null : Math.abs(d.midi - e.midi) < 0.6 || Math.abs(Math.abs(d.midi - e.midi) - 12) < 0.6;
    return { expected: e, hit: true, errorMs: (d.time - e.time) * 1000, pitchOk, level: d.level || d.strength || 0 };
  });
  const hits = matches.filter((m) => m.hit);
  const extras = det.filter((_, j) => !used.has(j));
  const errs = hits.map((m) => m.errorMs);
  const mean = errs.length ? errs.reduce((a, b) => a + b, 0) / errs.length : 0;
  const std = errs.length ? Math.sqrt(errs.reduce((a, b) => a + (b - mean) ** 2, 0) / errs.length) : 0;
  const pitched = hits.filter((m) => m.pitchOk !== null);
  const noteAccuracy = pitched.length ? pitched.filter((m) => m.pitchOk).length / pitched.length : null;
  // Tempo stability: drift of timing error over the take (linear fit slope, ms per second).
  let drift = 0;
  if (hits.length >= 3) {
    const xs = hits.map((m) => m.expected.time);
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
    const num = hits.reduce((a, m) => a + (m.expected.time - mx) * (m.errorMs - mean), 0);
    const den = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
    drift = den ? num / den : 0;
  }
  // Picking consistency: compare loudness and timing of even (down) vs odd (up) strokes.
  const even = hits.filter((m) => expected.indexOf(m.expected) % 2 === 0);
  const odd = hits.filter((m) => expected.indexOf(m.expected) % 2 === 1);
  const avg = (a, f) => (a.length ? a.reduce((s, x) => s + f(x), 0) / a.length : 0);
  const levelRatio = avg(odd, (m) => m.level) && avg(even, (m) => m.level) ? avg(odd, (m) => m.level) / avg(even, (m) => m.level) : 1;
  const strokeTimingGap = avg(odd, (m) => m.errorMs) - avg(even, (m) => m.errorMs);
  const hitRate = expected.length ? hits.length / expected.length : 0;
  const timingScore = Math.max(0, 1 - std / (tol * 1000));
  const noiseRate = expected.length ? extras.length / expected.length : 0;
  const accuracy = Math.max(0, hitRate * (0.55 + 0.45 * timingScore) * (noteAccuracy == null ? 1 : 0.7 + 0.3 * noteAccuracy) - noiseRate * 0.15);

  const feedback = [];
  if (hitRate < 0.9) feedback.push(`You missed ${expected.length - hits.length} of ${expected.length} notes. Drop the tempo 10% and make every note speak.`);
  if (Math.abs(mean) > 15) feedback.push(`You are consistently ${mean > 0 ? 'behind' : 'ahead of'} the click by ~${Math.round(Math.abs(mean))} ms. ${mean > 0 ? 'Anticipate the beat slightly.' : 'Relax and let the click lead.'}`);
  if (std > 18) feedback.push(`Timing spread is ±${Math.round(std)} ms. Practise with accents on each beat to lock in your subdivisions.`);
  if (Math.abs(drift) > 4) feedback.push(`Your timing ${drift > 0 ? 'drags' : 'rushes'} as the run goes on (${drift.toFixed(1)} ms/s). Stay relaxed through the end of the phrase.`);
  if (levelRatio < 0.7 || levelRatio > 1.4) feedback.push(`Your ${levelRatio < 1 ? 'upstrokes are weaker' : 'upstrokes are louder'} than your downstrokes (ratio ${levelRatio.toFixed(2)}). Even out pick depth and angle.`);
  if (Math.abs(strokeTimingGap) > 12) feedback.push(`Up- and downstrokes are uneven in time by ${Math.round(Math.abs(strokeTimingGap))} ms (galloping). Practise slowly with a metronome on every subdivision.`);
  if (noiseRate > 0.1) feedback.push(`Detected ${extras.length} extra attacks — likely unmuted strings or pick noise. Use palm and fretting-hand muting.`);
  if (noteAccuracy != null && noteAccuracy < 0.9) feedback.push(`${Math.round((1 - noteAccuracy) * 100)}% of notes were the wrong pitch — check fretting-hand synchronisation with the pick.`);
  if (!feedback.length) feedback.push(bpm ? `Clean take at ${bpm} BPM${sub ? ` (${((bpm / 60) * sub).toFixed(1)} notes/sec)` : ''}. Try +4 BPM.` : 'Clean take — try a little faster.');

  return {
    accuracy, hitRate, noteAccuracy, missed: expected.length - hits.length, extraNotes: extras.length,
    meanErrorMs: mean, timingStdMs: std, driftMsPerSec: drift, upDownLevelRatio: levelRatio,
    strokeTimingGapMs: strokeTimingGap, matches, feedback,
  };
}

/** Expected note times for a lick/exercise at a tempo, starting after `countInBeats`. */
export function expectedTimes(lick, bpm, countInBeats = 0, ppq = 840) {
  const spq = 60 / bpm;
  return lick.notes.filter((n) => !n.tie).map((n) => ({ time: (countInBeats + n.start / ppq) * spq, midi: n.midi }));
}
