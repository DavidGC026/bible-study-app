/**
 * Estudio Bíblico — aplicación de escritorio (Electron).
 *
 * Por defecto abre https://bible.dvguzman.com (mismo stack que en el servidor
 * «completa»: API detrás de Cloudflare, sin PostgreSQL en el PC).
 *
 * Modo local (opcional): ESTUDIO_USE_LOCAL_SERVER=1 o USE_LOCAL_SERVER=1 en
 * /etc/estudio-biblico/desktop.conf — arranca /usr/bin/estudio-biblico en un puerto libre.
 */
const { app, BrowserWindow, dialog, session } = require('electron');

/**
 * Sesión aislada del navegador: no comparte caché con Brave/Firefox.
 * Si tras un despliegue la app sigue viendo UI vieja, sube el sufijo (p. ej. v2)
 * para forzar sesión nueva, o usa ESTUDIO_ELECTRON_PARTITION=persist:mi-particion
 */
const SESSION_PARTITION = process.env.ESTUDIO_ELECTRON_PARTITION || 'persist:estudio-biblico-v2';

let remoteDocumentNoCacheHooked = false;

/** Evita que Chromium reutilice un index.html en caché mientras el sitio ya sirve otro (misma URL). */
function hookRemoteMainDocumentNoCache() {
  if (remoteDocumentNoCacheHooked) return;
  remoteDocumentNoCacheHooked = true;
  const ses = session.fromPartition(SESSION_PARTITION);
  ses.webRequest.onBeforeSendHeaders((details, callback) => {
    if (details.resourceType === 'mainFrame') {
      callback({
        requestHeaders: {
          ...details.requestHeaders,
          'Cache-Control': 'no-cache',
          Pragma: 'no-cache',
        },
      });
      return;
    }
    callback({ requestHeaders: details.requestHeaders });
  });
}
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const net = require('net');
const http = require('http');

const CONFIG_PATH = '/etc/estudio-biblico/server.conf';
const DESKTOP_CONFIG_PATH = '/etc/estudio-biblico/desktop.conf';

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  // Segunda instancia: la primera ya tiene la ventana (o quedó colgada).
  console.error(
    'estudio-biblico-desktop: ya hay otra instancia en ejecución. Ciérrala o mata el proceso electron.',
  );
  app.quit();
  process.exit(0);
}

function hasGuiSession() {
  if (process.platform !== 'linux') return true;
  return !!(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
}
app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

let backendProc = null;
let mainWindow = null;
let serverPort = 0;
/** URL que carga la ventana (remota o http://127.0.0.1:puerto/) */
let appLoadUrl = '';
/** true si arrancamos el binario Go en esta sesión */
let startedLocalBackend = false;

function parseEnvFile(filePath) {
  const out = {};
  try {
    const text = fs.readFileSync(filePath, 'utf8');
    for (const line of text.split('\n')) {
      const t = line.trim();
      if (!t || t.startsWith('#')) continue;
      const i = t.indexOf('=');
      if (i === -1) continue;
      const k = t.slice(0, i).trim();
      let v = t.slice(i + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      out[k] = v;
    }
  } catch {
    /* opcional */
  }
  return out;
}

function desktopConfig() {
  if (!fs.existsSync(DESKTOP_CONFIG_PATH)) return {};
  return parseEnvFile(DESKTOP_CONFIG_PATH);
}

function useLocalServer() {
  const e = process.env.ESTUDIO_USE_LOCAL_SERVER;
  if (e === '1' || e === 'true') return true;
  if (e === '0' || e === 'false') return false;
  const c = desktopConfig();
  if (c.USE_LOCAL_SERVER === '1') return true;
  return false;
}

function remoteUrl() {
  if (process.env.ESTUDIO_REMOTE_URL) return process.env.ESTUDIO_REMOTE_URL.replace(/\/$/, '');
  const c = desktopConfig();
  if (c.REMOTE_URL) return String(c.REMOTE_URL).replace(/\/$/, '');
  return 'https://bible.dvguzman.com';
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const addr = s.address();
      const p = typeof addr === 'object' && addr ? addr.port : 0;
      s.close(() => resolve(p));
    });
    s.on('error', reject);
  });
}

function waitForServer(port, timeoutMs = 30000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tryOnce = () => {
      const req = http.get(`http://127.0.0.1:${port}/`, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() - start > timeoutMs) {
          reject(new Error('El servidor no respondió a tiempo'));
          return;
        }
        setTimeout(tryOnce, 200);
      });
    };
    tryOnce();
  });
}

function backendExecutable() {
  if (process.env.ESTUDIO_BACKEND_BIN) return process.env.ESTUDIO_BACKEND_BIN;
  return '/usr/bin/estudio-biblico';
}

function webRoot() {
  if (process.env.WEB_DIR) return process.env.WEB_DIR;
  return '/usr/share/estudio-biblico/web';
}

function dataDir() {
  const base = process.env.XDG_DATA_HOME || path.join(app.getPath('home'), '.local', 'share');
  return path.join(base, 'estudio-biblico');
}

async function startBackend(port) {
  const fileCfg = fs.existsSync(CONFIG_PATH) ? parseEnvFile(CONFIG_PATH) : {};
  const uploadDir = path.join(dataDir(), 'uploads');
  fs.mkdirSync(uploadDir, { recursive: true });

  const env = {
    ...process.env,
    PORT: String(port),
    WEB_DIR: webRoot(),
    UPLOAD_DIR: uploadDir,
  };
  if (fileCfg.DATABASE_URL) env.DATABASE_URL = fileCfg.DATABASE_URL;
  if (fileCfg.JWT_SECRET) env.JWT_SECRET = fileCfg.JWT_SECRET;

  const exe = backendExecutable();
  if (!fs.existsSync(exe)) {
    throw new Error(`No se encontró el servidor: ${exe}`);
  }

  backendProc = spawn(exe, [], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: false,
  });
  startedLocalBackend = true;

  backendProc.stderr?.on('data', (d) => {
    if (process.env.ESTUDIO_DEBUG) console.error(String(d));
  });
  backendProc.on('error', (err) => {
    console.error(err);
  });
  backendProc.on('exit', (code) => {
    backendProc = null;
    if (code !== 0 && code != null && mainWindow && !mainWindow.isDestroyed()) {
      dialog.showErrorBox(
        'Estudio Bíblico',
        `El servidor local se cerró (código ${code}). ¿PostgreSQL en marcha y base importada? Revisa /etc/estudio-biblico/server.conf`,
      );
    }
  });
}

function stopBackend() {
  if (backendProc && !backendProc.killed) {
    try {
      backendProc.kill('SIGTERM');
    } catch {
      /* */
    }
    backendProc = null;
  }
}

function defaultIconPath() {
  const candidates = [
    '/usr/share/pixmaps/estudio-biblico.png',
    '/usr/share/pixmaps/estudio-biblico.ico',
    '/usr/share/pixmaps/estudio-biblico.svg',
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {
      /* */
    }
  }
  return undefined;
}

function createWindow(url) {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: 'Estudio Bíblico',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      partition: SESSION_PARTITION,
    },
    icon: process.env.ESTUDIO_ICON || defaultIconPath(),
  });

  const u = url.endsWith('/') ? url : `${url}/`;

  mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL) => {
    console.error('[estudio-biblico-desktop] did-fail-load', errorCode, errorDescription, validatedURL);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      dialog.showMessageBoxSync(mainWindow, {
        type: 'error',
        title: 'Estudio Bíblico',
        message: 'No se pudo cargar la página',
        detail: `${validatedURL}\n\n${errorDescription} (código ${errorCode})\n\nComprueba la conexión a internet.`,
      });
    }
  });

  mainWindow.loadURL(u).catch((err) => {
    console.error('[estudio-biblico-desktop] loadURL', err);
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());
  // Si la carga falla, ready-to-show puede no dispararse; forzar ventana visible
  setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
      mainWindow.show();
    }
  }, 5000);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  if (!hasGuiSession()) {
    const msg =
      'No hay sesión gráfica (DISPLAY / WAYLAND_DISPLAY). Ejecuta estudio-biblico-desktop desde el escritorio (no por SSH sin -X).';
    console.error(`[estudio-biblico-desktop] ${msg}`);
    try {
      dialog.showErrorBox('Estudio Bíblico', msg);
    } catch {
      /* */
    }
    app.quit();
    return;
  }

  const local = useLocalServer();
  const rem = remoteUrl();
  console.error(
    `[estudio-biblico-desktop] modo=${local ? 'local (PostgreSQL en esta máquina)' : 'remoto'} url=${local ? '(servidor local)' : rem}`,
  );

  try {
    if (local) {
      serverPort = await getFreePort();
      await startBackend(serverPort);
      await waitForServer(serverPort);
      appLoadUrl = `http://127.0.0.1:${serverPort}/`;
    } else {
      hookRemoteMainDocumentNoCache();
      appLoadUrl = `${rem}/`;
    }
    createWindow(appLoadUrl);
  } catch (e) {
    console.error('[estudio-biblico-desktop]', e);
    dialog.showErrorBox('Estudio Bíblico', e.message || String(e));
    app.quit();
    return;
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0 && appLoadUrl) {
      createWindow(appLoadUrl);
    }
  });
});

app.on('window-all-closed', () => {
  if (startedLocalBackend) stopBackend();
  app.quit();
});

app.on('before-quit', () => {
  if (startedLocalBackend) stopBackend();
});
