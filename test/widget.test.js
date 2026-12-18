// 윈도우 설치 파일을 만들기 전에 앱과 같은 렌더러를 오프라인으로 검사한다.
const path = require('node:path');
const assert = require('node:assert/strict');

if (!process.versions.electron) {
  const test = require('node:test');
  test('투명 월간 달력에서 하루 5개 일정, 연속 일정, 휴일 색, +N, 한 줄 입력을 확인한다', { skip: process.platform !== 'win32' }, () => {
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
  const { BrowserWindow, ipcMain, screen } = require('electron');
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
  const titles = ['팀 회의', '병원 예약', '점심 약속', '도면 검토', '저녁 모임'];
  for (const [offset, count] of [[1, 3], [10, 11], [11, 5]]) {
    for (let i = 0; i < count; i++) {
      const start = date(offset);
      start.setHours(8 + i, 30);
      events.push({ id: 'meeting' + offset + '-' + i, calendarId: 'work',
        title: offset === 11 ? titles[i] : '회의 ' + i,
        start: start.toISOString(), end: new Date(start.getTime() + 1800000).toISOString() });
    }
  }
  const ready = new Promise((resolve, reject) => {
    ipcMain.once('app:ready', (_, info) => info.error ? reject(new Error(info.error)) : resolve());
  });
  ipcMain.handle('app:getState', () => ({ ok: true, data: {
    connected: true, settings: { side: 'right', opacity: 0.76, colorBy: 'type' },
  } }));
  ipcMain.handle('cal:load', () => ({ ok: true, data: { events, calendars, updatedAt: Date.now() } }));
  // Windows는 화면보다 큰 창의 높이를 제한한다. 작은 시험 화면에서도 실제 앱처럼
  // 창과 배율을 함께 맞춰 CSS 기준 640×1032에서 확인한다 (두 변 모두 8의 배수).
  const area = screen.getPrimaryDisplay().workArea;
  const scale = Math.min(8, Math.floor(area.width / 80), Math.floor(area.height / 129)) / 8;
  const win = new BrowserWindow({
    show: false, frame: false, width: 640 * scale, height: 1032 * scale, useContentSize: true,
    webPreferences: { preload: path.join(__dirname, '../src/main/preload.js'), backgroundThrottling: false },
  });
  await Promise.all([win.loadFile(path.join(__dirname, '../src/renderer/index.html')), ready]);
  win.webContents.setZoomFactor(scale);
  const result = await win.webContents.executeJavaScript(`(${inspectCalendar.toString()})()`);
  console.log('Calendar layout', { area, scale, viewport: result.viewport, cellHeight: result.cellHeight });
  assert.deepEqual(result.viewport, [640, 1032]);
  assert.ok([28, 35, 42].includes(result.cells));
  assert.deepEqual(result.spans, [3, 2, 2]);
  assert.equal(result.rangeAligned, true);
  assert.deepEqual(result.titles, titles);
  assert.deepEqual(result.times, ['08:30', '09:30', '10:30', '11:30', '12:30']);
  assert.equal(result.clipped, false);
  assert.equal(result.visible + result.hidden, 11);
  assert.match(result.moreTitle, /18:30.*회의 10/);
  assert.equal(result.overflow, false);
  assert.equal(result.transparent, true);
  assert.equal(result.green, 'rgb(148, 246, 197)');
  assert.equal(result.red, 'rgb(255, 155, 159)');
  assert.equal(result.dayRows, 11);
  assert.equal(result.preview, true);
  assert.equal(result.hasUpdate, true);
}

async function inspectCalendar() {
  await document.fonts.ready;
  // 크기 변경 알림과 다음 프레임의 재배치가 끝난 뒤 측정한다.
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const $ = (s) => document.querySelector(s);
  const all = (s) => Array.from(document.querySelectorAll(s));
  const five = $('.cell[aria-label$="일정 5개"]');
  const eleven = $('.cell[aria-label$="일정 11개"]');
  const more = eleven.querySelector('.more');
  const top = $('.range').getBoundingClientRect().top;
  const result = {
    viewport: [innerWidth, innerHeight],
    cellHeight: five.clientHeight,
    cells: all('.cell').length,
    spans: all('.range').map(b => Math.round(b.offsetWidth / b.parentNode.offsetWidth)),
    rangeAligned: all('.range-space').slice(0, 2).every(b => b.getBoundingClientRect().top === top),
    titles: Array.from(five.querySelectorAll('.chip-title'), t => t.textContent),
    times: Array.from(five.querySelectorAll('.chip-time'), t => t.textContent),
    clipped: Array.from(five.querySelectorAll('.chip-title, .chip-time')).some(t =>
      t.scrollWidth > t.clientWidth + 1 || t.scrollHeight > t.clientHeight + 1),
    visible: eleven.querySelectorAll('.chip').length,
    hidden: Number(more.textContent.slice(1)),
    moreTitle: more.title,
    overflow: all('.cell').some(c => c.scrollHeight > c.clientHeight + 1),
    transparent: getComputedStyle($('.chip')).backgroundColor === 'rgba(0, 0, 0, 0)' &&
      getComputedStyle($('.cell')).borderRightWidth === '0px',
    green: getComputedStyle($('.chip.observance')).color,
    red: getComputedStyle($('.chip.holiday')).color,
  };
  more.click();
  result.dayRows = all('.day-row').length;
  $('#dayClose').click();
  $('#quickInput').value = '오늘 오후 5시 병원';
  $('#quickInput').dispatchEvent(new Event('input'));
  result.preview = !$('#preview').hidden && !$('#quickSend').disabled;
  $('#updateBtn').hidden = false;
  result.hasUpdate = $('#updateBtn').offsetHeight > 0 && $('#updateBtn').getBoundingClientRect().bottom <= innerHeight;
  return result;
}
