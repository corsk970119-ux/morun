const test = require('node:test');
const assert = require('node:assert/strict');
const { clean, links, MAX_LENGTH } = require('../src/renderer/describe.js');

test('그냥 글로 된 설명은 줄바꿈을 살려 그대로 보여 준다', () => {
  assert.equal(clean('스케일링 + 정기 검진\n보험증 챙기기'), '스케일링 + 정기 검진\n보험증 챙기기');
  assert.equal(clean('  앞뒤 빈칸  \r\n둘째 줄   \r\n\r\n\r\n\r\n넷째 줄\n'), '앞뒤 빈칸\n둘째 줄\n\n넷째 줄');
  assert.equal(clean('3 < 5 이고 a > b'), '3 < 5 이고 a > b', '부등호는 태그로 보지 않는다');
});

test('없는 설명', () => {
  for (const v of ['', null, undefined, 0, {}, '   \n ']) assert.equal(clean(v), '');
});

test('HTML 설명: 굵게·줄바꿈·목록', () => {
  assert.equal(clean('<b>안건</b><ul><li>12월 일정 확인</li><li>연말 휴가 조율</li></ul>끝'), '안건\n• 12월 일정 확인\n• 연말 휴가 조율\n끝');
  assert.equal(clean('첫 줄<br>둘째 줄<br/>셋째 줄<BR />넷째 줄'), '첫 줄\n둘째 줄\n셋째 줄\n넷째 줄');
  assert.equal(clean('<p>문단 하나</p><p>문단 둘</p>'), '문단 하나\n문단 둘');
  assert.equal(clean('준비물<ul><li>운동화</li></ul>'), '준비물\n• 운동화');
  assert.equal(clean('<span style="color:red">빨강</span> <i>기울임</i> <u>밑줄</u>'), '빨강 기울임 밑줄');
  assert.equal(clean('<style>p{color:red}</style><p>보이는 글</p><script>alert(1)</script>'), '보이는 글');
});

test('HTML 문자 표현을 글자로 바꾼다', () => {
  assert.equal(clean('A &amp; B &lt;3 &quot;따옴표&quot; &#39;작은&#39; &#x2764; &nbsp;끝'), 'A & B <3 "따옴표" \'작은\' ❤  끝');
  assert.equal(clean('모르는 &zzzz; 표현과 R&D는 그대로'), '모르는 &zzzz; 표현과 R&D는 그대로');
  assert.equal(clean('<b>&lt;b&gt;</b> 는 글자로 남는다'), '<b> 는 글자로 남는다');
});

test('링크: 보이는 글자와 주소를 함께 적는다', () => {
  assert.equal(clean('자료: <a href="https://example.com/notes">공유 문서</a>'), '자료: 공유 문서 (https://example.com/notes)');
  assert.equal(clean('<a href="https://example.com/">https://example.com</a>'), 'https://example.com/', '글자와 주소가 같으면 한 번만');
  assert.equal(clean("<a target='_blank' href='https://a.example/x?a=1&amp;b=2'><b>열기</b></a>"), '열기 (https://a.example/x?a=1&b=2)');
  assert.equal(clean('<a href="mailto:kim@example.com">kim@example.com</a>에게 문의'), 'kim@example.com에게 문의');
  assert.equal(clean('<a href="javascript:alert(1)">눌러 보세요</a>'), '눌러 보세요', '웹 주소가 아니면 글자만');
  assert.equal(
    clean('<a href="https://www.google.com/url?q=https%3A%2F%2Fexample.com%2Fa%3Fb%3D1&amp;sa=D&amp;ust=1">지도</a>'),
    '지도 (https://example.com/a?b=1)',
    '구글이 감싼 주소는 진짜 주소로'
  );
});

test('화상 회의 안내 구간은 뺀다', () => {
  const meet =
    '회의 메모\n\n-::~:~::~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~::~:~::-\n' +
    'Google Meet으로 참여: https://meet.google.com/abc-defg-hij\n' +
    '-::~:~::~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~::~:~::-';
  assert.equal(clean(meet), '회의 메모');
  assert.equal(clean(meet.replace('회의 메모\n\n', '')), '', '안내 구간뿐이면 설명이 없는 것으로 본다');
});

test('너무 긴 설명은 잘라서 보여 준다', () => {
  const long = clean('가'.repeat(MAX_LENGTH + 500));
  assert.equal(long.length, MAX_LENGTH + 2);
  assert.ok(long.endsWith(' …'));
  assert.equal(clean('가'.repeat(MAX_LENGTH)).length, MAX_LENGTH);
});

test('글 속의 웹 주소 찾기', () => {
  assert.deepEqual(links('그냥 글'), [{ text: '그냥 글' }]);
  assert.deepEqual(links(''), []);
  assert.deepEqual(links('자료: https://example.com/a. 끝'), [
    { text: '자료: ' },
    { text: 'https://example.com/a', url: 'https://example.com/a' },
    { text: '. 끝' },
  ]);
  assert.deepEqual(links('공유 문서 (https://example.com/notes)'), [
    { text: '공유 문서 (' },
    { text: 'https://example.com/notes', url: 'https://example.com/notes' },
    { text: ')' },
  ]);
  assert.deepEqual(
    links('https://ko.wikipedia.org/wiki/달력_(동음이의)\nhttp://a.example/x?y=1,'),
    [
      { text: 'https://ko.wikipedia.org/wiki/달력_(동음이의)', url: 'https://ko.wikipedia.org/wiki/달력_(동음이의)' },
      { text: '\n' },
      { text: 'http://a.example/x?y=1', url: 'http://a.example/x?y=1' },
      { text: ',' },
    ],
    '주소 안의 괄호 짝은 살리고, 끝의 쉼표는 뺀다'
  );
  assert.deepEqual(links('https:// 만 있으면 주소가 아니다'), [{ text: 'https:// 만 있으면 주소가 아니다' }]);
  // 나눈 조각을 다시 붙이면 원래 글이 된다
  const text = '가 https://a.example/1) 나 (http://b.example/2). 다';
  assert.equal(links(text).map((p) => p.text).join(''), text);
});
