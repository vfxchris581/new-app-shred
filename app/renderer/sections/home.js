// Home dashboard: progress, today's plan and quick starts.
import { h, card, fmtTime } from '../ui.js';
import { computeStats } from '../../../src/core/trainer.js';
import { dailyRoutine } from '../../../src/core/coach.js';
import { ITEM_TYPES } from '../../../src/core/library.js';

function chart(daily) {
  const NS = 'http://www.w3.org/2000/svg';
  const W = 520; const H = 160; const P = 28;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'chart');
  const pts = daily.filter((d) => d.maxCleanBpm > 0).slice(-30);
  if (pts.length < 2) {
    const t = document.createElementNS(NS, 'text'); t.setAttribute('x', W / 2); t.setAttribute('y', H / 2); t.setAttribute('class', 'chart-empty');
    t.textContent = 'Your clean-speed graph appears after two practice days.'; svg.appendChild(t); return svg;
  }
  const max = Math.max(...pts.map((p) => p.maxCleanBpm)) * 1.1;
  const min = Math.min(...pts.map((p) => p.maxCleanBpm)) * 0.85;
  const x = (i) => P + (i / (pts.length - 1)) * (W - 2 * P);
  const y = (v) => H - P - ((v - min) / (max - min)) * (H - 2 * P);
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', pts.map((p, i) => `${i ? 'L' : 'M'}${x(i)} ${y(p.maxCleanBpm)}`).join(' '));
  path.setAttribute('class', 'chart-line'); svg.appendChild(path);
  pts.forEach((p, i) => {
    const c = document.createElementNS(NS, 'circle'); c.setAttribute('cx', x(i)); c.setAttribute('cy', y(p.maxCleanBpm)); c.setAttribute('r', 3.5); c.setAttribute('class', 'chart-dot');
    const tt = document.createElementNS(NS, 'title'); tt.textContent = `${p.date}: ${p.maxCleanBpm} BPM`; c.appendChild(tt); svg.appendChild(c);
  });
  for (const v of [min, max]) { const t = document.createElementNS(NS, 'text'); t.setAttribute('x', 2); t.setAttribute('y', y(v) + 4); t.setAttribute('class', 'chart-axis'); t.textContent = Math.round(v); svg.appendChild(t); }
  return svg;
}

export default function homePage(app) {
  const st = computeStats(app.library.sessions);
  const routine = dailyRoutine(st, { minutes: app.settings.routineMinutes || 30, key: app.settings.key });
  const stat = (label, value, sub) => h('div', { class: 'stat' }, h('small', {}, label), h('b', {}, value), sub ? h('span', { class: 'muted' }, sub) : null);
  const recent = app.library.list().slice(0, 6);
  const el = h('div', { class: 'page' },
    h('header', { class: 'page-head hero' }, h('h1', {}, 'Shred Master AI'), h('p', { class: 'muted' }, 'Scales, licks, speed and technique — built on a real music-theory engine.')),
    h('div', { class: 'stats' },
      stat('Best clean speed', st.maxCleanBpm ? `${st.maxCleanBpm} BPM` : '—', st.maxCleanNps ? `${st.maxCleanNps.toFixed(1)} notes/sec` : 'Log a session in the Speed Trainer'),
      stat('Practice time', fmtTime(st.totalSeconds), `${st.sessions} sessions`),
      stat('Accuracy', st.sessions ? `${Math.round(st.accuracy * 100)}%` : '—', st.sessions ? `consistency ${Math.round(st.consistency * 100)}%` : ''),
      stat('Streak', `${st.streakDays} day${st.streakDays === 1 ? '' : 's'}`, st.improvementNpsPerDay ? `${st.improvementNpsPerDay > 0 ? '+' : ''}${st.improvementNpsPerDay.toFixed(2)} notes/sec per day` : '')),
    h('div', { class: 'two-col' },
      card('Clean speed over time', chart(st.daily)),
      card("Today's plan", h('ol', { class: 'routine' }, routine.map((r) => h('li', {}, `${r.title} — ${r.minutes} min`))), h('button', { class: 'btn primary', onclick: () => app.go('coach') }, 'Open coach'))),
    h('div', { class: 'two-col' },
      card('Quick start', h('div', { class: 'quick' },
        h('button', { class: 'tile', onclick: () => app.go('licks') }, h('b', {}, '⚡ Generate a lick'), h('small', {}, 'Style, scale, strings, techniques')),
        h('button', { class: 'tile', onclick: () => app.go('multi') }, h('b', {}, '⧉ Combine scales'), h('small', {}, 'E minor pent + major + harmonic minor')),
        h('button', { class: 'tile', onclick: () => app.go('scales') }, h('b', {}, '♯ Map a scale'), h('small', {}, 'Any strings, 3/4 notes per string')),
        h('button', { class: 'tile', onclick: () => app.go('speed') }, h('b', {}, '⏱ Build speed'), h('small', {}, 'Automatic BPM ladder')))),
      card('Recently saved', recent.length ? h('ul', { class: 'recent' }, recent.map((it) => h('li', {}, h('a', { href: '#', onclick: (e) => { e.preventDefault(); app.work.libraryUi = { folder: '*', type: '', query: '', open: it.id }; app.go('library'); } }, it.name), h('small', { class: 'muted' }, ` ${ITEM_TYPES[it.type]}`)))) : h('p', { class: 'muted' }, 'Saved licks and exercises show up here.'))),
  );
  return { el };
}
