// Saved licks, scales, exercises, combinations and routines with folders, notes and import/export.
import { h, card, toast, modal, selectEl } from '../ui.js';
import { ITEM_TYPES } from '../../../src/core/library.js';
import { saveFile, openFile } from '../platform.js';
import { lickView } from '../lickview.js';

const OPEN_IN = { lick: 'licks', combo: 'multi', scale: 'scales', exercise: 'speed', routine: 'coach' };

export default function libraryPage(app) {
  const lib = app.library;
  const st = app.work.libraryUi || { folder: 'root', type: '', query: '', open: null };
  app.work.libraryUi = st;
  const el = h('div', { class: 'page' });
  const tree = h('div', { class: 'folder-tree' });
  const list = h('div', { class: 'item-list' });
  const preview = h('div');
  const commit = () => { app.store.saveNow(); draw(); };

  const drawTree = () => {
    const kids = (pid, depth) => lib.folders.filter((f) => f.parentId === pid).flatMap((f) => [
      h('div', { class: `folder${st.folder === f.id ? ' on' : ''}`, style: { paddingLeft: `${8 + depth * 14}px` }, onclick: () => { st.folder = f.id; draw(); } },
        `📁 ${f.name}`, h('small', { class: 'muted' }, ` ${lib.items.filter((i) => i.folderId === f.id).length}`)),
      ...kids(f.id, depth + 1)]);
    tree.replaceChildren(
      h('div', { class: `folder${st.folder === 'root' ? ' on' : ''}`, onclick: () => { st.folder = 'root'; draw(); } }, `📚 ${lib.folders.find((f) => f.id === 'root').name}`),
      h('div', { class: `folder${st.folder === '*' ? ' on' : ''}`, onclick: () => { st.folder = '*'; draw(); } }, '🔎 All items'),
      ...kids('root', 1),
      h('div', { class: 'row wrap' },
        h('button', { class: 'btn small', onclick: async () => { const r = await modal('New folder', [{ key: 'name', label: 'Name' }]); if (r?.name) { lib.createFolder(r.name, st.folder === '*' ? 'root' : st.folder); commit(); } } }, '+ Folder'),
        st.folder !== 'root' && st.folder !== '*' ? h('button', { class: 'btn small ghost', onclick: async () => { const f = lib.folders.find((x) => x.id === st.folder); const r = await modal('Rename folder', [{ key: 'name', label: 'Name', value: f.name }]); if (r?.name) { lib.renameFolder(f.id, r.name); commit(); } } }, 'Rename') : null,
        st.folder !== 'root' && st.folder !== '*' ? h('button', { class: 'btn small ghost', onclick: () => { lib.deleteFolder(st.folder); st.folder = 'root'; commit(); toast('Folder removed (its items moved up)'); } }, 'Delete') : null));
  };

  const openItem = (it) => {
    if (it.type === 'scale' && it.data?.userScale) { toast('Custom scale — choose it in any scale menu'); return; }
    const key = OPEN_IN[it.type];
    if (it.type === 'lick' || it.type === 'combo') app.work[key] = { opts: it.data.opts || app.work[key]?.opts, lick: it.data.lick };
    else if (it.type === 'scale' && it.data.opts) app.work.scales = it.data.opts;
    if (it.type === 'exercise') { app.go('speed', { lick: it.data.lick }); return; }
    app.go(key);
  };

  const drawList = () => {
    const items = lib.list({ folderId: st.folder === '*' ? undefined : st.folder, type: st.type || undefined, query: st.query || undefined });
    list.replaceChildren(...(items.length ? items.map((it) => h('div', { class: `item${st.open === it.id ? ' on' : ''}` },
      h('div', { class: 'item-main', onclick: () => { st.open = it.id; draw(); } },
        h('b', {}, it.name), h('small', { class: 'muted' }, ` ${ITEM_TYPES[it.type]} · ${new Date(it.updated).toLocaleString()}`),
        it.notes ? h('div', { class: 'muted small' }, it.notes) : null),
      h('div', { class: 'row' },
        h('button', { class: 'btn small primary', onclick: () => openItem(it) }, 'Open'),
        it.data?.lick ? h('button', { class: 'btn small', onclick: () => app.exportLicks([it.data.lick], it.name) }, 'Export') : null,
        h('button', { class: 'btn small ghost', onclick: async () => {
          const r = await modal('Edit', [{ key: 'name', label: 'Name', value: it.name }, { key: 'folderId', label: 'Folder', type: 'select', options: lib.folders.map((f) => [f.id, f.name]), value: it.folderId }, { key: 'notes', label: 'Notes', type: 'textarea', value: it.notes }]);
          if (r) { lib.update(it.id, r); commit(); }
        } }, 'Edit'),
        h('button', { class: 'btn small ghost', onclick: async () => { const ok = await modal(`Delete “${it.name}”?`, [], { okLabel: 'Delete' }); if (ok) { lib.remove(it.id); if (st.open === it.id) st.open = null; commit(); } } }, 'Delete'))))
      : [h('p', { class: 'muted' }, 'No items here yet. Use the 💾 Save buttons in any section.')]));
    preview.innerHTML = '';
    const it = st.open && lib.items.find((x) => x.id === st.open);
    if (it?.data?.lick) preview.append(lickView(app, it.data.lick, { compact: true }));
  };

  const draw = () => { drawTree(); drawList(); };
  const search = h('input', { type: 'search', placeholder: 'Search names, notes, tags', value: st.query, oninput: (e) => { st.query = e.target.value; drawList(); } });
  el.append(
    h('header', { class: 'page-head' }, h('h1', {}, 'Saved Licks & Exercises'), h('p', { class: 'muted' }, 'Everything is saved automatically to your computer, with a backup copy and crash recovery.')),
    h('div', { class: 'library' },
      card('Folders', tree),
      card(null,
        h('div', { class: 'row wrap' }, search, selectEl([['', 'All types'], ...Object.entries(ITEM_TYPES)], st.type, (v) => { st.type = v; drawList(); }),
          h('span', { class: 'grow' }),
          h('button', { class: 'btn small', onclick: async () => {
            const items = lib.list({ folderId: st.folder === '*' ? undefined : st.folder });
            if (!items.length) { toast('Nothing to export in this folder', 'warn'); return; }
            const bytes = new TextEncoder().encode(JSON.stringify(lib.exportItems(items.map((i) => i.id)), null, 1));
            const p = await saveFile(bytes, 'shred-master-bundle.shred', [{ name: 'Shred Master bundle', extensions: ['shred'] }]);
            if (p) toast(`Exported ${items.length} items`, 'ok');
          } }, 'Export folder'),
          h('button', { class: 'btn small', onclick: async () => {
            const f = await openFile([{ name: 'Shred Master bundle', extensions: ['shred', 'json'] }]);
            if (!f) return;
            try {
              const data = JSON.parse(new TextDecoder().decode(f.bytes));
              const added = lib.importBundle(data, st.folder === '*' ? 'root' : st.folder);
              commit(); toast(`Imported ${added.length} items`, 'ok');
            } catch (e) { toast(e.message, 'bad'); }
          } }, 'Import…')),
        list)),
    preview);
  draw();
  return { el };
}
