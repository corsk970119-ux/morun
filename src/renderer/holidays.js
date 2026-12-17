// 구글의 '대한민국의 휴일'에는 공휴일과 쉬지 않는 기념일이 함께 들어 있다.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./describe.js'));
  else root.Holidays = factory(root.Describe);
})(typeof self !== 'undefined' ? self : this, function (describe) {
  'use strict';

  // 구글의 분류가 없을 때만 사용한다. '크리스마스 이브' 등을 부분 일치로 잡지 않는다.
  const publicNames = new Set([
    '신정', '새해첫날', '설날', '설날연휴', '설날전날', '설날다음날', '삼일절', '3.1절', '3·1절',
    '부처님오신날', '석가탄신일', '어린이날', '현충일', '광복절', '추석', '추석연휴', '추석전날',
    '추석다음날', '개천절', '한글날', '크리스마스', '성탄절', '기독탄신일',
  ]);

  function kind(event, calendar) {
    if (!calendar || !calendar.holiday) return null;
    // 두 번째 줄부터는 기념일을 숨기는 방법 등 안내 문구가 올 수 있다.
    const label = describe.clean(event.description).split('\n', 1)[0].trim();
    if (/^(?:(?:임시|대체|법정)?\s*공휴일|(?:public|national) holiday)$/i.test(label)) return 'holiday';
    if (/^(?:(?:기타\s*)?기념일|(?:24)?절기|observance|season)$/i.test(label)) return 'observance';

    const name = (event.title || '').replace(/\s/g, '');
    if (publicNames.has(name) || /^(?:임시공휴일|대체공휴일|쉬는날)|대체공휴일$/.test(name)) return 'holiday';
    if (Number((event.start || '').slice(0, 4)) >= 2026 && /^(?:노동절|근로자의날|제헌절)$/.test(name)) return 'holiday';
    return 'observance';
  }

  function dayKind(events) {
    if (events.some((e) => e.holidayKind === 'holiday')) return 'holiday';
    if (events.some((e) => e.holidayKind === 'observance')) return 'observance';
    return null;
  }

  return { kind, dayKind };
});
