const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { GoogleCalendar } = require('../src/main/google.js');

// 가짜 구글 서버: 요청을 기록하고 정해 둔 응답을 돌려준다
function fakeFetch(routes, log) {
  return async (url, init = {}) => {
    const u = new URL(url);
    const entry = { method: init.method || 'GET', path: u.pathname, query: Object.fromEntries(u.searchParams), headers: init.headers || {}, body: init.body };
    log.push(entry);
    for (const [match, respond] of routes) {
      if (match(entry)) {
        const r = respond(entry);
        return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.body };
      }
    }
    return { ok: false, status: 404, json: async () => ({ error: { message: 'no route' } }) };
  };
}

function makeClient(routes, log, auth) {
  const saved = Object.assign({ clientId: 'cid', clientSecret: 'sec', refreshToken: 'rt' }, auth);
  const g = new GoogleCalendar({
    fetch: fakeFetch(routes, log),
    openExternal: () => {},
    getAuth: () => saved,
    saveAuth: (a) => Object.assign(saved, a),
  });
  return { g, saved };
}

const tokenRoute = [(e) => e.path === '/token', () => ({ status: 200, body: { access_token: 'at1', expires_in: 3600 } })];

test('일정 불러오기: 토큰 갱신, 숨긴 캘린더 제외, 취소된 일정 제외', async () => {
  const log = [];
  const { g } = makeClient(
    [
      tokenRoute,
      [(e) => e.path.endsWith('/users/me/calendarList'), () => ({
        status: 200,
        body: { items: [
          { id: 'me@example.com', summary: '나', primary: true, accessRole: 'owner', backgroundColor: '#4a86e8' },
          { id: 'ko.south_korea#holiday@group.v.calendar.google.com', summary: '대한민국의 휴일', accessRole: 'reader' },
          { id: 'hidden@x', summary: '숨김', accessRole: 'owner' },
        ] },
      })],
      [(e) => e.path.includes('/calendars/me%40example.com/events'), () => ({
        status: 200,
        body: { items: [
          { id: 'a', summary: '회의', description: '<b>안건</b><br>일정 확인', start: { dateTime: '2026-12-03T10:00:00+09:00' }, end: { dateTime: '2026-12-03T11:00:00+09:00' } },
          { id: 'b', status: 'cancelled', start: { date: '2026-12-04' }, end: { date: '2026-12-05' } },
          { id: 'c', summary: '출장', start: { date: '2026-12-09' }, end: { date: '2026-12-12' }, recurringEventId: 'r1' },
        ] },
      })],
      [(e) => e.path.includes('holiday'), () => ({ status: 200, body: { items: [{ id: 'h', summary: '성탄절', start: { date: '2026-12-25' }, end: { date: '2026-12-26' } }] } })],
    ],
    log
  );
  const { calendars, events } = await g.load('2026-11-30T00:00:00Z', '2027-01-04T00:00:00Z', ['hidden@x']);
  assert.equal(calendars.length, 3);
  assert.equal(calendars[0].primary, true);
  assert.equal(calendars.find((c) => /holiday/.test(c.id)).holiday, true);
  assert.deepEqual(events.map((e) => e.id).sort(), ['a', 'c', 'h']);
  const trip = events.find((e) => e.id === 'c');
  assert.deepEqual([trip.allDay, trip.start, trip.end, trip.recurring, trip.readOnly], [true, '2026-12-09', '2026-12-12', true, false]);
  assert.equal(events.find((e) => e.id === 'h').readOnly, true);
  assert.equal(events.find((e) => e.id === 'a').description, '<b>안건</b><br>일정 확인', '설명은 구글이 준 그대로 넘긴다');
  assert.equal(trip.description, '', '설명이 없으면 빈 글');
  assert.equal(log.filter((e) => e.path === '/token').length, 1, '토큰은 한 번만 갱신');
  assert.ok(!log.some((e) => e.path.includes('hidden')), '숨긴 캘린더는 요청하지 않음');
  const evReq = log.find((e) => e.path.includes('me%40example.com/events'));
  assert.equal(evReq.query.singleEvents, 'true');
  assert.equal(evReq.headers.Authorization, 'Bearer at1');
});

test('일정 만들기·고치기·지우기 요청 모양', async () => {
  const log = [];
  const { g } = makeClient(
    [
      tokenRoute,
      [(e) => e.method === 'POST' && e.path.endsWith('/events'), (e) => ({ status: 200, body: Object.assign({ id: 'new1' }, JSON.parse(e.body)) })],
      [(e) => e.method === 'PATCH', (e) => ({ status: 200, body: Object.assign({ id: 'new1', summary: '병원' }, JSON.parse(e.body)) })],
      [(e) => e.method === 'DELETE', () => ({ status: 204, body: null })],
    ],
    log
  );
  const created = await g.create({ calendarId: 'me@example.com', title: '병원', location: '', allDay: false, start: '2026-12-03T08:00:00.000Z', end: '2026-12-03T09:00:00.000Z' });
  const post = JSON.parse(log.find((e) => e.method === 'POST' && e.path.endsWith('/events')).body);
  assert.equal(post.summary, '병원');
  assert.equal(post.start.dateTime, '2026-12-03T08:00:00.000Z');
  assert.ok(post.start.timeZone);
  assert.ok(!('date' in post.start), '새 일정에는 null 필드를 보내지 않음');
  assert.equal(created.id, 'new1');
  assert.equal(created.allDay, false);
  assert.ok(!('description' in post), '설명을 안 줬으면 보내지 않음');

  // 시간 일정 → 종일로 바꾸면 dateTime을 null로 지워야 한다
  const updated = await g.update('me@example.com', 'new1', { allDay: true, start: '2026-12-05', end: '2026-12-06' });
  const patch = JSON.parse(log.find((e) => e.method === 'PATCH').body);
  assert.deepEqual(patch.start, { date: '2026-12-05', dateTime: null, timeZone: null });
  assert.equal(updated.allDay, true);
  assert.ok(!('description' in patch), '고칠 때 설명은 건드리지 않음');

  // 지운 일정을 되돌릴 때는 설명도 함께 다시 넣는다
  const restored = await g.create({ calendarId: 'me@example.com', title: '병원', description: '<b>보험증</b> 챙기기', allDay: true, start: '2026-12-05', end: '2026-12-06' });
  const posts = log.filter((e) => e.method === 'POST' && e.path.endsWith('/events'));
  assert.equal(JSON.parse(posts[posts.length - 1].body).description, '<b>보험증</b> 챙기기');
  assert.equal(restored.description, '<b>보험증</b> 챙기기');

  assert.equal(await g.remove('me@example.com', 'new1'), true);
  assert.ok(log.find((e) => e.method === 'DELETE').path.endsWith('/events/new1'));
});

test('오류: 401이면 토큰을 다시 받아 한 번 더, 로그인 만료·API 꺼짐 안내', async () => {
  const log = [];
  let calls = 0;
  const { g } = makeClient(
    [
      [(e) => e.path === '/token', () => ({ status: 200, body: { access_token: 'at' + ++calls, expires_in: 3600 } })],
      [(e) => e.path.endsWith('/calendarList') && e.headers.Authorization === 'Bearer at1', () => ({ status: 401, body: { error: { message: 'expired' } } })],
      [(e) => e.path.endsWith('/calendarList'), () => ({ status: 200, body: { items: [] } })],
    ],
    log
  );
  assert.deepEqual(await g.listCalendars(), []);
  assert.equal(calls, 2);

  const expired = makeClient([[(e) => e.path === '/token', () => ({ status: 400, body: { error: 'invalid_grant' } })]], []);
  await assert.rejects(expired.g.listCalendars(), (e) => e.code === 'auth' && /다시 로그인/.test(e.message));

  const disabled = makeClient(
    [tokenRoute, [(e) => e.path.endsWith('/calendarList'), () => ({ status: 403, body: { error: { message: 'Calendar API has not been used', errors: [{ reason: 'accessNotConfigured' }] } } })]],
    []
  );
  await assert.rejects(disabled.g.listCalendars(), (e) => e.code === 'api-disabled');

  // 이미 지워진 일정 삭제는 성공으로 본다
  const gone = makeClient([tokenRoute, [(e) => e.method === 'DELETE', () => ({ status: 410, body: { error: { message: 'deleted' } } })]], []);
  assert.equal(await gone.g.remove('c', 'x'), true);
});

test('로그인: 브라우저 주소 → 로컬 주소로 돌아온 코드 → 토큰 저장', async () => {
  const log = [];
  let authUrl = null;
  const saved = { clientId: '', clientSecret: '', refreshToken: '' };
  const g = new GoogleCalendar({
    fetch: fakeFetch(
      [
        [(e) => e.path === '/token', () => ({ status: 200, body: { access_token: 'at', refresh_token: 'rt-new', expires_in: 3600 } })],
        [(e) => e.path.endsWith('/calendarList'), () => ({ status: 200, body: { items: [{ id: 'me@example.com', summary: '나', primary: true, accessRole: 'owner' }] } })],
      ],
      log
    ),
    // 사용자가 브라우저에서 허용을 누른 것처럼 로컬 주소로 되돌아간다
    openExternal: (url) => {
      authUrl = new URL(url);
      const back = new URL(authUrl.searchParams.get('redirect_uri'));
      back.searchParams.set('code', 'the-code');
      back.searchParams.set('state', authUrl.searchParams.get('state'));
      http.get(back, (res) => res.resume());
    },
    getAuth: () => saved,
    saveAuth: (a) => Object.assign(saved, a),
  });
  const result = await g.connect('cid.apps.googleusercontent.com', 'GOCSPX-x');
  assert.equal(result.email, 'me@example.com');
  assert.equal(saved.refreshToken, 'rt-new');
  assert.equal(saved.email, 'me@example.com');
  assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(authUrl.searchParams.get('access_type'), 'offline');
  assert.match(authUrl.searchParams.get('redirect_uri'), /^http:\/\/127\.0\.0\.1:\d+$/);
  const tokenReq = new URLSearchParams(log.find((e) => e.path === '/token').body);
  assert.equal(tokenReq.get('code'), 'the-code');
  assert.ok(tokenReq.get('code_verifier').length >= 43);
  assert.equal(g.connected, true);
});

test('캘린더 목록은 잠깐 기억해 두고, 일정은 필요한 항목만 받는다', async () => {
  const log = [];
  const { g } = makeClient(
    [
      tokenRoute,
      [(e) => e.path.endsWith('/users/me/calendarList'), () => ({ status: 200, body: { items: [{ id: 'me@example.com', summary: '나', primary: true, accessRole: 'owner' }] } })],
      [(e) => e.path.includes('/events'), () => ({ status: 200, body: { items: [] } })],
    ],
    log
  );
  await g.load('2026-10-01T00:00:00Z', '2027-04-01T00:00:00Z', []);
  await g.load('2026-11-01T00:00:00Z', '2027-05-01T00:00:00Z', []);
  const listCalls = () => log.filter((e) => e.path.endsWith('/calendarList')).length;
  assert.equal(listCalls(), 1, '두 번째에는 캘린더 목록을 다시 묻지 않는다');
  assert.equal(log.filter((e) => e.path.includes('/events')).length, 2);
  assert.match(log.find((e) => e.path.includes('/events')).query.fields, /^items\(id,status,summary/);
  assert.match(log.find((e) => e.path.includes('/events')).query.fields, /[(,]description[,)]/, '설명도 받는다');
  await g.load('2026-11-01T00:00:00Z', '2027-05-01T00:00:00Z', [], { fresh: true });
  assert.equal(listCalls(), 2, '새로고침을 누르면 목록도 새로 받는다');
  g.disconnect();
  assert.equal(g.calCache, null);
});
