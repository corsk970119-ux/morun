// 바탕화면 캘린더 — 메인 프로세스
// 창 배치(화면 1/3, 다른 창 아래), 작업표시줄·트레이 동작, 구글 캘린더 호출을 맡는다.
const { app, BrowserWindow, BaseWindow, Tray, Menu, ipcMain, screen, shell, nativeImage, safeStorage, net } = require('electron');
const path = require('path');
const fs = require('fs');
const { Config } = require('./config');
const { GoogleCalendar } = require('./google');
const { DemoCalendar } = require('./demo');
const win32 = require('./win32');
const updater = require('./updater');

const argv = process.argv.slice(1);
const hasFlag = (name) => argv.includes('--' + name);
const flagValue = (name) => {
  const hit = argv.find((a) => a.startsWith('--' + name + '='));
  return hit ? hit.slice(name.length + 3) : null;
};

const APP_NAME = '바탕화면 캘린더';
const DESIGN_W = 640; // 시안 기준 크기 (1920×1080 화면의 1/3)
const DESIGN_H = 1032;
const SIZES = { quarter: 1 / 4, third: 1 / 3, half: 1 / 2 };
const ICON_PATH = path.join(__dirname, '..', '..', 'build', 'icon.png');

const smokeDir = flagValue('smoke'); // 자동 점검 모드: 결과를 이 폴더에 남기고 종료
const smokeUpdate = hasFlag('smoke-update'); // 자동 점검: 업데이트를 받아 설치까지 해 본다
const forceDemo = hasFlag('demo') || !!smokeDir;

if (smokeDir) {
  fs.mkdirSync(smokeDir, { recursive: true });
  app.setPath('userData', path.join(smokeDir, 'userdata'));
}

if (process.platform === 'win32') app.setAppUserModelId('com.morun.desktopcalendar');
app.commandLine.appendSwitch('lang', 'ko'); // 날짜·시간 입력 칸을 한국어 형식으로

let win = null;
let tray = null;
let config = null;
let google = null;
let demo = null;
let lastRestore = 0;
let probe = null; // 바탕화면 보기 감지용 보이지 않는 창
let desktopRaised = false; // 지금 "바탕화면 보기" 상태인지
let lastRaiseFlip = 0; // 바탕화면 보기 상태가 마지막으로 바뀐 시각
let lastMinimize = 0;
let hiddenByUser = false; // 사용자가 직접 숨겼는지 (바탕화면 보기 때문에 최소화된 것과 구분)
const desktopLog = [];
const startedAt = Date.now();
let rendererReady = false;

// ── 한 번에 하나만 실행 ─────────────────────────────────
if (!smokeDir && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, args) => handleCommand(args));
  app.whenReady().then(start);
}

function handleCommand(args) {
  if (args.includes('--quit')) return quit();
  if (args.includes('--toggle')) return toggle();
  if (args.includes('--refresh')) return send({ type: 'refresh' });
  if (args.includes('--settings')) {
    showPanel();
    return send({ type: 'settings' });
  }
  showPanel(); // 그냥 다시 실행하면 캘린더를 보여 준다
}

function isDemo() {
  return forceDemo || !!config.get('demo');
}

function provider() {
  if (isDemo()) {
    if (!demo) demo = new DemoCalendar();
    return demo;
  }
  return google;
}

function publicState() {
  return {
    settings: {
      side: config.get('side'),
      size: config.get('size'),
      autoLaunch: !!config.get('autoLaunch'),
      opacity: Number(config.get('opacity')) || 0.76,
      colorBy: config.get('colorBy') === 'calendar' ? 'calendar' : 'type',
      layer: layer(),
      hiddenCalendars: config.get('hiddenCalendars') || [],
      defaultCalendarId: config.get('defaultCalendarId'),
    },
    connected: google.connected,
    demo: isDemo(),
    forceDemo,
    clientId: config.get('clientId') || '',
    hasSecret: !!config.getSecret('clientSecret'),
    email: config.get('email') || '',
    version: app.getVersion(),
    update: updater.getState(),
    packaged: app.isPackaged,
    platform: process.platform,
  };
}

// ── 창 ──────────────────────────────────────────────────
function panelBounds() {
  const wa = screen.getPrimaryDisplay().workArea;
  const frac = SIZES[config.get('size')] || SIZES.third;
  const width = Math.max(320, Math.round(wa.width * frac));
  const x = config.get('side') === 'left' ? wa.x : wa.x + wa.width - width;
  return { x, y: wa.y, width, height: wa.height };
}

function applyBounds() {
  if (!win || win.isDestroyed()) return;
  const b = panelBounds();
  if (!win.isMinimized()) win.setBounds(b);
  // 시안(640×1032) 비율대로 통째로 확대·축소
  const zoom = Math.max(0.5, Math.min(2.5, Math.min(b.width / DESIGN_W, b.height / DESIGN_H)));
  win.webContents.setZoomFactor(zoom);
  send({ type: 'layout', side: config.get('side') });
}

function createWindow() {
  const b = panelBounds();
  win = new BrowserWindow({
    ...b,
    title: APP_NAME,
    icon: ICON_PATH,
    show: false,
    frame: false,
    resizable: false,
    movable: false,
    maximizable: false,
    fullscreenable: false,
    minimizable: true,
    skipTaskbar: false,
    hasShadow: false,
    roundedCorners: false,
    transparent: true, // 반투명 패널: 창 바탕은 투명하게 두고 화면 쪽에서 색을 칠한다
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });
  win.setMenu(null);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.on('did-finish-load', () => {
    applyBounds();
    // 화면 쪽에서 준비 신호가 안 와도 2초 뒤에는 보여 준다
    setTimeout(() => !rendererReady && onRendererReady({}), 2000);
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  // 숨김 = 최소화. 최소화해도 작업표시줄 단추는 남는다.
  win.on('minimize', () => {
    lastMinimize = Date.now();
    refreshTray();
    if (hiddenByUser || layer() === 'normal' || process.platform !== 'win32') return;
    // 작업표시줄에서 캘린더 단추를 눌러 숨긴 것이면 그대로 둔다
    if (cursorOnTaskbar(true)) {
      hiddenByUser = true;
      return;
    }
    // 그게 아니라 "바탕화면 보기"(Win+D)나 "모두 최소화" 때문에 같이 최소화된 것이면 다시 꺼낸다.
    // 그럴 때는 맨 앞이 바탕화면이 된다. (바탕화면이 다른 창 위로 올라오지 않는 경우도 있어서 이 방법으로도 본다)
    setTimeout(() => {
      if (!win || win.isDestroyed() || !win.isMinimized() || hiddenByUser) return;
      if (desktopRaised || win32.isDesktopForeground()) liftForDesktop();
    }, 300);
  });
  win.on('restore', () => {
    hiddenByUser = false;
    lastRestore = Date.now();
    applyBounds();
    applyLayer();
    refreshTray();
    send({ type: 'refresh' });
  });
  win.on('show', () => pin());
  win.on('blur', () => pin());
  win.on('focus', () => {
    // 캘린더가 보이는 상태에서 작업표시줄 단추를 누르면 Windows는 창을 "활성화"만 한다.
    // 그 경우(마우스가 작업표시줄 위)에는 한 번 클릭으로 숨겨지도록 최소화한다.
    if (process.platform !== 'win32' || Date.now() - lastRestore < 600) return;
    // 보통 창 방식에서는 Windows 기본 동작을 그대로 둔다 (누르면 앞으로 나오고, 한 번 더 누르면 최소화)
    if (layer() === 'normal') return;
    if (cursorOnTaskbar(false)) hidePanel();
    else pin(); // desktop 방식: 활성화돼도 다른 창 위로 올라오지 않게 바로 맨 아래로 (키보드 입력은 그대로 받는다)
  });
  win.on('closed', () => {
    win = null;
    app.quit();
  });
}

// 창 순서 방식: top(다른 창 위에 항상) / normal(보통 창처럼) / desktop(다른 창 아래, 바탕화면에 붙임)
const LAYERS = ['top', 'normal', 'desktop'];
function layer() {
  const forced = flagValue('layer'); // 자동 점검에서 방식을 바꿔 가며 확인할 때 쓴다
  const v = forced || (config && config.get('layer'));
  return LAYERS.includes(v) ? v : 'top';
}

// 마우스가 작업표시줄 위에 있는지. exceptCorner가 참이면 오른쪽 끝의 "바탕화면 보기" 칸은 빼고 본다.
function cursorOnTaskbar(exceptCorner) {
  const p = screen.getCursorScreenPoint();
  const d = screen.getDisplayNearestPoint(p);
  const inside = (r) => p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height;
  if (!inside(d.bounds) || inside(d.workArea)) return false;
  if (exceptCorner && p.x >= d.bounds.x + d.bounds.width - 16) return false;
  return true;
}

// desktop 방식일 때만: 창을 바탕화면 바로 위(다른 창들 아래)에 놓는다.
// "바탕화면 보기"로 바탕화면이 위로 올라와 있을 때도 그 바로 위라서 계속 보인다.
function pin() {
  if (!win || win.isDestroyed() || win.isMinimized()) return false;
  if (layer() !== 'desktop') return false;
  return win32.placeAboveDesktop(win);
}

// 지금 고른 창 순서 방식을 창에 적용한다
function applyLayer() {
  if (!win || win.isDestroyed()) return;
  const mode = layer();
  win.setAlwaysOnTop(mode === 'top');
  if (mode === 'desktop') pin();
}

// "바탕화면 보기"(Win+D)를 눌러도 캘린더가 남아 있게 한다.
// 그 상태가 되면 잠깐 맨 위로 올리고, 끝나면 다시 다른 창들 아래로 내린다.
function watchShowDesktop() {
  if (process.platform !== 'win32' || !win32.status().loaded) return;
  try {
    probe = new BaseWindow({ width: 1, height: 1, x: -30000, y: -30000, show: false, frame: false, skipTaskbar: true, focusable: false });
    win32.sendToBottom(probe);
  } catch (e) {
    probe = null;
    return;
  }
  setInterval(() => {
    if (!win || win.isDestroyed() || !probe || probe.isDestroyed()) return;
    const raised = win32.isDesktopRaised(probe);
    if (raised === desktopRaised) return;
    desktopRaised = raised;
    lastRaiseFlip = Date.now();
    desktopLog.push({ t: Date.now() - startedAt, raised, minimized: win.isMinimized() });
    const mode = layer();
    if (raised) {
      // 바탕화면 보기는 최소화할 수 있는 창을 먼저 최소화한다. 방금 그렇게 최소화됐다면 다시 꺼낸다.
      // (보통 창 방식에서는 다른 창들처럼 그대로 숨는다)
      if (win.isMinimized()) {
        if (mode !== 'normal' && !hiddenByUser && Date.now() - lastMinimize < 1500) liftForDesktop();
      } else {
        applyLayer(); // desktop 방식이면 올라온 바탕화면 바로 위로 다시 놓는다
      }
    } else {
      win32.sendToBottom(probe);
      applyLayer();
    }
  }, 300);
}

// 바탕화면 보기 상태에서 캘린더만 다시 보이게 한다 (포커스는 가져오지 않는다)
function liftForDesktop() {
  if (!win || win.isDestroyed()) return;
  win.showInactive();
  if (win.isMinimized()) win.restore();
  applyLayer(); // top: 맨 위 / desktop: 바탕화면 바로 위
  desktopLog.push({ t: Date.now() - startedAt, lifted: true, raised: desktopRaised, minimized: win.isMinimized() });
}

function isShown() {
  return !!win && !win.isDestroyed() && win.isVisible() && !win.isMinimized();
}

function showPanel() {
  if (!win || win.isDestroyed()) return;
  hiddenByUser = false;
  lastRestore = Date.now();
  if (win.isMinimized()) win.restore();
  else if (!win.isVisible()) win.showInactive();
  applyLayer();
  refreshTray();
}

function hidePanel() {
  if (!win || win.isDestroyed()) return;
  hiddenByUser = true;
  win.minimize();
  refreshTray();
}

function toggle() {
  if (isShown()) hidePanel();
  else showPanel();
}

function send(msg) {
  if (win && !win.isDestroyed() && rendererReady) win.webContents.send('cmd', msg);
}

function quit() {
  if (tray) tray.destroy();
  tray = null;
  app.quit();
}

// ── 트레이 · 작업표시줄 ─────────────────────────────────
function trayMenu() {
  const s = config.get('side');
  const z = config.get('size');
  const set = (patch) => () => applySettings(patch);
  return Menu.buildFromTemplate([
    { label: '캘린더 표시', type: 'checkbox', checked: isShown(), click: () => toggle() },
    { type: 'separator' },
    {
      label: '표시 방식',
      submenu: [
        { label: '다른 창 위에 항상', type: 'radio', checked: layer() === 'top', click: set({ layer: 'top' }) },
        { label: '보통 창처럼', type: 'radio', checked: layer() === 'normal', click: set({ layer: 'normal' }) },
        { label: '다른 창 아래 (바탕화면에 붙이기)', type: 'radio', checked: layer() === 'desktop', click: set({ layer: 'desktop' }) },
      ],
    },
    {
      label: '위치',
      submenu: [
        { label: '왼쪽', type: 'radio', checked: s === 'left', click: set({ side: 'left' }) },
        { label: '오른쪽', type: 'radio', checked: s !== 'left', click: set({ side: 'right' }) },
      ],
    },
    {
      label: '크기',
      submenu: [
        { label: '화면의 1/4', type: 'radio', checked: z === 'quarter', click: set({ size: 'quarter' }) },
        { label: '화면의 1/3', type: 'radio', checked: z !== 'quarter' && z !== 'half', click: set({ size: 'third' }) },
        { label: '화면의 1/2', type: 'radio', checked: z === 'half', click: set({ size: 'half' }) },
      ],
    },
    { type: 'separator' },
    { label: '지금 새로고침', click: () => send({ type: 'refresh' }) },
    {
      label: '캘린더 설정',
      click: () => {
        showPanel();
        send({ type: 'settings' });
      },
    },
    {
      label: 'Windows 시작 시 자동 실행',
      type: 'checkbox',
      checked: !!config.get('autoLaunch'),
      enabled: app.isPackaged,
      click: (item) => applySettings({ autoLaunch: item.checked }),
    },
    { type: 'separator' },
    ...(updater.getState().status === 'ready'
      ? [{ label: `새 버전 ${updater.getState().version} 설치하고 다시 시작`, click: () => updater.install(true) }]
      : [{ label: '업데이트 확인', enabled: app.isPackaged, click: () => checkUpdate(true) }]),
    { label: '종료', click: () => quit() },
  ]);
}

function createTray() {
  try {
    const img = nativeImage.createFromPath(ICON_PATH).resize({ width: 16, height: 16 });
    tray = new Tray(img);
    tray.setToolTip(APP_NAME);
    tray.on('click', () => toggle());
    refreshTray();
  } catch (e) {
    console.error('트레이 아이콘을 만들지 못했어요:', e.message);
  }
}

function refreshTray() {
  if (tray && !tray.isDestroyed()) tray.setContextMenu(trayMenu());
}

function setJumpList() {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  const task = (args, title, description) => ({
    program: process.execPath,
    arguments: args,
    iconPath: process.execPath,
    iconIndex: 0,
    title,
    description,
  });
  try {
    app.setUserTasks([
      task('--toggle', '바탕화면에 표시 / 숨기기', '캘린더를 바탕화면에서 숨기거나 다시 보여 줍니다'),
      task('--refresh', '지금 새로고침', '일정을 다시 불러옵니다'),
      task('--settings', '캘린더 설정', '설정을 엽니다'),
      task('--quit', '종료', '바탕화면 캘린더를 끝냅니다'),
    ]);
  } catch (_) {
    /* 점프 목록은 없어도 된다 */
  }
}

// ── 업데이트 ────────────────────────────────────────────
async function checkUpdate(announce) {
  const r = await updater.check();
  refreshTray();
  if (!announce) return r;
  const text =
    r.result === 'ready' ? `새 버전(${r.version})을 받아 뒀어요. 캘린더 아래의 [새 버전] 단추를 누르세요.`
    : r.result === 'downloading' ? `새 버전(${r.version})을 받는 중이에요.`
    : r.result === 'latest' ? `지금 버전(${r.current})이 최신이에요.`
    : r.result === 'error' ? r.message
    : '설치본에서만 업데이트를 확인할 수 있어요.';
  showPanel();
  send({ type: 'toast', text, error: r.result === 'error' });
  return r;
}

function startUpdater() {
  // 상태가 바뀔 때마다(새 버전 발견 → 받는 중 → 설치 준비) 화면의 [새 버전] 단추에 알린다
  const ok = updater.init((st) => {
    refreshTray();
    send({ type: 'update', state: st });
  });
  if (!ok || smokeDir) return;
  setTimeout(() => checkUpdate(false), 15 * 1000);
  setInterval(() => checkUpdate(false), 10 * 60 * 1000); // 10분마다 새 버전 확인
}

// ── 설정 ────────────────────────────────────────────────
function applySettings(patch) {
  const allowed = {};
  if (patch.side === 'left' || patch.side === 'right') allowed.side = patch.side;
  if (patch.size in SIZES) allowed.size = patch.size;
  if (typeof patch.autoLaunch === 'boolean') allowed.autoLaunch = patch.autoLaunch;
  if (typeof patch.opacity === 'number' && isFinite(patch.opacity)) allowed.opacity = Math.max(0.4, Math.min(1, patch.opacity));
  if (patch.colorBy === 'type' || patch.colorBy === 'calendar') allowed.colorBy = patch.colorBy;
  if (LAYERS.includes(patch.layer)) allowed.layer = patch.layer;
  if (Array.isArray(patch.hiddenCalendars)) allowed.hiddenCalendars = patch.hiddenCalendars.map(String);
  if ('defaultCalendarId' in patch) allowed.defaultCalendarId = patch.defaultCalendarId ? String(patch.defaultCalendarId) : null;
  config.set(allowed);
  if ('autoLaunch' in allowed && app.isPackaged) {
    try {
      app.setLoginItemSettings({ openAtLogin: allowed.autoLaunch });
    } catch (_) {
      /* 무시 */
    }
  }
  if ('layer' in allowed) applyLayer();
  if ('side' in allowed || 'size' in allowed) {
    applyBounds();
    pin();
  }
  refreshTray();
  send({ type: 'state', state: publicState() });
  return publicState();
}

// ── 화면과 주고받기 ─────────────────────────────────────
function handle(channel, fn) {
  ipcMain.handle(channel, async (_e, payload) => {
    try {
      return { ok: true, data: await fn(payload) };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e), code: e && e.code };
    }
  });
}

function registerIpc() {
  handle('app:getState', () => publicState());
  handle('cal:load', ({ timeMin, timeMax, fresh }) =>
    provider()
      .load(timeMin, timeMax, config.get('hiddenCalendars') || [], { fresh: !!fresh })
      .then((r) => Object.assign(r, { updatedAt: Date.now() }))
  );
  handle('cal:create', (ev) => provider().create(ev));
  handle('cal:update', ({ calendarId, id, patch }) => provider().update(calendarId, id, patch));
  handle('cal:delete', ({ calendarId, id }) => provider().remove(calendarId, id));
  handle('auth:connect', async ({ clientId, clientSecret }) => {
    clientId = String(clientId || '').trim();
    clientSecret = String(clientSecret || '').trim() || config.getSecret('clientSecret');
    if (!clientId || !clientSecret) throw new Error('클라이언트 ID와 보안 비밀번호를 모두 입력해 주세요.');
    await google.connect(clientId, clientSecret);
    config.set({ demo: false });
    showPanel();
    return publicState();
  });
  handle('auth:cancel', () => {
    google.cancelConnect();
    return true;
  });
  handle('auth:disconnect', () => {
    google.disconnect();
    return publicState();
  });
  handle('demo:set', (on) => {
    config.set({ demo: !!on });
    return publicState();
  });
  handle('settings:set', (patch) => applySettings(patch || {}));
  handle('update:check', () => updater.check());
  ipcMain.on('update:install', () => updater.install(true));

  ipcMain.on('app:setIcon', (_e, { small, large }) => {
    try {
      if (tray && !tray.isDestroyed() && small) tray.setImage(nativeImage.createFromDataURL(small));
      if (win && !win.isDestroyed() && large && process.platform === 'win32') win.setIcon(nativeImage.createFromDataURL(large));
    } catch (_) {
      /* 아이콘 갱신 실패는 무시 */
    }
  });
  ipcMain.on('app:openExternal', (_e, url) => {
    if (typeof url === 'string' && /^https?:\/\/[^\s/]/i.test(url)) shell.openExternal(url);
  });
  ipcMain.on('app:hide', () => hidePanel());
  ipcMain.on('app:quit', () => {
    if (smokeDir) {
      // 점검용: 화면의 X 단추로 꺼졌다는 것을 남긴다
      try {
        smokeResult.quitByButton = true;
        fs.writeFileSync(path.join(smokeDir, 'smoke.json'), JSON.stringify(smokeResult, null, 2));
      } catch (_) {
        /* 무시 */
      }
    }
    quit();
  });
  ipcMain.on('app:ready', (_e, info) => onRendererReady(info || {}));
}

function onRendererReady() {
  if (rendererReady) return;
  rendererReady = true;
  if (win && !win.isDestroyed()) {
    win.showInactive();
    applyLayer();
    watchShowDesktop();
  }
  refreshTray();
  if (smokeDir && smokeUpdate) runSmokeUpdate().catch((e) => finishSmoke({ error: String((e && e.stack) || e) }));
  else if (smokeDir) runSmoke().catch((e) => finishSmoke({ error: String((e && e.stack) || e) }));
}

// ── 자동 점검(--smoke=폴더) ─────────────────────────────
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let smokeResult = {};

// 업데이트 점검: 릴리스의 새 버전을 받아 조용히 설치하고 끝낸다 (설치본에서만 의미가 있다)
async function runSmokeUpdate() {
  const from = app.getVersion();
  const write = (obj) => fs.writeFileSync(path.join(smokeDir, 'update.json'), JSON.stringify(Object.assign({ from }, obj), null, 2));
  const first = await updater.check();
  write({ phase: 'checked', check: first });
  if (first.result !== 'downloading' && first.result !== 'ready') {
    await sleep(1000);
    return quit();
  }
  for (let i = 0; i < 300 && updater.getState().status !== 'ready'; i++) await sleep(1000);
  const st = updater.getState();
  const ready = st.status === 'ready' ? st.version : null;
  write({ phase: ready ? 'downloaded' : 'timeout', check: first, to: ready, status: st });
  if (ready) updater.install(false);
  else quit();
}

// 점검용: 창 순서가 바뀔 때마다 적어 둔다 (바탕화면 보기를 눌렀을 때 무슨 일이 일어나는지 보려고)
const zLog = [];
function startZLog() {
  let last = null;
  setInterval(() => {
    if (!win || win.isDestroyed()) return;
    const snap = win32.zSnapshot(win, probe);
    if (snap === null || snap === last) return;
    last = snap;
    if (zLog.length < 400) zLog.push({ t: Date.now() - startedAt, raised: desktopRaised, z: snap });
  }, 250);
}

async function runSmoke() {
  startZLog();
  const text = (flagValue('smoke-text') || '').replace(/_/g, ' ');
  await sleep(1500);
  if (text) {
    send({ type: 'smoke', text });
    await sleep(700);
  }
  const b = win.getBounds();
  const display = screen.getPrimaryDisplay();
  smokeResult = {
    platform: process.platform,
    electron: process.versions.electron,
    bounds: b,
    workArea: display.workArea,
    scaleFactor: display.scaleFactor,
    zoom: win.webContents.getZoomFactor(),
    visible: win.isVisible(),
    koffi: win32.status(),
    pinResult: pin(),
    zOrder: win32.zOrder(win),
    probe: !!probe,
    layer: layer(),
    alwaysOnTop: win.isAlwaysOnTop(),
    version: app.getVersion(),
    updater: updater.getState(),
  };
  const shot = await win.webContents.capturePage();
  fs.writeFileSync(path.join(smokeDir, 'window.png'), shot.toPNG());

  // 일정을 눌렀을 때 설명이 보이는지 — 설명이 적힌 오늘 일정을 열어서 찍어 둔다
  send({ type: 'smoke', open: 'described' });
  await sleep(700);
  smokeResult.descriptionShown = await win.webContents
    .executeJavaScript("document.getElementById('modal').hidden || document.getElementById('editDescWrap').hidden ? '' : document.getElementById('editDesc').innerText")
    .catch((e) => 'error: ' + e.message);
  fs.writeFileSync(path.join(smokeDir, 'window-description.png'), (await win.webContents.capturePage()).toPNG());
  send({ type: 'smoke', click: 'editCancel' });
  await sleep(300);
  if (text) {
    send({ type: 'smoke', text }); // 한 줄 입력을 아까 상태로 되돌린다
    await sleep(500);
  }

  // 숨김(최소화) ↔ 표시가 되는지 — 화면 오른쪽 위의 숨기기 단추를 눌러서 확인한다
  send({ type: 'smoke', click: 'hideBtn' });
  await sleep(900);
  smokeResult.minimizedAfterHide = win.isMinimized();
  showPanel();
  await sleep(700);
  smokeResult.shownAfterShow = isShown();
  smokeResult.boundsAfterShow = win.getBounds();
  smokeResult.zOrderAfterShow = win32.zOrder(win);

  // 업데이트 서버(릴리스)를 읽을 수 있는지
  smokeResult.updateCheck = await updater.check();

  // 바깥에서 바탕화면 전체를 찍을 시간을 준 뒤 종료
  const hold = Number(flagValue('smoke-hold') || 0);
  fs.writeFileSync(path.join(smokeDir, 'smoke.json'), JSON.stringify(smokeResult, null, 2));
  if (hold > 0) await sleep(hold);
  finishSmoke({});
}

function finishSmoke(extra) {
  try {
    const z = win && !win.isDestroyed() ? win32.zOrder(win) : null;
    Object.assign(smokeResult, extra, { desktopLog, zLog, zOrderAtEnd: z, topmostAtEnd: !!(win && !win.isDestroyed() && win.isAlwaysOnTop()), done: true });
    fs.writeFileSync(path.join(smokeDir, 'smoke.json'), JSON.stringify(smokeResult, null, 2));
  } catch (_) {
    /* 무시 */
  }
  // 화면의 X 단추로 끈다. 그래도 안 꺼지면 직접 끈다.
  send({ type: 'smoke', click: 'quitBtn' });
  setTimeout(quit, 3000);
}

// ── 시작 ────────────────────────────────────────────────
function start() {
  config = new Config(app.getPath('userData'), safeStorage);
  google = new GoogleCalendar({
    fetch: (url, init) => net.fetch(url, init),
    openExternal: (url) => shell.openExternal(url),
    getAuth: () => ({
      clientId: config.get('clientId'),
      clientSecret: config.getSecret('clientSecret'),
      refreshToken: config.getSecret('refreshToken'),
    }),
    saveAuth: (a) => {
      if ('clientId' in a) config.set({ clientId: a.clientId });
      if ('clientSecret' in a) config.setSecret('clientSecret', a.clientSecret);
      if ('refreshToken' in a) config.setSecret('refreshToken', a.refreshToken);
      if ('email' in a) config.set({ email: a.email });
    },
  });

  registerIpc();
  createWindow();
  createTray();
  setJumpList();
  startUpdater();

  screen.on('display-metrics-changed', () => {
    applyBounds();
    pin();
  });
  screen.on('display-added', applyBounds);
  screen.on('display-removed', applyBounds);

  app.on('window-all-closed', () => app.quit());
}

process.on('uncaughtException', (e) => {
  console.error(e);
  if (smokeDir) finishSmoke({ error: String((e && e.stack) || e) });
});
