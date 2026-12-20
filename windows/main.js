// DeskCat for Windows: main process.
// The 3D engine (renderer/cat.html) is the same one the macOS app uses. It works in "y-up" screen
// coordinates (macOS style), so this file converts Windows' y-down coordinates at the boundary.

const { app, BrowserWindow, screen, Tray, Menu, ipcMain, dialog, nativeImage, shell } = require('electron');
const path = require('path');
const fs = require('fs');

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.setAppUserModelId('uk.mahyad.deskcat');

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

const BASE_W = 360, BASE_H = 330, BASE_ANCHOR = 62;

// ------------------------------------------------------------------------------------------
// Settings (saved as JSON in %APPDATA%\DeskCat)
const userDir = app.getPath('userData');
const settingsFile = path.join(userDir, 'settings.json');
const customModelFile = path.join(userDir, 'custom-cat.glb');
const DEFAULTS = {
  name: 'Mochi', coat: 'ginger', size: 1, follow: true, activity: 0.5, alwaysOnTop: true,
  hearts: true, purr: true, meow: true, volume: 0.6, hasOnboarded: false, customModel: false,
  catX: null, catY: null,
};
let settings = { ...DEFAULTS };
try { settings = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(settingsFile, 'utf8')) }; } catch (_) { /* first run */ }
let saveTimer = null;
function saveSettings() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { fs.mkdirSync(userDir, { recursive: true }); fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2)); } catch (_) {}
  }, 300);
}
const engineSettings = () => ({
  scale: settings.size, follow: settings.follow, activity: settings.activity, coat: settings.coat,
  name: settings.name || 'Your cat', hearts: settings.hearts,
});
const soundSettings = () => ({ purr: settings.purr, meow: settings.meow, volume: settings.volume });

// ------------------------------------------------------------------------------------------
// Coordinates
const winSize = () => ({ w: Math.round(BASE_W * settings.size), h: Math.round(BASE_H * settings.size), a: BASE_ANCHOR * settings.size });
const screensUp = () => screen.getAllDisplays().map((d) => {
  const a = d.workArea;
  return { x: a.x, y: -(a.y + a.height), w: a.width, h: a.height };
});
function defaultCatPoint() {
  const a = screen.getPrimaryDisplay().workArea;
  return { x: a.x + a.width - 260, y: -(a.y + a.height) + 8 };
}
function savedCatPoint() {
  const { catX, catY } = settings;
  if (typeof catX === 'number' && typeof catY === 'number') {
    const onScreen = screen.getAllDisplays().some((d) => {
      const b = d.bounds;
      return catX >= b.x - 20 && catX <= b.x + b.width + 20 && -catY >= b.y - 20 && -catY <= b.y + b.height + 40;
    });
    if (onScreen) return { x: catX, y: catY };
  }
  return defaultCatPoint();
}

// ------------------------------------------------------------------------------------------
// The cat window
let catWin = null;
let catPoint = { x: 0, y: 0 };
let engineReady = false;
let ignoring = true;
let paused = false;
let inputTimer = null;
let statusText = '';

function placeCat() {
  if (!catWin || catWin.isDestroyed()) return;
  const { w, h, a } = winSize();
  const x = Math.round(catPoint.x - w / 2);
  const y = Math.round(-catPoint.y + a - h);
  catWin.setBounds({ x, y, width: w, height: h }, false);
}

function createCatWindow() {
  const { w, h } = winSize();
  catPoint = savedCatPoint();
  catWin = new BrowserWindow({
    width: w, height: h,
    transparent: true, frame: false, resizable: false, movable: false, minimizable: false,
    maximizable: false, fullscreenable: false, skipTaskbar: true, hasShadow: false,
    focusable: false, alwaysOnTop: settings.alwaysOnTop, show: false,
    backgroundColor: '#00000000', title: 'DeskCat',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload-cat.js'),
      backgroundThrottling: false,
      contextIsolation: true,
      spellcheck: false,
    },
  });
  if (settings.alwaysOnTop) catWin.setAlwaysOnTop(true, 'floating');
  catWin.setIgnoreMouseEvents(true, { forward: true });
  ignoring = true;
  catWin.setMenu(null);
  placeCat();
  catWin.loadFile(path.join(__dirname, 'renderer', 'cat.html'));
  catWin.once('ready-to-show', () => { if (!paused) catWin.showInactive(); });
  catWin.webContents.on('render-process-gone', () => {
    engineReady = false;
    setTimeout(() => { if (catWin && !catWin.isDestroyed()) catWin.reload(); }, 500);
  });
  catWin.webContents.on('did-start-loading', () => { engineReady = false; });
}

function call(fn, ...args) {
  if (catWin && !catWin.isDestroyed() && engineReady) catWin.webContents.send('dc', fn, args);
}
function sound(cmd, arg) {
  if (catWin && !catWin.isDestroyed()) catWin.webContents.send('sound', cmd, arg);
}

function startInputLoop() {
  if (inputTimer) return;
  let n = 0;
  inputTimer = setInterval(() => {
    if (!engineReady || paused) return;
    const p = screen.getCursorScreenPoint();
    call('input', p.x, -p.y, -1);   // -1: buttons come from clicks on the cat itself
    if (++n % 600 === 0) { settings.catX = catPoint.x; settings.catY = catPoint.y; saveSettings(); }
  }, 16);
}

ipcMain.on('engine', (e, msg) => {
  if (!catWin || e.sender !== catWin.webContents || !msg) return;
  switch (msg.t) {
    case 'ready':
      if (!engineReady) {
        engineReady = true;
        call('screens', screensUp());
        call('start', catPoint.x, catPoint.y);
        call('settings', engineSettings());
        sound('config', soundSettings());
        if (settings.customModel && fs.existsSync(customModelFile)) loadCustomModel(customModelFile);
        startInputLoop();
      }
      break;
    case 'frame':
      if (typeof msg.x === 'number' && typeof msg.y === 'number') { catPoint = { x: msg.x, y: msg.y }; placeCat(); }
      if (!!msg.mouse === ignoring) {
        ignoring = !msg.mouse;
        catWin.setIgnoreMouseEvents(ignoring, { forward: true });
      }
      break;
    case 'status':
      statusText = msg.text || '';
      if (tray) tray.setToolTip(`DeskCat: ${statusText}`);
      break;
    case 'menu':
      buildMenu().popup({ window: catWin });
      break;
    case 'ate':
      removeTreat(true);
      break;
    case 'error':
      console.error('DeskCat engine:', msg.text);
      break;
  }
});

function loadCustomModel(file) {
  try {
    const b64 = fs.readFileSync(file).toString('base64');
    call('loadModelBase64', b64);
  } catch (err) {
    dialog.showErrorBox('DeskCat', `Couldn't load that model.\n\n${err.message}`);
  }
}

function applySettings() {
  saveSettings();
  if (!catWin || catWin.isDestroyed()) return;
  catWin.setAlwaysOnTop(!!settings.alwaysOnTop, 'floating');
  placeCat();
  call('settings', engineSettings());
  sound('config', soundSettings());
  app.setLoginItemSettings({ openAtLogin: !!settings.openAtLogin });
}

function showCat() { paused = false; if (catWin) catWin.showInactive(); }
function hideCat() { paused = true; removeTreat(false); sound('purr', false); if (catWin) catWin.hide(); }

// ------------------------------------------------------------------------------------------
// Treat: a fish drops from the cursor, bounces, and the cat comes to eat it
let treatWin = null, treatTimer = null, treatExpiry = null;
const TREAT = 52;

function dropTreat() {
  if (paused) showCat();
  removeTreat(false);
  const p = screen.getCursorScreenPoint();
  const area = screen.getDisplayNearestPoint(p).workArea;
  const x = Math.min(Math.max(p.x, area.x + 80), area.x + area.width - 80);
  let y = Math.max(p.y, area.y + TREAT);                         // bottom edge, y-down
  const ground = Math.min(area.y + area.height - 6, Math.max(y + 150, area.y + 300));
  let vy = 0;
  treatWin = new BrowserWindow({
    width: TREAT, height: TREAT, x: Math.round(x - TREAT / 2), y: Math.round(y - TREAT),
    transparent: true, frame: false, resizable: false, skipTaskbar: true, hasShadow: false,
    focusable: false, alwaysOnTop: true, show: false, backgroundColor: '#00000000',
    webPreferences: { contextIsolation: true },
  });
  treatWin.setIgnoreMouseEvents(true);
  treatWin.setAlwaysOnTop(true, 'floating');
  treatWin.loadFile(path.join(__dirname, 'renderer', 'treat.html'));
  treatWin.once('ready-to-show', () => treatWin && treatWin.showInactive());
  let last = Date.now();
  treatTimer = setInterval(() => {
    if (!treatWin || treatWin.isDestroyed()) return;
    const now = Date.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
    vy += 2400 * dt; y += vy * dt;
    if (y >= ground) {
      y = ground;
      if (Math.abs(vy) < 160) {
        clearInterval(treatTimer); treatTimer = null;
        treatWin.setBounds({ x: Math.round(x - TREAT / 2), y: Math.round(y - TREAT), width: TREAT, height: TREAT });
        call('treat', x, -y);
        return;
      }
      vy = -vy * 0.38;
    }
    treatWin.setBounds({ x: Math.round(x - TREAT / 2), y: Math.round(y - TREAT), width: TREAT, height: TREAT });
  }, 16);
  treatExpiry = setTimeout(() => { removeTreat(true); call('cancelTreat'); }, 40000);
}

function removeTreat(animated) {
  clearInterval(treatTimer); treatTimer = null;
  clearTimeout(treatExpiry); treatExpiry = null;
  const w = treatWin; treatWin = null;
  if (!w || w.isDestroyed()) return;
  if (!animated) { w.destroy(); return; }
  let o = 1;
  const t = setInterval(() => {
    o -= 0.1;
    if (o <= 0 || w.isDestroyed()) { clearInterval(t); if (!w.isDestroyed()) w.destroy(); return; }
    w.setOpacity(o);
  }, 30);
}

// ------------------------------------------------------------------------------------------
// Tray menu
let tray = null;
function buildMenu() {
  const name = settings.name || 'your cat';
  return Menu.buildFromTemplate([
    { label: statusText || `${name} is here`, enabled: false },
    { type: 'separator' },
    { label: 'Give a Treat', click: dropTreat },
    { label: `Call ${name}`, click: () => { if (paused) showCat(); call('callOver'); } },
    { label: paused ? 'Show Cat' : 'Hide Cat', click: () => (paused ? showCat() : hideCat()) },
    { type: 'separator' },
    { label: 'Settings…', click: openSettings },
    { type: 'separator' },
    { label: 'Quit DeskCat', click: () => app.quit() },
  ]);
}
function createTray() {
  const img = nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray.png'));
  tray = new Tray(img);
  tray.setToolTip('DeskCat');
  const pop = () => tray.popUpContextMenu(buildMenu());
  tray.on('click', pop);
  tray.on('right-click', pop);
}

// ------------------------------------------------------------------------------------------
// Settings & welcome windows
let settingsWin = null, welcomeWin = null;
function panelWindow(file, width, height, title) {
  const w = new BrowserWindow({
    width, height, title, resizable: false, maximizable: false, minimizable: true, show: false,
    autoHideMenuBar: true, backgroundColor: '#f6f7fb', icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload-ui.js'), contextIsolation: true },
  });
  w.setMenu(null);
  w.loadFile(path.join(__dirname, 'renderer', file));
  w.once('ready-to-show', () => w.show());
  w.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  return w;
}
function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) { settingsWin.show(); settingsWin.focus(); return; }
  settingsWin = panelWindow('settings.html', 580, 640, 'DeskCat Settings');
  settingsWin.on('closed', () => { settingsWin = null; });
}
function openWelcome() {
  if (welcomeWin && !welcomeWin.isDestroyed()) { welcomeWin.show(); welcomeWin.focus(); return; }
  welcomeWin = panelWindow('welcome.html', 720, 640, 'Welcome to DeskCat');
  welcomeWin.on('closed', () => { welcomeWin = null; });
}

ipcMain.handle('ui:get', () => ({
  ...settings,
  openAtLogin: app.getLoginItemSettings().openAtLogin,
  version: app.getVersion(),
}));
ipcMain.handle('ui:set', (_e, patch) => {
  const allowed = Object.keys(DEFAULTS).concat(['openAtLogin']);
  for (const [k, v] of Object.entries(patch || {})) if (allowed.includes(k)) settings[k] = v;
  if ('size' in (patch || {})) settings.size = Math.min(1.8, Math.max(0.6, Number(settings.size) || 1));
  applySettings();
  return true;
});
ipcMain.handle('ui:action', async (e, action) => {
  switch (action) {
    case 'chooseModel': {
      const owner = BrowserWindow.fromWebContents(e.sender);
      const r = await dialog.showOpenDialog(owner, { title: 'Choose a 3D cat (.glb)', filters: [{ name: '3D model', extensions: ['glb'] }], properties: ['openFile'] });
      if (r.canceled || !r.filePaths[0]) return false;
      fs.mkdirSync(userDir, { recursive: true });
      fs.copyFileSync(r.filePaths[0], customModelFile);
      settings.customModel = true; saveSettings();
      loadCustomModel(customModelFile);
      return true;
    }
    case 'resetModel':
      settings.customModel = false; saveSettings();
      try { fs.unlinkSync(customModelFile); } catch (_) {}
      call('resetModel');
      return true;
    case 'resetPosition':
      catPoint = defaultCatPoint(); call('start', catPoint.x, catPoint.y); placeCat();
      return true;
    case 'showWelcome': openWelcome(); return true;
    case 'testMeow': sound('meow'); return true;
    case 'testPurr': sound('purr', true); setTimeout(() => sound('purr', false), 2500); return true;
    case 'finishWelcome':
      settings.hasOnboarded = true; saveSettings();
      if (welcomeWin) welcomeWin.close();
      return true;
    case 'openSettings': openSettings(); return true;
  }
  return false;
});

// ------------------------------------------------------------------------------------------
app.whenReady().then(() => {
  createCatWindow();
  createTray();
  if (!settings.hasOnboarded) openWelcome();
  const resend = () => { call('screens', screensUp()); };
  screen.on('display-added', resend);
  screen.on('display-removed', resend);
  screen.on('display-metrics-changed', resend);
});

app.on('second-instance', () => openSettings());
app.on('window-all-closed', (e) => { /* keep running in the tray */ });
app.on('before-quit', () => {
  settings.catX = catPoint.x; settings.catY = catPoint.y;
  try { fs.mkdirSync(userDir, { recursive: true }); fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2)); } catch (_) {}
});
