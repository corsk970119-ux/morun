const test = require('node:test');
const assert = require('node:assert/strict');
const { kind, dayKind } = require('../src/renderer/holidays.js');

const calendar = { id: 'ko.south_korea#holiday@group.v.calendar.google.com', holiday: true };
const classify = (title, description, start = '2026-12-01') => kind({ title, description, start }, calendar);

test('대한민국 휴일에서 구글의 공휴일과 기념일 표기를 우선한다', () => {
  assert.equal(classify('크리스마스', '공휴일'), 'holiday');
  assert.equal(classify('쉬는 날 한글날', '공휴일'), 'holiday');
  assert.equal(classify('올해 지정한 휴일', '공휴일\n안내'), 'holiday');
  assert.equal(classify('크리스마스 이브', '기념일\n기념일을 숨기려면 설정을 확인하세요.'), 'observance');
  assert.equal(classify('제헌절', '기념일'), 'observance');
  assert.equal(classify('국군의날', '공휴일'), 'holiday');
  assert.equal(classify('입춘', '절기'), 'observance');
});

test('HTML과 영어 표기도 첫 줄만 보고 분류한다', () => {
  assert.equal(classify('A', ' <b>공휴일</b><br>안내'), 'holiday');
  assert.equal(classify('B', 'Observance\r\nTo hide observances and public holidays'), 'observance');
  assert.equal(classify('C', 'Public holiday'), 'holiday');
  assert.equal(classify('D', 'National holiday'), 'holiday');
  assert.equal(classify('E', '기념일\n공휴일'), 'observance');
});

test('설명이 없는 휴일은 이름을 좁게 확인하고 불확실한 날은 초록으로 둔다', () => {
  for (const title of ['새해첫날', '설날 연휴', '부처님 오신 날', '어린이날', '추석', '성탄절', '쉬는 날 광복절', '대체공휴일 (한글날)', '임시공휴일']) {
    assert.equal(classify(title, ''), 'holiday', title);
  }
  for (const title of ['식목일', '어버이날', '동지', '크리스마스 이브', '섣달 그믐날', '기타 기념행사']) {
    assert.equal(classify(title), 'observance', title);
  }
  assert.equal(classify('제헌절', '', '2025-07-17'), 'observance');
  assert.equal(classify('제헌절', '', '2026-07-17'), 'holiday');
  assert.equal(classify('노동절', '', '2026-05-01'), 'holiday');
});

test('개인 일정에 같은 문구가 있어도 날짜 색을 바꾸지 않는다', () => {
  assert.equal(kind({ title: '성탄절', description: '공휴일' }, { holiday: false }), null);
  assert.equal(kind({ title: '식목일', description: '기념일' }, undefined), null);
});

test('같은 날 겹치면 순서에 관계없이 공휴일을 우선한다', () => {
  const red = { holidayKind: 'holiday' };
  const green = { holidayKind: 'observance' };
  assert.equal(dayKind([{}, green, red]), 'holiday');
  assert.equal(dayKind([red, green]), 'holiday');
  assert.equal(dayKind([{}, green]), 'observance');
  assert.equal(dayKind([{}]), null);
  assert.equal(dayKind([]), null);
});
