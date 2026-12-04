// 구글 캘린더 연동: OAuth(데스크톱 앱, 로컬 루프백 + PKCE)와 일정 읽기·추가·수정·삭제.
const http = require('http');
const crypto = require('crypto');

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API = 'https://www.googleapis.com/calendar/v3';
const SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
];

// 일정에서 화면에 쓰는 항목만 받는다 (응답이 작아져서 빨라진다)
const EVENT_FIELDS = 'items(id,status,summary,description,location,start,end,recurringEventId,eventType,htmlLink),nextPageToken';

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

class GoogleError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code || 'error';
  }
}

function explain(status, body) {
  const err = (body && body.error) || {};
  const reason = (err.errors && err.errors[0] && err.errors[0].reason) || err.status || '';
  const msg = typeof err === 'string' ? err : err.message || '';
  if (status === 401) return new GoogleError('구글 로그인이 만료됐어요. 다시 로그인해 주세요.', 'auth');
  if (status === 403 && /accessNotConfigured|SERVICE_DISABLED/i.test(reason + msg)) {
    return new GoogleError('Google Cloud 프로젝트에서 "Google Calendar API"를 켜야 해요.', 'api-disabled');
  }
  if (status === 403 && /insufficient|forbidden/i.test(reason + msg)) {
    return new GoogleError('이 캘린더는 수정 권한이 없어요.', 'forbidden');
  }
  if (status === 403 && /rateLimit|quota/i.test(reason + msg)) {
    return new GoogleError('요청이 너무 많아요. 잠시 뒤 다시 시도해 주세요.', 'rate');
  }
  if (status === 404 || status === 410) return new GoogleError('이미 지워졌거나 찾을 수 없는 일정이에요.', 'gone');
  return new GoogleError(`구글 캘린더 오류 (${status})${msg ? ': ' + msg : ''}`, 'http');
}

class GoogleCalendar {
  /**
   * opts.fetch        fetch 구현 (Electron net.fetch)
   * opts.openExternal 브라우저 열기
   * opts.getAuth()    → {clientId, clientSecret, refreshToken}
   * opts.saveAuth({refreshToken, email})
   */
  constructor(opts) {
    this.fetch = opts.fetch;
    this.openExternal = opts.openExternal;
    this.getAuth = opts.getAuth;
    this.saveAuth = opts.saveAuth;
    this.access = null; // {token, exp}
    this.pending = null; // 진행 중인 로그인 {server, reject}
    this.calCache = null; // 캘린더 목록은 잘 안 바뀌므로 잠깐 기억해 둔다 {at, list}
    this.timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Seoul';
  }

  get connected() {
    const a = this.getAuth();
    return !!(a.clientId && a.refreshToken);
  }

  // ── 로그인 ────────────────────────────────────────────
  async connect(clientId, clientSecret) {
    this.cancelConnect();
    const verifier = b64url(crypto.randomBytes(48));
    const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
    const stateParam = b64url(crypto.randomBytes(16));

    const { code, redirectUri } = await new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (url.pathname !== '/') {
          res.writeHead(404).end();
          return;
        }
        const ok = url.searchParams.get('code') && url.searchParams.get('state') === stateParam;
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          '<!doctype html><meta charset="utf-8"><title>바탕화면 캘린더</title>' +
            '<body style="font-family:sans-serif;background:#0f141c;color:#e8eaee;display:flex;align-items:center;justify-content:center;height:100vh;margin:0">' +
            '<div style="text-align:center"><h2>' +
            (ok ? '연결됐어요' : '연결하지 못했어요') +
            '</h2><p>' +
            (ok ? '이 창은 닫고 바탕화면 캘린더로 돌아가세요.' : '바탕화면 캘린더에서 다시 시도해 주세요.') +
            '</p></div></body>'
        );
        const port = server.address().port;
        cleanup();
        if (ok) resolve({ code: url.searchParams.get('code'), redirectUri: `http://127.0.0.1:${port}` });
        else reject(new GoogleError(url.searchParams.get('error') === 'access_denied' ? '로그인을 취소했어요.' : '구글 로그인에 실패했어요.', 'auth'));
      });
      const timer = setTimeout(() => {
        cleanup();
        reject(new GoogleError('로그인 대기 시간이 지났어요. 다시 시도해 주세요.', 'timeout'));
      }, 5 * 60 * 1000);
      const cleanup = () => {
        clearTimeout(timer);
        this.pending = null;
        setTimeout(() => server.close(), 200);
      };
      this.pending = {
        cancel: () => {
          cleanup();
          reject(new GoogleError('로그인을 취소했어요.', 'cancelled'));
        },
      };
      server.on('error', (e) => {
        cleanup();
        reject(new GoogleError('로그인 창을 준비하지 못했어요: ' + e.message, 'server'));
      });
      server.listen(0, '127.0.0.1', () => {
        const redirect = `http://127.0.0.1:${server.address().port}`;
        const q = new URLSearchParams({
          client_id: clientId,
          redirect_uri: redirect,
          response_type: 'code',
          scope: SCOPES.join(' '),
          code_challenge: challenge,
          code_challenge_method: 'S256',
          access_type: 'offline',
          prompt: 'consent',
          state: stateParam,
        });
        this.openExternal(`${AUTH_URL}?${q}`);
      });
    });

    const tok = await this._token({
      grant_type: 'authorization_code',
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    });
    if (!tok.refresh_token) throw new GoogleError('구글이 로그인 유지 토큰을 주지 않았어요. 다시 시도해 주세요.', 'auth');
    this.access = { token: tok.access_token, exp: Date.now() + (tok.expires_in - 60) * 1000 };
    this.calCache = null;
    this.saveAuth({ clientId, clientSecret, refreshToken: tok.refresh_token });

    // 기본 캘린더 id가 곧 계정 메일 주소
    let email = '';
    try {
      const cals = await this.listCalendars();
      const primary = cals.find((c) => c.primary);
      email = primary ? primary.id : '';
    } catch (_) {
      /* 이름만 못 가져온 것이라 연결은 유지 */
    }
    this.saveAuth({ email });
    return { email };
  }

  cancelConnect() {
    if (this.pending) this.pending.cancel();
  }

  disconnect() {
    this.access = null;
    this.calCache = null;
    this.saveAuth({ refreshToken: '', email: '' });
  }

  async _token(params) {
    let res;
    try {
      res = await this.fetch(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(params).toString(),
      });
    } catch (e) {
      throw new GoogleError('인터넷 연결을 확인해 주세요.', 'network');
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (body.error === 'invalid_grant') {
        throw new GoogleError('구글 로그인이 만료됐어요. 다시 로그인해 주세요.', 'auth');
      }
      if (body.error === 'invalid_client') {
        throw new GoogleError('클라이언트 ID 또는 보안 비밀번호가 맞지 않아요.', 'client');
      }
      throw new GoogleError('구글 로그인 오류: ' + (body.error_description || body.error || res.status), 'auth');
    }
    return body;
  }

  async _accessToken(force) {
    if (!force && this.access && this.access.exp > Date.now()) return this.access.token;
    const a = this.getAuth();
    if (!a.clientId || !a.refreshToken) throw new GoogleError('구글 계정이 연결되지 않았어요.', 'auth');
    const tok = await this._token({
      grant_type: 'refresh_token',
      refresh_token: a.refreshToken,
      client_id: a.clientId,
      client_secret: a.clientSecret,
    });
    this.access = { token: tok.access_token, exp: Date.now() + (tok.expires_in - 60) * 1000 };
    return this.access.token;
  }

  async _call(method, path, { query, body } = {}, retried) {
    const token = await this._accessToken(false);
    const url = API + path + (query ? '?' + new URLSearchParams(query) : '');
    let res;
    try {
      res = await this.fetch(url, {
        method,
        headers: Object.assign({ Authorization: 'Bearer ' + token }, body ? { 'Content-Type': 'application/json' } : {}),
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      throw new GoogleError('인터넷 연결을 확인해 주세요.', 'network');
    }
    if (res.status === 401 && !retried) {
      await this._accessToken(true);
      return this._call(method, path, { query, body }, true);
    }
    if (res.status === 204) return null;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw explain(res.status, data);
    return data;
  }

  // ── 캘린더 ────────────────────────────────────────────
  async listCalendars() {
    const out = [];
    let pageToken;
    do {
      const q = { maxResults: '250', minAccessRole: 'reader' };
      if (pageToken) q.pageToken = pageToken;
      const data = await this._call('GET', '/users/me/calendarList', { query: q });
      for (const c of data.items || []) {
        if (c.deleted || c.hidden) continue;
        out.push({
          id: c.id,
          name: c.summaryOverride || c.summary || c.id,
          color: c.backgroundColor || '#7fb2ff',
          primary: !!c.primary,
          writable: c.accessRole === 'owner' || c.accessRole === 'writer',
          holiday: /#holiday@/.test(c.id),
          selected: c.selected !== false,
        });
      }
      pageToken = data.nextPageToken;
    } while (pageToken);
    out.sort((a, b) => Number(b.primary) - Number(a.primary) || Number(b.writable) - Number(a.writable) || a.name.localeCompare(b.name, 'ko'));
    return out;
  }

  _normalize(ev, cal) {
    if (!ev || ev.status === 'cancelled' || !ev.start) return null;
    const allDay = !!ev.start.date;
    return {
      id: ev.id,
      calendarId: cal.id,
      title: ev.summary || '(제목 없음)',
      location: ev.location || '',
      description: ev.description || '', // 구글이 준 그대로(HTML일 수 있다). 화면에서 정리해 보여 준다
      allDay,
      start: allDay ? ev.start.date : ev.start.dateTime,
      end: allDay ? ev.end.date : ev.end.dateTime,
      recurring: !!ev.recurringEventId,
      readOnly: !cal.writable || !!(ev.eventType && ev.eventType !== 'default'),
      link: ev.htmlLink || '',
    };
  }

  // 캘린더 목록. 10분 안에 받은 것이 있으면 다시 묻지 않는다 (fresh=true면 새로 받는다).
  async calendars(fresh) {
    const c = this.calCache;
    if (!fresh && c && Date.now() - c.at < 10 * 60 * 1000) return c.list.map((x) => Object.assign({}, x));
    const list = await this.listCalendars();
    this.calCache = { at: Date.now(), list };
    return list.map((x) => Object.assign({}, x));
  }

  async load(timeMin, timeMax, hiddenIds, opts) {
    const calendars = await this.calendars(opts && opts.fresh);
    const hidden = new Set(hiddenIds || []);
    const wanted = calendars.filter((c) => !hidden.has(c.id) && c.selected);
    const lists = await Promise.all(
      wanted.map(async (cal) => {
        const items = [];
        let pageToken;
        do {
          const q = { singleEvents: 'true', orderBy: 'startTime', timeMin, timeMax, maxResults: '2500', fields: EVENT_FIELDS };
          if (pageToken) q.pageToken = pageToken;
          let data;
          try {
            data = await this._call('GET', `/calendars/${encodeURIComponent(cal.id)}/events`, { query: q });
          } catch (e) {
            if (e.code === 'gone' || e.code === 'forbidden') return items; // 접근 못 하는 캘린더는 건너뜀
            throw e;
          }
          for (const ev of data.items || []) {
            const n = this._normalize(ev, cal);
            if (n) items.push(n);
          }
          pageToken = data.nextPageToken;
        } while (pageToken);
        return items;
      })
    );
    return { calendars, events: lists.flat() };
  }

  _body(ev) {
    const body = {};
    if (ev.title != null) body.summary = ev.title;
    if (ev.location != null) body.location = ev.location;
    if (ev.description != null) body.description = ev.description;
    if (ev.start != null && ev.end != null) {
      if (ev.allDay) {
        body.start = { date: ev.start, dateTime: null, timeZone: null };
        body.end = { date: ev.end, dateTime: null, timeZone: null };
      } else {
        body.start = { dateTime: ev.start, date: null, timeZone: this.timeZone };
        body.end = { dateTime: ev.end, date: null, timeZone: this.timeZone };
      }
    }
    return body;
  }

  async create(ev) {
    const body = this._body(ev);
    // 새로 만들 때는 null 필드를 보내지 않는다
    for (const k of ['start', 'end']) {
      if (body[k]) for (const f of Object.keys(body[k])) if (body[k][f] == null) delete body[k][f];
    }
    const data = await this._call('POST', `/calendars/${encodeURIComponent(ev.calendarId)}/events`, { body });
    return this._normalize(data, { id: ev.calendarId, writable: true });
  }

  async update(calendarId, id, patch) {
    const data = await this._call(
      'PATCH',
      `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(id)}`,
      { body: this._body(patch) }
    );
    return this._normalize(data, { id: calendarId, writable: true });
  }

  async remove(calendarId, id) {
    try {
      await this._call('DELETE', `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(id)}`);
    } catch (e) {
      if (e.code !== 'gone') throw e; // 이미 지워진 일정이면 성공으로 본다
    }
    return true;
  }
}

module.exports = { GoogleCalendar, GoogleError, SCOPES };
