// Bridges the renderer to Electron (preload API) or falls back to browser equivalents.
import { localStorageAdapter } from '../../src/core/library.js';

const api = globalThis.shredApi;
export const isDesktop = !!api;

export const storageAdapter = api ? api.storage : localStorageAdapter();

/** Save bytes with a native "Save As" dialog (rename + choose location). Returns path or null. */
export async function saveFile(bytes, defaultName, filters) {
  if (api) return api.saveFile(bytes, defaultName, filters);
  const blob = new Blob([bytes]);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = defaultName;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  return defaultName;
}

/** Open a file; returns { name, bytes } or null. */
export async function openFile(filters) {
  if (api) return api.openFile(filters);
  return new Promise((resolve) => {
    const i = document.createElement('input');
    i.type = 'file';
    if (filters?.length) i.accept = filters.flatMap((f) => f.extensions.map((e) => `.${e}`)).join(',');
    i.onchange = async () => {
      const f = i.files[0];
      if (!f) return resolve(null);
      resolve({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
    };
    i.click();
  });
}

/** Optional local LLM (e.g. Ollama). Routed through the main process on desktop. */
export async function askLocalLLM(endpoint, model, prompt) {
  if (api?.askLLM) return api.askLLM(endpoint, model, prompt);
  const r = await fetch(`${endpoint.replace(/\/$/, '')}/api/generate`, { method: 'POST', body: JSON.stringify({ model, prompt, stream: false }) });
  if (!r.ok) throw new Error(`LLM error ${r.status}`);
  return (await r.json()).response;
}

export function onBeforeQuit(fn) {
  if (api?.onBeforeQuit) api.onBeforeQuit(fn);
  globalThis.addEventListener('beforeunload', fn);
}

export function dataLocation() { return api?.dataDir || 'Browser storage'; }
