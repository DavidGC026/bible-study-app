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
 * Forzar a Chromium a usar el resolver DNS del sistema.
 * El "AsyncDNS" interno a veces falla con ERR_NAME_NOT_RESOLVED (-105) en Linux
 * con systemd-resolved (127.0.0.53). También deshabilitamos QUIC porque algunos
 * túneles Cloudflare lo cierran y eso fuerza un fallback lento.
 */
app.commandLine.appendSwitch('disable-features', 'AsyncDns,UseDnsHttpsSvcb');
app.commandLine.appendSwitch('disable-quic');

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
const url = require('url');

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

/**
 * Carpeta del frontend empaquetado dentro del .deb (extraResources).
 * En desarrollo (npm start), usamos `../frontend/dist-desktop` como fallback.
 */
function packagedWebRoot() {
  if (process.env.ESTUDIO_WEB_DIR) return process.env.ESTUDIO_WEB_DIR;
  const candidates = [
    path.join(process.resourcesPath || '', 'web'),
    path.join(__dirname, '..', 'frontend', 'dist-desktop'),
    path.join(__dirname, '..', 'frontend', 'dist'),
  ];
  for (const p of candidates) {
    try {
      if (p && fs.existsSync(path.join(p, 'index.html'))) return p;
    } catch {
      /* */
    }
  }
  return null;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js':   'application/javascript; charset=utf-8',
  '.mjs':  'application/javascript; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg':  'image/svg+xml',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif':  'image/gif',
  '.webp': 'image/webp',
  '.ico':  'image/x-icon',
  '.woff': 'font/woff',
  '.woff2':'font/woff2',
  '.ttf':  'font/ttf',
  '.txt':  'text/plain; charset=utf-8',
};

let staticServer = null;
let staticPort = 0;

/**
 * Puerto estable para el mini-server local.
 *
 * Importante: Chromium aísla `localStorage`, IndexedDB y caches por origen completo
 * (esquema + host + puerto). Si el puerto cambiara entre arranques, el usuario
 * perdería su sesión y sus datos offline. Por eso fijamos el puerto y lo persistimos.
 */
const STATIC_PORT_BASE = 38617;
const STATIC_PORT_RANGE = 100;

function desktopStateFile() {
  try {
    return path.join(app.getPath('userData'), 'desktop.json');
  } catch {
    return null;
  }
}

function readDesktopState() {
  const f = desktopStateFile();
  if (!f) return {};
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return {};
  }
}

function writeDesktopState(patch) {
  const f = desktopStateFile();
  if (!f) return;
  try {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const cur = readDesktopState();
    fs.writeFileSync(f, JSON.stringify({ ...cur, ...patch }, null, 2), 'utf8');
  } catch (e) {
    console.error('[estudio-biblico-desktop] no se pudo guardar desktop.json:', e.message);
  }
}

function preferredStaticPort() {
  if (process.env.ESTUDIO_STATIC_PORT) {
    const v = Number(process.env.ESTUDIO_STATIC_PORT);
    if (Number.isInteger(v) && v > 0 && v < 65536) return v;
  }
  const c = desktopConfig();
  if (c.STATIC_PORT) {
    const v = Number(c.STATIC_PORT);
    if (Number.isInteger(v) && v > 0 && v < 65536) return v;
  }
  const saved = readDesktopState().static_port;
  if (Number.isInteger(saved) && saved > 0 && saved < 65536) return saved;
  return STATIC_PORT_BASE;
}

function buildPortCandidates() {
  const first = preferredStaticPort();
  const range = [];
  for (let i = 0; i < STATIC_PORT_RANGE; i += 1) range.push(STATIC_PORT_BASE + i);
  // El puerto preferido va primero, luego el rango sin duplicados.
  const seen = new Set([first]);
  const out = [first];
  for (const p of range) {
    if (!seen.has(p)) { seen.add(p); out.push(p); }
  }
  return out;
}

function buildStaticHandler(rootDir) {
  return (req, res) => {
    try {
      const parsed = url.parse(req.url || '/');
      let pathname = decodeURIComponent(parsed.pathname || '/');
      if (pathname.includes('..')) {
        res.writeHead(403); res.end('forbidden'); return;
      }
      if (pathname === '/' || pathname === '') pathname = '/index.html';

      let filePath = path.join(rootDir, pathname);
      if (!filePath.startsWith(rootDir)) {
        res.writeHead(403); res.end('forbidden'); return;
      }
      let stat = null;
      try { stat = fs.statSync(filePath); } catch { stat = null; }
      if (!stat || stat.isDirectory()) {
        // SPA fallback (cualquier ruta no encontrada → index.html)
        filePath = path.join(rootDir, 'index.html');
        try { stat = fs.statSync(filePath); } catch { stat = null; }
      }
      if (!stat) {
        res.writeHead(404); res.end('not found'); return;
      }
      const ext = path.extname(filePath).toLowerCase();
      const ctype = MIME[ext] || 'application/octet-stream';
      const headers = { 'Content-Type': ctype, 'Content-Length': stat.size };
      if (ext === '.html' || filePath.endsWith('sw.js')) {
        headers['Cache-Control'] = 'no-cache';
      } else {
        headers['Cache-Control'] = 'public, max-age=31536000, immutable';
      }
      res.writeHead(200, headers);
      fs.createReadStream(filePath).pipe(res);
    } catch (e) {
      res.writeHead(500); res.end(String(e && e.message || e));
    }
  };
}

/** Intenta arrancar `server` en `port`. Resuelve `true` si lo consigue, `false` si EADDRINUSE/EACCES. */
function tryListen(server, port) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.removeListener('listening', onListening);
      if (err && (err.code === 'EADDRINUSE' || err.code === 'EACCES')) {
        resolve(false);
      } else {
        reject(err);
      }
    };
    const onListening = () => {
      server.removeListener('error', onError);
      resolve(true);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, '127.0.0.1');
  });
}

/** Sirve el frontend empaquetado en http://127.0.0.1:PUERTO_FIJO con SPA fallback a index.html. */
async function startStaticServer(rootDir) {
  const candidates = buildPortCandidates();
  for (const port of candidates) {
    const server = http.createServer(buildStaticHandler(rootDir));
    let ok = false;
    try {
      ok = await tryListen(server, port);
    } catch (e) {
      try { server.close(); } catch { /* */ }
      throw e;
    }
    if (ok) {
      staticServer = server;
      staticPort = port;
      const prev = readDesktopState().static_port;
      if (prev !== port) writeDesktopState({ static_port: port });
      return port;
    }
    try { server.close(); } catch { /* */ }
  }
  throw new Error(
    `No se pudo encontrar un puerto libre para el servidor local (probados ${candidates.length} puertos desde ${STATIC_PORT_BASE}).`,
  );
}

function stopStaticServer() {
  if (staticServer) {
    try { staticServer.close(); } catch { /* */ }
    staticServer = null;
  }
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

  /** Códigos de error de red transitorios típicos en Chromium: reintentar siempre. */
  const TRANSIENT_NET_ERRORS = new Set([
    -2,    // FAILED
    -3,    // ABORTED (a veces por el ready-to-show inicial)
    -7,    // TIMED_OUT
    -21,   // NETWORK_CHANGED
    -100,  // CONNECTION_CLOSED
    -101,  // CONNECTION_RESET
    -102,  // CONNECTION_REFUSED
    -103,  // CONNECTION_ABORTED
    -104,  // CONNECTION_FAILED
    -105,  // NAME_NOT_RESOLVED
    -106,  // INTERNET_DISCONNECTED
    -109,  // ADDRESS_UNREACHABLE
    -118,  // CONNECTION_TIMED_OUT
  ]);

  let retryCount = 0;
  const MAX_AUTO_RETRIES = 6;

  function showRetryDialog(errorCode, errorDescription, validatedURL) {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.show();
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'error',
      title: 'Estudio Bíblico',
      message: 'No se pudo cargar la página',
      detail:
        `${validatedURL}\n\n${errorDescription} (código ${errorCode})\n\n` +
        'Comprueba tu conexión a internet o la resolución DNS de bible.dvguzman.com.',
      buttons: ['Reintentar', 'Cerrar'],
      defaultId: 0,
      cancelId: 1,
    });
    if (choice === 0) {
      retryCount = 0;
      mainWindow.loadURL(u).catch(() => {});
    } else {
      app.quit();
    }
  }

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame) return;
    console.error('[estudio-biblico-desktop] did-fail-load', errorCode, errorDescription, validatedURL);

    if (TRANSIENT_NET_ERRORS.has(errorCode) && retryCount < MAX_AUTO_RETRIES) {
      retryCount += 1;
      const delay = Math.min(500 * 2 ** (retryCount - 1), 8000);
      console.error(`[estudio-biblico-desktop] reintento ${retryCount}/${MAX_AUTO_RETRIES} en ${delay}ms`);
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.loadURL(u).catch(() => {});
        }
      }, delay);
      return;
    }

    showRetryDialog(errorCode, errorDescription, validatedURL);
  });

  mainWindow.webContents.on('did-finish-load', () => {
    const finalUrl = mainWindow.webContents.getURL();
    if (finalUrl && finalUrl.startsWith(u.split('?')[0])) {
      retryCount = 0;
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

  try {
    if (local) {
      console.error('[estudio-biblico-desktop] modo=local (PostgreSQL + binario Go en esta máquina)');
      serverPort = await getFreePort();
      await startBackend(serverPort);
      await waitForServer(serverPort);
      appLoadUrl = `http://127.0.0.1:${serverPort}/`;
    } else {
      const webRootDir = packagedWebRoot();
      if (webRootDir) {
        const port = await startStaticServer(webRootDir);
        appLoadUrl = `http://127.0.0.1:${port}/`;
        console.error(
          `[estudio-biblico-desktop] modo=spa-local web=${webRootDir} api=${rem}`,
        );
      } else {
        hookRemoteMainDocumentNoCache();
        appLoadUrl = `${rem}/`;
        console.error(
          `[estudio-biblico-desktop] modo=remoto (sin SPA empaquetada) url=${rem}`,
        );
      }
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
  stopStaticServer();
  app.quit();
});

app.on('before-quit', () => {
  if (startedLocalBackend) stopBackend();
  stopStaticServer();
});
