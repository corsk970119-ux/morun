// 화면(렌더러)에서 쓸 수 있는 기능만 좁게 열어 준다.
const { contextBridge, ipcRenderer } = require('electron');

const call = async (channel, payload) => {
  const res = await ipcRenderer.invoke(channel, payload);
  if (res && res.ok) return res.data;
  const err = new Error((res && res.error) || '알 수 없는 오류');
  err.code = res && res.code;
  throw err;
};

contextBridge.exposeInMainWorld('api', {
  getState: () => call('app:getState'),
  load: (range) => call('cal:load', range),
  create: (ev) => call('cal:create', ev),
  update: (calendarId, id, patch) => call('cal:update', { calendarId, id, patch }),
  remove: (calendarId, id) => call('cal:delete', { calendarId, id }),
  connect: (clientId, clientSecret) => call('auth:connect', { clientId, clientSecret }),
  cancelConnect: () => call('auth:cancel'),
  disconnect: () => call('auth:disconnect'),
  setDemo: (on) => call('demo:set', on),
  setSettings: (patch) => call('settings:set', patch),
  checkUpdate: () => call('update:check'),
  installUpdate: () => ipcRenderer.send('update:install'),
  setIcon: (small, large) => ipcRenderer.send('app:setIcon', { small, large }),
  openExternal: (url) => ipcRenderer.send('app:openExternal', url),
  ready: (info) => ipcRenderer.send('app:ready', info),
  hide: () => ipcRenderer.send('app:hide'),
  quit: () => ipcRenderer.send('app:quit'),
  onCommand: (fn) => ipcRenderer.on('cmd', (_e, msg) => fn(msg)),
});
