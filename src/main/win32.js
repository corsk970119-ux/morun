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
const GWL_EXSTYLE = -20;
const GWLP_HWNDPARENT = -8;
const WS_EX_APPWINDOW = 0x00040000;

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
      GetWindowLongPtrW: user32.func('__stdcall', 'GetWindowLongPtrW', 'intptr_t', ['uintptr_t', 'int']),
      SetWindowLongPtrW: user32.func('__stdcall', 'SetWindowLongPtrW', 'intptr_t', ['uintptr_t', 'int', 'intptr_t']),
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

// 창의 주인을 바탕화면(Progman)으로 바꿔서 "바탕화면 보기"(Win+D)에도 남아 있게 한다.
// 작업표시줄 단추가 사라지지 않도록 WS_EX_APPWINDOW를 같이 켠다.
function attachToDesktop(win) {
  const a = load();
  if (!a || !win || win.isDestroyed()) return false;
  try {
    const hwnd = handleOf(win);
    const progman = a.FindWindowW('Progman', null);
    if (!progman) return false;
    const ex = a.GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
    a.SetWindowLongPtrW(hwnd, GWL_EXSTYLE, BigInt(ex) | BigInt(WS_EX_APPWINDOW));
    a.SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, BigInt(progman));
    return true;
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

function status() {
  load();
  return { loaded: !!api, error: loadError };
}

module.exports = { sendToBottom, attachToDesktop, zOrder, status };
