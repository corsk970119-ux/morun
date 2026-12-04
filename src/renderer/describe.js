/*
 * 일정 설명을 화면에 보여 줄 글로 정리한다.
 * 구글 캘린더는 설명을 HTML로 주기도 하고(굵게·목록·링크), 그냥 글로 주기도 한다.
 *   clean('<b>안건</b><ul><li>일정 확인</li></ul>')  → "안건\n• 일정 확인"
 *   links('자료: https://example.com/a.')           → [{text:'자료: '}, {text:'https://example.com/a', url:'https://example.com/a'}, {text:'.'}]
 *
 * 브라우저(window.Describe)와 Node(require) 양쪽에서 쓴다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Describe = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAX_LENGTH = 6000; // 이보다 긴 설명은 잘라서 보여 준다

  const ENTITIES = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
    middot: '·', bull: '•', hellip: '…', ndash: '–', mdash: '—',
    lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
    copy: '©', reg: '®', trade: '™', times: '×', rarr: '→', larr: '←',
  };

  function unescape(s) {
    return s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z][a-z0-9]{1,9});/gi, (whole, code) => {
      if (code[0] !== '#') {
        const named = ENTITIES[code] || ENTITIES[code.toLowerCase()];
        return named == null ? whole : named;
      }
      const n = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      if (!(n > 0 && n <= 0x10ffff) || (n >= 0xd800 && n <= 0xdfff)) return whole;
      return String.fromCodePoint(n);
    });
  }

  // 구글이 감싸 둔 주소(https://www.google.com/url?q=진짜주소)는 진짜 주소로 되돌린다
  function unwrapUrl(url) {
    const m = /^https?:\/\/(?:www\.)?google\.com\/url\?(.*)$/i.exec(url);
    if (!m) return url;
    for (const pair of m[1].split('&')) {
      const eq = pair.indexOf('=');
      if (eq < 0 || pair.slice(0, eq) !== 'q') continue;
      try {
        const inner = decodeURIComponent(pair.slice(eq + 1).replace(/\+/g, ' '));
        if (/^https?:\/\//i.test(inner)) return inner;
      } catch (_) {
        /* 풀 수 없으면 그대로 둔다 */
      }
    }
    return url;
  }

  const bare = (u) => u.replace(/^https?:\/\//i, '').replace(/\/$/, '');

  function clean(text) {
    if (!text || typeof text !== 'string') return '';
    // 화상 회의 도구가 자동으로 붙이는 안내 구간은 뺀다
    text = text.replace(/-::~[:~]{10,}::-[\s\S]*?-::~[:~]{10,}::-/g, '');
    if (/<\/?[a-z][^>]*>/i.test(text)) {
      text = text.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
      text = text.replace(/<a\s[^>]*?href\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a\s*>/gi, (whole, h1, h2, inner) => {
        const url = unwrapUrl(unescape((h1 != null ? h1 : h2 || '').trim()));
        const label = inner.replace(/<[^>]+>/g, '').trim();
        if (!/^https?:\/\//i.test(url)) return label; // 메일 주소 같은 것은 보이는 글자만
        if (!label || bare(unescape(label)) === bare(url)) return url;
        return `${label} (${url})`;
      });
      text = text.replace(/<br\s*\/?>/gi, '\n');
      // 문단·목록의 경계는 줄을 한 번만 바꾼다 (</li></ul>처럼 겹쳐도 빈 줄이 생기지 않게)
      text = text.replace(/<\/p\s*>|<\/div\s*>|<\/li\s*>|<\/h[1-6]\s*>|<\/tr\s*>|<\/?[uo]l\b[^>]*>/gi, '\u0002');
      text = text.replace(/\u0002(?:[ \t]*\u0002)*/g, '\n');
      text = text.replace(/<li\b[^>]*>/gi, '• ');
      text = text.replace(/<[^>]+>/g, '');
    }
    text = unescape(text).replace(/\r\n?/g, '\n').replace(/ /g, ' ');
    text = text.split('\n').map((line) => line.replace(/[ \t]+$/, '')).join('\n');
    text = text.replace(/\n{3,}/g, '\n\n').trim();
    if (text.length > MAX_LENGTH) text = text.slice(0, MAX_LENGTH).trimEnd() + ' …';
    return text;
  }

  // 글 속의 웹 주소를 찾아 [{text}, {text, url}, …]로 나눈다 (주소는 눌러서 열 수 있게 하려고)
  function links(text) {
    const out = [];
    if (!text) return out;
    const re = /https?:\/\/[^\s<>"'`]+/gi;
    let last = 0;
    let m;
    while ((m = re.exec(text))) {
      let url = m[0];
      // 문장 끝의 마침표·쉼표, 짝이 안 맞는 닫는 괄호는 주소에서 뺀다
      for (;;) {
        const c = url[url.length - 1];
        if ('.,;:!?…'.includes(c)) url = url.slice(0, -1);
        else if (c === ')' && url.split('(').length <= url.split(')').length - 1) url = url.slice(0, -1);
        else if (c === ']' && url.split('[').length <= url.split(']').length - 1) url = url.slice(0, -1);
        else break;
      }
      if (!/^https?:\/\/[^/]/i.test(url)) continue;
      if (m.index > last) out.push({ text: text.slice(last, m.index) });
      out.push({ text: url, url });
      last = m.index + url.length;
    }
    if (last < text.length) out.push({ text: text.slice(last) });
    return out;
  }

  return { clean, links, MAX_LENGTH };
});
