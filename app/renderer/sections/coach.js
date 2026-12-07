// AI Practice Coach: routine, weaknesses, scale recommendations, theory Q&A, scale relationships.
import { h, card, field, rootSelect, scaleSelect, fmtTime } from '../ui.js';
import { computeStats } from '../../../src/core/trainer.js';
import { findWeaknesses, dailyRoutine, recommendScales, answerQuestion, relateScales } from '../../../src/core/coach.js';
import { explainLick } from '../../../src/core/generator.js';
import { askLocalLLM } from '../platform.js';

export default function coachPage(app) {
  const el = h('div', { class: 'page' });
  const stats = computeStats(app.library.sessions);
  const weak = findWeaknesses(stats);
  const routine = dailyRoutine(stats, { minutes: app.settings.routineMinutes || 30, key: app.settings.key });
  const known = [...new Set(app.library.items.filter((i) => i.type === 'scale' || i.type === 'lick').flatMap((i) => (i.data?.lick?.scales || []).map((s) => s.scale)))];
  const recs = recommendScales(known);
  const chat = h('div', { class: 'chat' });
  const say = (who, text) => { chat.append(h('div', { class: `msg ${who}` }, text)); chat.scrollTop = chat.scrollHeight; };
  say('coach', 'Ask me about scales, modes, which notes work over a chord, or technique. Try “What scale over B7?”, “Why does F work over E7?”, “Difference between A Dorian and A natural minor”, or “How do I sweep cleaner?”.');
  const input = h('input', { type: 'text', placeholder: 'Ask the coach…', 'aria-label': 'Question' });
  const ask = async () => {
    const q = input.value.trim();
    if (!q) return;
    input.value = '';
    say('me', q);
    const r = answerQuestion(q);
    if (r.answer) { say('coach', r.answer); return; }
    if (app.settings.llmEnabled) {
      say('coach', '…');
      try {
        const ans = await askLocalLLM(app.settings.llmEndpoint, app.settings.llmModel, `You are an expert shred guitar teacher. Answer concisely and accurately.\n\nQuestion: ${q}`);
        chat.lastChild.textContent = ans;
      } catch (e) { chat.lastChild.textContent = `Local AI model unavailable (${e.message}). Check Settings → AI coach.`; }
      return;
    }
    say('coach', "I don't have a built-in answer for that one. Try naming a scale, chord or technique — or enable a local AI model (e.g. Ollama) in Settings for open-ended questions.");
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') ask(); });

  const rel = { root: 'A', a: 'natural-minor', b: 'harmonic-minor' };
  const relOut = h('div');
  const drawRel = () => {
    const r = relateScales(rel.root, rel.a, rel.b);
    relOut.replaceChildren(
      h('p', {}, h('b', {}, `${rel.root} ${r.a.scale.name}: `), r.a.names.join(' '), h('br'), h('b', {}, `${rel.root} ${r.b.scale.name}: `), r.b.names.join(' ')),
      h('p', { class: 'muted' }, r.changedDegrees.length ? `Changed degrees: ${r.changedDegrees.join(', ')}. Emphasise these notes when switching between the two.` : 'Different note counts — compare on the Fretboard Explorer.'));
  };
  const lick = app.work.licks?.lick || app.work.multi?.lick;

  el.append(
    h('header', { class: 'page-head' }, h('h1', {}, 'AI Practice Coach'), h('p', { class: 'muted' }, 'Personal recommendations from your practice history. Runs entirely on this computer.')),
    h('div', { class: 'two-col' },
      card("Today's routine",
        h('ol', { class: 'routine' }, routine.map((r) => h('li', {}, h('b', {}, `${r.title} — ${r.minutes} min`), r.bpm ? h('span', { class: 'muted' }, ` @ ${r.bpm} BPM`) : null, h('br'), h('small', { class: 'muted' }, r.why),
          r.exercise ? h('button', { class: 'btn small', onclick: () => { app.work.speed = { ...(app.work.speed || {}), source: 'exercise', type: r.exercise, sub: r.sub || 4, startBpm: r.progression?.startBpm || r.bpm, targetBpm: r.progression?.targetBpm || Math.round(r.bpm * 1.1), step: r.progression?.step || 4, strings: [1, 2, 3, 4, 5, 6], root: 'A', scale: 'natural-minor', startFret: 5, bars: 0, passes: 2, threshold: 90, auto: true, countIn: 4 }; app.go('speed'); } }, 'Start') : h('button', { class: 'btn small', onclick: () => app.go('licks') }, 'Open generator'))))),
      card('Weak areas',
        h('ul', {}, weak.slice(0, 5).map((w) => h('li', {}, w.reason))),
        h('p', { class: 'muted' }, `${stats.sessions} sessions · ${fmtTime(stats.totalSeconds)} practised · best clean ${stats.maxCleanBpm || '—'} BPM`),
        h('h3', {}, 'Scales to learn next'),
        h('ul', {}, recs.map((r) => h('li', {}, h('b', {}, r.name), ' — ', r.why))))),
    card('Ask the coach', chat, h('div', { class: 'row' }, input, h('button', { class: 'btn primary', onclick: ask }, 'Ask'))),
    h('div', { class: 'two-col' },
      card('Scale relationship explorer', h('div', { class: 'grid' },
        field('Root', rootSelect(rel.root, (v) => { rel.root = v; drawRel(); })),
        field('Scale A', scaleSelect(rel.a, (v) => { rel.a = v; drawRel(); })),
        field('Scale B', scaleSelect(rel.b, (v) => { rel.b = v; drawRel(); }))), relOut),
      card('Explain my current lick', lick ? h('ul', {}, explainLick(lick).map((l) => h('li', {}, l))) : h('p', { class: 'muted' }, 'Generate a lick first, then come back for a note-by-note explanation.'))),
  );
  drawRel();
  return { el };
}
