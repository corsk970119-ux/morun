// Windows 전용: 창을 다른 창들 아래(바탕화면 바로 위)에 깔아 두기 위한 Win32 호출.
// koffi를 못 불러오면(다른 OS, 로딩 실패) 조용히 아무 일도 하지 않는다.
let api = null;
let loadError = null;

const HWND_BOTTOM = 1;
const SWP_NOSIZE = 0x0001;
const SWP_NOMOVE = 0x0002;
const SWP_NOACTIVATE = 0x0010;
const GW_HWNDNEXT = 2;
const GW_HWNDPREV = 3;

function load() {
  if (api || loadError) return api;
  if (process.platform !== 'win32') {
    loadError = 'not-windows';
    return null;
  }
  try {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    api = {
      SetWindowPos: user32.func('__stdcall', 'SetWindowPos', 'bool', ['uintptr_t', 'uintptr_t', 'int', 'int', 'int', 'int', 'uint']),
      GetWindow: user32.func('__stdcall', 'GetWindow', 'uintptr_t', ['uintptr_t', 'uint']),
      IsWindowVisible: user32.func('__stdcall', 'IsWindowVisible', 'bool', ['uintptr_t']),
      IsIconic: user32.func('__stdcall', 'IsIconic', 'bool', ['uintptr_t']),
      FindWindowW: user32.func('__stdcall', 'FindWindowW', 'uintptr_t', ['str16', 'str16']),
      FindWindowExW: user32.func('__stdcall', 'FindWindowExW', 'uintptr_t', ['uintptr_t', 'uintptr_t', 'str16', 'str16']),
      GetTopWindow: user32.func('__stdcall', 'GetTopWindow', 'uintptr_t', ['uintptr_t']),
      GetForegroundWindow: user32.func('__stdcall', 'GetForegroundWindow', 'uintptr_t', []),
      GetClassNameW: user32.func('__stdcall', 'GetClassNameW', 'int', ['uintptr_t', 'void *', 'int']),
    };
  } catch (e) {
    loadError = String((e && e.message) || e);
    api = null;
  }
  return api;
}

// Electron의 getNativeWindowHandle() 버퍼 → 정수 핸들
function handleOf(win) {
  const buf = win.getNativeWindowHandle();
  return buf.length >= 8 ? buf.readBigUInt64LE(0) : BigInt(buf.readUInt32LE(0));
}

// 창을 Z 순서 맨 아래로 보낸다. 성공하면 true.
function sendToBottom(win) {
  const a = load();
  if (!a || !win || win.isDestroyed()) return false;
  try {
    return !!a.SetWindowPos(handleOf(win), HWND_BOTTOM, 0, 0, 0, 0, SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE);
  } catch (e) {
    loadError = String((e && e.message) || e);
    return false;
  }
}

// 바탕화면 아이콘이 들어 있는 창(Progman 또는 WorkerW)
function desktopHost(a) {
  const progman = a.FindWindowW('Progman', null);
  if (!progman) return 0;
  if (a.FindWindowExW(progman, 0, 'SHELLDLL_DefView', null)) return progman;
  let w = 0;
  for (let i = 0; i < 300; i++) {
    w = a.FindWindowExW(0, w, 'WorkerW', null);
    if (!w) break;
    if (a.FindWindowExW(w, 0, 'SHELLDLL_DefView', null)) return w;
  }
  return progman;
}

// 창을 바탕화면 창 "바로 위"에 놓는다. 다른 창들보다는 아래, 바탕화면보다는 위.
// 바탕화면 창은 평소에는 맨 아래에 있지만 "바탕화면 보기" 때는 위로 올라오거나 중간에 놓이기도 해서,
// 맨 아래(HWND_BOTTOM)로 보내면 바탕화면 뒤에 가려질 수 있다.
function placeAboveDesktop(win) {
  const a = load();
  if (!a || !win || win.isDestroyed()) return false;
  try {
    const host = desktopHost(a);
    if (!host) return sendToBottom(win);
    const me = handleOf(win);
    const above = a.GetWindow(host, GW_HWNDPREV); // 바탕화면 창 바로 위에 있는 창
    if (above && BigInt(above) === me) return true; // 이미 그 자리다
    return !!a.SetWindowPos(me, above || 0, 0, 0, 0, 0, SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE);
  } catch (e) {
    loadError = String((e && e.message) || e);
    return false;
  }
}

// "바탕화면 보기"(Win+D) 상태인지 알아낸다.
// 그 상태에서는 바탕화면 창이 다른 창들 위로 올라오므로, 맨 아래에 고정해 둔 탐지용 창(probe)보다
// 바탕화면 창이 위에 있으면 바탕화면 보기 상태다. (Rainmeter가 쓰는 방법과 같다)
function isDesktopRaised(probe) {
  const a = load();
  if (!a || !probe || probe.isDestroyed()) return false;
  try {
    const host = desktopHost(a);
    if (!host) return false;
    const target = handleOf(probe);
    let h = a.GetWindow(host, GW_HWNDNEXT);
    for (let i = 0; h && i < 5000; i++) {
      if (BigInt(h) === target) return true;
      h = a.GetWindow(h, GW_HWNDNEXT);
    }
    return false;
  } catch (e) {
    loadError = String((e && e.message) || e);
    return false;
  }
}

// 점검용: 내 창보다 위/아래에 보이는 창이 몇 개인지
function zOrder(win) {
  const a = load();
  if (!a || !win || win.isDestroyed()) return null;
  try {
    const hwnd = handleOf(win);
    const count = (dir) => {
      let n = 0;
      let h = a.GetWindow(hwnd, dir);
      for (let i = 0; h && i < 2000; i++) {
        if (a.IsWindowVisible(h) && !a.IsIconic(h)) n++;
        h = a.GetWindow(h, dir);
      }
      return n;
    };
    return { above: count(GW_HWNDPREV), below: count(GW_HWNDNEXT) };
  } catch (e) {
    return { error: String((e && e.message) || e) };
  }
}

// 점검용: 위에서 아래로 창 순서를 훑어, 바탕화면 관련 창과 내 창·탐지용 창의 위치를 한 줄로 적는다.
// 예) "3:WIN 7:fg:Notepad 41:WorkerW(v,icons) 42:PROBE 43:Progman(v)"
function zSnapshot(win, probe) {
  const a = load();
  if (!a) return null;
  try {
    const me = win && !win.isDestroyed() ? handleOf(win) : null;
    const pr = probe && !probe.isDestroyed() ? handleOf(probe) : null;
    const fg = BigInt(a.GetForegroundWindow() || 0);
    const buf = Buffer.alloc(256);
    const className = (h) => {
      const n = a.GetClassNameW(h, buf, 127);
      return n > 0 ? buf.toString('utf16le', 0, n * 2) : '';
    };
    const parts = [];
    let h = a.GetTopWindow(0);
    for (let i = 0; h && i < 5000; i++) {
      const id = BigInt(h);
      const cls = className(h);
      const vis = a.IsWindowVisible(h) ? 'v' : 'h';
      let tag = null;
      if (me !== null && id === me) tag = `WIN(${vis}${a.IsIconic(h) ? ',min' : ''})`;
      else if (pr !== null && id === pr) tag = 'PROBE';
      else if (cls === 'Progman' || cls === 'WorkerW') {
        const icons = a.FindWindowExW(h, 0, 'SHELLDLL_DefView', null) ? ',icons' : '';
        if (vis === 'v' || icons) tag = `${cls}(${vis}${icons})`;
      } else if (cls === 'Shell_TrayWnd') tag = 'Taskbar';
      if (id === fg) tag = `fg:${tag || cls}`;
      if (tag) parts.push(`${i}:${tag}`);
      h = a.GetWindow(h, GW_HWNDNEXT);
    }
    return parts.join(' ');
  } catch (e) {
    return 'error: ' + String((e && e.message) || e);
  }
}

// 지금 맨 앞(포커스)이 바탕화면인지. "바탕화면 보기"나 "모두 최소화" 직후에 그렇다.
function isDesktopForeground() {
  const a = load();
  if (!a) return false;
  try {
    const h = a.GetForegroundWindow();
    if (!h) return true;
    const buf = Buffer.alloc(256);
    const n = a.GetClassNameW(h, buf, 127);
    const cls = n > 0 ? buf.toString('utf16le', 0, n * 2) : '';
    return cls === 'Progman' || cls === 'WorkerW';
  } catch (e) {
    return false;
  }
}

function status() {
  load();
  return { loaded: !!api, error: loadError };
}

module.exports = { sendToBottom, placeAboveDesktop, isDesktopRaised, isDesktopForeground, zOrder, zSnapshot, status };
