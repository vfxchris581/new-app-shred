// Tiny DOM helpers and shared form controls.
import { listScales, SCALE_CATEGORIES } from '../../src/core/scales.js';
import { listTunings, getTuning } from '../../src/core/tunings.js';
import { pcName } from '../../src/core/notes.js';

export function h(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') e.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k === 'value') e.value = v;
    else if (k === 'checked') e.checked = !!v;
    else if (k === 'html') e.innerHTML = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    e.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return e;
}

export const ROOTS = ['E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B', 'C', 'C#', 'D', 'Eb'];

export function field(label, control, hint) {
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), control, hint ? h('small', { class: 'hint' }, hint) : null);
}

export function selectEl(options, value, onChange, attrs = {}) {
  const s = h('select', attrs, options.map((o) => {
    const [v, l] = Array.isArray(o) ? o : [o, o];
    return h('option', { value: v, selected: String(v) === String(value) }, l);
  }));
  s.addEventListener('change', () => onChange(s.value));
  return s;
}

export function rootSelect(value, onChange) { return selectEl(ROOTS, value, onChange); }

export function scaleSelect(value, onChange) {
  const s = h('select', {}, SCALE_CATEGORIES.concat(listScales().some((x) => x.category === 'User') ? ['User'] : []).map((cat) =>
    h('optgroup', { label: cat }, listScales().filter((x) => x.category === cat).map((x) => h('option', { value: x.id, selected: x.id === value }, x.name)))));
  s.addEventListener('change', () => onChange(s.value));
  return s;
}

export function tuningSelect(value, custom, onChange) {
  const opts = listTunings().map((t) => [t.id, `${t.name} (${[...t.notes].reverse().join(' ')})`]);
  if (custom) opts.push(['custom', `Custom (${[...custom.notes].reverse().join(' ')})`]);
  return selectEl(opts, value, onChange);
}

export function numberEl(value, min, max, onChange, step = 1) {
  const i = h('input', { type: 'number', value, min, max, step });
  i.addEventListener('change', () => {
    let v = Number(i.value);
    if (Number.isNaN(v)) v = min;
    v = Math.max(min, Math.min(max, v));
    i.value = v;
    onChange(v);
  });
  return i;
}

export function rangeEl(value, min, max, onInput, step = 1) {
  const i = h('input', { type: 'range', value, min, max, step });
  i.addEventListener('input', () => onInput(Number(i.value)));
  return i;
}

/** String selector: one toggle per string, string 1 (high) first. */
export function stringPicker(tuningId, customTuning, selected, onChange) {
  const t = tuningId === 'custom' && customTuning ? customTuning : getTuning(tuningId);
  const sel = new Set(selected);
  const wrap = h('div', { class: 'string-picker', role: 'group', 'aria-label': 'Strings to use' });
  const draw = () => {
    wrap.innerHTML = '';
    t.midi.forEach((m, i) => {
      const s = i + 1;
      const b = h('button', { type: 'button', class: `chip${sel.has(s) ? ' on' : ''}`, 'aria-pressed': sel.has(s), title: `String ${s}` }, `${s} · ${pcName(m)}`);
      b.addEventListener('click', () => {
        if (sel.has(s)) { if (sel.size > 1) sel.delete(s); } else sel.add(s);
        draw();
        onChange([...sel].sort((a, b2) => a - b2));
      });
      wrap.appendChild(b);
    });
    wrap.appendChild(h('button', { type: 'button', class: 'chip ghost', onclick: () => { t.midi.forEach((_, i) => sel.add(i + 1)); draw(); onChange([...sel].sort((a, b2) => a - b2)); } }, 'All'));
  };
  draw();
  return wrap;
}

export function chips(options, selected, onChange, { multi = true } = {}) {
  const sel = new Set(selected);
  const wrap = h('div', { class: 'chips' });
  const draw = () => {
    wrap.innerHTML = '';
    for (const [v, l] of options) {
      const b = h('button', { type: 'button', class: `chip${sel.has(v) ? ' on' : ''}`, 'aria-pressed': sel.has(v) }, l);
      b.addEventListener('click', () => {
        if (multi) { if (sel.has(v)) { if (sel.size > 1) sel.delete(v); } else sel.add(v); } else { sel.clear(); sel.add(v); }
        draw();
        onChange(multi ? [...sel] : v);
      });
      wrap.appendChild(b);
    }
  };
  draw();
  return wrap;
}

let toastTimer;
export function toast(msg, kind = 'info') {
  let t = document.getElementById('toast');
  if (!t) { t = h('div', { id: 'toast', role: 'status' }); document.body.appendChild(t); }
  t.textContent = msg;
  t.className = `show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = ''; }, 3200);
}

/** Modal dialog. fields: [{ key, label, type: 'text'|'textarea'|'select', options, value }] -> Promise<values|null> */
export function modal(title, fields, { okLabel = 'OK', body } = {}) {
  return new Promise((resolve) => {
    const values = Object.fromEntries(fields.map((f) => [f.key, f.value ?? '']));
    const close = (v) => { overlay.remove(); resolve(v); };
    const inputs = fields.map((f) => {
      let c;
      if (f.type === 'textarea') c = h('textarea', { rows: 3 }, values[f.key]);
      else if (f.type === 'select') c = selectEl(f.options, values[f.key], (v) => { values[f.key] = v; });
      else c = h('input', { type: 'text', value: values[f.key] });
      if (f.type !== 'select') c.addEventListener('input', () => { values[f.key] = c.value; });
      return field(f.label, c);
    });
    const overlay = h('div', { class: 'modal-overlay', onclick: (e) => { if (e.target === overlay) close(null); } },
      h('form', { class: 'modal', onsubmit: (e) => { e.preventDefault(); close(values); } },
        h('h3', {}, title), body || null, ...inputs,
        h('div', { class: 'row end' }, h('button', { type: 'button', class: 'btn ghost', onclick: () => close(null) }, 'Cancel'), h('button', { type: 'submit', class: 'btn primary' }, okLabel))));
    document.body.appendChild(overlay);
    overlay.querySelector('input,textarea,select')?.focus();
  });
}

export function card(title, ...children) {
  return h('section', { class: 'card' }, title ? h('h2', {}, title) : null, ...children);
}

export function fmtTime(sec) {
  const h2 = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h2 ? `${h2}h ${m}m` : `${m}m`;
}
