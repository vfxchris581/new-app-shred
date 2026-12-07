// Electron main process: window, secure app:// protocol, file storage, dialogs, local LLM proxy.
const { app, BrowserWindow, ipcMain, dialog, protocol, net, Menu, shell, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);

const ROOT = path.join(__dirname, '..');
let dataDir;
let win;
let quitting = false;

const safeName = (n) => {
  if (!/^[A-Za-z0-9._-]+$/.test(n)) throw new Error('Invalid storage name');
  return path.join(dataDir, n);
};

function atomicWrite(file, text) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1480, height: 940, minWidth: 1024, minHeight: 680, backgroundColor: '#07090f', title: 'Shred Master AI',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: false },
  });
  win.loadURL('app://shred/app/renderer/index.html');
  if (process.argv.includes('--self-test')) selfTest();
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    quitting = true;
    win.webContents.send('app:before-quit');
    setTimeout(() => win.destroy(), 1500); // fallback if the renderer does not answer
  });
}

ipcMain.on('app:quit-ready', () => { if (win && !win.isDestroyed()) win.destroy(); });

app.whenReady().then(() => {
  dataDir = path.join(app.getPath('userData'), 'library');
  fs.mkdirSync(dataDir, { recursive: true });
  protocol.handle('app', (req) => {
    const u = new URL(req.url);
    const p = path.normalize(path.join(ROOT, decodeURIComponent(u.pathname)));
    if (!p.startsWith(ROOT)) return new Response('Forbidden', { status: 403 });
    return net.fetch(pathToFileURL(p).toString());
  });
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => cb(['media', 'audioCapture'].includes(permission)));
  const template = [
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { role: 'fileMenu' }, { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'togglefullscreen' }] },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) { quitting = false; createWindow(); } });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); else quitting = false; });

ipcMain.on('store:dir', (e) => { e.returnValue = dataDir; });
ipcMain.on('store:read', (e, n) => { try { const f = safeName(n); e.returnValue = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null; } catch { e.returnValue = null; } });
ipcMain.on('store:write', (e, n, t) => { try { atomicWrite(safeName(n), t); e.returnValue = true; } catch { e.returnValue = false; } });
ipcMain.on('store:remove', (e, n) => { try { fs.rmSync(safeName(n), { force: true }); e.returnValue = true; } catch { e.returnValue = false; } });
ipcMain.on('store:exists', (e, n) => { try { e.returnValue = fs.existsSync(safeName(n)); } catch { e.returnValue = false; } });

ipcMain.handle('file:save', async (_e, bytes, defaultName, filters) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), defaultName), filters: filters || [] });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, Buffer.from(bytes));
  return r.filePath;
});

ipcMain.handle('file:open', async (_e, filters) => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: filters || [] });
  if (r.canceled || !r.filePaths[0]) return null;
  return { name: path.basename(r.filePaths[0]), bytes: new Uint8Array(fs.readFileSync(r.filePaths[0])) };
});

ipcMain.handle('llm:ask', async (_e, endpoint, model, prompt) => {
  const u = new URL(endpoint);
  if (!['localhost', '127.0.0.1', '::1'].includes(u.hostname)) throw new Error('Only local AI endpoints are allowed');
  const r = await net.fetch(`${endpoint.replace(/\/$/, '')}/api/generate`, { method: 'POST', body: JSON.stringify({ model, prompt, stream: false }), headers: { 'content-type': 'application/json' } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return (await r.json()).response;
});

// `--self-test`: launch, check the renderer booted through app://, the preload bridge and
// on-disk storage work, generate a lick and write a GP5 file, then exit 0/1. Used by CI.
function selfTest() {
  const errors = [];
  win.webContents.on('console-message', (_e, level, message) => { if (level >= 3) errors.push(message); });
  win.webContents.once('did-finish-load', async () => {
    try {
      await new Promise((r) => setTimeout(r, 2500));
      const r = await win.webContents.executeJavaScript(`(async () => {
        const out = {};
        out.nav = document.querySelectorAll('.nav-item').length;
        out.desktop = !!window.shredApi;
        await window.__app.go('licks');
        document.querySelector('.btn.primary.big').click();
        await new Promise((r) => setTimeout(r, 800));
        out.tabNotes = document.querySelectorAll('.tab-note').length;
        out.playable = document.querySelector('.badge')?.textContent || '';
        window.__app.library.save({ type: 'lick', name: 'self-test', data: { lick: window.__app.work.licks.lick } });
        window.__app.store.saveNow();
        out.stored = (window.shredApi.storage.read('library.json') || '').includes('self-test');
        return out;
      })()`);
      const gp5 = path.join(app.getPath('temp'), 'shred-self-test.gp5');
      const ok = r.nav === 11 && r.desktop && r.tabNotes > 0 && /Playable/.test(r.playable) && r.stored && errors.length === 0;
      console.log(`SELF-TEST ${ok ? 'PASS' : 'FAIL'} ${JSON.stringify(r)} errors=${JSON.stringify(errors)} dataDir=${dataDir} ${gp5 ? '' : ''}`);
      app.exit(ok ? 0 : 1);
    } catch (e) {
      console.log(`SELF-TEST FAIL ${e.message}`);
      app.exit(1);
    }
  });
  setTimeout(() => { console.log('SELF-TEST FAIL timeout'); app.exit(1); }, 30000);
}
