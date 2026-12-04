// 창 안에서 하는 업데이트.
// 릴리스에 새 빌드가 올라오면 알아채서 받아 두고, 화면의 [새 버전] 단추를 누르면 설치하고 다시 켠다.
// 누르지 않으면 앱을 끌 때 설치된다. 설치본에서만 동작한다 (개발 실행에서는 아무 일도 하지 않는다).
const { app } = require('electron');

let autoUpdater = null;
let listener = () => {};
// status: 'idle'(최신) | 'downloading'(받는 중) | 'ready'(설치만 남음)
const state = { enabled: false, status: 'idle', version: null, percent: 0, lastError: null };

function change(patch) {
  Object.assign(state, patch);
  try {
    listener(getState());
  } catch (_) {
    /* 화면이 아직 없을 수 있다 */
  }
}

function init(onChange) {
  if (!app.isPackaged) return false;
  try {
    ({ autoUpdater } = require('electron-updater'));
  } catch (e) {
    state.lastError = String((e && e.message) || e);
    return false;
  }
  listener = onChange || listener;
  state.enabled = true;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-available', (info) => change({ status: 'downloading', version: info.version, percent: 0 }));
  autoUpdater.on('download-progress', (p) => {
    const percent = Math.max(0, Math.min(100, Math.round(p.percent || 0)));
    if (state.status === 'downloading' && percent !== state.percent) change({ percent });
  });
  autoUpdater.on('update-downloaded', (info) => change({ status: 'ready', version: info.version, percent: 100 }));
  autoUpdater.on('error', (e) => {
    state.lastError = String((e && e.message) || e);
    // 받다가 실패하면 다음 확인 때 다시 시도하도록 되돌린다
    if (state.status === 'downloading') change({ status: 'idle', percent: 0 });
  });
  return true;
}

// 새 버전이 있는지 확인한다. 있으면 내려받기가 자동으로 시작된다.
async function check() {
  const current = app.getVersion();
  if (!autoUpdater) return Object.assign(getState(), { result: 'dev', current });
  if (state.status === 'ready' || state.status === 'downloading') return Object.assign(getState(), { result: state.status, current });
  try {
    const r = await autoUpdater.checkForUpdates();
    const available = !!(r && r.isUpdateAvailable);
    return Object.assign(getState(), { result: available ? 'downloading' : 'latest', current, latest: r && r.updateInfo && r.updateInfo.version });
  } catch (e) {
    state.lastError = String((e && e.message) || e);
    return Object.assign(getState(), { result: 'error', current, message: '업데이트를 확인하지 못했어요. 인터넷 연결을 확인해 주세요.' });
  }
}

// 받아 둔 새 버전을 설치하고 다시 켠다.
function install(relaunch) {
  if (!autoUpdater || state.status !== 'ready') return false;
  autoUpdater.quitAndInstall(true, relaunch !== false);
  return true;
}

const getState = () => Object.assign({}, state);

module.exports = { init, check, install, getState };
