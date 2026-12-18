// 바탕화면 캘린더 — 화면(렌더러)
// 월간 달력 + 한 줄 입력 + 일정 수정/삭제 + 설정.
(() => {
  'use strict';

  const api = window.api;
  const $ = (id) => document.getElementById(id);
  const WD = ['일', '월', '화', '수', '목', '금', '토'];

  // ── 날짜 도우미 ──────────────────────────────────────
  const pad = (n) => String(n).padStart(2, '0');
  const sod = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const fromYmd = (s) => {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  };
  const same = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function icon(pathD, extra) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', pathD);
    svg.appendChild(p);
    if (extra) svg.setAttribute('class', extra);
    return svg;
  }
  const ICON_X = 'M6 6l12 12M18 6L6 18';

  // ── 상태 ─────────────────────────────────────────────
  const now0 = new Date();
  const state = {
    app: null, // 메인 프로세스가 알려 주는 설정·연결 상태
    today: sod(now0),
    viewY: now0.getFullYear(),
    viewM: now0.getMonth(),
    selected: sod(now0), // 달력에서 고른 날짜
    dayOpen: null, // "하루 일정" 창에 띄운 날짜
    addDate: null, // 한 줄 입력의 기준 날짜 (null이면 오늘)
    calendars: [],
    events: [],
    byDay: new Map(),
    updatedAt: 0,
    loading: false,
    error: '',
    loadSeq: 0,
    lastLoad: 0,
    loadedRange: null,
    tmpSeq: 1,
    editing: null,
  };

  // ── 일정 도우미 ──────────────────────────────────────
  const evStart = (e) => (e.allDay ? fromYmd(e.start) : new Date(e.start));
  const evEnd = (e) => (e.allDay ? fromYmd(e.end) : new Date(e.end)); // 종일이면 마지막 날 다음 날
  const calOf = (e) => state.calendars.find((c) => c.id === e.calendarId);

  function eventDays(e) {
    const days = [];
    const s = sod(evStart(e));
    const end = evEnd(e);
    let last = sod(end);
    if (e.allDay || (end > evStart(e) && end.getTime() === last.getTime())) last = addDays(last, -1); // 0시에 끝나면 전날까지
    if (last < s) last = s;
    for (let d = s, i = 0; d <= last && i < 400; d = addDays(d, 1), i++) days.push(d);
    return days;
  }

  function indexEvents() {
    const map = new Map();
    for (const e of state.events) {
      for (const d of eventDays(e)) {
        const k = ymd(d);
        if (!map.has(k)) map.set(k, []);
        map.get(k).push(e);
      }
    }
    for (const list of map.values()) {
      list.sort((a, b) => {
        const ha = holidayOrder[a.holidayKind] ?? 2;
        const hb = holidayOrder[b.holidayKind] ?? 2;
        return ha - hb || Number(b.allDay) - Number(a.allDay) || evStart(a) - evStart(b) || a.title.localeCompare(b.title, 'ko');
      });
    }
    state.byDay = map;
  }
  const eventsOn = (d) => state.byDay.get(ymd(d)) || [];

  // ── 색 ───────────────────────────────────────────────
  function hexToHsl(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return [215, 70, 60];
    const n = parseInt(m[1], 16);
    const r = ((n >> 16) & 255) / 255;
    const g = ((n >> 8) & 255) / 255;
    const b = (n & 255) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    let h = 0;
    let s = 0;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return [Math.round(h), Math.round(s * 100), Math.round(l * 100)];
  }
  const colorCache = new Map();
  function colorsFor(cal) {
    if (!cal) return { bg: '#1f3a63', fg: '#d4e4ff', dot: '#7fb2ff' };
    // 캘린더 자체를 나타내는 점에는 공휴일과 기념일 두 색을 함께 보여 준다.
    if (cal.holiday) return { dot: `linear-gradient(90deg, ${TYPE_COLORS.holiday.dot} 50%, ${TYPE_COLORS.observance.dot} 50%)` };
    if (colorCache.has(cal.color)) return colorCache.get(cal.color);
    const [h, s] = hexToHsl(cal.color);
    const c =
      s < 12
        ? { bg: '#2a303b', fg: '#e3e6eb', dot: '#b4bac4' }
        : { bg: `hsl(${h} ${Math.min(s, 58)}% 25%)`, fg: `hsl(${h} 100% 91%)`, dot: `hsl(${h} 78% 72%)` };
    colorCache.set(cal.color, c);
    return c;
  }

  // 공휴일과 기념일은 색 설정과 관계없이 구분한다.
  const holidayOrder = { holiday: 0, observance: 1 };
  const TYPE_COLORS = {
    timed: { bg: '#1f3a63', fg: '#d4e4ff', dot: '#7fb2ff' },
    allDay: { bg: '#5c3814', fg: '#ffe0bf', dot: '#ffb870' },
    holiday: { bg: '#5c2026', fg: '#ffd0d3', dot: '#ff9d9d' },
    observance: { bg: '#164633', fg: '#c7f7db', dot: '#82e5ae' },
  };
  const colorMode = () => (state.app && state.app.settings.colorBy === 'calendar' ? 'calendar' : 'type');
  function eventColors(e) {
    const cal = calOf(e);
    if (e.holidayKind) return TYPE_COLORS[e.holidayKind];
    if (colorMode() === 'calendar') return colorsFor(cal);
    return e.allDay ? TYPE_COLORS.allDay : TYPE_COLORS.timed;
  }
  // 달력 칸에 넣는 시작 시간. 칸이 좁아서 "14시 00분"으로 쓰면 제목이 가려지므로 14:00 꼴로 통일한다
  const shortTime = (d) => hm(d);

  // ── 그리기: 머리말 ───────────────────────────────────
  function renderHeader() {
    $('monthNumber').textContent = String(state.viewM + 1);
    $('yearNumber').textContent = String(state.viewY);
    $('monthTitle').setAttribute('aria-label', `${state.viewY}년 ${state.viewM + 1}월`);
    const t = state.today;
    const n = eventsOn(t).filter((e) => !e.holidayKind).length;
    $('todayLine').textContent = `오늘은 ${t.getDate()}일 ${WD[t.getDay()]}요일 · ${n ? `일정 ${n}개` : '일정 없음'}`;
    $('goToday').title = $('todayLine').textContent;
  }

  // ── 그리기: 월간 달력 (월요일 시작) ──────────────────
  function gridRange() {
    const first = new Date(state.viewY, state.viewM, 1);
    const offset = (first.getDay() + 6) % 7;
    const dim = new Date(state.viewY, state.viewM + 1, 0).getDate();
    const weeks = Math.ceil((offset + dim) / 7);
    const start = addDays(first, -offset);
    return { start, weeks, end: addDays(start, weeks * 7) };
  }

  // 그 날짜 안에서 일정이 차지하는 시간을 글로 ("14:00 – 15:00", "종일", "– 11:00" …)
  function timeTextOn(e, date) {
    const s = evStart(e);
    const en = evEnd(e);
    if (e.allDay) {
      const last = addDays(en, -1);
      return same(s, last) ? '종일' : `종일 · ${last.getMonth() + 1}/${last.getDate()}까지`;
    }
    const startsEarlier = sod(s) < date;
    const endsLater = sod(en) > date && en.getTime() !== addDays(date, 1).getTime();
    if (startsEarlier && endsLater) return '종일';
    if (startsEarlier) return `– ${hm(en)}`;
    if (endsLater) return `${hm(s)} –`;
    return `${hm(s)} – ${hm(en)}`;
  }

  function chipFor(e, date) {
    const c = eventColors(e);
    const chip = el('button', 'chip');
    chip.type = 'button';
    // 월간 달력에서는 글자만 칠한다. 하루 일정 창은 기존 색을 유지한다.
    if (e.holidayKind) chip.classList.add(e.holidayKind);
    else if (colorMode() === 'calendar') chip.style.setProperty('--calendar-ink', c.dot);
    else if (e.allDay) chip.classList.add('all-day');
    if (e.pending) chip.classList.add('pending');
    // 시작 시각은 첫날만 표시한다. 칸 높이에 따라 제목 위나 옆에 놓는다.
    const startsHere = !e.allDay && same(evStart(e), date);
    if (startsHere) chip.appendChild(el('span', 'chip-time', shortTime(evStart(e))));
    chip.appendChild(el('span', 'chip-title', e.title));
    chip.title = `${timeTextOn(e, date)} · ${e.title}${e.location ? ` · ${e.location}` : ''}`;
    chip.addEventListener('click', (ev) => {
      ev.stopPropagation();
      openEdit(e);
    });
    chip.addEventListener('keydown', (ev) => {
      if (ev.key === 'Delete' && !e.readOnly && !e.pending) {
        ev.preventDefault();
        removeEvent(e);
      }
    });
    return chip;
  }

  // 같은 종일 일정이 첫 줄에서 이어지는 구간만 연결한다. 주와 달의 경계에서 다시 시작한다.
  // 다른 일정이 위에 끼면 그날은 일반 일정으로 남겨서 제목과 클릭 영역이 겹치지 않게 한다.
  function joinRanges(slots) {
    for (let i = 0; i < slots.length; i++) {
      const first = slots[i];
      if (!first.event || !first.event.allDay || first.event.holidayKind) continue;
      let end = i + 1;
      while (end < slots.length && end % 7 && slots[end].event === first.event &&
             slots[end].date.getMonth() === first.date.getMonth()) end++;
      if (end === i + 1) continue;
      const lead = first.chips[0];
      lead.classList.add('range');
      lead.style.setProperty('--days', String(end - i));
      lead.setAttribute('aria-label', `${first.date.getDate()}일부터 ${slots[end - 1].date.getDate()}일까지 · ${first.event.title}`);
      for (let j = i + 1; j < end; j++) {
        // 다른 일정의 세로 위치와 +N 개수는 원래대로 유지한다.
        const space = slots[j].chips[0];
        space.classList.add('range-space');
        space.tabIndex = -1;
        space.setAttribute('aria-hidden', 'true');
      }
      i = end - 1;
    }
  }

  function fitSchedules(cells) {
    // 높이가 모자라는 칸만 한 단계씩 줄인다. 매 단계에서 측정을 마친 뒤 스타일을 바꾼다.
    let busy = cells.filter(({ chips }) => chips.length);
    for (const density of ['snug', 'inline']) {
      busy = busy.filter(({ cell }) => cell.scrollHeight > cell.clientHeight);
      if (!busy.length) return;
      for (const { cell } of busy) cell.dataset.density = density;
    }

    // 먼저 일정마다 한 줄을 확보하고, 남는 줄은 긴 제목에 한 줄씩 나눠 준다.
    const measured = busy.map(({ cell, chips, date }) => {
      const bottom = cell.getBoundingClientRect().bottom + 0.5;
      let count = chips.length;
      while (count && chips[count - 1].getBoundingClientRect().bottom > bottom) count--;
      const wraps = [];
      if (count && count === chips.length) {
        let spare = bottom - chips[count - 1].getBoundingClientRect().bottom;
        for (const title of cell.querySelectorAll('.chip:not(.range, .range-space) .chip-title')) {
          const height = title.getBoundingClientRect().height;
          if (height && height <= spare && title.scrollHeight > title.clientHeight) {
            wraps.push({ title, height, lines: 1, needed: Math.round(title.scrollHeight / title.clientHeight) });
          }
        }
        for (let line = 2; wraps.some(w => w.needed >= line && w.height <= spare); line++) {
          for (const w of wraps) {
            if (w.needed < line || w.height > spare) continue;
            w.lines++;
            spare -= w.height;
          }
        }
      }
      return { cell, chips, date, count, wraps };
    });
    for (const { cell, chips, date, count, wraps } of measured) {
      for (const { title, lines } of wraps) title.style.webkitLineClamp = String(lines);
      const list = eventsOn(date);
      const hidden = list.length - count;
      if (!hidden) continue;
      for (const chip of chips.slice(count)) chip.remove();
      const more = el('button', 'more', `+${hidden}`);
      more.type = 'button';
      more.title = list.slice(count).map(e => `${timeTextOn(e, date)} · ${e.title}`).join('\n');
      more.setAttribute('aria-label', `${date.getMonth() + 1}월 ${date.getDate()}일 일정 ${hidden}개 더 보기`);
      more.addEventListener('click', (ev) => {
        ev.stopPropagation();
        openDay(date);
      });
      // +N은 날짜 옆에 둬서 일정 한 줄을 더 쓸 수 있다.
      const header = el('div', 'date-group');
      header.append(cell.querySelector('.num'), more);
      cell.prepend(header);
    }
  }

  function renderGrid() {
    const grid = $('grid');
    const { start, weeks } = gridRange();
    grid.dataset.weeks = String(weeks);
    grid.style.gridTemplateRows = `repeat(${weeks}, minmax(0, 1fr))`;
    // 가장 작은 한 줄(14px)보다 넉넉하게 준비하되 수백 개의 버튼을 만들지 않는다.
    const limit = Math.ceil(grid.clientHeight / weeks / 12) + 1;
    const frag = document.createDocumentFragment();
    const cells = [];

    for (let i = 0; i < weeks * 7; i++) {
      const date = addDays(start, i);
      const list = eventsOn(date);
      const cell = el('div', 'cell');
      const dow = date.getDay();
      if (date.getMonth() !== state.viewM) cell.classList.add('out');
      if (dow === 0) cell.classList.add('sun');
      if (dow === 6) cell.classList.add('sat');
      const dayKind = window.Holidays.dayKind(list);
      if (dayKind) cell.classList.add(dayKind);
      if (same(date, state.today)) cell.classList.add('today');
      if (same(date, state.selected)) cell.classList.add('selected');
      cell.tabIndex = 0;
      cell.setAttribute('role', 'button');
      cell.setAttribute(
        'aria-label',
        `${date.getMonth() + 1}월 ${date.getDate()}일 ${WD[dow]}요일${list.length ? `, 일정 ${list.length}개` : ''}`
      );
      cell.appendChild(el('span', 'num', String(date.getDate())));

      const chips = list.slice(0, limit).map((e) => chipFor(e, date));
      for (const chip of chips) cell.appendChild(chip);
      cells.push({ cell, date, chips, event: list[0] });

      cell.addEventListener('click', () => selectDate(date));
      cell.addEventListener('dblclick', () => $('quickInput').focus());
      cell.addEventListener('keydown', (ev) => {
        if (ev.target !== cell) return;
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          selectDate(date);
        }
      });
      frag.appendChild(cell);
    }
    joinRanges(cells);
    grid.replaceChildren(frag);

    if (grid.clientHeight) fitSchedules(cells);
  }

  // ── 하루 일정 창 ("+N"을 눌렀을 때) ─────────────────
  function renderDay() {
    const date = state.dayOpen;
    if (!date) return;
    const list = eventsOn(date);
    $('dayHeading').textContent = dateLabel(date);
    $('dayCount').textContent = list.length ? `일정 ${list.length}개` : '';
    const frag = document.createDocumentFragment();
    if (!list.length) frag.appendChild(el('div', 'empty', '일정 없음'));
    for (const e of list) {
      const c = eventColors(e);
      const row = el('button', 'day-row');
      row.type = 'button';
      row.style.background = c.bg;
      if (e.pending) row.classList.add('pending');
      const time = el('span', 'time', timeTextOn(e, date));
      time.style.color = c.fg;
      row.appendChild(time);
      row.appendChild(el('span', 'title', e.title));
      if (e.location) {
        const m = el('span', 'meta', e.location);
        m.style.color = c.fg;
        row.appendChild(m);
      }
      row.addEventListener('click', () => {
        closeDay();
        openEdit(e);
      });
      frag.appendChild(row);
    }
    $('dayList').replaceChildren(frag);
  }
  function openDay(date) {
    state.dayOpen = sod(date);
    renderDay();
    $('dayModal').hidden = false;
    $('dayClose').focus();
  }
  function closeDay() {
    $('dayModal').hidden = true;
    state.dayOpen = null;
  }

  // ── 그리기: 바닥줄 ───────────────────────────────────
  function visibleCalendars() {
    const hidden = new Set((state.app && state.app.settings.hiddenCalendars) || []);
    return state.calendars.filter((c) => !hidden.has(c.id) && c.selected !== false);
  }

  function renderFooter() {
    const legend = $('legend');
    const cals = visibleCalendars();
    const frag = document.createDocumentFragment();
    const addLegend = (color, text) => {
      const item = el('span');
      const dot = el('span', 'dot');
      dot.style.background = color;
      item.appendChild(dot);
      item.appendChild(document.createTextNode(text));
      frag.appendChild(item);
    };
    // 색 설명은 캘린더별로 칠할 때만 적는다 (어느 색이 어느 캘린더인지). 시간·종일로 칠할 때는 적지 않는다.
    if (colorMode() === 'calendar') {
      cals.slice(0, 4).forEach((c) => addLegend(colorsFor(c).dot, c.name.length > 8 ? c.name.slice(0, 8) + '…' : c.name));
      if (cals.length > 4) frag.appendChild(el('span', null, `+${cals.length - 4}`));
    }
    legend.replaceChildren(frag);

    const status = $('status');
    status.classList.toggle('error', !!state.error && !state.loading);
    if (state.loading && !state.updatedAt) status.textContent = '불러오는 중…';
    else if (state.error) status.textContent = state.error.length > 26 ? state.error.slice(0, 26) + '…' : state.error;
    else if (state.updatedAt) status.textContent = `${hm(new Date(state.updatedAt))} 업데이트${state.app && state.app.demo ? ' · 예시 데이터' : ''}`;
    else status.textContent = '';
    status.title = state.error || '';
    status.hidden = !status.textContent || !(state.error || !state.updatedAt || state.app.demo);
    $('refreshBtn').title = state.updatedAt ? `마지막 업데이트 ${hm(new Date(state.updatedAt))} · 지금 새로고침` : '지금 새로고침';
    $('refreshBtn').classList.toggle('spin', state.loading);
    renderUpdate();
  }

  // 창 안에서 업데이트: 새 버전을 받는 중이면 진행률, 다 받으면 누를 수 있는 단추
  function renderUpdate() {
    const btn = $('updateBtn');
    const up = (state.app && state.app.update) || {};
    if (up.status === 'ready') {
      btn.hidden = false;
      btn.disabled = false;
      btn.textContent = `새 버전 ${up.version} 설치`;
      btn.title = '누르면 설치하고 다시 켜져요. 10초쯤 걸려요.';
    } else if (up.status === 'downloading') {
      btn.hidden = false;
      btn.disabled = true;
      btn.textContent = `새 버전 받는 중 ${up.percent || 0}%`;
      btn.title = '다 받으면 누를 수 있어요.';
    } else {
      btn.hidden = true;
    }
  }

  function renderAll() {
    indexEvents();
    renderHeader();
    renderDay();
    renderFooter();
    renderQuick();
    // 로딩 안내와 입력 미리보기가 차지하는 높이까지 반영해서 칸을 잰다.
    renderGrid();
  }

  // ── 달 이동 · 날짜 선택 ──────────────────────────────
  function selectDate(date) {
    state.selected = sod(date);
    state.addDate = same(date, state.today) ? null : sod(date);
    if (date.getMonth() !== state.viewM || date.getFullYear() !== state.viewY) {
      state.viewY = date.getFullYear();
      state.viewM = date.getMonth();
    }
    afterNavigate();
  }
  function shiftMonth(delta) {
    const d = new Date(state.viewY, state.viewM + delta, 1);
    state.viewY = d.getFullYear();
    state.viewM = d.getMonth();
    afterNavigate();
  }
  function goToday() {
    state.today = sod(new Date());
    state.viewY = state.today.getFullYear();
    state.viewM = state.today.getMonth();
    state.selected = state.today;
    state.addDate = null;
    afterNavigate();
  }

  // ── 일정 불러오기 ────────────────────────────────────
  // 지금 화면에 꼭 필요한 범위 (보고 있는 달 + 머리말에 일정 수를 적는 오늘)
  function neededRange() {
    const g = gridRange();
    const lo = new Date(Math.min(g.start, state.today));
    const hi = new Date(Math.max(g.end, addDays(state.today, 1)));
    return { lo, hi };
  }
  // 한 번에 받아 두는 범위: 보고 있는 달의 앞 3달 ~ 뒤 3달.
  // 이전 달로 가든 다음 달로 가든 구글에 다시 묻지 않고, 받아 둔 것을 바로 보여 주기 위해서다.
  function fetchRange() {
    const n = neededRange();
    const lo = new Date(Math.min(n.lo, addDays(new Date(state.viewY, state.viewM - 3, 1), -7)));
    const hi = new Date(Math.max(n.hi, addDays(new Date(state.viewY, state.viewM + 4, 1), 7)));
    return { lo, hi };
  }
  function rangeCovers() {
    if (!state.loadedRange) return false;
    const w = neededRange();
    return state.loadedRange.lo <= w.lo && state.loadedRange.hi >= w.hi;
  }
  // 받아 둔 범위의 끝에 가까워졌는지: 바로 앞·뒤 달이 범위 밖이면 미리 더 받아 둔다
  function nearEdge() {
    if (!state.loadedRange) return true;
    const prev = new Date(state.viewY, state.viewM - 1, 1);
    const next = new Date(state.viewY, state.viewM + 2, 1);
    return state.loadedRange.lo > prev || state.loadedRange.hi < next;
  }
  // 달·날짜를 옮긴 뒤: 받아 둔 게 있으면 바로 그리고, 없을 때만 기다린다
  function afterNavigate() {
    renderAll();
    if (!rangeCovers() || nearEdge()) load();
  }

  async function load(opts) {
    if (!state.app || (!state.app.connected && !state.app.demo)) return;
    const seq = ++state.loadSeq;
    const range = fetchRange();
    state.loading = true;
    renderFooter();
    try {
      const data = await api.load({ timeMin: range.lo.toISOString(), timeMax: range.hi.toISOString(), fresh: !!(opts && opts.fresh) });
      if (seq !== state.loadSeq) return;
      const pending = state.events.filter((e) => e.pending);
      state.calendars = data.calendars;
      for (const e of data.events) e.holidayKind = window.Holidays.kind(e, calOf(e));
      state.events = data.events.concat(pending);
      state.updatedAt = data.updatedAt;
      state.loadedRange = range;
      state.error = '';
    } catch (e) {
      if (seq !== state.loadSeq) return;
      state.error = e.message;
      if (e.code === 'auth') {
        state.app = await api.getState();
        if (state.app.clientId && state.app.hasSecret) promptRelogin();
        else openOnboarding(e.message);
      }
    } finally {
      if (seq === state.loadSeq) {
        state.loading = false;
        state.lastLoad = Date.now();
        renderAll();
      }
    }
  }

  // ── 알림(토스트) ─────────────────────────────────────
  let toastTimer = null;
  function toast(text, opts) {
    opts = opts || {};
    const box = $('toast');
    $('toastText').textContent = text;
    box.classList.toggle('error', !!opts.error);
    const btn = $('toastAction');
    if (opts.action) {
      btn.hidden = false;
      btn.textContent = opts.action;
      btn.onclick = () => {
        hideToast();
        opts.onAction();
      };
    } else {
      btn.hidden = true;
      btn.onclick = null;
    }
    box.hidden = false;
    clearTimeout(toastTimer);
    if (!opts.sticky) toastTimer = setTimeout(hideToast, opts.error ? 8000 : 6000);
  }

  // 오류 알림. 로그인이 만료된 경우에는 "다시 로그인" 단추를 보여 준다.
  function showError(err) {
    if (err && err.code === 'auth' && state.app && state.app.clientId && state.app.hasSecret) promptRelogin();
    else toast((err && err.message) || String(err), { error: true });
  }

  // ── 다시 로그인 (테스트 상태의 구글 앱은 7일마다 로그인이 풀린다) ──
  let reloginBusy = false;
  function promptRelogin() {
    if (reloginBusy) return;
    toast('구글 로그인이 만료됐어요.', { error: true, sticky: true, action: '다시 로그인', onAction: relogin });
  }
  async function relogin() {
    if (reloginBusy) return;
    reloginBusy = true;
    toast('브라우저에서 구글 로그인을 마쳐 주세요…', { sticky: true, action: '취소', onAction: () => api.cancelConnect() });
    try {
      state.app = await api.connect(state.app.clientId, '');
      reloginBusy = false;
      hideToast();
      state.loadedRange = null;
      await load();
      toast('다시 연결됐어요.');
    } catch (e) {
      reloginBusy = false;
      toast(e.message, { error: true, sticky: true, action: '다시 로그인', onAction: relogin });
    }
  }
  function hideToast() {
    $('toast').hidden = true;
    clearTimeout(toastTimer);
  }

  // ── 한 줄 입력 ───────────────────────────────────────
  function dateLabel(d) {
    const t = state.today;
    const rel = same(d, t) ? '오늘 ' : same(d, addDays(t, 1)) ? '내일 ' : same(d, addDays(t, 2)) ? '모레 ' : '';
    const year = d.getFullYear() !== t.getFullYear() ? `${d.getFullYear()}년 ` : '';
    return `${rel}${year}${d.getMonth() + 1}월 ${d.getDate()}일 (${WD[d.getDay()]})`;
  }
  function whenLabel(allDay, start, end) {
    if (allDay) {
      const last = addDays(end, -1);
      if (same(start, last)) return `${dateLabel(start)} · 종일`;
      return `${dateLabel(start)} – ${last.getMonth() + 1}월 ${last.getDate()}일 (${WD[last.getDay()]}) · 종일`;
    }
    const nextDay = !same(start, end) && end.getTime() !== addDays(sod(start), 1).getTime();
    return `${dateLabel(start)} · ${hm(start)} – ${hm(end)}${nextDay ? ' (다음 날)' : ''}`;
  }

  function targetCalendar() {
    const writable = visibleCalendars().filter((c) => c.writable);
    const all = writable.length ? writable : state.calendars.filter((c) => c.writable);
    const wanted = state.app && state.app.settings.defaultCalendarId;
    return all.find((c) => c.id === wanted) || all.find((c) => c.primary) || all[0] || null;
  }

  function parseInput() {
    return window.QuickParse.parse($('quickInput').value, { now: new Date(), baseDate: state.addDate || state.today });
  }

  function renderQuick() {
    const chip = $('ctxChip');
    if (state.addDate && !same(state.addDate, state.today)) {
      const d = state.addDate;
      chip.replaceChildren(document.createTextNode(`${d.getMonth() + 1}/${d.getDate()} (${WD[d.getDay()]})에 추가`), icon(ICON_X));
      chip.setAttribute('aria-label', `${d.getMonth() + 1}월 ${d.getDate()}일에 추가 — 눌러서 오늘로 되돌리기`);
      chip.hidden = false;
    } else {
      chip.hidden = true;
    }
    const r = parseInput();
    const preview = $('preview');
    $('quickSend').disabled = !r;
    document.body.classList.toggle('typing', !!r);
    if (!r) {
      preview.hidden = true;
      return;
    }
    const cal = targetCalendar();
    const main = el('div', 'preview-main');
    main.appendChild(el('span', 'preview-title', r.title));
    main.appendChild(el('span', 'preview-when', whenLabel(r.allDay, r.start, r.end)));
    const side = el('div', 'preview-side');
    const hint = el('span');
    hint.appendChild(el('b', null, 'Enter'));
    hint.appendChild(document.createTextNode('로 추가'));
    side.appendChild(hint);
    if (cal) {
      const tag = el('span', 'cal-tag');
      const dot = el('span', 'dot');
      dot.style.background = colorsFor(cal).dot;
      tag.appendChild(dot);
      tag.appendChild(document.createTextNode(cal.name.length > 10 ? cal.name.slice(0, 10) + '…' : cal.name));
      side.appendChild(tag);
    }
    preview.replaceChildren(main, side);
    preview.hidden = false;
  }

  function payloadOf(allDay, start, end) {
    return allDay
      ? { allDay: true, start: ymd(start), end: ymd(end) }
      : { allDay: false, start: start.toISOString(), end: end.toISOString() };
  }

  async function submitQuick(ev) {
    ev.preventDefault();
    const input = $('quickInput');
    const text = input.value;
    const r = parseInput();
    if (!r) return;
    const cal = targetCalendar();
    if (!cal) {
      toast('일정을 넣을 수 있는 캘린더가 없어요. 설정에서 캘린더를 확인해 주세요.', { error: true });
      return;
    }
    const body = Object.assign({ calendarId: cal.id, title: r.title, location: '' }, payloadOf(r.allDay, r.start, r.end));
    const temp = Object.assign({ id: 'tmp' + state.tmpSeq++, pending: true, recurring: false, readOnly: false, link: '' }, body);
    state.events.push(temp);
    // 하나 넣고 나면 입력창을 비운다: 글자와 함께, 날짜를 눌러 생긴 "○/○에 추가" 표시도 지운다
    const addDate = state.addDate;
    input.value = '';
    state.addDate = null;
    renderAll();
    try {
      const created = await api.create(body);
      replaceEvent(temp.id, created);
      toast(`추가했어요 · ${created.title} · ${whenLabel(r.allDay, r.start, r.end)}`, {
        action: '실행 취소',
        onAction: () => removeEvent(created, true),
      });
    } catch (e) {
      state.events = state.events.filter((x) => x.id !== temp.id);
      // 넣지 못했으면 다시 시도할 수 있게 글자와 날짜 표시를 되돌린다 (그사이 새로 적거나 고른 것은 건드리지 않는다)
      if (!input.value) {
        input.value = text;
        if (!state.addDate) state.addDate = addDate;
      }
      renderAll();
      showError(e);
    }
  }

  function replaceEvent(id, next) {
    const i = state.events.findIndex((x) => x.id === id);
    if (i >= 0) state.events[i] = next;
    else state.events.push(next);
    renderAll();
  }

  async function removeEvent(e, silent) {
    const backup = state.events.slice();
    state.events = state.events.filter((x) => x.id !== e.id);
    renderAll();
    try {
      await api.remove(e.calendarId, e.id);
      if (silent) {
        toast(`취소했어요 · ${e.title}`);
        return;
      }
      toast(`삭제했어요 · ${e.title}`, {
        action: '실행 취소',
        onAction: async () => {
          try {
            const again = await api.create({
              calendarId: e.calendarId, title: e.title, location: e.location || '', description: e.description || '',
              allDay: e.allDay, start: e.start, end: e.end,
            });
            state.events.push(again);
            renderAll();
            toast(`되돌렸어요 · ${e.title}`);
          } catch (err) {
            showError(err);
          }
        },
      });
    } catch (err) {
      state.events = backup;
      renderAll();
      showError(err);
    }
  }

  // ── 일정 수정 창 ─────────────────────────────────────
  function syncEditRows() {
    const allDay = $('editAllDay').checked;
    $('editTimeRow').hidden = allDay;
    $('editEndDateWrap').hidden = !allDay;
    $('editDateLabel').textContent = allDay ? '시작하는 날' : '날짜';
    if (!allDay && !$('editStart').value) {
      $('editStart').value = '09:00';
      $('editEnd').value = '10:00';
    }
    if (allDay && !$('editEndDate').value) $('editEndDate').value = $('editDate').value;
  }

  // 설명은 읽기만 한다. 글 속의 웹 주소는 누르면 브라우저로 열린다.
  function renderDescription(raw) {
    const text = window.Describe.clean(raw);
    const frag = document.createDocumentFragment();
    for (const part of window.Describe.links(text)) {
      if (!part.url) {
        frag.appendChild(document.createTextNode(part.text));
        continue;
      }
      const a = el('a', null, part.text);
      a.href = part.url;
      a.addEventListener('click', (ev) => {
        ev.preventDefault();
        api.openExternal(part.url);
      });
      frag.appendChild(a);
    }
    $('editDesc').replaceChildren(frag);
    $('editDescWrap').hidden = !text;
  }

  function openEdit(e) {
    if (e.pending) return;
    state.editing = e;
    const cal = calOf(e);
    const s = evStart(e);
    const en = evEnd(e);
    $('editHeading').textContent = e.readOnly ? '일정 보기' : '일정 수정';
    const tag = $('editCal');
    const dot = el('span', 'dot');
    dot.style.background = e.holidayKind ? eventColors(e).dot : colorsFor(cal).dot;
    tag.replaceChildren(dot, document.createTextNode(cal ? cal.name : ''));
    $('editTitle').value = e.title;
    $('editAllDay').checked = e.allDay;
    $('editDate').value = ymd(s);
    $('editEndDate').value = e.allDay ? ymd(addDays(en, -1)) : '';
    $('editStart').value = e.allDay ? '' : hm(s);
    $('editEnd').value = e.allDay ? '' : hm(en);
    $('editLocation').value = e.location || '';
    renderDescription(e.description);
    const notes = [];
    if (e.readOnly) notes.push('읽기 전용 캘린더의 일정이라 여기서는 바꿀 수 없어요.');
    else if (e.recurring) notes.push('반복 일정이에요. 이 날짜의 일정만 바뀌어요.');
    $('editNote').textContent = notes.join(' ');
    $('editNote').hidden = !notes.length;
    for (const id of ['editTitle', 'editAllDay', 'editDate', 'editEndDate', 'editStart', 'editEnd', 'editLocation']) {
      $(id).disabled = !!e.readOnly;
    }
    $('editDelete').hidden = !!e.readOnly;
    $('editSave').hidden = !!e.readOnly;
    $('editCancel').textContent = e.readOnly ? '닫기' : '취소';
    syncEditRows();
    $('modal').hidden = false;
    $('editForm').scrollTop = 0;
    $('editDesc').scrollTop = 0;
    if (!e.readOnly) {
      $('editTitle').focus();
      $('editTitle').select();
    }
  }
  function closeEdit() {
    $('modal').hidden = true;
    state.editing = null;
  }

  async function saveEdit(ev) {
    ev.preventDefault();
    const e = state.editing;
    if (!e || e.readOnly) return closeEdit();
    const title = $('editTitle').value.trim() || '(제목 없음)';
    const date = $('editDate').value;
    if (!date) return;
    let patch;
    if ($('editAllDay').checked) {
      const s = fromYmd(date);
      let last = $('editEndDate').value ? fromYmd($('editEndDate').value) : s;
      if (last < s) last = s;
      patch = payloadOf(true, s, addDays(last, 1));
    } else {
      const s = new Date(`${date}T${$('editStart').value || '09:00'}`);
      let en = new Date(`${date}T${$('editEnd').value || $('editStart').value || '10:00'}`);
      if (en <= s) en = new Date(en.getTime() + 86400000); // 끝이 시작보다 이르면 다음 날로
      patch = payloadOf(false, s, en);
    }
    patch.title = title;
    patch.location = $('editLocation').value.trim();
    const before = Object.assign({}, e);
    closeEdit();
    replaceEvent(e.id, Object.assign({}, e, patch));
    try {
      const updated = await api.update(e.calendarId, e.id, patch);
      replaceEvent(e.id, updated);
      toast(`저장했어요 · ${updated.title}`);
    } catch (err) {
      replaceEvent(e.id, before);
      showError(err);
    }
  }

  // ── 설정 / 첫 연결 ───────────────────────────────────
  const HOME_URL = 'https://github.com/corsk970119-ux/morun';
  const PRIVACY_URL = 'https://github.com/corsk970119-ux/morun/blob/claude/fervent-cori-t6ya5q/PRIVACY.md';
  const GUIDE_URL = 'https://github.com/corsk970119-ux/morun/blob/claude/fervent-cori-t6ya5q/docs/google-login.md';
  let overlayKind = null;
  function openOverlay(kind, title, closable) {
    overlayKind = kind;
    $('overlayTitle').textContent = title;
    $('overlayClose').hidden = !closable;
    $('overlay').hidden = false;
    hideToast();
  }
  function closeOverlay() {
    $('overlay').hidden = true;
    overlayKind = null;
  }
  function group(title, ...children) {
    const g = el('div', 'group');
    if (title) g.appendChild(el('h3', null, title));
    children.forEach((c) => c && g.appendChild(c));
    return g;
  }
  function linkBtn(text, url) {
    const b = el('button', 'link', text);
    b.type = 'button';
    b.addEventListener('click', () => api.openExternal(url));
    return b;
  }
  function seg(options, current, onPick) {
    const wrap = el('div', 'seg');
    options.forEach(([value, label]) => {
      const b = el('button', null, label);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(value === current));
      b.addEventListener('click', () => onPick(value));
      wrap.appendChild(b);
    });
    return wrap;
  }
  function line(label, control) {
    const l = el('div', 'line');
    l.appendChild(el('span', null, label));
    l.appendChild(control);
    return l;
  }

  function openOnboarding(message) {
    const app = state.app;
    const canClose = app.connected || app.demo;
    openOverlay('onboarding', '구글 캘린더 연결', canClose);
    const body = $('overlayBody');

    const intro = el('p', null,
      '일정을 넣고 지우려면 내 구글 계정에 직접 연결해야 해요. 처음 한 번만 아래 순서대로 "나만 쓰는 연결 키"를 만들면 됩니다. 5분쯤 걸려요.');

    const steps = el('ol');
    const step = (...parts) => {
      const li = el('li');
      parts.forEach((p) => li.appendChild(typeof p === 'string' ? document.createTextNode(p) : p));
      steps.appendChild(li);
    };
    const b = (t) => el('b', null, t);
    step(linkBtn('Google Cloud Console', 'https://console.cloud.google.com/projectcreate'), '에서 프로젝트를 하나 만듭니다. 이름은 아무거나 괜찮아요.');
    step(linkBtn('Google Calendar API', 'https://console.cloud.google.com/apis/library/calendar-json.googleapis.com'), ' 페이지에서 ', b('사용'), '을 누릅니다.');
    step(linkBtn('Google 인증 플랫폼', 'https://console.cloud.google.com/auth/overview'), '에서 ', b('시작하기'), '를 눌러 ', b('앱 이름'), '과 ', b('이메일'), '을 넣고, 대상은 ', b('외부'), '로 만듭니다.');
    step(linkBtn('브랜딩', 'https://console.cloud.google.com/auth/branding'), ' 페이지의 ', b('애플리케이션 홈페이지'), '와 ', b('개인정보처리방침 링크'), '에 아래 "넣을 주소"를 붙여 넣고, ', b('승인된 도메인'), '에 github.com을 추가한 뒤 저장합니다. 로고는 넣지 않습니다.');
    step(linkBtn('대상(Audience)', 'https://console.cloud.google.com/auth/audience'), ' 페이지에서 ', b('앱 게시 → 확인'), '을 눌러 상태를 "프로덕션 단계"로 바꿉니다. 이렇게 해 두면 로그인이 계속 유지돼요.');
    step(linkBtn('클라이언트', 'https://console.cloud.google.com/auth/clients'), ' 메뉴에서 ', b('클라이언트 만들기 → 데스크톱 앱'), '을 고르고, 만들어진 ', b('클라이언트 ID'), '와 ', b('보안 비밀번호'), '를 아래에 붙여 넣습니다. 보안 비밀번호는 이때만 보이니 따로 적어 두세요.');
    step(b('구글 계정 연결'), '을 누르면 브라우저가 열려요. "Google에서 확인하지 않은 앱"이라고 나오면 ', b('고급 → (앱 이름)(으)로 이동'), '을 누르세요. 내가 방금 만든 앱이라 그렇게 나옵니다.');

    const urls = el('div', 'stack');
    const urlRow = (label, value) => {
      const f = el('label', 'field');
      f.appendChild(el('span', null, label));
      const i = el('input');
      i.type = 'text';
      i.readOnly = true;
      i.value = value;
      i.addEventListener('focus', () => i.select());
      f.appendChild(i);
      return f;
    };
    urls.append(
      urlRow('애플리케이션 홈페이지', HOME_URL),
      urlRow('개인정보처리방침 링크', PRIVACY_URL),
      urlRow('승인된 도메인', 'github.com')
    );
    const note = el('p');
    note.append('막히는 곳이 있으면 ', linkBtn('그림 없이 자세히 적은 설명서', GUIDE_URL), '를 보세요. 로그인이 풀렸을 때나 PC를 바꿨을 때 하는 방법도 거기 있어요.');

    const idField = el('label', 'field');
    idField.appendChild(el('span', null, '클라이언트 ID'));
    const idInput = el('input');
    idInput.type = 'text';
    idInput.placeholder = '….apps.googleusercontent.com';
    idInput.value = app.clientId || '';
    idField.appendChild(idInput);

    const secretField = el('label', 'field');
    secretField.appendChild(el('span', null, '클라이언트 보안 비밀번호'));
    const secretInput = el('input');
    secretInput.type = 'text';
    secretInput.placeholder = app.hasSecret ? '저장돼 있어요 (바꿀 때만 입력)' : 'GOCSPX-…';
    secretField.appendChild(secretInput);

    const msg = el('div', 'msg' + (message ? ' error' : ''), message || '');
    const connect = el('button', 'btn primary', '구글 계정 연결');
    connect.type = 'button';
    const cancel = el('button', 'btn', '취소');
    cancel.type = 'button';
    cancel.hidden = true;
    const demo = el('button', 'btn', '예시 데이터로 둘러보기');
    demo.type = 'button';
    const actions = el('div', 'actions');
    actions.append(connect, cancel, demo);

    connect.addEventListener('click', async () => {
      const id = idInput.value.trim();
      const secret = secretInput.value.trim();
      if (!id || (!secret && !app.hasSecret)) {
        msg.className = 'msg error';
        msg.textContent = '클라이언트 ID와 보안 비밀번호를 모두 넣어 주세요.';
        return;
      }
      connect.disabled = true;
      demo.disabled = true;
      cancel.hidden = false;
      msg.className = 'msg';
      msg.textContent = '브라우저에서 구글 로그인을 마쳐 주세요. 끝나면 자동으로 넘어갑니다…';
      try {
        state.app = await api.connect(id, secret);
        closeOverlay();
        state.events = [];
        state.calendars = [];
        state.loadedRange = null;
        renderAll();
        await load();
        toast('구글 캘린더에 연결됐어요.');
      } catch (e) {
        msg.className = 'msg error';
        msg.textContent = e.message;
      } finally {
        connect.disabled = false;
        demo.disabled = false;
        cancel.hidden = true;
      }
    });
    cancel.addEventListener('click', () => api.cancelConnect());
    demo.addEventListener('click', async () => {
      state.app = await api.setDemo(true);
      closeOverlay();
      state.loadedRange = null;
      await load();
      toast('예시 데이터예요. 여기서 바꾼 내용은 저장되지 않아요.');
    });

    const form = el('div', 'stack');
    form.append(idField, secretField, msg, actions);
    body.replaceChildren(group(null, intro), group('연결 키 만들기', steps, note), group('넣을 주소 (4번에서 사용)', urls), group('붙여 넣고 연결', form));
  }

  // 설정값(위치, 투명도)을 화면에 반영한다
  function applyLook() {
    const st = state.app.settings;
    document.body.dataset.side = st.side;
    document.documentElement.style.setProperty('--panel-alpha', String(st.opacity));
  }

  async function saveSettings(patch) {
    try {
      state.app = await api.setSettings(patch);
      applyLook();
    } catch (e) {
      toast(e.message, { error: true });
    }
  }

  function openSettings() {
    const app = state.app;
    openOverlay('settings', '설정', true);
    const body = $('overlayBody');

    // 계정
    const account = el('div', 'stack');
    if (app.connected && !app.demo) {
      account.appendChild(el('p', null, `${app.email || '구글 계정'}에 연결돼 있어요.`));
      const out = el('button', 'btn danger', '연결 해제');
      out.type = 'button';
      out.addEventListener('click', async () => {
        state.app = await api.disconnect();
        state.events = [];
        state.calendars = [];
        state.updatedAt = 0;
        renderAll();
        openOnboarding();
      });
      const acts = el('div', 'actions');
      acts.appendChild(out);
      account.appendChild(acts);
      const help = el('p');
      help.append('로그인이 풀렸거나 PC를 바꿨다면 ', linkBtn('구글 연결 방법 설명서', GUIDE_URL), '를 보세요.');
      account.appendChild(help);
    } else {
      const p = el('p');
      p.appendChild(el('span', 'badge', '예시 데이터'));
      p.appendChild(document.createTextNode(' 로 보고 있어요. 여기서 바꾼 내용은 저장되지 않아요.'));
      account.appendChild(p);
      const go = el('button', 'btn primary', '구글 계정 연결하기');
      go.type = 'button';
      go.addEventListener('click', async () => {
        if (!app.forceDemo) state.app = await api.setDemo(false);
        openOnboarding();
      });
      const acts = el('div', 'actions');
      acts.appendChild(go);
      account.appendChild(acts);
    }

    // 캘린더
    const hidden = new Set(app.settings.hiddenCalendars);
    const calList = el('div', 'cal-list');
    state.calendars.forEach((c) => {
      const label = el('label');
      const cb = el('input');
      cb.type = 'checkbox';
      cb.checked = !hidden.has(c.id);
      cb.addEventListener('change', async () => {
        if (cb.checked) hidden.delete(c.id);
        else hidden.add(c.id);
        await saveSettings({ hiddenCalendars: Array.from(hidden) });
        state.loadedRange = null;
        load();
      });
      const dot = el('span', 'dot');
      dot.style.background = colorsFor(c).dot;
      label.append(cb, dot, document.createTextNode(c.name));
      if (!c.writable) label.appendChild(el('small', null, '읽기 전용'));
      calList.appendChild(label);
    });
    if (!state.calendars.length) calList.appendChild(el('p', null, '아직 불러온 캘린더가 없어요.'));

    const select = el('select');
    state.calendars.filter((c) => c.writable).forEach((c) => {
      const o = el('option', null, c.name);
      o.value = c.id;
      select.appendChild(o);
    });
    const target = targetCalendar();
    if (target) select.value = target.id;
    select.addEventListener('change', () => saveSettings({ defaultCalendarId: select.value }));
    const targetField = el('label', 'field');
    targetField.append(el('span', null, '한 줄 입력으로 넣는 일정이 들어갈 캘린더'), select);

    // 화면
    const reopen = async (patch) => {
      await saveSettings(patch);
      openSettings();
    };
    const sideSeg = seg([['left', '왼쪽'], ['right', '오른쪽']], app.settings.side, (v) => reopen({ side: v }));
    const sizeSeg = seg([['quarter', '1/4'], ['third', '1/3'], ['half', '1/2']], app.settings.size, (v) => reopen({ size: v }));
    const layerSeg = seg([['top', '다른 창 위'], ['normal', '보통 창'], ['desktop', '다른 창 아래']], app.settings.layer, (v) => reopen({ layer: v }));
    const layerHelp = el('p', null, {
      top: '항상 다른 프로그램 위에 떠 있어요. 가리고 싶을 때는 작업표시줄 아이콘을 눌러 숨기세요.',
      normal: '다른 프로그램처럼 움직여요. 작업표시줄 아이콘을 누르면 앞으로 나와요.',
      desktop: '바탕화면에 붙어서 다른 프로그램 아래에 깔려요. 바탕화면을 볼 때만 보여요.',
    }[app.settings.layer] || '');
    const auto = el('label', 'check');
    const autoCb = el('input');
    autoCb.type = 'checkbox';
    autoCb.checked = app.settings.autoLaunch;
    autoCb.disabled = !app.packaged;
    autoCb.addEventListener('change', () => saveSettings({ autoLaunch: autoCb.checked }));
    auto.append(autoCb, el('span', null, 'Windows를 켤 때 자동으로 실행'));

    const colorSeg = seg([['type', '시간·종일'], ['calendar', '캘린더별']], app.settings.colorBy, async (v) => {
      await saveSettings({ colorBy: v });
      renderAll();
      openSettings();
    });
    const alpha = el('input');
    alpha.type = 'range';
    alpha.min = '40';
    alpha.max = '100';
    alpha.step = '2';
    alpha.value = String(Math.round(app.settings.opacity * 100));
    alpha.setAttribute('aria-label', '바탕 진하기');
    alpha.addEventListener('input', () => document.documentElement.style.setProperty('--panel-alpha', String(alpha.value / 100)));
    alpha.addEventListener('change', () => saveSettings({ opacity: alpha.value / 100 }));

    // 업데이트
    const upText = (r) => {
      const st = r.status || (state.app.update || {}).status;
      if (st === 'ready') return `새 버전(${r.version})을 받아 뒀어요. 누르면 설치하고 다시 켜져요.`;
      if (st === 'downloading') return `새 버전(${r.version})을 받는 중이에요 (${r.percent || 0}%). 다 받으면 캘린더 아래 단추를 누를 수 있어요.`;
      if (r.result === 'latest') return `지금 버전(${r.current})이 최신이에요.`;
      if (r.result === 'error') return r.message;
      if (r.result === 'dev') return '설치본에서만 업데이트를 확인할 수 있어요.';
      return '10분마다 새 버전을 확인해요. 새 버전이 있으면 캘린더 아래에 [새 버전] 단추가 떠요.';
    };
    const up0 = app.update || {};
    const upMsg = el('p', null, upText(up0));
    const upBtn = el('button', 'btn' + (up0.status === 'ready' ? ' primary' : ''), up0.status === 'ready' ? '지금 설치하고 다시 시작' : '업데이트 확인');
    upBtn.type = 'button';
    upBtn.disabled = !app.packaged;
    upBtn.addEventListener('click', async () => {
      if ((state.app.update || {}).status === 'ready') return api.installUpdate();
      upBtn.disabled = true;
      upMsg.textContent = '확인하는 중…';
      try {
        const r = await api.checkUpdate();
        state.app.update = { enabled: r.enabled, status: r.status, version: r.version, percent: r.percent };
        upMsg.textContent = upText(r);
        if (r.status === 'ready') {
          upBtn.textContent = '지금 설치하고 다시 시작';
          upBtn.classList.add('primary');
        }
        renderUpdate();
      } catch (e) {
        upMsg.textContent = e.message;
      }
      upBtn.disabled = !app.packaged;
    });
    const upActs = el('div', 'actions');
    upActs.appendChild(upBtn);

    const about = el('p', null, `바탕화면 캘린더 ${app.version} · 작업표시줄 아이콘을 누르면 숨기거나 다시 보여 줘요.`);

    body.replaceChildren(
      group('구글 계정', account),
      group('보여 줄 캘린더', calList, targetField),
      group('화면', line('표시 방식', layerSeg), layerHelp, line('위치', sideSeg), line('크기', sizeSeg), line('일정 색', colorSeg), line('바탕 진하기', alpha), auto),
      group('업데이트', upMsg, upActs),
      group(null, about)
    );
  }

  // ── 작업표시줄·트레이 아이콘(오늘 날짜) ──────────────
  function drawIcon(size) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    const r = size * 0.2;
    g.beginPath();
    g.roundRect(0, 0, size, size, r);
    g.clip();
    g.fillStyle = '#f4f6f8';
    g.fillRect(0, 0, size, size);
    g.fillStyle = '#4f8df5';
    g.fillRect(0, 0, size, size * 0.28);
    g.fillStyle = '#14181f';
    g.font = `800 ${Math.round(size * 0.56)}px 'Pretendard Variable', 'Malgun Gothic', sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.fillText(String(state.today.getDate()), size / 2, size * 0.86);
    return c.toDataURL('image/png');
  }
  function updateIcon() {
    try {
      api.setIcon(drawIcon(32), drawIcon(64));
    } catch (_) {
      /* 아이콘은 없어도 된다 */
    }
  }

  // ── 시간 흐름 ────────────────────────────────────────
  function tick() {
    const today = sod(new Date());
    if (!same(today, state.today)) {
      const followed = same(state.selected, state.today);
      state.today = today;
      if (followed) {
        state.selected = today;
        state.viewY = today.getFullYear();
        state.viewM = today.getMonth();
      }
      updateIcon();
      renderAll();
      load();
      return;
    }
    renderHeader();
    if (Date.now() - state.lastLoad > 5 * 60 * 1000 && !state.loading) load();
  }

  // ── 이벤트 연결 ──────────────────────────────────────
  function bind() {
    $('prevMonth').addEventListener('click', () => shiftMonth(-1));
    $('nextMonth').addEventListener('click', () => shiftMonth(1));
    $('goToday').addEventListener('click', goToday);
    $('refreshBtn').addEventListener('click', () => load({ fresh: true }));
    $('settingsBtn').addEventListener('click', openSettings);
    $('hideBtn').addEventListener('click', () => api.hide());
    $('quitBtn').addEventListener('click', () => api.quit());
    $('updateBtn').addEventListener('click', () => {
      if ((state.app.update || {}).status === 'ready') api.installUpdate();
    });

    const input = $('quickInput');
    input.addEventListener('input', renderQuick);
    input.addEventListener('focus', renderQuick);
    input.addEventListener('blur', () => setTimeout(() => {
      if (document.activeElement !== input) {
        $('preview').hidden = true;
        document.body.classList.remove('typing');
      }
    }, 150));
    $('quickForm').addEventListener('submit', submitQuick);
    $('ctxChip').addEventListener('click', () => {
      state.addDate = null;
      renderQuick();
      input.focus();
    });

    $('editForm').addEventListener('submit', saveEdit);
    $('editAllDay').addEventListener('change', syncEditRows);
    $('editCancel').addEventListener('click', closeEdit);
    $('editDelete').addEventListener('click', () => {
      const e = state.editing;
      closeEdit();
      if (e) removeEvent(e);
    });
    $('modal').addEventListener('mousedown', (ev) => {
      if (ev.target === $('modal')) closeEdit();
    });
    $('dayClose').addEventListener('click', closeDay);
    $('dayAdd').addEventListener('click', () => {
      const d = state.dayOpen;
      closeDay();
      if (d) selectDate(d);
      input.focus();
    });
    $('dayModal').addEventListener('mousedown', (ev) => {
      if (ev.target === $('dayModal')) closeDay();
    });
    $('overlayClose').addEventListener('click', closeOverlay);

    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        if (!$('modal').hidden) return closeEdit();
        if (!$('dayModal').hidden) return closeDay();
        if (!$('overlay').hidden && !$('overlayClose').hidden) return closeOverlay();
        if (document.activeElement === input) {
          if (input.value) {
            input.value = '';
            renderQuick();
          } else {
            input.blur();
          }
        }
        return;
      }
      // 아무 데서나 글자를 치면 한 줄 입력으로
      if (!$('modal').hidden || !$('dayModal').hidden || !$('overlay').hidden) return;
      const t = ev.target;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (ev.key.length === 1 && ev.key !== ' ') input.focus();
      else if (ev.key === 'Process') input.focus(); // 한글 입력기
    });

    let resizeRaf = 0;
    // 새 버전 안내나 오류가 표시될 때도 달력 높이에 맞춰 +N을 다시 계산한다.
    const resizeGrid = new ResizeObserver(() => {
      cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(renderGrid);
    });
    resizeGrid.observe($('grid'));
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && Date.now() - state.lastLoad > 60 * 1000) load();
    });

    api.onCommand((msg) => {
      if (msg.type === 'refresh') load();
      else if (msg.type === 'settings') {
        if (state.app.connected || state.app.demo) openSettings();
      } else if (msg.type === 'state') {
        state.app = msg.state;
        applyLook();
        renderAll();
      } else if (msg.type === 'update') {
        // 새 버전 발견 → 받는 중 → 설치 준비. 바닥줄의 [새 버전] 단추가 바뀐다.
        const before = (state.app.update || {}).status;
        state.app.update = msg.state;
        renderUpdate();
        if (msg.state.status === 'ready' && before !== 'ready') {
          toast(`새 버전(${msg.state.version})을 받아 뒀어요.`, { action: '지금 설치', onAction: () => api.installUpdate() });
        }
      } else if (msg.type === 'toast') {
        toast(msg.text, { error: !!msg.error });
      } else if (msg.type === 'layout') {
        document.body.dataset.side = msg.side;
        requestAnimationFrame(renderGrid);
      } else if (msg.type === 'smoke') {
        if (msg.click) {
          $(msg.click).click();
        } else if (msg.open === 'described') {
          // 점검용: 설명이 적힌 오늘 일정을 눌렀을 때처럼 연다
          const e = eventsOn(state.today).find((x) => window.Describe.clean(x.description));
          if (e) openEdit(e);
        } else {
          input.focus();
          input.value = msg.text;
          renderQuick();
        }
      }
    });
  }

  // ── 시작 ─────────────────────────────────────────────
  async function init() {
    state.app = await api.getState();
    applyLook();
    bind();
    try {
      await document.fonts.ready;
    } catch (_) {
      /* 글꼴 대기 실패는 무시 */
    }
    renderAll();
    updateIcon();
    if (!state.app.connected && !state.app.demo) openOnboarding();
    else await load();
    api.ready({});
    setInterval(tick, 30 * 1000);
  }

  init().catch((e) => {
    console.error(e);
    document.body.appendChild(el('pre', null, String((e && e.stack) || e)));
    if (api && api.ready) api.ready({ error: String(e) });
  });
})();
