// 자동 업데이트: 릴리스에 새 빌드가 올라오면 받아 두었다가, 사용자가 누르거나 앱을 끌 때 설치한다.
// 설치본에서만 동작한다 (개발 실행에서는 아무 일도 하지 않는다).
const { app } = require('electron');

let autoUpdater = null;
let readyVersion = null; // 내려받기가 끝나 설치만 남은 버전
let lastError = null;
let listener = () => {};

function init(onReady) {
  if (!app.isPackaged) return false;
  try {
    ({ autoUpdater } = require('electron-updater'));
  } catch (e) {
    lastError = String((e && e.message) || e);
    return false;
  }
  listener = onReady || listener;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-downloaded', (info) => {
    readyVersion = info.version;
    listener(info.version);
  });
  autoUpdater.on('error', (e) => {
    lastError = String((e && e.message) || e);
  });
  return true;
}

// 새 버전이 있는지 확인한다. 있으면 내려받기가 자동으로 시작된다.
async function check() {
  if (!autoUpdater) return { status: 'dev', current: app.getVersion() };
  if (readyVersion) return { status: 'ready', version: readyVersion, current: app.getVersion() };
  try {
    const result = await autoUpdater.checkForUpdates();
    const info = result && result.updateInfo;
    const available = !!(result && result.isUpdateAvailable);
    return { status: available ? 'downloading' : 'latest', version: info && info.version, current: app.getVersion() };
  } catch (e) {
    lastError = String((e && e.message) || e);
    return { status: 'error', message: '업데이트를 확인하지 못했어요. 인터넷 연결을 확인해 주세요.', detail: lastError, current: app.getVersion() };
  }
}

// 받아 둔 새 버전을 설치하고 다시 켠다.
function install(relaunch) {
  if (!autoUpdater || !readyVersion) return false;
  autoUpdater.quitAndInstall(true, relaunch !== false);
  return true;
}

const status = () => ({ enabled: !!autoUpdater, readyVersion, lastError });

module.exports = { init, check, install, status };
