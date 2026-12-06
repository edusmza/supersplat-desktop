// SuperSplat Desktop - envoltorio Electron del editor SuperSplat (MIT, PlayCanvas)
const { app, BrowserWindow, protocol, net, shell, Menu, dialog, session } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const SCHEME = 'app';
const HOST = 'supersplat';
const EDITOR_DIR = path.join(__dirname, 'editor');
const SPLAT_EXT = ['.ply', '.splat', '.sog', '.spz', '.ksplat', '.lcc', '.ssproj', '.json', '.zip'];

// repositorio de GitHub donde se publican las versiones (para las actualizaciones)
const UPDATE_REPO = 'edusmza/supersplat-desktop';

// archivos abiertos desde el sistema (doble clic / "Abrir con") -> token temporal
const openedFiles = new Map();
let openCounter = 0;

// En notebooks con dos placas de video, usar la dedicada: la integrada es más
// lenta y es la que más fácil dispara el reinicio de GPU de Windows (TDR) al
// comprimir escenas para exportar (SOG / HTML).
app.commandLine.appendSwitch('force_high_performance_gpu');

protocol.registerSchemesAsPrivileged([
    {
        scheme: SCHEME,
        privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true }
    }
]);

function mimeFor(p) {
    const ext = path.extname(p).toLowerCase();
    return {
        '.html': 'text/html; charset=utf-8',
        '.js': 'text/javascript; charset=utf-8',
        '.mjs': 'text/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.json': 'application/json; charset=utf-8',
        '.wasm': 'application/wasm',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.svg': 'image/svg+xml',
        '.woff2': 'font/woff2'
    }[ext] || 'application/octet-stream';
}

function registerProtocol() {
    protocol.handle(SCHEME, async (request) => {
        const url = new URL(request.url);

        // archivo local pasado por línea de comandos: app://open/<id>/<nombre>
        if (url.host === 'open') {
            const id = url.pathname.split('/')[1];
            const filePath = openedFiles.get(id);
            if (!filePath) return new Response('Not found', { status: 404 });
            const res = await net.fetch(pathToFileURL(filePath).toString());
            return new Response(res.body, {
                headers: {
                    'Content-Type': 'application/octet-stream',
                    'Access-Control-Allow-Origin': `${SCHEME}://${HOST}`
                }
            });
        }

        let rel = decodeURIComponent(url.pathname);
        if (rel === '/' || rel === '') rel = '/index.html';
        const filePath = path.normalize(path.join(EDITOR_DIR, rel));
        if (!filePath.startsWith(EDITOR_DIR)) return new Response('Forbidden', { status: 403 });

        try {
            const data = await fs.promises.readFile(filePath);
            return new Response(data, { headers: { 'Content-Type': mimeFor(filePath) } });
        } catch {
            return new Response('Not found', { status: 404 });
        }
    });
}

// Chromium bloquea algunas carpetas para la File System Access API (la carpeta de
// usuario, Escritorio, Documentos, Descargas, carpetas del sistema...). En Chrome
// aparece un aviso, pero en Electron, si nadie responde, el guardado queda colgado
// para siempre. Como esto es una app local, se permiten las carpetas del usuario
// y solo se rechazan las del sistema, avisando para elegir otra.
function isInside(child, parent) {
    const rel = path.relative(parent, child);
    return rel === '' || (!!rel && !rel.startsWith('..') && !path.isAbsolute(rel));
}

function isUserFolder(p) {
    const home = app.getPath('home');
    const blocked = [
        app.getPath('appData'),
        path.join(home, 'AppData'),
        app.getPath('userData'),
        path.dirname(app.getPath('exe'))
    ];
    return isInside(p, home) && !blocked.some((b) => isInside(p, b));
}

function handleRestrictedFolders() {
    session.defaultSession.on('file-system-access-restricted', async (_e, details, callback) => {
        if (isUserFolder(details.path)) {
            callback('allow');
            return;
        }
        const win = details.webContents ? BrowserWindow.fromWebContents(details.webContents) : null;
        const { response } = await dialog.showMessageBox(win, {
            type: 'warning',
            title: 'SuperSplat',
            message: 'No se puede usar esta carpeta',
            detail: `"${details.path}" es una carpeta del sistema protegida.\n\n` +
                'Elegí otra carpeta, por ejemplo una dentro de Documentos o del Escritorio.',
            buttons: ['Elegir otra carpeta', 'Cancelar'],
            defaultId: 0,
            cancelId: 1,
            noLink: true
        });
        callback(response === 0 ? 'tryAgain' : 'deny');
    });
}

function filesFromArgv(argv) {
    return argv
        .slice(app.isPackaged ? 1 : 2)
        .filter((a) => !a.startsWith('-'))
        .map((a) => path.resolve(a))
        .filter((p) => SPLAT_EXT.includes(path.extname(p).toLowerCase()) && fs.existsSync(p));
}

function buildStartUrl(files) {
    const url = new URL(`${SCHEME}://${HOST}/index.html`);
    for (const f of files) {
        const id = String(++openCounter);
        openedFiles.set(id, f);
        url.searchParams.append('load', `${SCHEME}://open/${id}/${encodeURIComponent(path.basename(f))}`);
        url.searchParams.append('filename', path.basename(f));
    }
    return url.toString();
}

function createWindow(files = []) {
    const win = new BrowserWindow({
        width: 1600,
        height: 1000,
        minWidth: 800,
        minHeight: 600,
        backgroundColor: '#000000',
        title: 'SuperSplat',
        icon: path.join(__dirname, 'build', 'icon.png'),
        autoHideMenuBar: true,
        webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true
        }
    });

    // los links externos (documentación, superspl.at, etc.) se abren en el navegador
    win.webContents.setWindowOpenHandler(({ url }) => {
        if (!url.startsWith(`${SCHEME}://`)) {
            shell.openExternal(url);
            return { action: 'deny' };
        }
        return { action: 'allow' };
    });
    win.webContents.on('will-navigate', (e, url) => {
        if (!url.startsWith(`${SCHEME}://`)) {
            e.preventDefault();
            shell.openExternal(url);
        }
    });

    // F11 pantalla completa, F12 herramientas de desarrollo, Ctrl+R recargar
    win.webContents.on('before-input-event', (e, input) => {
        if (input.type !== 'keyDown') return;
        if (input.key === 'F11') {
            win.setFullScreen(!win.isFullScreen());
            e.preventDefault();
        } else if (input.key === 'F12') {
            win.webContents.toggleDevTools();
            e.preventDefault();
        } else if (input.control && input.shift && input.key.toLowerCase() === 'u') {
            checkForUpdates(true);
            e.preventDefault();
        }
    });

    // SuperSplat pide confirmación al salir con cambios sin guardar (beforeunload).
    // Chrome muestra ese aviso, pero Electron no: simplemente cancela el cierre y la
    // ventana parece "trabada". Acá se muestra el aviso como diálogo nativo.
    win.webContents.on('will-prevent-unload', (e) => {
        const response = dialog.showMessageBoxSync(win, {
            type: 'question',
            title: 'SuperSplat',
            message: 'Hay cambios sin guardar',
            detail: 'Si cerrás ahora, se pierden los cambios que no guardaste.',
            buttons: ['Cerrar sin guardar', 'Cancelar'],
            defaultId: 1,
            cancelId: 1,
            noLink: true
        });
        if (response === 0) e.preventDefault(); // preventDefault = permitir el cierre
    });

    // si el editor deja de responder, ofrecer cerrarlo igual
    win.on('unresponsive', async () => {
        const { response } = await dialog.showMessageBox(win, {
            type: 'warning',
            title: 'SuperSplat',
            message: 'SuperSplat no responde',
            detail: 'Podés esperar a que termine lo que está haciendo o cerrar la ventana.',
            buttons: ['Esperar', 'Cerrar'],
            defaultId: 0,
            cancelId: 0,
            noLink: true
        });
        if (response === 1) win.destroy();
    });

    win.loadURL(buildStartUrl(files));
    return win;
}

// ---------------------------------------------------------------------------
// Actualizaciones automáticas desde GitHub Releases (electron-updater).
// - Instalada: descarga la versión nueva en segundo plano y ofrece reiniciar;
//   si se elige "Más tarde", se instala sola al cerrar la app.
// - Portable: no puede reemplazarse a sí misma, así que avisa y abre la página
//   de descarga.
// Busca al abrir la app y cada 6 horas; Ctrl+Shift+U busca a mano.
// ---------------------------------------------------------------------------
const isPortable = !!process.env.PORTABLE_EXECUTABLE_DIR;
let autoUpdater = null;
let manualCheck = false;
let updateNotified = false;

const parentWindow = () => BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0] || null;

const showInfo = (options) => {
    const win = parentWindow();
    const opts = { type: 'info', title: 'SuperSplat', noLink: true, ...options };
    return win ? dialog.showMessageBox(win, opts) : dialog.showMessageBox(opts);
};

function setupAutoUpdates() {
    if (!app.isPackaged) return;
    try {
        ({ autoUpdater } = require('electron-updater'));
    } catch (err) {
        console.warn('electron-updater no disponible:', err.message);
        return;
    }

    // origen explícito: no depende del app-update.yml que genera el instalador
    const [owner, repo] = UPDATE_REPO.split('/');
    autoUpdater.setFeedURL({ provider: 'github', owner, repo });
    autoUpdater.autoDownload = !isPortable;
    autoUpdater.autoInstallOnAppQuit = !isPortable;
    autoUpdater.logger = null;

    autoUpdater.on('update-available', async (info) => {
        if (!isPortable) {
            if (manualCheck) {
                manualCheck = false;
                showInfo({
                    message: `Descargando la versión ${info.version}…`,
                    detail: 'Cuando termine te aviso para reiniciar.'
                });
            }
            return;
        }
        if (updateNotified && !manualCheck) return;
        updateNotified = true;
        manualCheck = false;
        const { response } = await showInfo({
            message: `Hay una versión nueva de SuperSplat: ${info.version}`,
            detail: `Tenés la ${app.getVersion()}. La versión portable no se puede actualizar sola: ` +
                'descargá el nuevo .exe desde la página de GitHub.',
            buttons: ['Abrir la página de descarga', 'Más tarde'],
            defaultId: 0,
            cancelId: 1
        });
        if (response === 0) shell.openExternal(`https://github.com/${UPDATE_REPO}/releases/latest`);
    });

    autoUpdater.on('update-not-available', () => {
        if (!manualCheck) return;
        manualCheck = false;
        showInfo({ message: 'Ya tenés la última versión', detail: `SuperSplat ${app.getVersion()}` });
    });

    autoUpdater.on('update-downloaded', async (info) => {
        if (updateNotified) return;
        updateNotified = true;
        const { response } = await showInfo({
            message: `La versión ${info.version} está lista para instalarse`,
            detail: 'Se instala al reiniciar SuperSplat (tarda unos segundos). ' +
                'Si elegís "Más tarde", se instala sola cuando cierres la app.',
            buttons: ['Reiniciar ahora', 'Más tarde'],
            defaultId: 0,
            cancelId: 1
        });
        // instalación silenciosa y volver a abrir la app al terminar
        if (response === 0) autoUpdater.quitAndInstall(true, true);
    });

    autoUpdater.on('error', (err) => {
        console.warn('Actualizaciones:', err?.message ?? err);
        if (!manualCheck) return; // sin conexión, etc.: no molestar
        manualCheck = false;
        showInfo({
            type: 'warning',
            message: 'No se pudo buscar actualizaciones',
            detail: String(err?.message ?? err).split('\n')[0]
        });
    });

    setTimeout(() => checkForUpdates(false), 5000);
    setInterval(() => checkForUpdates(false), 6 * 60 * 60 * 1000);
}

function checkForUpdates(manual) {
    if (!autoUpdater) {
        if (manual) {
            showInfo({
                message: 'Actualizaciones no disponibles',
                detail: 'Solo funcionan en la app instalada o portable, no al correrla desde el código.'
            });
        }
        return;
    }
    manualCheck = manual;
    autoUpdater.checkForUpdates().catch(() => { /* se informa en 'error' */ });
}

// una sola instancia: abrir un archivo con la app ya abierta crea otra ventana
if (!app.requestSingleInstanceLock()) {
    app.quit();
} else {
    app.on('second-instance', (_e, argv) => {
        const files = filesFromArgv(argv);
        if (files.length) {
            createWindow(files);
        } else {
            const [win] = BrowserWindow.getAllWindows();
            if (win) {
                if (win.isMinimized()) win.restore();
                win.focus();
            }
        }
    });

    app.whenReady().then(() => {
        Menu.setApplicationMenu(null);
        registerProtocol();
        handleRestrictedFolders();
        createWindow(filesFromArgv(process.argv));
        setupAutoUpdates();
    });

    app.on('window-all-closed', () => app.quit());
}
