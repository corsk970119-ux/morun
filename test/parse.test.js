const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('../src/renderer/parse.js');

// 기준 시각: 2026-12-03 (목) 13:20
const NOW = new Date(2026, 11, 3, 13, 20);

function fmt(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function day(d) {
  return fmt(d).slice(0, 10);
}
function check(input, expected, opts) {
  const r = parse(input, Object.assign({ now: NOW }, opts));
  assert.ok(r, `"${input}" 해석 실패`);
  const got = {
    title: r.title,
    allDay: r.allDay,
    start: r.allDay ? day(r.start) : fmt(r.start),
    end: r.allDay ? day(r.end) : fmt(r.end),
  };
  assert.deepEqual(got, expected, `"${input}"`);
}

test('시간만: 오늘, 기본 1시간', () => {
  check('오후5시 병원', { title: '병원', allDay: false, start: '2026-12-03 17:00', end: '2026-12-03 18:00' });
  check('오후 5시 병원', { title: '병원', allDay: false, start: '2026-12-03 17:00', end: '2026-12-03 18:00' });
  check('병원 오후 5시', { title: '병원', allDay: false, start: '2026-12-03 17:00', end: '2026-12-03 18:00' });
  check('5시에 병원', { title: '병원', allDay: false, start: '2026-12-03 17:00', end: '2026-12-03 18:00' });
  check('17:30 저녁 약속', { title: '저녁 약속', allDay: false, start: '2026-12-03 17:30', end: '2026-12-03 18:30' });
});

test('오전/오후 추정', () => {
  check('7시 회식', { title: '회식', allDay: false, start: '2026-12-03 19:00', end: '2026-12-03 20:00' });
  // 9시는 오전으로 보는데 이미 지났으니 내일
  check('9시 회의', { title: '회의', allDay: false, start: '2026-12-04 09:00', end: '2026-12-04 10:00' });
  check('아침 7시 조깅', { title: '조깅', allDay: false, start: '2026-12-04 07:00', end: '2026-12-04 08:00' });
  check('내일 오전 12시 야식', { title: '야식', allDay: false, start: '2026-12-04 00:00', end: '2026-12-04 01:00' });
  check('내일 낮 12시 점심', { title: '점심', allDay: false, start: '2026-12-04 12:00', end: '2026-12-04 13:00' });
  check('밤 11시 영화', { title: '영화', allDay: false, start: '2026-12-03 23:00', end: '2026-12-04 00:00' });
  check('5pm call', { title: 'call', allDay: false, start: '2026-12-03 17:00', end: '2026-12-03 18:00' });
  check('내일 정오 점심', { title: '점심', allDay: false, start: '2026-12-04 12:00', end: '2026-12-04 13:00' });
});

test('분, 반, 한글 숫자', () => {
  check('오후 3시 30분 미팅', { title: '미팅', allDay: false, start: '2026-12-03 15:30', end: '2026-12-03 16:30' });
  check('3시반 미팅', { title: '미팅', allDay: false, start: '2026-12-03 15:30', end: '2026-12-03 16:30' });
  check('내일 오전 10시 반 미팅', { title: '미팅', allDay: false, start: '2026-12-04 10:30', end: '2026-12-04 11:30' });
  check('오후 다섯시 병원', { title: '병원', allDay: false, start: '2026-12-03 17:00', end: '2026-12-03 18:00' });
  check('내일 열두시 점심', { title: '점심', allDay: false, start: '2026-12-04 12:00', end: '2026-12-04 13:00' });
  // "반상회"의 "반"을 30분으로 먹으면 안 된다
  check('7시 반상회', { title: '반상회', allDay: false, start: '2026-12-03 19:00', end: '2026-12-03 20:00' });
});

test('시간 범위와 길이', () => {
  check('3시~5시 회의', { title: '회의', allDay: false, start: '2026-12-03 15:00', end: '2026-12-03 17:00' });
  check('오후 2시부터 4시까지 세미나', { title: '세미나', allDay: false, start: '2026-12-03 14:00', end: '2026-12-03 16:00' });
  check('14:00-15:30 미팅', { title: '미팅', allDay: false, start: '2026-12-03 14:00', end: '2026-12-03 15:30' });
  check('내일 오전 11시~1시 브런치', { title: '브런치', allDay: false, start: '2026-12-04 11:00', end: '2026-12-04 13:00' });
  check('3시 회의 2시간', { title: '회의', allDay: false, start: '2026-12-03 15:00', end: '2026-12-03 17:00' });
  check('4시 통화 30분 동안', { title: '통화', allDay: false, start: '2026-12-03 16:00', end: '2026-12-03 16:30' });
  check('3시부터 회의', { title: '회의', allDay: false, start: '2026-12-03 15:00', end: '2026-12-03 16:00' });
});

test('상대 날짜', () => {
  check('내일 3시 치과', { title: '치과', allDay: false, start: '2026-12-04 15:00', end: '2026-12-04 16:00' });
  check('모레 종일 출장', { title: '출장', allDay: true, start: '2026-12-05', end: '2026-12-06' });
  check('오늘 5시 병원', { title: '병원', allDay: false, start: '2026-12-03 17:00', end: '2026-12-03 18:00' });
  // 날짜를 명시하면 지난 시각이어도 그대로 둔다
  check('오늘 9시 회의', { title: '회의', allDay: false, start: '2026-12-03 09:00', end: '2026-12-03 10:00' });
  check('3일 뒤 이사', { title: '이사', allDay: true, start: '2026-12-06', end: '2026-12-07' });
  check('2주 후 여행', { title: '여행', allDay: true, start: '2026-12-17', end: '2026-12-18' });
  check('내일은 병원', { title: '병원', allDay: true, start: '2026-12-04', end: '2026-12-05' });
});

test('요일', () => {
  check('금요일 저녁 7시 회식', { title: '회식', allDay: false, start: '2026-12-04 19:00', end: '2026-12-04 20:00' });
  check('토요일 결혼식', { title: '결혼식', allDay: true, start: '2026-12-05', end: '2026-12-06' });
  check('목요일 운동', { title: '운동', allDay: true, start: '2026-12-03', end: '2026-12-04' }); // 오늘이 목요일
  check('수요일 10시 회의', { title: '회의', allDay: false, start: '2026-12-09 10:00', end: '2026-12-09 11:00' });
  check('다음주 화요일 저녁 7시 회식', { title: '회식', allDay: false, start: '2026-12-08 19:00', end: '2026-12-08 20:00' });
  check('다음 주 월요일 보고', { title: '보고', allDay: true, start: '2026-12-07', end: '2026-12-08' });
  check('이번주 일요일 등산', { title: '등산', allDay: true, start: '2026-12-06', end: '2026-12-07' });
  check('다음주 치과', { title: '치과', allDay: true, start: '2026-12-10', end: '2026-12-11' });
});

test('날짜 직접 입력', () => {
  check('12/25 크리스마스 파티', { title: '크리스마스 파티', allDay: true, start: '2026-12-25', end: '2026-12-26' });
  check('12월 25일 오후 6시 파티', { title: '파티', allDay: false, start: '2026-12-25 18:00', end: '2026-12-25 19:00' });
  check('12.17 송년회 7시', { title: '송년회', allDay: false, start: '2026-12-17 19:00', end: '2026-12-17 20:00' });
  check('17일 송년회', { title: '송년회', allDay: true, start: '2026-12-17', end: '2026-12-18' });
  check('1일 월세', { title: '월세', allDay: true, start: '2027-01-01', end: '2027-01-02' }); // 지난 날짜 → 다음 달
  check('1/5 신년회', { title: '신년회', allDay: true, start: '2027-01-05', end: '2027-01-06' });
  check('2027년 3월 2일 개학', { title: '개학', allDay: true, start: '2027-03-02', end: '2027-03-03' });
  check('다음달 5일 건강검진', { title: '건강검진', allDay: true, start: '2027-01-05', end: '2027-01-06' });
  check('17일에 송년회', { title: '송년회', allDay: true, start: '2026-12-17', end: '2026-12-18' });
});

test('여러 날 종일 일정', () => {
  check('9~11일 부산 출장', { title: '부산 출장', allDay: true, start: '2026-12-09', end: '2026-12-12' });
  check('9일~11일 부산 출장', { title: '부산 출장', allDay: true, start: '2026-12-09', end: '2026-12-12' });
  check('12/9~12/11 부산 출장', { title: '부산 출장', allDay: true, start: '2026-12-09', end: '2026-12-12' });
  check('내일부터 3일간 휴가', { title: '휴가', allDay: true, start: '2026-12-04', end: '2026-12-07' });
  check('토요일 2박 3일 제주', { title: '제주', allDay: true, start: '2026-12-05', end: '2026-12-08' });
});

test('제목만 / 헷갈리기 쉬운 입력', () => {
  check('병원', { title: '병원', allDay: true, start: '2026-12-03', end: '2026-12-04' });
  check('2시간 공부', { title: '2시간 공부', allDay: true, start: '2026-12-03', end: '2026-12-04' });
  check('오늘의집 배송', { title: '오늘의집 배송', allDay: true, start: '2026-12-03', end: '2026-12-04' });
  check('5시', { title: '새 일정', allDay: false, start: '2026-12-03 17:00', end: '2026-12-03 18:00' });
  check('생일 선물 사기', { title: '생일 선물 사기', allDay: true, start: '2026-12-03', end: '2026-12-04' });
  assert.equal(parse('   ', { now: NOW }), null);
});

test('선택한 날짜 기준(baseDate)', () => {
  const base = new Date(2026, 11, 17);
  check('7시 송년회', { title: '송년회', allDay: false, start: '2026-12-17 19:00', end: '2026-12-17 20:00' }, { baseDate: base });
  check('송년회', { title: '송년회', allDay: true, start: '2026-12-17', end: '2026-12-18' }, { baseDate: base });
  // 날짜를 직접 쓰면 그쪽이 우선
  check('내일 7시 송년회', { title: '송년회', allDay: false, start: '2026-12-04 19:00', end: '2026-12-04 20:00' }, { baseDate: base });
  // 선택한 날이 지난 날이어도 그대로 그 날에 넣는다
  check('9시 회의', { title: '회의', allDay: false, start: '2026-12-01 09:00', end: '2026-12-01 10:00' }, { baseDate: new Date(2026, 11, 1) });
});

test('추가 확인', () => {
  check('오후 2시 30분~4시 회의', { title: '회의', allDay: false, start: '2026-12-03 14:30', end: '2026-12-03 16:00' });
  check('내일 10시-12시 수업', { title: '수업', allDay: false, start: '2026-12-04 10:00', end: '2026-12-04 12:00' });
  check('25일 7시 약속', { title: '약속', allDay: false, start: '2026-12-25 19:00', end: '2026-12-25 20:00' });
  check('3.1절 행사', { title: '3.1절 행사', allDay: true, start: '2026-12-03', end: '2026-12-04' });
  check('12시 점심', { title: '점심', allDay: false, start: '2026-12-04 12:00', end: '2026-12-04 13:00' });
  check('밤 12시 마감', { title: '마감', allDay: false, start: '2026-12-04 00:00', end: '2026-12-04 01:00' });
  check('오늘 저녁 8시 넷플릭스', { title: '넷플릭스', allDay: false, start: '2026-12-03 20:00', end: '2026-12-03 21:00' });
});
