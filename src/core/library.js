// Save / organisation system with folders, autosave and crash recovery.
// Storage goes through an adapter { read(name) -> string|null, write(name, text), remove(name), exists(name) }
// so the same logic runs against the real file system (Electron main process) and in tests.

export const ITEM_TYPES = {
  lick: 'Lick', scale: 'Scale pattern', exercise: 'Exercise', combo: 'Scale combination',
  routine: 'Practice routine', session: 'Practice session',
};

const uid = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

export class Library {
  constructor(data) {
    const d = data || {};
    this.version = 1;
    this.folders = d.folders || [{ id: 'root', name: 'My Library', parentId: null }];
    this.items = d.items || [];
    this.sessions = d.sessions || [];
    this.settings = d.settings || {};
  }

  static fromJSON(text) {
    const d = JSON.parse(text);
    if (d.format !== 'shred-master-library') throw new Error('Not a Shred Master library file');
    return new Library(d);
  }

  toJSON() {
    return { format: 'shred-master-library', version: this.version, savedAt: new Date().toISOString(), folders: this.folders, items: this.items, sessions: this.sessions, settings: this.settings };
  }

  createFolder(name, parentId = 'root') {
    if (!name?.trim()) throw new Error('Folder name required');
    if (!this.folders.some((f) => f.id === parentId)) throw new Error('Parent folder not found');
    const f = { id: uid(), name: name.trim(), parentId };
    this.folders.push(f);
    return f;
  }

  renameFolder(id, name) {
    const f = this.folders.find((x) => x.id === id);
    if (!f) throw new Error('Folder not found');
    f.name = name.trim();
    return f;
  }

  /** Delete a folder; its items and sub-folders move to the parent. */
  deleteFolder(id) {
    if (id === 'root') throw new Error('Cannot delete the root folder');
    const f = this.folders.find((x) => x.id === id);
    if (!f) throw new Error('Folder not found');
    for (const it of this.items) if (it.folderId === id) it.folderId = f.parentId;
    for (const sub of this.folders) if (sub.parentId === id) sub.parentId = f.parentId;
    this.folders = this.folders.filter((x) => x.id !== id);
  }

  save({ type, name, data, folderId = 'root', notes = '', tags = [] }) {
    if (!ITEM_TYPES[type]) throw new Error(`Unknown item type ${type}`);
    if (!name?.trim()) throw new Error('Name required');
    if (!this.folders.some((f) => f.id === folderId)) throw new Error('Folder not found');
    const now = new Date().toISOString();
    const it = { id: uid(), type, name: name.trim(), folderId, notes, tags, data: structuredClone(data), created: now, updated: now };
    this.items.push(it);
    return it;
  }

  update(id, patch) {
    const it = this.get(id);
    for (const k of ['name', 'notes', 'tags', 'folderId', 'data']) if (patch[k] !== undefined) it[k] = k === 'data' ? structuredClone(patch[k]) : patch[k];
    if (patch.folderId && !this.folders.some((f) => f.id === patch.folderId)) throw new Error('Folder not found');
    it.updated = new Date().toISOString();
    return it;
  }

  get(id) {
    const it = this.items.find((x) => x.id === id);
    if (!it) throw new Error('Item not found');
    return it;
  }

  remove(id) { this.items = this.items.filter((x) => x.id !== id); }

  list({ folderId, type, query } = {}) {
    const q = query?.toLowerCase();
    return this.items.filter((it) => (!folderId || it.folderId === folderId) && (!type || it.type === type)
      && (!q || it.name.toLowerCase().includes(q) || it.notes.toLowerCase().includes(q) || it.tags.some((t) => t.toLowerCase().includes(q))))
      .sort((a, b) => b.updated.localeCompare(a.updated));
  }

  addSession(s) { this.sessions.push({ id: uid(), date: new Date().toISOString(), ...s }); }

  /** Export a subset as a standalone bundle that can be imported elsewhere. */
  exportItems(ids) {
    return { format: 'shred-master-bundle', version: 1, items: ids.map((id) => structuredClone(this.get(id))) };
  }

  importBundle(bundle, folderId = 'root') {
    if (bundle?.format !== 'shred-master-bundle') throw new Error('Not a Shred Master bundle');
    return bundle.items.map((it) => this.save({ ...it, folderId }));
  }
}

/**
 * Persistent store with atomic writes, a rolling backup, debounced autosave of the library
 * and a crash-recovery journal for unsaved work.
 */
export class Store {
  constructor(adapter, { debounceMs = 800 } = {}) {
    this.a = adapter;
    this.debounceMs = debounceMs;
    this.timer = null;
    this.library = null;
  }

  load() {
    let text = this.a.read('library.json');
    let recoveredFromBackup = false;
    if (text) {
      try { this.library = Library.fromJSON(text); } catch { text = null; }
    }
    if (!this.library) {
      const bak = this.a.read('library.backup.json');
      if (bak) {
        try { this.library = Library.fromJSON(bak); recoveredFromBackup = true; } catch { /* ignore */ }
      }
    }
    if (!this.library) this.library = new Library();
    // Crash detection: the lock file exists only while the app is running.
    const crashed = this.a.exists('session.lock');
    const journal = this.a.read('autosave.json');
    let recovery = null;
    if (crashed && journal) {
      try { recovery = JSON.parse(journal); } catch { recovery = null; }
    }
    this.a.write('session.lock', String(Date.now()));
    return { library: this.library, recovery, recoveredFromBackup, crashed };
  }

  saveNow() {
    const prev = this.a.read('library.json');
    if (prev) this.a.write('library.backup.json', prev);
    this.a.write('library.json', JSON.stringify(this.library.toJSON()));
  }

  /** Schedule a debounced save (call after every change). */
  touch() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.saveNow(), this.debounceMs);
  }

  /** Journal the current unsaved workspace (current lick, settings, open page...). */
  journal(state) {
    this.a.write('autosave.json', JSON.stringify({ at: new Date().toISOString(), state }));
  }

  /** Clean shutdown: flush and remove the lock so the next start does not offer recovery. */
  close() {
    clearTimeout(this.timer);
    this.saveNow();
    this.a.remove('session.lock');
  }
}

/** In-memory adapter (tests / browser preview). */
export function memoryAdapter(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    read: (n) => (m.has(n) ? m.get(n) : null),
    write: (n, t) => { m.set(n, t); },
    remove: (n) => { m.delete(n); },
    exists: (n) => m.has(n),
    _map: m,
  };
}

/** localStorage adapter for running the UI in a plain browser. */
export function localStorageAdapter(prefix = 'shredmaster:') {
  const ls = globalThis.localStorage;
  return {
    read: (n) => { try { return ls.getItem(prefix + n); } catch { return null; } },
    write: (n, t) => { try { ls.setItem(prefix + n, t); } catch { /* quota */ } },
    remove: (n) => { try { ls.removeItem(prefix + n); } catch { /* ignore */ } },
    exists: (n) => { try { return ls.getItem(prefix + n) !== null; } catch { return false; } },
  };
}
