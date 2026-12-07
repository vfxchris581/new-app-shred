// Guitar Pro Export: pick current work and saved items, join or export separately.
import { h, card, field, selectEl, toast } from '../ui.js';
import { EXPORT_FORMATS, exportScore } from '../../../src/export/index.js';
import { saveFile } from '../platform.js';
import { ITEM_TYPES } from '../../../src/core/library.js';

export default function exportPage(app) {
  const el = h('div', { class: 'page' });
  const sources = [];
  for (const [k, label] of [['licks', 'AI Lick Generator'], ['multi', 'Multi-Scale Generator'], ['technique', 'Technique Trainer']]) {
    const l = app.work[k]?.lick;
    if (l) sources.push({ id: `work:${k}`, name: `${l.title}`, where: `Current – ${label}`, lick: l });
  }
  for (const it of app.library.items) if (it.data?.lick) sources.push({ id: it.id, name: it.name, where: ITEM_TYPES[it.type], lick: it.data.lick });
  const chosen = [];
  const o = { format: app.lastFormat || 'gp5', mode: 'join', title: 'Shred Master export' };
  const list = h('div', { class: 'export-list' });
  const order = h('ol', { class: 'export-order' });
  const drawOrder = () => order.replaceChildren(...chosen.map((s, i) => h('li', {}, s.name, ' ',
    h('button', { class: 'btn ghost small', onclick: () => { if (i > 0) { [chosen[i - 1], chosen[i]] = [chosen[i], chosen[i - 1]]; drawOrder(); } } }, '↑'),
    h('button', { class: 'btn ghost small', onclick: () => { chosen.splice(i, 1); drawList(); drawOrder(); } }, '✕'))));
  const drawList = () => list.replaceChildren(...(sources.length ? sources.map((s) => h('label', { class: 'check' },
    h('input', { type: 'checkbox', checked: chosen.includes(s), onchange: (e) => { if (e.target.checked) chosen.push(s); else chosen.splice(chosen.indexOf(s), 1); drawOrder(); } }),
    h('span', {}, h('b', {}, s.name), h('small', { class: 'muted' }, ` ${s.where} · ${s.lick.bars} bars · ${s.lick.tempo} BPM · ${s.lick.tuning.name}`)))) : [h('p', { class: 'muted' }, 'Nothing to export yet — generate or save a lick first.')]));
  const run = async () => {
    if (!chosen.length) { toast('Select at least one lick or exercise', 'warn'); return; }
    const f = EXPORT_FORMATS[o.format];
    try {
      if (o.mode === 'join') {
        const ts = chosen[0].lick.timeSignature.join('/');
        if (chosen.some((c) => c.lick.timeSignature.join('/') !== ts)) throw new Error('Joined exports need the same time signature — export separately instead');
        const { bytes } = exportScore(chosen.length === 1 ? chosen[0].lick : chosen.map((c) => c.lick), o.format, { title: o.title });
        const p = await saveFile(bytes, `${o.title.replace(/[^A-Za-z0-9 _.-]+/g, ' ').trim() || 'export'}.${f.ext}`, [{ name: f.label, extensions: [f.ext] }]);
        if (p) toast(`Exported ${p.split(/[\\/]/).pop()}`, 'ok');
      } else {
        let n = 0;
        for (const c of chosen) {
          const { bytes } = exportScore(c.lick, o.format, { title: c.name });
          const p = await saveFile(bytes, `${c.name.replace(/[^A-Za-z0-9 _.-]+/g, ' ').trim()}.${f.ext}`, [{ name: f.label, extensions: [f.ext] }]);
          if (p) n++;
        }
        toast(`Exported ${n} file(s)`, 'ok');
      }
      app.lastFormat = o.format;
    } catch (e) { toast(e.message, 'bad'); }
  };
  el.append(
    h('header', { class: 'page-head' }, h('h1', {}, 'Guitar Pro Export'), h('p', { class: 'muted' }, 'Export licks and exercises with tuning, string and fret positions, durations and tuplets, tempo, time signature, pick strokes, hammer-ons/pull-offs, taps, slides, bends and vibrato. You choose the file name and where it is saved.')),
    h('div', { class: 'two-col wide-left' },
      card('1. Choose material', list),
      card('2. Options',
        field('Format', selectEl(Object.entries(EXPORT_FORMATS).map(([k, v]) => [k, v.label]), o.format, (v) => { o.format = v; })),
        field('Files', selectEl([['join', 'Join into one file (in the order below)'], ['separate', 'One file per lick']], o.mode, (v) => { o.mode = v; })),
        field('Title (joined file)', h('input', { type: 'text', value: o.title, oninput: (e) => { o.title = e.target.value; } })),
        h('h3', {}, 'Order'), order,
        h('button', { class: 'btn primary big', onclick: run }, '⇪ Export…'))),
    card('About the formats', h('ul', {},
      h('li', {}, h('b', {}, 'GP5'), ' is a native Guitar Pro file. Guitar Pro 5, 6, 7 and 8 open it directly (File → Open), as do TuxGuitar, MuseScore and Songsterr. Every build is checked by an independent GP5 parser (PyGuitarPro) and the alphaTab engine.'),
      h('li', {}, h('b', {}, 'MusicXML'), ' carries a TAB staff with string/fret, techniques and tuplets — Guitar Pro 7/8 import it via File → Import.'),
      h('li', {}, h('b', {}, 'MIDI'), ' is for DAWs. It keeps notes, timing, tempo and bends, but not string/fret positions.'),
      h('li', { class: 'muted' }, 'Guitar Pro 6 (.gpx) and 7/8 (.gp) native formats are not written directly; Guitar Pro 7/8 open .gp5 files and can re-save them as .gp.'))),
  );
  drawList();
  return { el };
}
