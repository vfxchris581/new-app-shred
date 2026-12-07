// Application shell: navigation, shared state, persistence, save & export actions.
import { h, toast, modal } from './ui.js';
import { Store } from '../../src/core/library.js';
import { storageAdapter, saveFile, onBeforeQuit, isDesktop } from './platform.js';
import { exportScore, EXPORT_FORMATS } from '../../src/export/index.js';
import { registerUserScale } from '../../src/core/scales.js';
import { engine } from './audio.js';
import { InputEngine } from './input.js';

const SECTIONS = [
  ['home', 'Home Dashboard', '⌂'],
  ['scales', 'Scale Generator', '♯'],
  ['licks', 'AI Lick Generator', '⚡'],
  ['multi', 'Multi-Scale Generator', '⧉'],
  ['explorer', 'Fretboard Explorer', '▦'],
  ['speed', 'Picking Speed Trainer', '⏱'],
  ['technique', 'Technique Trainer', '✋'],
  ['coach', 'AI Practice Coach', '◎'],
  ['export', 'Guitar Pro Export', '⇪'],
  ['library', 'Saved Licks & Exercises', '★'],
  ['settings', 'Settings', '⚙'],
];

const DEFAULT_SETTINGS = {
  tuning: 'standard', customTuning: null, frets: 24, labelMode: 'note', tone: 'lead', volume: 0.8, clickVolume: 0.6,
  metronomeWithPlayback: false, latencyMs: 0, inputDevice: null, inputChannel: 0,
  llmEnabled: false, llmEndpoint: 'http://localhost:11434', llmModel: 'llama3.1',
  key: 'E', style: 'neoclassical', difficulty: 3, tempo: 120,
};

class App {
  constructor() {
    this.store = new Store(storageAdapter);
    const { library, recovery, recoveredFromBackup } = this.store.load();
    this.library = library;
    this.settings = { ...DEFAULT_SETTINGS, ...(library.settings || {}) };
    this.library.settings = this.settings;
    for (const s of library.items.filter((i) => i.type === 'scale' && i.data?.userScale)) {
      try { registerUserScale(s.data.userScale); } catch { /* ignore */ }
    }
    this.pages = {};
    this.current = null;
    this.work = {}; // unsaved working state per section (journaled for crash recovery)
    this.input = new InputEngine(engine);
    engine.setVolume(this.settings.volume);
    engine.setClickVolume(this.settings.clickVolume);
    engine.tone = this.settings.tone;
    this.recovery = recovery;
    if (recoveredFromBackup) setTimeout(() => toast('Library restored from backup after a damaged save.', 'warn'), 800);
    setInterval(() => this.store.journal({ section: this.current, work: this.work }), 5000);
    onBeforeQuit(() => { this.store.journal({ section: this.current, work: this.work }); this.store.close(); });
  }

  mount(root) {
    this.nav = h('nav', { class: 'sidebar', 'aria-label': 'Sections' },
      h('div', { class: 'brand' }, h('span', { class: 'logo' }, '⚡'), h('div', {}, h('b', {}, 'SHRED MASTER'), h('small', {}, 'AI guitar training studio'))),
      SECTIONS.map(([id, label, icon]) => h('button', { class: 'nav-item', 'data-id': id, onclick: () => this.go(id) }, h('span', { class: 'nav-icon' }, icon), label)),
      h('div', { class: 'sidebar-foot muted' }, isDesktop ? 'Desktop' : 'Browser preview', ' · v0.1'));
    this.main = h('main', { class: 'content', id: 'content' });
    root.replaceChildren(this.nav, this.main);
    document.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); this.pages[this.current]?.save?.(); }
    });
    this.go(this.recovery?.state?.section || 'home');
    if (this.recovery?.state?.work && Object.keys(this.recovery.state.work).length) {
      modal('Recover unsaved work?', [], { okLabel: 'Recover', body: h('p', {}, `Shred Master didn't close cleanly last time (${new Date(this.recovery.at).toLocaleString()}). Restore the licks and settings you were working on?`) })
        .then((ok) => {
          if (ok) { this.work = this.recovery.state.work; this.rerender(); toast('Work restored'); }
        });
    }
  }

  async go(id, params) {
    engine.stop();
    this.current = id;
    for (const b of this.nav.querySelectorAll('.nav-item')) b.classList.toggle('active', b.dataset.id === id);
    const mod = await import(`./sections/${id}.js`);
    this.main.innerHTML = '';
    const page = mod.default(this, params);
    this.pages[id] = page;
    this.main.appendChild(page.el || page);
    this.main.scrollTop = 0;
  }

  rerender() { this.go(this.current); }

  persist() { this.library.settings = this.settings; this.store.touch(); }

  setSetting(k, v) { this.settings[k] = v; this.persist(); }

  /** SAVE button handler shared by every section. */
  async saveItem(type, defaultName, data) {
    const folders = this.library.folders.map((f) => [f.id, f.name]);
    const r = await modal(`Save ${type}`, [
      { key: 'name', label: 'Name', value: defaultName },
      { key: 'folderId', label: 'Folder', type: 'select', options: folders, value: this.lastFolder || 'root' },
      { key: 'notes', label: 'Notes', type: 'textarea', value: '' },
    ], { okLabel: 'Save' });
    if (!r || !r.name.trim()) return null;
    this.lastFolder = r.folderId;
    const it = this.library.save({ type, name: r.name, folderId: r.folderId, notes: r.notes, data });
    this.store.saveNow();
    toast(`Saved “${it.name}”`, 'ok');
    return it;
  }

  /** Export a lick / list of licks: choose format, then a native Save As dialog (rename + location). */
  async exportLicks(licks, defaultTitle) {
    const r = await modal('Export', [
      { key: 'title', label: 'Title', value: defaultTitle || licks[0]?.title || 'Shred lick' },
      { key: 'format', label: 'Format', type: 'select', options: Object.entries(EXPORT_FORMATS).map(([k, v]) => [k, v.label]), value: this.lastFormat || 'gp5' },
    ], { okLabel: 'Export…' });
    if (!r) return;
    this.lastFormat = r.format;
    try {
      const input = licks.length === 1 ? licks[0] : licks;
      const { bytes, ext } = exportScore(input, r.format, { title: r.title });
      const safe = r.title.replace(/[^A-Za-z0-9 _.-]+/g, ' ').trim() || 'lick';
      const path = await saveFile(bytes, `${safe}.${ext}`, [{ name: EXPORT_FORMATS[r.format].label, extensions: [ext] }]);
      if (path) toast(`Exported ${path.split(/[\\/]/).pop()}`, 'ok');
    } catch (e) {
      toast(`Export failed: ${e.message}`, 'bad');
    }
  }
}

export const app = new App();
app.mount(document.getElementById('app'));
globalThis.__app = app;
