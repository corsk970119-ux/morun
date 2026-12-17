// 윈도우 설치 파일을 만들기 전에 앱과 같은 렌더러를 오프라인으로 검사한다.
const path = require('node:path');
const assert = require('node:assert/strict');

if (!process.versions.electron) {
  const test = require('node:test');
  test('투명 월간 달력에서 연속 일정, 휴일 색, +N, 한 줄 입력을 확인한다', { skip: process.platform !== 'win32' }, () => {
    const { spawnSync } = require('node:child_process');
    const fs = require('node:fs');
    const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'calendar-test-'));
    try {
      const result = spawnSync(require('electron'), [__filename, '--user-data-dir=' + dir], {
        timeout: 45000, encoding: 'utf8', windowsHide: true,
      });
      if (result.error) throw result.error;
      assert.equal(result.status, 0, result.stdout + result.stderr);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 250 });
    }
  });
} else {
  const { app } = require('electron');
  app.disableHardwareAcceleration();
  app.whenReady().then(checkWidget).then(() => app.exit(0), (e) => {
    console.error(e);
    app.exit(1);
  });
}

async function checkWidget() {
  const { BrowserWindow, ipcMain } = require('electron');
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth(), 1);
  const monday = 1 + (8 - first.getDay()) % 7;
  const date = (offset) => new Date(first.getFullYear(), first.getMonth(), monday + offset);
  const ymd = (offset) => {
    const d = date(offset);
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-');
  };
  const calendars = [
    { id: 'work', name: '업무', selected: true, primary: true, writable: true, color: '#4189ff' },
    { id: 'holidays', name: '휴일', selected: true, holiday: true },
  ];
  const events = [
    { id: 'trip', calendarId: 'work', title: '부산 출장', allDay: true, start: ymd(0), end: ymd(3) },
    { id: 'weekend', calendarId: 'work', title: '주말 출장', allDay: true, start: ymd(5), end: ymd(9) },
    { id: 'green', calendarId: 'holidays', title: '기념일', description: '기념일', allDay: true, start: ymd(3), end: ymd(4) },
    { id: 'red', calendarId: 'holidays', title: '공휴일', description: '공휴일', allDay: true, start: ymd(4), end: ymd(5) },
  ];
  for (let i = 0; i < 11; i++) {
    const start = date(10);
    start.setHours(8 + i, 30);
    events.push({ id: 'meeting' + i, calendarId: 'work', title: '회의 ' + i,
      start: start.toISOString(), end: new Date(start.getTime() + 1800000).toISOString() });
  }
  const ready = new Promise((resolve, reject) => {
    ipcMain.once('app:ready', (_, info) => info.error ? reject(new Error(info.error)) : resolve());
  });
  ipcMain.handle('app:getState', () => ({ ok: true, data: {
    connected: true, settings: { side: 'right', opacity: 0.76, colorBy: 'type' },
  } }));
  ipcMain.handle('cal:load', () => ({ ok: true, data: { events, calendars, updatedAt: Date.now() } }));
  const win = new BrowserWindow({
    show: false, frame: false, width: 640, height: 1032, useContentSize: true,
    webPreferences: { preload: path.join(__dirname, '../src/main/preload.js'), backgroundThrottling: false },
  });
  await Promise.all([win.loadFile(path.join(__dirname, '../src/renderer/index.html')), ready]);
  const result = await win.webContents.executeJavaScript(`(${inspectCalendar.toString()})()`);
  assert.ok([28, 35, 42].includes(result.cells));
  assert.deepEqual(result.spans, [3, 2, 2]);
  assert.equal(result.overflow, false);
  assert.equal(result.transparent, true);
  assert.equal(result.green, 'rgb(148, 246, 197)');
  assert.equal(result.red, 'rgb(255, 155, 159)');
  assert.equal(result.dayRows, 11);
  assert.equal(result.preview, true);
  assert.equal(result.hasUpdate, true);
}

function inspectCalendar() {
  const $ = (s) => document.querySelector(s);
  const all = (s) => Array.from(document.querySelectorAll(s));
  const result = {
    cells: all('.cell').length,
    spans: all('.range').map(b => Math.round(b.offsetWidth / b.parentNode.offsetWidth)),
    overflow: all('.cell').some(c => c.scrollHeight > c.clientHeight + 1),
    transparent: getComputedStyle($('.chip')).backgroundColor === 'rgba(0, 0, 0, 0)' &&
      getComputedStyle($('.cell')).borderRightWidth === '0px',
    green: getComputedStyle($('.chip.observance')).color,
    red: getComputedStyle($('.chip.holiday')).color,
  };
  $('.more').click();
  result.dayRows = all('.day-row').length;
  $('#dayClose').click();
  $('#quickInput').value = '오늘 오후 5시 병원';
  $('#quickInput').dispatchEvent(new Event('input'));
  result.preview = !$('#preview').hidden && !$('#quickSend').disabled;
  $('#updateBtn').hidden = false;
  result.hasUpdate = $('#updateBtn').offsetHeight > 0 && $('#updateBtn').getBoundingClientRect().bottom <= innerHeight;
  return result;
}
