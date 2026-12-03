// 설정 파일(userData/config.json) 읽기·쓰기. 토큰 같은 비밀값은 OS 암호화(safeStorage)로 감싼다.
const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  side: 'right', // 'left' | 'right'
  size: 'third', // 'quarter' | 'third' | 'half'
  autoLaunch: false,
  opacity: 0.76, // 패널 바탕의 불투명도 (0.4 ~ 1)
  colorBy: 'type', // 일정 색 기준: 'type'(시간 일정/종일 일정) | 'calendar'(캘린더별)
  layer: 'top', // 창 순서: 'top'(다른 창 위에 항상) | 'normal'(보통 창처럼) | 'desktop'(다른 창 아래, 바탕화면에 붙임)
  hiddenCalendars: [],
  defaultCalendarId: null,
  demo: false,
  clientId: '',
  clientSecret: null, // {v, e}
  refreshToken: null, // {v, e}
  email: '',
};

class Config {
  constructor(dir, safeStorage) {
    this.file = path.join(dir, 'config.json');
    this.safeStorage = safeStorage;
    this.data = Object.assign({}, DEFAULTS);
    try {
      Object.assign(this.data, JSON.parse(fs.readFileSync(this.file, 'utf8')));
    } catch (_) {
      /* 첫 실행 */
    }
  }

  get(key) {
    return this.data[key];
  }

  set(patch) {
    Object.assign(this.data, patch);
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2), 'utf8');
    } catch (e) {
      console.error('설정 저장 실패:', e.message);
    }
  }

  _canEncrypt() {
    try {
      return !!(this.safeStorage && this.safeStorage.isEncryptionAvailable());
    } catch (_) {
      return false;
    }
  }

  setSecret(key, value) {
    if (!value) return this.set({ [key]: null });
    if (this._canEncrypt()) {
      this.set({ [key]: { v: this.safeStorage.encryptString(value).toString('base64'), e: true } });
    } else {
      this.set({ [key]: { v: Buffer.from(value, 'utf8').toString('base64'), e: false } });
    }
  }

  getSecret(key) {
    const s = this.data[key];
    if (!s || !s.v) return '';
    try {
      const buf = Buffer.from(s.v, 'base64');
      return s.e ? this.safeStorage.decryptString(buf) : buf.toString('utf8');
    } catch (_) {
      return '';
    }
  }
}

module.exports = { Config, DEFAULTS };
