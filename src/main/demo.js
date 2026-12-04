// 예시 데이터: 구글 계정을 연결하기 전에 화면을 둘러보거나 자동 점검할 때 쓴다. 저장되지 않는다.
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

const CALENDARS = [
  { id: 'demo-work', name: '회사', color: '#4a86e8', primary: true, writable: true, holiday: false, selected: true },
  { id: 'demo-me', name: '개인', color: '#33b679', primary: false, writable: true, holiday: false, selected: true },
  { id: 'demo-family', name: '가족', color: '#f09300', primary: false, writable: true, holiday: false, selected: true },
  { id: 'demo#holiday@group', name: '대한민국의 휴일', color: '#d50000', primary: false, writable: false, holiday: true, selected: true },
];

const HOLIDAYS = [
  [1, 1, '신정'], [3, 1, '삼일절'], [5, 5, '어린이날'], [6, 6, '현충일'],
  [8, 15, '광복절'], [10, 3, '개천절'], [10, 9, '한글날'], [12, 25, '성탄절'],
];

class DemoCalendar {
  constructor() {
    this.seq = 1;
    this.events = [];
    this.seed(new Date());
  }

  seed(now) {
    const t = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const timed = (offset, h, m, durMin, title, cal, location, description) => {
      const s = new Date(t.getFullYear(), t.getMonth(), t.getDate() + offset, h, m);
      const e = new Date(s.getTime() + durMin * 60000);
      this.events.push({
        id: 'demo' + this.seq++, calendarId: cal, title, location: location || '', description: description || '', allDay: false,
        start: s.toISOString(), end: e.toISOString(), recurring: false, readOnly: false, link: '',
      });
    };
    const allDay = (offset, days, title, cal, readOnly) => {
      this.events.push({
        id: 'demo' + this.seq++, calendarId: cal, title, location: '', description: '', allDay: true,
        start: ymd(addDays(t, offset)), end: ymd(addDays(t, offset + days)), recurring: false, readOnly: !!readOnly, link: '',
      });
    };
    allDay(-2, 1, '월간 보고', 'demo-work');
    timed(0, 10, 0, 60, '팀 회의', 'demo-work', '3층 회의실',
      '<b>안건</b><ul><li>12월 일정 확인</li><li>연말 휴가 조율</li></ul>회의 자료: <a href="https://example.com/notes">공유 문서</a>');
    timed(0, 14, 0, 60, '디자인 리뷰', 'demo-work', '화상 회의');
    timed(0, 19, 0, 60, '헬스장', 'demo-me');
    timed(1, 14, 30, 60, '치과 예약', 'demo-me', '', '스케일링 + 정기 검진\n보험증 챙기기');
    timed(2, 12, 0, 120, '결혼식', 'demo-family', '강남');
    timed(5, 19, 0, 60, '헬스장', 'demo-me');
    allDay(6, 3, '부산 출장', 'demo-work');
    allDay(9, 1, '대청소', 'demo-me');
    allDay(12, 1, '카드 결제일', 'demo-me');
    timed(14, 19, 0, 120, '송년회', 'demo-work');
    allDay(16, 1, '엄마 생신', 'demo-family');
    timed(19, 9, 0, 60, '건강검진', 'demo-me');
    allDay(21, 1, '연차', 'demo-me');
    allDay(25, 1, '서류 제출', 'demo-work');
    allDay(28, 1, '종무식', 'demo-work');
    for (const year of [t.getFullYear() - 1, t.getFullYear(), t.getFullYear() + 1]) {
      for (const [mo, d, title] of HOLIDAYS) {
        const day = new Date(year, mo - 1, d);
        this.events.push({
          id: 'demo' + this.seq++, calendarId: 'demo#holiday@group', title, location: '', description: '', allDay: true,
          start: ymd(day), end: ymd(addDays(day, 1)), recurring: false, readOnly: true, link: '',
        });
      }
    }
  }

  async load(timeMin, timeMax, hiddenIds) {
    DemoCalendar.loads += 1;
    const hidden = new Set(hiddenIds || []);
    const lo = new Date(timeMin).getTime();
    const hi = new Date(timeMax).getTime();
    const events = this.events.filter((e) => {
      if (hidden.has(e.calendarId)) return false;
      const s = new Date(e.allDay ? e.start + 'T00:00:00' : e.start).getTime();
      const en = new Date(e.allDay ? e.end + 'T00:00:00' : e.end).getTime();
      return s < hi && en > lo;
    });
    return { calendars: CALENDARS.map((c) => Object.assign({}, c)), events: events.map((e) => Object.assign({}, e)) };
  }

  async create(ev) {
    const e = {
      id: 'demo' + this.seq++, calendarId: ev.calendarId, title: ev.title || '(제목 없음)', location: ev.location || '',
      description: ev.description || '',
      allDay: !!ev.allDay, start: ev.start, end: ev.end, recurring: false, readOnly: false, link: '',
    };
    this.events.push(e);
    return Object.assign({}, e);
  }

  async update(calendarId, id, patch) {
    const e = this.events.find((x) => x.id === id);
    if (!e) throw new Error('이미 지워졌거나 찾을 수 없는 일정이에요.');
    for (const k of ['title', 'location', 'description', 'allDay', 'start', 'end']) if (patch[k] != null) e[k] = patch[k];
    return Object.assign({}, e);
  }

  async remove(calendarId, id) {
    this.events = this.events.filter((x) => x.id !== id);
    return true;
  }
}

DemoCalendar.loads = 0; // 점검용: 몇 번 불러왔는지

module.exports = { DemoCalendar };
