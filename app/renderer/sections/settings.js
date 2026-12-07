// Settings: audio, input & latency, defaults, tunings, AI coach, data.
import { h, card, field, selectEl, numberEl, rangeEl, rootSelect, tuningSelect, toast } from '../ui.js';
import { STYLES } from '../../../src/core/styles.js';
import { customTuning } from '../../../src/core/tunings.js';
import { pcName } from '../../../src/core/notes.js';
import { detectOnsets } from '../../../src/core/analysis.js';
import { engine } from '../audio.js';
import { askLocalLLM, dataLocation, saveFile, openFile } from '../platform.js';
import { Library } from '../../../src/core/library.js';

export default function settingsPage(app) {
  const s = app.settings;
  const set = (k) => (v) => app.setSetting(k, typeof s[k] === 'number' ? Number(v) : v);
  const el = h('div', { class: 'page' });

  // Input
  const devSel = h('select', {}, h('option', { value: '' }, 'Default input'));
  const meter = h('div', { class: 'meter' }, h('i'));
  const tuner = h('div', { class: 'tuner' }, '—');
  let raf;
  const loadDevices = async () => {
    try {
      const ds = await app.input.devices();
      devSel.replaceChildren(h('option', { value: '' }, 'Default input'), ...ds.map((d) => h('option', { value: d.deviceId, selected: d.deviceId === s.inputDevice }, d.label || 'Audio input')));
    } catch (e) { toast(`Cannot list inputs: ${e.message}`, 'bad'); }
  };
  devSel.addEventListener('change', () => app.setSetting('inputDevice', devSel.value || null));
  const monitor = async () => {
    try { await app.input.open(s.inputDevice); } catch (e) { toast(`Input error: ${e.message}`, 'bad'); return; }
    const loop = () => {
      if (!el.isConnected) { cancelAnimationFrame(raf); return; }
      meter.firstChild.style.width = `${Math.min(100, app.input.level * 400)}%`;
      const p = app.input.pitch();
      tuner.textContent = p ? `${pcName(p.note)}${Math.floor(p.note / 12) - 1}  ${p.cents > 0 ? '+' : ''}${p.cents}¢  (${p.freq.toFixed(1)} Hz)` : '—';
      tuner.className = `tuner${p && Math.abs(p.cents) < 5 ? ' intune' : ''}`;
      raf = requestAnimationFrame(loop);
    };
    loop();
  };
  const calibrate = async () => {
    if (!app.input.isOpen) await monitor();
    toast('Pick the open high E string on each of the 8 clicks…');
    const bpm = 90;
    const fake = { notes: [], totalTicks: 8 * 840, timeSignature: [4, 4], tempo: bpm, bars: 2 };
    const take0 = app.input.startTake();
    const st = engine.play(fake, { bpm, metronome: true, sub: 1, guitar: false });
    engine.onEvent(function once(e) {
      if (e.type !== 'end') return;
      engine.listeners.delete(once);
      const take = app.input.stopTake();
      const ons = detectOnsets(take.samples, take.sampleRate).map((o) => o.time - (st.t0 - take0));
      const exp = Array.from({ length: 8 }, (_, i) => (i * 60) / bpm);
      const diffs = exp.map((t) => ons.reduce((b, o) => (Math.abs(o - t) < Math.abs(b - t) ? o : b), Infinity) - t).filter((d) => Math.abs(d) < 0.2);
      if (diffs.length < 4) { toast('Not enough clear notes detected — try again, louder', 'warn'); return; }
      diffs.sort((a, b) => a - b);
      const ms = Math.round(diffs[Math.floor(diffs.length / 2)] * 1000);
      app.setSetting('latencyMs', ms);
      latency.value = ms;
      toast(`Latency set to ${ms} ms`, 'ok');
    });
  };
  const latency = numberEl(s.latencyMs, -200, 400, set('latencyMs'));

  // Custom tuning editor
  const tunIn = h('input', { type: 'text', value: s.customTuning ? [...s.customTuning.notes].reverse().join(' ') : 'D2 A2 D3 G3 B3 E4', placeholder: 'Low to high, e.g. D2 A2 D3 G3 B3 E4' });
  const saveTuning = () => {
    try {
      const t = customTuning(tunIn.value, { name: 'Custom', lowToHigh: true });
      if (t.midi.length > 7) throw new Error('Up to 7 strings are supported');
      app.setSetting('customTuning', t);
      app.setSetting('tuning', 'custom');
      toast(`Custom tuning saved: ${[...t.notes].reverse().join(' ')}`, 'ok');
      app.rerender();
    } catch (e) { toast(e.message, 'bad'); }
  };

  el.append(
    h('header', { class: 'page-head' }, h('h1', {}, 'Settings')),
    h('div', { class: 'two-col' },
      card('Sound',
        field('Guitar tone', selectEl([['lead', 'High-gain lead'], ['crunch', 'Crunch'], ['clean', 'Clean']], s.tone, (v) => { app.setSetting('tone', v); engine.setTone(v); })),
        field('Master volume', rangeEl(s.volume * 100, 0, 100, (v) => { app.setSetting('volume', v / 100); engine.setVolume(v / 100); })),
        field('Metronome volume', rangeEl(s.clickVolume * 100, 0, 100, (v) => { app.setSetting('clickVolume', v / 100); engine.setClickVolume(v / 100); })),
        field('Click during lick playback', selectEl([['false', 'Off'], ['true', 'On']], String(s.metronomeWithPlayback), (v) => app.setSetting('metronomeWithPlayback', v === 'true'))),
        h('button', { class: 'btn', onclick: () => { engine.setTone(s.tone); const c = engine.ensure(); [52, 55, 57, 59, 62, 64].forEach((m, i) => engine.note(m, c.currentTime + 0.05 + i * 0.12, 0.3)); } }, '▶ Test sound')),
      card('Guitar input (audio interface or microphone)',
        field('Input device', devSel),
        field('Input channel', selectEl([[0, 'Input 1 / Left'], [1, 'Input 2 / Right']], s.inputChannel, (v) => { app.setSetting('inputChannel', Number(v)); app.input.channel = Number(v); })),
        h('div', { class: 'row' }, h('button', { class: 'btn', onclick: loadDevices }, 'Refresh devices'), h('button', { class: 'btn primary', onclick: monitor }, 'Monitor input'), h('button', { class: 'btn ghost', onclick: () => app.input.close() }, 'Close input')),
        meter, h('div', {}, 'Tuner: ', tuner),
        field('Latency compensation (ms)', latency, 'Shifts detected notes earlier to cancel interface latency'),
        h('button', { class: 'btn', onclick: calibrate }, 'Auto-calibrate latency'))),
    h('div', { class: 'two-col' },
      card('Defaults',
        h('div', { class: 'grid' },
          field('Tuning', tuningSelect(s.tuning, s.customTuning, set('tuning'))),
          field('Frets on fretboard', numberEl(s.frets, 12, 24, set('frets'))),
          field('Fretboard labels', selectEl([['note', 'Note names'], ['interval', 'Intervals'], ['finger', 'Fingers'], ['order', 'Order']], s.labelMode, set('labelMode'))),
          field('Default key', rootSelect(s.key, set('key'))),
          field('Default style', selectEl(Object.entries(STYLES).map(([k, v]) => [k, v.label]), s.style, set('style'))),
          field('Default difficulty', numberEl(s.difficulty, 1, 5, set('difficulty'))),
          field('Default tempo', numberEl(s.tempo, 30, 320, set('tempo'))),
          field('Daily routine length (min)', numberEl(s.routineMinutes || 30, 10, 120, (v) => app.setSetting('routineMinutes', v))))),
      card('Custom tuning', field('Notes from lowest string to highest', tunIn), h('button', { class: 'btn', onclick: saveTuning }, 'Save custom tuning'))),
    h('div', { class: 'two-col' },
      card('AI coach',
        h('p', { class: 'muted' }, 'The coach, lick generator and analysis run fully offline. Optionally connect a local AI model (for example Ollama) for open-ended questions — no cloud subscription needed.'),
        field('Use local AI model', selectEl([['false', 'Off'], ['true', 'On']], String(s.llmEnabled), (v) => app.setSetting('llmEnabled', v === 'true'))),
        field('Endpoint', h('input', { type: 'text', value: s.llmEndpoint, onchange: (e) => app.setSetting('llmEndpoint', e.target.value) })),
        field('Model', h('input', { type: 'text', value: s.llmModel, onchange: (e) => app.setSetting('llmModel', e.target.value) })),
        h('button', { class: 'btn', onclick: async () => { try { const r = await askLocalLLM(s.llmEndpoint, s.llmModel, 'Reply with: ready'); toast(`Model says: ${String(r).slice(0, 60)}`, 'ok'); } catch (e) { toast(`No response: ${e.message}`, 'bad'); } } }, 'Test connection')),
      card('Data',
        h('p', {}, 'Library location: ', h('code', {}, dataLocation())),
        h('p', { class: 'muted' }, `${app.library.items.length} items · ${app.library.folders.length} folders · ${app.library.sessions.length} practice sessions. Saved automatically with a rolling backup; unsaved work is journaled every 5 seconds for crash recovery.`),
        h('div', { class: 'row wrap' },
          h('button', { class: 'btn', onclick: async () => { const p = await saveFile(new TextEncoder().encode(JSON.stringify(app.library.toJSON())), 'shred-master-library.json', [{ name: 'Library backup', extensions: ['json'] }]); if (p) toast('Backup written', 'ok'); } }, 'Back up library…'),
          h('button', { class: 'btn', onclick: async () => {
            const f = await openFile([{ name: 'Library backup', extensions: ['json'] }]);
            if (!f) return;
            try {
              const lib = Library.fromJSON(new TextDecoder().decode(f.bytes));
              const ok = await (await import('../ui.js')).modal('Replace your library?', [], { okLabel: 'Replace', body: h('p', {}, `This backup has ${lib.items.length} items. Your current library will be replaced (a backup of it is kept).`) });
              if (!ok) return;
              app.store.library = lib; app.library = lib; app.settings = { ...app.settings, ...lib.settings }; lib.settings = app.settings;
              app.store.saveNow(); toast('Library restored', 'ok'); app.rerender();
            } catch (e) { toast(e.message, 'bad'); }
          } }, 'Restore backup…')))),
  );
  return { el };
}
