/*
 * 한 줄 일정 입력 해석기.
 *   "오후 5시 병원"        → 오늘 17:00–18:00 "병원"
 *   "내일 3시 치과"        → 내일 15:00–16:00 "치과"
 *   "금요일 저녁 7시 회식"  → 다가오는 금요일 19:00–20:00 "회식"
 *   "12/25 크리스마스"     → 12월 25일 종일 "크리스마스"
 *   "9~11일 부산 출장"     → 9일~11일 종일 "부산 출장"
 *
 * 브라우저(window.QuickParse)와 Node(require) 양쪽에서 쓴다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.QuickParse = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MASK = '\u0001';
  const WEEKDAY = { 일: 0, 월: 1, 화: 2, 수: 3, 목: 4, 금: 5, 토: 6 };
  const KOREAN_HOUR = {
    열두: 12, 열한: 11, 열: 10, 아홉: 9, 여덟: 8, 일곱: 7, 여섯: 6, 다섯: 5, 네: 4, 세: 3, 두: 2, 한: 1,
  };
  const AM_WORDS = ['오전', '아침', '새벽', 'am', 'a.m.'];
  const MER = '(오전|오후|아침|새벽|저녁|밤|낮|am|pm|a\\.m\\.|p\\.m\\.)';
  const DASH = '(?:~|〜|∼|-|–|—|부터)';
  // 날짜·시간 표현 뒤에 올 수 있는 것: 끝, 공백, 구두점, 조사
  const AFTER = '(?=$|[\\s~〜∼\\-–—,.\\u0001]|에|은|는|부터|까지|도(?![가-힣]))';

  function startOfDay(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  function validYmd(y, m, d) {
    const dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d ? dt : null;
  }

  function normalize(s) {
    return s
      .normalize('NFC')
      .replace(/[\uFF10-\uFF19]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)) // 전각 숫자
      .replace(/：/g, ':')
      .replace(/／/g, '/')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // "다섯시" → "5시", "한 시간" → "1시간"
  function koreanHours(s) {
    const re = new RegExp(
      '(?<=^|\\s|오전|오후|아침|새벽|저녁|밤|낮)(열두|열한|열|아홉|여덟|일곱|여섯|다섯|네|세|두|한)\\s*시(?=$|\\s|반|에|부터|까지|간|[~〜\\-–—\\d])',
      'g'
    );
    return s.replace(re, (_, k) => KOREAN_HOUR[k] + '시');
  }

  function resolveHour(h, mer) {
    if (mer) mer = mer.toLowerCase();
    if (!mer) {
      if (h >= 13 || h === 0 || h === 12) return h;
      return h <= 7 ? h + 12 : h; // 1~7시는 오후, 8~11시는 오전으로 본다
    }
    if (AM_WORDS.includes(mer)) return h === 12 ? 0 : h;
    if (mer === '밤') {
      if (h === 12) return 24;
      if (h <= 4) return h; // 밤 1시 = 새벽 1시
      return h < 12 ? h + 12 : h;
    }
    // 오후, 저녁, 낮, pm
    return h < 12 ? h + 12 : h;
  }

  const RE_TIME = new RegExp(
    '(?:' + MER + '\\s*)?' +
      '(?:' +
      '(?<![\\d:.])(\\d{1,2})\\s*시(?!간)(?:\\s*(\\d{1,2})\\s*분|\\s*(반)(?![가-힣]))?' + // 2 시, 3 분, 4 반
      '|(?<![\\d:.])(\\d{1,2}):(\\d{2})(?![\\d:])' + // 5 시, 6 분
      '|(?<![\\d:.\\/])(\\d{1,2})(?=\\s*(?:am|pm|a\\.m\\.|p\\.m\\.))' + // 7 (5pm)
      ')' +
      '(?:\\s*(am|pm|a\\.m\\.|p\\.m\\.))?', // 8
    'gi'
  );
  const RE_NOON = /(?<![가-힣])(정오|자정)(?![가-힣])/g;

  // from 위치부터 가장 먼저 나오는 시간 표현
  function matchTime(s, from) {
    let best = null;
    RE_TIME.lastIndex = from;
    let m;
    while ((m = RE_TIME.exec(s))) {
      const rawH = Number(m[2] != null ? m[2] : m[5] != null ? m[5] : m[7]);
      const min = m[3] != null ? Number(m[3]) : m[4] ? 30 : m[6] != null ? Number(m[6]) : 0;
      const mer = m[1] || m[8] || null;
      if (rawH <= 24 && min <= 59 && !(mer && rawH > 12 && rawH !== 24)) {
        best = { index: m.index, length: m[0].length, rawH, min, mer, hour: resolveHour(rawH, mer) };
        break;
      }
      // 숫자가 시간이 아니면 그 다음부터 다시 찾는다
      RE_TIME.lastIndex = m.index + 1;
    }
    RE_NOON.lastIndex = from;
    const n = RE_NOON.exec(s);
    if (n && (!best || n.index < best.index)) {
      const h = n[1] === '정오' ? 12 : 0;
      best = { index: n.index, length: n[0].length, rawH: h, min: 0, mer: 'fixed', hour: h };
    }
    return best;
  }

  function buildDateRules(today, base, baseIsToday) {
    const y = today.getFullYear();
    const monthDay = (mo, d) => {
      let dt = validYmd(y, mo, d);
      if (!dt) return null;
      // 석 달 넘게 지난 날짜면 내년으로 본다 (12월에 "1/5" → 내년 1월 5일)
      if (today - dt > 92 * 86400000) dt = validYmd(y + 1, mo, d);
      return dt;
    };
    const weekStart = addDays(today, -((today.getDay() + 6) % 7)); // 이번 주 월요일
    return [
      {
        re: /(?<!\d)(\d{4})\s*[.\-\/년]\s*(\d{1,2})\s*[.\-\/월]\s*(\d{1,2})\s*일?/g,
        fn: (m) => validYmd(Number(m[1]), Number(m[2]), Number(m[3])),
      },
      {
        re: /(?<!\d)(\d{1,2})\s*월\s*(\d{1,2})\s*일/g,
        fn: (m) => monthDay(Number(m[1]), Number(m[2])),
      },
      {
        re: /(?<![\d:.\/])(\d{1,2})\/(\d{1,2})(?![\d:\/])/g,
        fn: (m) => monthDay(Number(m[1]), Number(m[2])),
      },
      {
        re: /(?<![\d:.\/])(\d{1,2})\.(\d{1,2})(?![\d:.\/]|\s*(?:시|분|초|km|kg|cm|mm|m(?![a-z])|%|만|천|억|원|개|명|배|점|도|절|운동))/gi,
        fn: (m) => monthDay(Number(m[1]), Number(m[2])),
      },
      {
        re: new RegExp('(다음\\s*달|담달|이번\\s*달)\\s*(\\d{1,2})\\s*일' + AFTER, 'g'),
        fn: (m) => {
          const add = /이번/.test(m[1]) ? 0 : 1;
          const first = new Date(today.getFullYear(), today.getMonth() + add, 1);
          return validYmd(first.getFullYear(), first.getMonth() + 1, Number(m[2]));
        },
      },
      {
        re: /(?<!\d)(\d{1,3})\s*일\s*(?:뒤|후)(?![가-힣])/g,
        fn: (m) => addDays(today, Number(m[1])),
      },
      {
        re: /(?<!\d)(\d{1,2})\s*주\s*(?:뒤|후)(?![가-힣])/g,
        fn: (m) => addDays(today, Number(m[1]) * 7),
      },
      {
        re: /(다다음\s*주|다음\s*주|담주|이번\s*주)(?:\s*(월|화|수|목|금|토|일)(?:요일|욜))?/g,
        fn: (m) => {
          const weeks = /다다음/.test(m[1]) ? 2 : /이번/.test(m[1]) ? 0 : 1;
          if (!m[2]) return addDays(today, weeks * 7);
          const offset = (WEEKDAY[m[2]] + 6) % 7; // 월=0 … 일=6
          return addDays(weekStart, weeks * 7 + offset);
        },
      },
      {
        re: /(?<![가-힣])(월|화|수|목|금|토|일)(?:요일|욜)/g,
        fn: (m) => addDays(today, (WEEKDAY[m[1]] - today.getDay() + 7) % 7),
      },
      {
        re: new RegExp('(?<![가-힣\\d])(오늘|내일|낼|모레|글피)' + AFTER, 'g'),
        fn: (m) => addDays(today, { 오늘: 0, 내일: 1, 낼: 1, 모레: 2, 글피: 3 }[m[1]]),
      },
      {
        // "5일" — 날짜만. 선택한 날짜가 있으면 그 달 기준, 없으면 지난 날짜는 다음 달로.
        re: new RegExp('(?<![\\d가-힣.\\/])(\\d{1,2})\\s*일' + AFTER, 'g'),
        fn: (m) => {
          const d = Number(m[1]);
          let dt = validYmd(base.getFullYear(), base.getMonth() + 1, d);
          if (dt && baseIsToday && dt < today) {
            const next = new Date(today.getFullYear(), today.getMonth() + 1, 1);
            dt = validYmd(next.getFullYear(), next.getMonth() + 1, d);
          }
          return dt;
        },
      },
    ];
  }

  // from 위치부터 가장 먼저(같은 위치면 가장 길게) 나오는 날짜 표현
  function matchDate(s, from, rules) {
    let best = null;
    for (const rule of rules) {
      rule.re.lastIndex = from;
      let m;
      while ((m = rule.re.exec(s))) {
        const date = rule.fn(m);
        if (date) {
          if (!best || m.index < best.index || (m.index === best.index && m[0].length > best.length)) {
            best = { index: m.index, length: m[0].length, date };
          }
          break;
        }
        rule.re.lastIndex = m.index + 1;
      }
    }
    return best;
  }

  function parse(input, opts) {
    opts = opts || {};
    const now = opts.now ? new Date(opts.now) : new Date();
    const today = startOfDay(now);
    const base = opts.baseDate ? startOfDay(new Date(opts.baseDate)) : today;
    const baseIsToday = base.getTime() === today.getTime();

    let s = normalize(String(input == null ? '' : input));
    if (!s) return null;
    s = koreanHours(s);

    const consume = (index, length) => {
      s = s.slice(0, index) + MASK.repeat(length) + s.slice(index + length);
    };
    // 표현 바로 뒤의 조사("5시에", "내일은")를 같이 지운다
    const consumeParticle = (index) => {
      const m = /^(?:에는|에|은|는|까지)(?=$|\s)/.exec(s.slice(index));
      if (m) consume(index, m[0].length);
    };

    // ── 시간 ──────────────────────────────────────────
    let startMin = null; // 자정부터 분
    let endMin = null;
    const t1 = matchTime(s, 0);
    if (t1) {
      startMin = t1.hour * 60 + t1.min;
      consume(t1.index, t1.length);
      let cursor = t1.index + t1.length;
      const conn = new RegExp('^\\s*' + DASH + '\\s*').exec(s.slice(cursor));
      if (conn) {
        const t2 = matchTime(s, cursor + conn[0].length);
        if (t2 && t2.index === cursor + conn[0].length) {
          if (t2.mer) {
            endMin = t2.hour * 60 + t2.min;
            if (endMin <= startMin) endMin += 24 * 60;
          } else {
            // 오전/오후가 없으면 시작 시각 뒤에 오는 가장 가까운 시각으로
            const candidates = [t2.rawH, t2.rawH + 12, t2.rawH + 24]
              .map((h) => h * 60 + t2.min)
              .filter((v) => v > startMin);
            endMin = candidates[0];
          }
          consume(cursor, conn[0].length + t2.length);
          cursor += conn[0].length + t2.length;
        } else if (/부터/.test(conn[0])) {
          consume(cursor, conn[0].length); // "3시부터 회의"
          cursor += conn[0].length;
        }
      }
      consumeParticle(cursor);
    }

    // 길이: "2시간", "1시간 30분", "30분 동안"
    if (startMin != null && endMin == null) {
      const dur =
        /(?<![\d.])(\d{1,2}(?:\.5)?)\s*시간(?:\s*(\d{1,2})\s*분)?(?:\s*(?:동안|짜리))?/.exec(s) ||
        null;
      const durMin = /(?<![\d.])(\d{1,3})\s*분\s*(?:동안|간|짜리)/.exec(s);
      if (dur) {
        endMin = startMin + Math.round(Number(dur[1]) * 60) + (dur[2] ? Number(dur[2]) : 0);
        consume(dur.index, dur[0].length);
      } else if (durMin) {
        endMin = startMin + Number(durMin[1]);
        consume(durMin.index, durMin[0].length);
      }
    }

    // ── 날짜 ──────────────────────────────────────────
    const rules = buildDateRules(today, base, baseIsToday);
    let date = null;
    let rangeEnd = null; // 종일 일정의 마지막 날(포함)

    // "9~11일"
    const span = new RegExp('(?<![\\d:.\\/])(\\d{1,2})\\s*일?\\s*(?:~|〜|∼|-|–|—)\\s*(\\d{1,2})\\s*일' + AFTER).exec(s);
    if (span && Number(span[2]) >= Number(span[1])) {
      const a = validYmd(base.getFullYear(), base.getMonth() + 1, Number(span[1]));
      const b = validYmd(base.getFullYear(), base.getMonth() + 1, Number(span[2]));
      if (a && b) {
        date = a;
        rangeEnd = b;
        consume(span.index, span[0].length);
        consumeParticle(span.index + span[0].length);
      }
    }
    if (!date) {
      const d1 = matchDate(s, 0, rules);
      if (d1) {
        date = d1.date;
        consume(d1.index, d1.length);
        let cursor = d1.index + d1.length;
        const conn = new RegExp('^\\s*' + DASH + '\\s*').exec(s.slice(cursor));
        if (conn) {
          const d2 = matchDate(s, cursor + conn[0].length, rules);
          if (d2 && d2.index === cursor + conn[0].length && d2.date >= date) {
            rangeEnd = d2.date;
            consume(cursor, conn[0].length + d2.length);
            cursor += conn[0].length + d2.length;
          } else if (/부터/.test(conn[0])) {
            consume(cursor, conn[0].length);
            cursor += conn[0].length;
          }
        }
        consumeParticle(cursor);
      }
    }
    const dateExplicit = !!date;

    // "종일", "하루 종일"
    let forceAllDay = false;
    const allDayWord = /(하루\s*)?종일(?![가-힣])/.exec(s);
    if (allDayWord) {
      forceAllDay = true;
      consume(allDayWord.index, allDayWord[0].length);
    }

    // 종일 일정 기간: "2박 3일", "3일간"
    let spanDays = null;
    if (startMin == null || forceAllDay) {
      const nights = /(?<!\d)(\d{1,2})\s*박\s*(\d{1,2})\s*일/.exec(s);
      const days = /(?<!\d)(\d{1,2})\s*일\s*(?:간|동안)/.exec(s);
      if (nights) {
        spanDays = Number(nights[2]);
        consume(nights.index, nights[0].length);
      } else if (days) {
        spanDays = Number(days[1]);
        consume(days.index, days[0].length);
      }
    }

    // ── 제목 ──────────────────────────────────────────
    let title = s
      .split(MASK)
      .join(' ')
      .replace(/\s+/g, ' ')
      .replace(/^[\s,.\-~·:]+|[\s,.\-~·:]+$/g, '')
      .trim();
    const titleGiven = title.length > 0;
    if (!titleGiven) title = '새 일정';

    // ── 조립 ──────────────────────────────────────────
    const day = date || base;
    let start, end, allDay;
    if (startMin != null && !forceAllDay) {
      allDay = false;
      start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, startMin);
      // 날짜를 안 썼는데 이미 지난 시각이면 내일로
      if (!dateExplicit && baseIsToday && start <= now) start = new Date(start.getTime() + 86400000);
      const length = (endMin != null ? endMin : startMin + 60) - startMin;
      end = new Date(start.getTime() + length * 60000);
    } else {
      allDay = true;
      start = day;
      if (rangeEnd) end = addDays(rangeEnd, 1);
      else end = addDays(day, spanDays && spanDays > 0 ? spanDays : 1);
    }

    return {
      title,
      titleGiven,
      allDay,
      start,
      end, // 종일 일정이면 마지막 날 다음 날 0시(구글 캘린더와 같은 방식)
      dateExplicit,
      timeExplicit: startMin != null && !forceAllDay,
    };
  }

  return { parse };
});
