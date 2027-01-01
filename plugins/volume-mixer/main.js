// DeskGlaze 分应用音量合成器 + 音频输出快切插件（API 11 原生音频版，纯本地不联网）
const ZH = /^zh\b/i.test(String(desk.lang || 'zh'));
const MAX_APPS = 60;
const MAX_OUTPUTS = 24;
const MAX_MENU_OUTPUTS = 12;
const MAX_MENU_ITEMS = 30;
const VOLUME_PRESETS = [25, 50, 75, 100];
const SLIDER_THROTTLE_MS = 30;
const SWITCH_BACKOFF_MS = [120, 220, 400, 700, 1100];
const PANEL_POLL_MS = 2000;
const EVENT_DEBOUNCE_MS = 50;
const VOLUME_ECHO_MS = 280;
const SESSION_OP_TIMEOUT_MS = 6000;
const BULK_UNMUTE_DEADLINE_MS = 12000;
const MAX_UNRESOLVED_SET_SESSIONS = 2;
const MIC_TIMEOUT_MS = 1500;
const MAX_PENDING_ACTIONS = 32;
const MAX_SAVED_KEYS = 32;
const MAX_SCENES = 4;
const PATH_PATTERN = /[a-z]:[\\/]|\\\\|^(?:\.{0,2}|~)[\\/]/i;
const COMMANDS = [
  ['toggle_mute', '主输出静音 / 取消静音', 'Toggle Master Mute'],
  ['vol_up', '主音量 +5%', 'Volume Up (+5%)'],
  ['vol_down', '主音量 -5%', 'Volume Down (-5%)'],
  ['next_output', '切换下一个输出设备', 'Next Output Device'],
  ['unmute_all', '一键取消全部应用静音', 'Unmute All Apps'],
  ['toggle_mic', '麦克风静音 / 取消静音', 'Toggle Microphone Mute'],
];

const HAS_NATIVE_AUDIO =
  typeof desk.audio === 'object' &&
  desk.audio !== null &&
  typeof desk.audio.get === 'function' &&
  typeof desk.audio.set === 'function' &&
  typeof desk.audio.output === 'function' &&
  typeof desk.audio.sessions === 'function' &&
  typeof desk.audio.setSession === 'function';

// 覆盖 DeskGlaze 官方全部 8 种语言的系统声音显示名（不区分大小写）
const SYSTEM_SOUNDS_NAMES = new Set([
  '系统声音',
  'system sounds',
  '系統聲音',
  'システムサウンド',
  '시스템 소리',
  'sons système',
  'systemsounds',
  'sonidos del sistema',
]);

const APP_LABELS = Object.assign(Object.create(null), {
  cloudmusic: ['网易云音乐', 'NetEase Cloud Music'],
  'netease cloud music': ['网易云音乐', 'NetEase Cloud Music'],
  qqmusic: ['QQ 音乐', 'QQ Music'],
  'qq music': ['QQ 音乐', 'QQ Music'],
  kugou: ['酷狗音乐', 'KuGou Music'],
  kwmusic: ['酷我音乐', 'KuWo Music'],
  wechat: ['微信', 'WeChat'],
  weixin: ['微信', 'WeChat'],
  qq: ['QQ', 'QQ'],
  feishu: ['飞书', 'Feishu'],
  lark: ['飞书', 'Lark'],
  dingtalk: ['钉钉', 'DingTalk'],
  wemeetapp: ['腾讯会议', 'Tencent Meeting'],
  'tencent meeting': ['腾讯会议', 'Tencent Meeting'],
  teams: ['Microsoft Teams', 'Microsoft Teams'],
  'ms-teams': ['Microsoft Teams', 'Microsoft Teams'],
  'microsoft teams': ['Microsoft Teams', 'Microsoft Teams'],
  zoom: ['Zoom', 'Zoom'],
  chrome: ['Chrome', 'Chrome'],
  'google chrome': ['Chrome', 'Chrome'],
  msedge: ['Edge', 'Edge'],
  'microsoft edge': ['Edge', 'Edge'],
  firefox: ['Firefox', 'Firefox'],
  'mozilla firefox': ['Firefox', 'Firefox'],
  arc: ['Arc', 'Arc'],
  brave: ['Brave', 'Brave'],
  'brave browser': ['Brave', 'Brave'],
  bilibili: ['哔哩哔哩', 'Bilibili'],
  douyin: ['抖音', 'Douyin'],
  potplayermini64: ['PotPlayer', 'PotPlayer'],
  potplayermini: ['PotPlayer', 'PotPlayer'],
  potplayer: ['PotPlayer', 'PotPlayer'],
  mpv: ['mpv', 'mpv'],
  vlc: ['VLC', 'VLC'],
  'vlc media player': ['VLC', 'VLC'],
  musicbee: ['MusicBee', 'MusicBee'],
  foobar2000: ['foobar2000', 'foobar2000'],
  wallpaper64: ['Wallpaper Engine', 'Wallpaper Engine'],
  wallpaper32: ['Wallpaper Engine', 'Wallpaper Engine'],
  'wallpaper engine': ['Wallpaper Engine', 'Wallpaper Engine'],
  spotify: ['Spotify', 'Spotify'],
  discord: ['Discord', 'Discord'],
  telegram: ['Telegram', 'Telegram'],
  'telegram desktop': ['Telegram', 'Telegram'],
  steam: ['Steam', 'Steam'],
  'steam client webhelper': ['Steam', 'Steam'],
  obs64: ['OBS Studio', 'OBS Studio'],
  'obs studio': ['OBS Studio', 'OBS Studio'],
});

const state = {
  ready: false,
  initFailed: false,
  unsupported: !HAS_NATIVE_AUDIO,
  hasEndpoint: false,
  masterAvailable: false,
  switchingOutput: false,
  appsStale: false,
  endpointId: '',
  activeOutputName: '',
  outputsSig: '',
  activeAppsCount: 0,
  mutedAppsCount: 0,
  allMutedNonSysIds: [],
  appMode: 'volume',
  showHidden: false,
  managingApp: '',
  micMute: null,
  micChecked: false,
  nextOutputId: '',
  master: { vol: 50, confirmedVol: 50, mute: false },
  outputs: [],
  outputsTotal: 0,
  apps: [],
  appsTotal: 0,
  loading: false,
  shown: false,
  error: '',
};

let panelTimer = 0;
let postSwitchTimer = 0;
let eventSyncTimer = 0;
let volumeEchoTimer = 0;
let refreshSeq = 0;
let settingsVer = 0;
let readInFlight = false;
let pendingRead = null;
let mutationGen = 0;
let endpointGen = 0;
let masterIntentGen = 0;
let switchGen = 0;
let expectedEndpointId = '';
let queuedOutputTargetId = '';
let switchRetryCount = 0;
let requiresManualConfirmation = false;
let manualConfirmGen = 0;
let manualConfirmReason = '';
let lastMasterSlideAt = null;
let lastSlideAt = null;
let queueRunning = false;
let dirtyMaster = false;
let dirtyTopology = false;
let topologySyncFailed = false;
let dirtySessions = false;
let volumeEventGen = 0;
let topologyEventGen = 0;
let sessionsDirtyGen = 0;
let lastAttemptedVolGen = 0;
let lastAttemptedTopoGen = 0;
let lastAttemptedSessGen = 0;
let unloaded = false;
let errorSeenInPanel = false;
let errorKind = '';
let errorSeq = 0;
let activeSessionsPromise = null;
let totalPendingNativeSetSessions = 0;
const pendingNativeSetSessionByApp = Object.create(null);
const timedOutNativeSetSessionApps = new Set();
const activeWatchdogs = new Set();
let mustReconcileMaster = false;
let appsFailureBlocked = false;
let appReconcileGen = 0;
let pendingLateReconcileGen = 0;
let lastAttemptedLateReconcileGen = 0;
let bulkUnmuteGen = 0;
let lastEligibleMutedSig = '';
let pendingDrainRefresh = false;
let reconcileSwitchGen = 0;
let mustReconcileSettings = false;
let mustReconcileError = false;
let mustReconcileErrorMsg = '';
let lastSessionsSetting = desk.settings.sessions || 'all';
let rememberEnabled = desk.settings.remember_vol === '1';
let tokenSeq = 0;
let outTokenById = Object.create(null);
let outIdByToken = Object.create(null);
let appTokenById = Object.create(null);
let appIdByToken = Object.create(null);
let appNameById = Object.create(null);
const pendingSliders = Object.create(null);
const sliderLastEmit = Object.create(null);
const mutationQueue = [];
const cleanups = [];
let activeMicNative = null;
let micTail = Promise.resolve();
let micTasks = 0;
let previousOutputId = '';
let pendingScene = null;
let volumeSaveTimer = 0;
const deviceVolumes = loadDeviceVolumes();
const appPrefs = loadAppPrefs();
const scenes = loadScenes();

function t(zh, en) {
  return ZH ? zh : en;
}

const HAS_PERF_NOW = typeof performance === 'object' && performance !== null && typeof performance.now === 'function';

function nowMs() {
  return HAS_PERF_NOW ? performance.now() : Date.now();
}

function elapsedSince(ts) {
  if (ts == null) return Infinity;
  const d = nowMs() - ts;
  return d < 0 ? Infinity : d;
}

function setError(msg, kind = 'read') {
  if (!msg) {
    clearError();
    return;
  }
  // 人工确认门控错误优先级最高，门控期间绝不被自动读取或设置错误覆盖
  if (requiresManualConfirmation && kind !== 'gate') {
    return;
  }
  // 未在面板中展示过的用户写入错误，绝不被自动读取/设置/会话同步错误覆盖
  if (state.error && errorKind === 'mutation' && !errorSeenInPanel && kind !== 'mutation' && kind !== 'gate') {
    return;
  }
  state.error = msg;
  errorKind = kind;
  errorSeq += 1;
  errorSeenInPanel = !!(state.error && state.shown);
}

function clearError() {
  state.error = '';
  errorKind = '';
  errorSeenInPanel = false;
}

// 仅追踪实际超时且底层尚未返回的会话写入，避免阻塞正常延迟内的拖动释放
function isAppQuarantined(appId) {
  return timedOutNativeSetSessionApps.has(appId);
}

function hasPendingLateReconcile() {
  return pendingLateReconcileGen > lastAttemptedLateReconcileGen;
}

function hasActiveSwitchReconcile() {
  return state.switchingOutput && !requiresManualConfirmation && reconcileSwitchGen > 0 && reconcileSwitchGen === switchGen;
}

function getEligibleMutedIds() {
  return state.allMutedNonSysIds.filter((id) => !isAppQuarantined(id));
}

function syncBulkUnmuteGen() {
  const sig = getEligibleMutedIds().slice().sort((a, b) => a - b).join(',');
  if (sig !== lastEligibleMutedSig) {
    lastEligibleMutedSig = sig;
    bulkUnmuteGen += 1;
  }
  return bulkUnmuteGen;
}

function markDirtyMaster() {
  dirtyMaster = true;
  volumeEventGen += 1;
}

function markDirtySessions() {
  dirtySessions = true;
  sessionsDirtyGen += 1;
}

function markDirtyTopology() {
  dirtyTopology = true;
  topologySyncFailed = false;
  topologyEventGen += 1;
  markDirtySessions();
}

function truncCodePoints(str, maxLen) {
  const chars = Array.from(String(str || ''));
  return chars.length > maxLen ? chars.slice(0, maxLen).join('') : chars.join('');
}

function sanitizeLabel(s, maxLen = 80) {
  const cleaned = String(s || '')
    .replace(/[\x00-\x1f\x7f-\x9f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/g, '')
    .trim();
  return truncCodePoints(cleaned, maxLen);
}

// 若标签含程序路径，界面与偏好只保留末段。不以端点 ID 代替设备名。
function displayName(value, limit = 80) {
  if (typeof value !== 'string') return '';
  const leaf = PATH_PATTERN.test(value) || value.includes('\\') ? value.split(/[\\/]/).pop() : value;
  return sanitizeLabel(leaf, limit);
}

function loadStored(key) {
  try { return desk.storage.get(key, null); } catch { return null; }
}

function saveStored(key, value) {
  try {
    desk.storage.set(key, value);
    return true;
  } catch {
    setError(t('无法保存本地设置', 'Could not save local settings'), 'mutation');
    return false;
  }
}

// 按 JSON 转义后的 UTF-8 字节上界限制键长，32 个设备、两组各 32 个应用及 4 个场景合计低于 32 KiB。
function fitsKey(value, maxBytes) {
  return JSON.stringify(value).replace(/[^\x00-\x7f]/g, 'xxx').length <= maxBytes;
}

function validOutputKey(id) {
  return typeof id === 'string' && !!id && id.length <= 320 && id === sanitizeLabel(id, 320) &&
    !PATH_PATTERN.test(id) && fitsKey(id, 320);
}

function appKey(name) {
  const key = displayName(name).toLowerCase();
  return key && fitsKey(key, 244) ? key : '';
}

function loadDeviceVolumes() {
  const raw = loadStored('device_vols');
  const map = Object.create(null);
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const id of Object.keys(raw).slice(-MAX_SAVED_KEYS)) {
      if (validOutputKey(id) && Number.isFinite(raw[id])) map[id] = clampPct(raw[id]);
    }
  }
  return map;
}

function loadAppPrefs() {
  const raw = loadStored('app_prefs');
  const list = (arr) => Array.isArray(arr)
    ? Array.from(new Set(arr.slice(-MAX_SAVED_KEYS).map(appKey).filter(Boolean)))
    : [];
  return { pinned: list(raw && raw.pinned), hidden: list(raw && raw.hidden) };
}

function loadScenes() {
  const raw = loadStored('scenes');
  const result = [];
  if (!Array.isArray(raw)) return result;
  for (const item of raw.slice(0, MAX_SCENES)) {
    if (!item || !validOutputKey(item.outputId) || !Number.isFinite(item.masterVol) ||
        typeof item.masterMute !== 'boolean') continue;
    const name = displayName(item.name, 24);
    if (!name) continue;
    result.push({
      token: String(++tokenSeq), name, outputId: item.outputId,
      masterVol: clampPct(item.masterVol), masterMute: item.masterMute,
      micMute: typeof item.micMute === 'boolean' ? item.micMute : null,
    });
  }
  return result;
}

function flushDeviceVolumes() {
  if (!volumeSaveTimer) return;
  clearTimeout(volumeSaveTimer);
  volumeSaveTimer = 0;
  saveStored('device_vols', deviceVolumes);
}

function rememberConfirmedVolume(fromWrite = false) {
  const id = state.endpointId;
  if (desk.settings.remember_vol !== '1' || !isMasterUsable() || !validOutputKey(id) ||
      pendingSliders.master || (!fromWrite && dirtyMaster)) return;
  const vol = clampPct(state.master.confirmedVol);
  if (deviceVolumes[id] === vol) return;
  delete deviceVolumes[id];
  const ids = Object.keys(deviceVolumes);
  if (ids.length >= MAX_SAVED_KEYS) delete deviceVolumes[ids[0]];
  deviceVolumes[id] = vol;
  // 拖动期间只更新已确认值，停稳后合并为一次存储写入。
  if (volumeSaveTimer) clearTimeout(volumeSaveTimer);
  volumeSaveTimer = setTimeout(flushDeviceVolumes, VOLUME_ECHO_MS);
}

function clampPct(v) {
  return Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
}

function pctFromScalar(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n * 100)));
}

function scalarFromPct(pct) {
  return Math.max(0, Math.min(1, clampPct(pct) / 100));
}

function isSystemSoundsName(name) {
  return SYSTEM_SOUNDS_NAMES.has(String(name || '').trim().toLowerCase());
}

function withTimeout(promise, ms, errCode) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer = 0;
    const dispose = () => {
      if (timer) {
        clearTimeout(timer);
        timer = 0;
      }
      settled = true;
      activeWatchdogs.delete(dispose);
    };
    timer = setTimeout(() => {
      if (settled) return;
      dispose();
      reject(new Error(errCode));
    }, ms);
    activeWatchdogs.add(dispose);
    Promise.resolve(promise).then(
      (val) => {
        if (settled) return;
        dispose();
        resolve(val);
      },
      (err) => {
        if (settled) return;
        dispose();
        reject(err);
      }
    );
  });
}

// 麦克风独立于播放端点。超时只释放调用方，底层请求迟返前不再占用新的宿主线程。
async function nativeMic(target) {
  if (unloaded || activeMicNative || !desk.devices || typeof desk.devices.microphoneMuted !== 'function') return null;
  try {
    const native = Promise.resolve(target === undefined
      ? desk.devices.microphoneMuted()
      : desk.devices.microphoneMuted(target));
    activeMicNative = native;
    const release = () => { activeMicNative = null; };
    native.then(release, release);
    const result = await withTimeout(native, MIC_TIMEOUT_MS, 'mic_timeout');
    return typeof result === 'boolean' ? result : null;
  } catch {
    return null;
  }
}

function requestMic(mode = 'read', target, valid = () => true) {
  if (unloaded || micTasks >= 4) return Promise.resolve(null);
  micTasks++;
  const run = async () => {
    try {
      if (unloaded || !valid()) return null;
      let value = mode === 'set' ? await nativeMic(target) : await nativeMic();
      if (mode === 'toggle' && value !== null && !unloaded && valid()) {
        value = await nativeMic(!value);
      }
      if (!unloaded) {
        state.micMute = value;
        state.micChecked = true;
        draw();
      }
      return value;
    } finally {
      micTasks--;
    }
  };
  micTail = micTail.then(run, run);
  return micTail;
}

function callNativeSessions(isLateCompensation = false) {
  if (activeSessionsPromise) {
    return Promise.reject(new Error('sessions_busy'));
  }
  const nativeP = Promise.resolve().then(() => unloaded ? [] : desk.audio.sessions());
  activeSessionsPromise = nativeP;
  let timedOut = false;
  const onNativeSettled = () => {
    if (activeSessionsPromise === nativeP) activeSessionsPromise = null;
    // 同一迟返补偿链最多自动补偿一次；若补偿读取本身再次超时则停止循环，等待新外部事件或手动刷新
    if (timedOut && !isLateCompensation && !unloaded) {
      appReconcileGen += 1;
      pendingLateReconcileGen = appReconcileGen;
      markDirtySessions();
      if (!requiresManualConfirmation && !state.switchingOutput && !hasPendingMutations()) {
        if (state.shown || state.appsStale || appsFailureBlocked || hasPendingLateReconcile()) {
          requestRead({
            full: true,
            silent: true,
            force: true,
            reconcileApps: appsFailureBlocked,
            reconcileLateGen: pendingLateReconcileGen,
            isLateCompensation: true,
          });
        }
      }
    }
  };
  nativeP.then(onNativeSettled, onNativeSettled);
  return withTimeout(nativeP, SESSION_OP_TIMEOUT_MS, 'sessions_timeout').catch((err) => {
    if (err && err.message === 'sessions_timeout') timedOut = true;
    throw err;
  });
}

function callNativeSetSession(appId, opts, deadlinePromise = null) {
  if (isAppQuarantined(appId)) {
    return Promise.reject(new Error('session_quarantined'));
  }
  // 限制全局未结算原生会话写入上限，为 sessions() 对账预留宿主资源工作线程
  if (totalPendingNativeSetSessions >= MAX_UNRESOLVED_SET_SESSIONS) {
    return Promise.reject(new Error('session_worker_busy'));
  }
  const key = String(appId);
  totalPendingNativeSetSessions += 1;
  pendingNativeSetSessionByApp[key] = (pendingNativeSetSessionByApp[key] || 0) + 1;
  let timedOut = false;
  const gen = endpointGen;
  const nativeP = Promise.resolve().then(() => {
    if (unloaded || gen !== endpointGen || state.switchingOutput || requiresManualConfirmation || dirtyTopology) return false;
    return desk.audio.setSession(appId, opts);
  });
  const onNativeSettled = () => {
    totalPendingNativeSetSessions = Math.max(0, totalPendingNativeSetSessions - 1);
    pendingNativeSetSessionByApp[key] = Math.max(0, (pendingNativeSetSessionByApp[key] || 1) - 1);
    if (pendingNativeSetSessionByApp[key] === 0) {
      delete pendingNativeSetSessionByApp[key];
      timedOutNativeSetSessionApps.delete(appId);
    }
    if (timedOut && !unloaded) {
      // 滞后结算与全局应用失败门控解耦：绝不丢弃队列中其他应用已受理的写入，
      // 仅推进 appReconcileGen 并挂起一次性滞后对账（及轮换批量取消静音代次）
      appReconcileGen += 1;
      pendingLateReconcileGen = appReconcileGen;
      syncBulkUnmuteGen();
      markDirtySessions();
      if (!requiresManualConfirmation && !state.switchingOutput && !hasPendingMutations()) {
        requestRead({
          full: true,
          silent: true,
          force: true,
          reconcileApps: appsFailureBlocked,
          reconcileLateGen: pendingLateReconcileGen,
        });
      }
    }
  };
  nativeP.then(onNativeSettled, onNativeSettled);

  const guarded = withTimeout(nativeP, SESSION_OP_TIMEOUT_MS, 'session_timeout');
  const raced = deadlinePromise ? Promise.race([guarded, deadlinePromise]) : guarded;
  return raced.catch((err) => {
    if (err && (err.message === 'session_timeout' || err.message === 'bulk_timeout')) {
      timedOut = true;
      timedOutNativeSetSessionApps.add(appId);
    }
    throw err;
  });
}

function resetAppTokens() {
  appTokenById = Object.create(null);
  appIdByToken = Object.create(null);
  appNameById = Object.create(null);
  for (const k of Object.keys(sliderLastEmit)) {
    if (k.startsWith('app:')) delete sliderLastEmit[k];
  }
}

function syncOutputTokens(outputs) {
  const nextById = Object.create(null);
  const nextByTok = Object.create(null);
  for (let i = 0; i < Math.min(outputs.length, MAX_OUTPUTS); i++) {
    const id = outputs[i].id;
    const tok = outTokenById[id] || String(++tokenSeq);
    nextById[id] = tok;
    nextByTok[tok] = id;
  }
  outTokenById = nextById;
  outIdByToken = nextByTok;
}

// 进入人工确认门控或锁定期间拓扑变化时轮换输出令牌，阻断门控前延迟送达的 out:<tok>
function rotateOutputTokens() {
  outTokenById = Object.create(null);
  outIdByToken = Object.create(null);
  syncOutputTokens(state.outputs);
}

function syncAppTokens(apps) {
  const nextById = Object.create(null);
  const nextByTok = Object.create(null);
  const names = Object.create(null);
  for (let i = 0; i < apps.length; i++) {
    const idKey = String(apps[i].id);
    names[idKey] = apps[i].name;
    const tok = (appNameById[idKey] === names[idKey] && appTokenById[idKey]) || String(++tokenSeq);
    nextById[idKey] = tok;
    nextByTok[tok] = apps[i].id;
  }
  appTokenById = nextById;
  appIdByToken = nextByTok;
  appNameById = names;
  for (const k of Object.keys(sliderLastEmit)) {
    if (k.startsWith('app:') && !nextById[k.slice(4)]) {
      delete sliderLastEmit[k];
    }
  }
}

function cancelAllPendingSliders() {
  for (const k of Object.keys(pendingSliders)) {
    clearTimeout(pendingSliders[k].timer);
    delete pendingSliders[k];
  }
}

function cancelPendingAppSliders() {
  for (const k of Object.keys(pendingSliders)) {
    if (k.startsWith('app:')) {
      clearTimeout(pendingSliders[k].timer);
      delete pendingSliders[k];
    }
  }
}

function dropAllNonOutputMutations() {
  for (let i = mutationQueue.length - 1; i >= 0; i--) {
    if (mutationQueue[i].key !== 'output') {
      mutationQueue.splice(i, 1);
    }
  }
}

function dropQueuedAppMutations() {
  for (let i = mutationQueue.length - 1; i >= 0; i--) {
    const k = mutationQueue[i].key;
    if (k.startsWith('app:') || k.startsWith('appmute:') || k.startsWith('unmuteall:')) {
      mutationQueue.splice(i, 1);
    }
  }
}

function dropQueuedMasterMutations() {
  for (let i = mutationQueue.length - 1; i >= 0; i--) {
    const k = mutationQueue[i].key;
    if (k.startsWith('master:') || k.startsWith('mastermute:')) {
      mutationQueue.splice(i, 1);
    }
  }
}

function invalidateAppsView() {
  state.managingApp = '';
  state.apps = [];
  state.appsTotal = 0;
  state.activeAppsCount = 0;
  state.mutedAppsCount = 0;
  state.allMutedNonSysIds = [];
  lastEligibleMutedSig = '';
  bulkUnmuteGen += 1;
  resetAppTokens();
}

// 收到外部 outputs 变更或检测到返回端点变化时立即作废旧端点写权限、旧输出令牌与排队写操作
function suspendForExternalOutputChange() {
  endpointGen += 1;
  masterIntentGen += 1;
  refreshSeq += 1;
  cancelAllPendingSliders();
  dropAllNonOutputMutations();
  delete sliderLastEmit.master;
  state.endpointId = '';
  state.masterAvailable = false;
  state.appsStale = true;
  invalidateAppsView();
  outTokenById = Object.create(null);
  outIdByToken = Object.create(null);
  markDirtyTopology();
  draw();
}

function enterManualConfirmGate(reason) {
  pendingScene = null;
  requiresManualConfirmation = true;
  manualConfirmGen += 1;
  manualConfirmReason = reason;
  state.switchingOutput = false;
  state.loading = false;
  state.appsStale = false;
  expectedEndpointId = '';
  queuedOutputTargetId = '';
  switchRetryCount = 0;
  reconcileSwitchGen = 0;
  mustReconcileMaster = false;
  appsFailureBlocked = false;
  topologySyncFailed = false;
  pendingDrainRefresh = false;
  dirtyMaster = false;
  dirtyTopology = false;
  dirtySessions = false;
  pendingRead = null;
  if (postSwitchTimer) {
    clearTimeout(postSwitchTimer);
    postSwitchTimer = 0;
  }
  cancelAllPendingSliders();
  dropAllNonOutputMutations();
  endpointGen += 1;
  masterIntentGen += 1;
  state.endpointId = '';
  state.masterAvailable = false;
  invalidateAppsView();
  rotateOutputTokens();
  delete sliderLastEmit.master;
  setError(reason, 'gate');
}

function outputIcon(outDev) {
  const n = ((outDev && outDev.name) || '').toLowerCase();
  if (
    n.includes('耳机') ||
    n.includes('耳麦') ||
    n.includes('headphone') ||
    n.includes('headset') ||
    n.includes('earphone') ||
    n.includes('earbud') ||
    n.includes('airpods') ||
    n.includes('inzone')
  ) {
    return 'E7F6';
  }
  if (
    n.includes('hdmi') ||
    n.includes('displayport') ||
    n.includes('monitor') ||
    n.includes('显示器') ||
    n.includes('nvidia high definition')
  ) {
    return 'E7F4';
  }
  return 'E7F5';
}

function volIcon(vol, mute) {
  if (mute || vol <= 0) return 'E74F';
  if (vol < 33) return 'E993';
  if (vol < 66) return 'E994';
  return 'E995';
}

function isMasterUsable() {
  return (
    !state.unsupported &&
    state.ready &&
    !requiresManualConfirmation &&
    !dirtyTopology &&
    !mustReconcileMaster &&
    state.hasEndpoint &&
    !!state.endpointId &&
    state.masterAvailable &&
    !state.switchingOutput
  );
}

function barIcon(mv, muted) {
  if (!state.ready || state.switchingOutput || requiresManualConfirmation || dirtyTopology || mustReconcileMaster) {
    return 'E9E9';
  }
  if (!state.hasEndpoint) return 'E74F';
  if (!isMasterUsable()) return 'E9E9';
  if (muted) return 'E74F';
  const mode = desk.settings.bar_icon || 'mixer';
  if (mode === 'device') {
    return outputIcon({ name: state.activeOutputName });
  }
  if (mode === 'level') {
    return volIcon(mv, muted);
  }
  return 'E9E9';
}

function splitDeviceName(fullName) {
  const s = String(fullName || '').trim();
  if (!s.endsWith(')')) return { main: s, sub: '' };
  let depth = 0;
  let openIdx = -1;
  for (let i = s.length - 1; i >= 0; i--) {
    const ch = s[i];
    if (ch === ')') depth++;
    else if (ch === '(') {
      depth--;
      if (depth === 0) {
        openIdx = i;
        break;
      }
    }
  }
  if (openIdx <= 1 || s[openIdx - 1] !== ' ') return { main: s, sub: '' };
  const main = s.slice(0, openIdx).trim();
  const sub = s.slice(openIdx + 1, s.length - 1).trim();
  if (!main || !sub) return { main: s, sub: '' };
  let bal = 0;
  for (let i = 0; i < main.length; i++) {
    if (main[i] === '(') bal++;
    else if (main[i] === ')') {
      bal--;
      if (bal < 0) return { main: s, sub: '' };
    }
  }
  if (bal !== 0) return { main: s, sub: '' };
  return { main, sub };
}

function shortDeviceLabel(fullName) {
  const parts = splitDeviceName(fullName);
  const label = parts.main || fullName || '';
  const chars = Array.from(label);
  return chars.length > 10 ? chars.slice(0, 10).join('') + '…' : label;
}

function localizedAppName(app) {
  if (app.sys) return t('系统声音', 'System Sounds');
  const k = String(app.name || '').toLowerCase();
  if (Object.prototype.hasOwnProperty.call(APP_LABELS, k)) {
    return ZH ? APP_LABELS[k][0] : APP_LABELS[k][1];
  }
  return app.name || String(app.id);
}

function hasQueuedOutput() {
  return mutationQueue.some((x) => x.key === 'output');
}

function hasPendingMutations() {
  return queueRunning || mutationQueue.length > 0 || Object.keys(pendingSliders).length > 0;
}

function hasPendingMasterOrSwitch() {
  return (
    state.switchingOutput ||
    !!pendingSliders.master ||
    mutationQueue.some((x) => x.key === 'output' || x.key.startsWith('master:') || x.key.startsWith('mastermute:'))
  );
}

function computeOutputsSig(outputs, defId) {
  const ids = outputs.map((o) => o.id).sort();
  return JSON.stringify([defId || '', ids]);
}

function parseDGAudio(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.outputs)) {
    throw new Error('invalid_audio_snapshot');
  }
  const seen = Object.create(null);
  const outputs = [];
  for (let i = 0; i < raw.outputs.length; i++) {
    const item = raw.outputs[i];
    if (!Array.isArray(item) || item.length < 3) continue;
    const id = typeof item[0] === 'string' ? item[0] : '';
    if (!id || seen[id]) continue;
    seen[id] = true;
    const name = displayName(item[1]) || t('音频输出', 'Audio output');
    outputs.push({ id, name, isDefault: !!item[2] });
  }
  outputs.sort((a, b) => {
    const an = a.name.toLowerCase();
    const bn = b.name.toLowerCase();
    if (an !== bn) return an < bn ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  // 先在固定顺序中求后继，再把默认项提到面板首位，避免快捷键只在前两台设备间往返。
  const index = outputs.findIndex((o) => o.isDefault);
  const nextOutputId = index >= 0 && outputs.length > 1 ? outputs[(index + 1) % outputs.length].id : '';
  if (index > 0) outputs.unshift(outputs.splice(index, 1)[0]);
  const defOut = index >= 0 ? outputs[0] : null;
  const hasEndpoint = !!defOut;
  const endpointId = defOut ? defOut.id : '';
  const outputName = defOut ? defOut.name : '';

  const validState =
    Array.isArray(raw.state) &&
    raw.state.length >= 2 &&
    typeof raw.state[0] === 'number' &&
    Number.isFinite(raw.state[0]) &&
    typeof raw.state[1] === 'boolean';

  const masterAvailable = hasEndpoint && validState;
  const masterVol = masterAvailable ? pctFromScalar(raw.state[0]) : 0;
  const masterMute = masterAvailable ? !!raw.state[1] : false;

  return {
    hasEndpoint,
    masterAvailable,
    endpointId,
    outputName,
    outputsSig: computeOutputsSig(outputs, endpointId),
    master: { vol: masterVol, mute: masterMute },
    outputsTotal: outputs.length,
    nextOutputId,
    // 列表之外只保留已存场景对应的设备，仍可使用快捷键遍历所有输出。
    outputs: outputs.filter((o, i) => i < MAX_OUTPUTS || scenes.some((s) => s.outputId === o.id)),
  };
}

function parseSessions(raw, activeOnly) {
  if (!Array.isArray(raw)) {
    throw new Error('invalid_sessions');
  }
  const byId = Object.create(null);
  const order = [];
  for (let i = 0; i < raw.length; i++) {
    const s = raw[i];
    if (!s || typeof s !== 'object') continue;
    if (typeof s.id !== 'number' || !Number.isSafeInteger(s.id) || s.id < 0) continue;
    const name = displayName(s.name);
    if (!name) continue;
    const sys = isSystemSoundsName(name);
    const vol = pctFromScalar(s.volume);
    const mute = !!s.mute;
    const active = !!s.active;
    const idKey = String(s.id);
    if (!byId[idKey]) {
      byId[idKey] = { id: s.id, name, key: sys ? '' : appKey(name), vol, confirmedVol: vol, mute, active, sys };
      order.push(idKey);
    } else {
      const g = byId[idKey];
      g.vol = Math.max(g.vol, vol);
      g.confirmedVol = g.vol;
      g.mute = g.mute && mute;
      g.active = g.active || active;
    }
  }

  let activeAppsCount = 0;
  const allMutedNonSysIds = [];
  const nonSys = [];
  const sysApps = [];

  for (let i = 0; i < order.length; i++) {
    const g = byId[order[i]];
    if (g.sys) {
      sysApps.push(g);
      continue;
    }
    if (g.active) activeAppsCount++;
    if (g.mute) allMutedNonSysIds.push(g.id);
    if (activeOnly && !g.active) continue;
    nonSys.push(g);
  }

  nonSys.sort(compareApps);
  sysApps.sort((a, b) => a.id - b.id);

  const appsTotal = nonSys.length + sysApps.length;
  const reservedSys = Math.min(sysApps.length, MAX_APPS);
  const maxNonSys = Math.max(0, MAX_APPS - reservedSys);
  // 隐藏列表单独限额，不占用主列表的 60 个位置。批量取消静音仍覆盖筛选前的所有应用。
  const apps = nonSys.filter((a) => !isHiddenApp(a)).slice(0, maxNonSys)
    .concat(sysApps.slice(0, reservedSys), nonSys.filter(isHiddenApp).slice(0, MAX_APPS));

  return {
    apps,
    appsTotal,
    activeAppsCount,
    allMutedNonSysIds,
  };
}

function isHiddenApp(app) {
  return appPrefs.hidden.includes(app.key);
}

function compareApps(a, b) {
  const pin = Number(appPrefs.pinned.includes(b.key)) - Number(appPrefs.pinned.includes(a.key));
  if (pin) return pin;
  if (a.sys !== b.sys) return a.sys ? 1 : -1;
  if (a.active !== b.active) return a.active ? -1 : 1;
  const an = localizedAppName(a).toLowerCase();
  const bn = localizedAppName(b).toLowerCase();
  return an !== bn ? (an < bn ? -1 : 1) : a.id - b.id;
}

function buildMenu(mv, muted) {
  if ((desk.settings.bar ?? '1') === '0') return [];
  const items = [];
  const settings = { text: t('插件设置', 'Plugin settings'), icon: 'E713', open: ':settings' };
  if (state.unsupported) {
    items.push({ text: t('需要更新 DeskGlaze (API 11)', 'Update DeskGlaze (API 11)'), icon: 'E7BA', open: ':settings' });
    return items;
  }
  if (desk.devices && typeof desk.devices.microphoneMuted === 'function') {
    items.push({
      text: state.micMute === null ? t('切换麦克风静音', 'Toggle microphone mute')
        : state.micMute ? t('取消麦克风静音', 'Unmute microphone') : t('麦克风静音', 'Mute microphone'),
      icon: state.micMute ? 'EC54' : 'E720',
      act: 'toggle_mic',
    });
  }
  if (!state.ready) {
    items.push({ text: t('刷新音频状态', 'Refresh audio'), icon: 'E72C', act: 'refresh' });
    items.push(settings);
    return items;
  }
  if (state.switchingOutput) {
    // 切换期间状态提示项保持不可点击，避免提前触发刷新或误解门控
    items.push({ text: t('正在切换输出设备…', 'Switching output…'), icon: 'E9E9' });
    items.push(settings);
    return items;
  }

  if (state.error && (!errorSeenInPanel || requiresManualConfirmation)) {
    items.push({ text: state.error, icon: 'E7BA' });
  }

  if (!requiresManualConfirmation && !dirtyTopology && !mustReconcileMaster && state.hasEndpoint && state.masterAvailable && state.endpointId) {
    const targetMuteFlag = muted ? '0' : '1';
    items.push({
      text: muted
        ? t(`取消静音 (${mv}%)`, `Unmute (${mv}%)`)
        : t(`静音主输出 (${mv}%)`, `Mute master (${mv}%)`),
      icon: muted ? 'E995' : 'E74F',
      act: `menu_mute:${endpointGen}:${targetMuteFlag}`,
    });
    for (let i = 0; i < VOLUME_PRESETS.length; i++) {
      const p = VOLUME_PRESETS[i];
      const active = !muted && mv === p;
      items.push({
        text: `${active ? '✓ ' : ''}${t(`主音量 ${p}%`, `Master ${p}%`)}`,
        icon: volIcon(p, false),
        act: `master_preset:${endpointGen}:${p}`,
      });
    }
  }

  if (state.outputs.length > 0 && (!dirtyTopology || state.switchingOutput || requiresManualConfirmation)) {
    if (items.length > 0) items.push({ sep: true });
    const count = Math.min(state.outputs.length, MAX_MENU_OUTPUTS);
    for (let i = 0; i < count; i++) {
      const o = state.outputs[i];
      const tok = outTokenById[o.id];
      if (!tok) continue;
      items.push({
        text: (o.isDefault ? '✓ ' : '') + o.name,
        icon: outputIcon(o),
        act: `out:${tok}`,
      });
    }
  }

  if (items.length > 0) items.push({ sep: true });
  if (requiresManualConfirmation) {
    items.push({
      text: t('刷新并确认当前设备', 'Refresh & confirm device'),
      icon: 'E72C',
      act: `confirm_refresh:${manualConfirmGen}`,
    });
  } else {
    items.push({ text: t('刷新', 'Refresh'), icon: 'E72C', act: 'refresh' });
  }
  return items.slice(0, MAX_MENU_ITEMS - 1).concat(settings);
}

function appendAppsSection(els) {
  els.push({
    tag: 'title',
    text: desk.settings.sessions === 'active'
      ? t('正在播放的应用', 'Playing Applications')
      : t('正在运行的应用', 'Applications'),
    right: state.loading ? t('刷新中…', 'Refreshing…') : t('刷新', 'Refresh'),
    act: requiresManualConfirmation ? `confirm_refresh:${manualConfirmGen}` : 'refresh',
  });

  if (!state.ready || state.switchingOutput) {
    els.push({
      tag: 'text',
      text: t('请稍候…', 'Please wait…'),
      dim: true,
    });
    return;
  }

  if (requiresManualConfirmation) {
    els.push({
      tag: 'text',
      text: t('请点击刷新确认当前设备后再调节应用音量', 'Tap Refresh to confirm current device before adjusting apps'),
      dim: true,
    });
    els.push({
      tag: 'button',
      text: t('刷新并确认当前设备', 'Refresh & confirm device'),
      icon: 'E72C',
      act: `confirm_refresh:${manualConfirmGen}`,
    });
    return;
  }

  if (!state.hasEndpoint || !state.endpointId || dirtyTopology) {
    if (dirtyTopology && topologySyncFailed) {
      els.push({
        tag: 'text',
        text: t('音频设备同步失败，请点击刷新重试', 'Failed to sync audio device; tap Refresh'),
        dim: true,
      });
      els.push({
        tag: 'button',
        text: t('重试同步', 'Retry sync'),
        icon: 'E72C',
        act: 'refresh',
      });
    } else {
      els.push({
        tag: 'text',
        text: dirtyTopology
          ? t('正在同步新的音频设备…', 'Syncing new audio device…')
          : t('连接音频设备后可调节应用音量', 'Connect an audio device to adjust apps'),
        dim: true,
      });
    }
    return;
  }

  if (state.appsStale || appsFailureBlocked) {
    els.push({
      tag: 'text',
      text: state.appsStale
        ? t('应用音频会话尚未同步，请点击刷新重试', 'App audio sessions are out of sync; tap Refresh')
        : t('正在同步应用音频会话…', 'Syncing app audio sessions…'),
      dim: true,
    });
    return;
  }

  const bulkGen = syncBulkUnmuteGen();
  const totalMutedApps = getEligibleMutedIds().length;

  if (state.apps.length === 0) {
    els.push({
      tag: 'text',
      text: desk.settings.sessions === 'active'
        ? t('当前没有正在播放的应用', 'No playing applications')
        : t('当前没有活动音频会话', 'No active audio sessions'),
      dim: true,
    });
    if (totalMutedApps > 0) {
      els.push({
        tag: 'button',
        text: t(`取消全部应用静音 (${totalMutedApps})`, `Unmute all apps (${totalMutedApps})`),
        icon: 'E995',
        act: `unmute_all:${endpointGen}:${bulkGen}`,
      });
    }
    return;
  }

  const modeVol = t('调节音量', 'Volume');
  const modeMute = t('快速静音', 'Quick Mute');
  const modeManage = t('管理', 'Manage');
  const hidden = state.apps.filter(isHiddenApp);
  if (!hidden.length) state.showHidden = false;
  els.push({
    tag: 'select',
    options: [modeVol, modeMute, modeManage],
    value: state.appMode === 'manage' ? modeManage : state.appMode === 'mute' ? modeMute : modeVol,
    act: 'app_mode',
  });

  if (hidden.length) {
    els.push({
      tag: 'button',
      text: state.showHidden ? t('返回应用列表', 'Back to apps')
        : t(`显示已隐藏 (${hidden.length})`, `Show hidden (${hidden.length})`),
      act: `show_hidden:${endpointGen}`,
    }, { tag: 'line' });
  }
  const shownApps = (state.showHidden ? hidden : state.apps.filter((a) => !isHiddenApp(a))).slice(0, MAX_APPS);
  shownApps.forEach((a) => {
    const tok = appTokenById[String(a.id)];
    if (!tok) return;
    const av = clampPct(a.vol);
    const pinned = appPrefs.pinned.includes(a.key);
    const baseName = (pinned ? '📌 ' : '') + localizedAppName(a);
    const label = a.active && !a.sys ? `${baseName} · ${t('播放中', 'Playing')}` : baseName;
    if (state.appMode === 'manage') {
      if (!a.key) {
        els.push({ tag: 'row', text: label, dim: true });
        return;
      }
      const open = state.managingApp === tok;
      els.push({ tag: 'row', text: label, right: open ? '−' : '···', act: `manage:${tok}` });
      if (open) {
        els.push(
          { tag: 'button', text: pinned ? t('取消置顶', 'Unpin') : t('置顶', 'Pin'), act: `pin:${tok}` },
          { tag: 'button', text: isHiddenApp(a) ? t('取消隐藏', 'Unhide') : t('隐藏', 'Hide'), act: `hide:${tok}` },
          { tag: 'line' }
        );
      }
      return;
    }
    if (isAppQuarantined(a.id)) {
      els.push({
        tag: 'row',
        text: label,
        right: t('等待响应…', 'Busy…'),
        icon: a.sys ? (a.mute ? 'E74F' : 'E770') : volIcon(av, a.mute),
        dim: true,
      });
      return;
    }
    if (state.appMode === 'mute') {
      const restoreVol = clampPct(a.confirmedVol);
      els.push({
        tag: 'switch',
        text: label,
        sub: a.mute
          ? t(`已静音 · 恢复至 ${restoreVol}%`, `Muted · restores ${restoreVol}%`)
          : `${av}%`,
        icon: a.sys ? (a.mute ? 'E74F' : 'E770') : volIcon(av, a.mute),
        check: !a.mute,
        act: `appmute:${tok}`,
      });
    } else {
      els.push({
        tag: 'slider',
        text: label,
        min: 0,
        max: 100,
        step: 1,
        value: a.mute ? 0 : av,
        right: a.mute ? t('静音', 'Muted') : `${av}%`,
        icon: a.sys ? (a.mute ? 'E74F' : 'E770') : volIcon(av, a.mute),
        act: `app:${tok}`,
      });
    }
  });

  if (totalMutedApps > 0) {
    els.push({
      tag: 'button',
      text: t(`取消全部应用静音 (${totalMutedApps})`, `Unmute all apps (${totalMutedApps})`),
      icon: 'E995',
      act: `unmute_all:${endpointGen}:${bulkGen}`,
    });
  }

  const hiddenApps = state.showHidden ? 0 : Math.max(0, state.appsTotal - hidden.length - shownApps.length);
  if (hiddenApps > 0) {
    els.push({
      tag: 'text',
      text: t(`另有 ${hiddenApps} 个应用会话未显示`, `${hiddenApps} more app sessions not shown`),
      dim: true,
    });
  }
}

function appendOutputsSection(els) {
  if (state.outputs.length === 0) return;
  // 外部拓扑未同步/同步失败期间禁用过时的输出设备列表，防止误切回旧设备
  if (dirtyTopology && !state.switchingOutput && !requiresManualConfirmation) return;
  els.push({
    tag: 'title',
    text: t('输出设备', 'Output devices'),
  });
  const shownOutputs = state.outputs.slice(0, MAX_OUTPUTS);
  shownOutputs.forEach((o) => {
    const tok = outTokenById[o.id];
    if (!tok) return;
    const parts = splitDeviceName(o.name);
    const row = {
      tag: 'row',
      text: parts.main,
      right: o.isDefault ? t('当前', 'Active') : t('切换', 'Use'),
      icon: outputIcon(o),
      bold: !!o.isDefault,
      check: !!o.isDefault,
      act: `out:${tok}`,
    };
    if (parts.sub) row.sub = parts.sub;
    els.push(row);
  });
  const hiddenOutputs = Math.max(0, (state.outputsTotal || state.outputs.length) - shownOutputs.length);
  if (hiddenOutputs > 0) {
    els.push({
      tag: 'text',
      text: t(`另有 ${hiddenOutputs} 个输出设备未显示`, `${hiddenOutputs} more output devices not shown`),
      dim: true,
    });
  }
}

function drawChrome() {
  if (unloaded) return;
  const muted = !!state.master.mute;
  const mv = clampPct(state.master.vol);
  const usable = isMasterUsable();

  let tileSub;
  if (state.unsupported) {
    tileSub = t('需更新主程序', 'Update DeskGlaze');
  } else if (!state.ready) {
    tileSub = state.initFailed ? t('读取失败', 'Read failed') : t('读取中…', 'Loading…');
  } else if (state.switchingOutput) {
    tileSub = t('切换设备中…', 'Switching…');
  } else if (requiresManualConfirmation) {
    tileSub = t('需刷新确认', 'Tap Refresh');
  } else if (dirtyTopology) {
    tileSub = topologySyncFailed ? t('同步失败，点击刷新', 'Sync failed; refresh') : t('同步设备中…', 'Syncing…');
  } else if (!state.hasEndpoint) {
    tileSub = t('无音频设备', 'No audio device');
  } else if (mustReconcileMaster) {
    tileSub = state.masterAvailable ? t('同步主音量中…', 'Syncing master…') : t('音量不可用', 'Unavailable');
  } else if (!state.masterAvailable || !state.endpointId) {
    tileSub = t('音量不可用', 'Unavailable');
  } else if (muted) {
    tileSub = t('已静音', 'Muted');
  } else if (state.shown && !state.appsStale && !appsFailureBlocked && state.activeAppsCount > 0) {
    tileSub = t(`${mv}% · ${state.activeAppsCount} 个播放中`, `${mv}% · ${state.activeAppsCount} active`);
  } else {
    const devShort = shortDeviceLabel(state.activeOutputName);
    tileSub = devShort ? `${mv}% · ${devShort}` : `${mv}%`;
  }

  if (usable && state.error && !errorSeenInPanel) {
    tileSub = `⚠ ${tileSub}`;
  }

  const showMutedIcon =
    (usable && muted) ||
    (state.ready && !state.switchingOutput && !requiresManualConfirmation && !dirtyTopology && !state.hasEndpoint);

  desk.control({
    text: tileSub,
    icon: showMutedIcon ? 'E74F' : 'E9E9',
    check: usable && !muted,
    act: `toggle_mute:${endpointGen}`,
  });

  const barMode = desk.settings.bar ?? '1';
  if (barMode === '0') {
    desk.bar(null);
  } else {
    let barText = '';
    if (barMode === '2' && usable) {
      barText = muted ? t('静音', 'Mute') : `${mv}%`;
    }
    // 顶栏不硬编码固定颜色，始终遵循主题与透明顶栏墨色设置（look_bar_ink）
    desk.bar({
      icon: barIcon(mv, muted),
      text: barText,
    });
  }

  desk.menu(buildMenu(mv, muted));
}

function appendScenes(els) {
  if (!isMasterUsable()) return;
  els.push({ tag: 'title', text: t('音频场景', 'Audio scenes'), right: `${scenes.length}/${MAX_SCENES}` });
  if (scenes.length < MAX_SCENES) {
    els.push({
      tag: 'input', text: t('输入场景名称，回车保存', 'Scene name, Enter to save'),
      act: `scene_save:${endpointGen}`,
    });
  }
  for (const scene of scenes) {
    const suffix = `${endpointGen}:${scene.token}`;
    const output = state.outputs.find((o) => o.id === scene.outputId);
    const device = output ? shortDeviceLabel(output.name) : t('设备未连接', 'Disconnected');
    const level = scene.masterMute ? t('静音', 'Muted') : `${scene.masterVol}%`;
    const mic = scene.micMute === null ? '' : scene.micMute ? t(' · 麦克风关', ' · Mic off') : t(' · 麦克风开', ' · Mic on');
    els.push({
      tag: 'row', text: scene.name, sub: `${device} · ${level}${mic}`,
      right: t('应用', 'Apply'), act: `scene_apply:${suffix}`,
    }, {
      tag: 'button', icon: 'E74D', text: t('删除场景', 'Delete scene'), act: `scene_delete:${suffix}`,
    }, { tag: 'line' });
  }
}

function drawPanel() {
  if (unloaded) return;
  const muted = !!state.master.mute;
  const mv = clampPct(state.master.vol);
  const els = [];

  els.push({
    tag: 'title',
    text: t('应用音量', 'Volume Mixer'),
    icon: 'E9E9',
    right: t('← 控制中心', '← Control'),
    open: ':control',
  });

  if (state.unsupported) {
    els.push({
      tag: 'row',
      text: t('当前 DeskGlaze 版本不支持 API 11 原生音频接口，请更新至最新版', 'DeskGlaze API 11 native audio is required; please update DeskGlaze'),
      icon: 'E7BA',
      bold: true,
    });
    desk.panel(els);
    return;
  }

  if (state.error) {
    if (state.shown) errorSeenInPanel = true;
    els.push({
      tag: 'row',
      text: state.error,
      icon: 'E7BA',
      bold: true,
    });
  }

  // 主音量卡片
  if (!state.ready) {
    els.push({
      tag: 'text',
      text: state.initFailed
        ? t('读取音频状态失败，请点击下方刷新重试', 'Failed to read audio state; tap Refresh to retry')
        : t('正在读取音频设备…', 'Loading audio devices…'),
      dim: true,
    });
  } else if (state.switchingOutput) {
    els.push({
      tag: 'text',
      text: t('正在切换输出设备并同步音量…', 'Switching output device and syncing…'),
      dim: true,
    });
  } else if (requiresManualConfirmation) {
    els.push({
      tag: 'text',
      text: t('请点击刷新确认当前音频设备状态', 'Tap Refresh to confirm current audio device state'),
      dim: true,
    });
  } else if (dirtyTopology) {
    els.push({
      tag: 'text',
      text: topologySyncFailed
        ? t('音频设备同步失败，请点击下方重试或刷新', 'Failed to sync audio device; tap Retry or Refresh')
        : t('音频设备已变更，正在同步最新状态…', 'Audio device changed; syncing state…'),
      dim: true,
    });
  } else if (!state.hasEndpoint) {
    els.push({
      tag: 'text',
      text: t('未检测到可用音频输出设备', 'No active audio output device found'),
      dim: true,
    });
  } else if (!state.masterAvailable || !state.endpointId || mustReconcileMaster) {
    els.push({
      tag: 'text',
      text: mustReconcileMaster && state.masterAvailable
        ? t('正在同步主音量状态…', 'Syncing master volume state…')
        : t('无法读取当前设备主音量，请点击刷新重试', 'Unable to read master volume; tap Refresh'),
      dim: true,
    });
  } else {
    els.push({
      tag: 'slider',
      text: t('主音量', 'Master'),
      min: 0,
      max: 100,
      step: 1,
      value: muted ? 0 : mv,
      right: muted ? t('已静音', 'Muted') : `${mv}%`,
      icon: volIcon(mv, muted),
      act: `master:${endpointGen}`,
    });
    els.push({
      tag: 'switch',
      text: t('静音主输出', 'Mute master'),
      icon: 'E74F',
      check: muted,
      act: `master_mute:${endpointGen}`,
    });
  }

  if (state.micMute !== null) {
    els.push({
      tag: 'switch', text: t('麦克风静音', 'Mute microphone'),
      sub: state.micMute ? t('已静音', 'Muted') : t('麦克风已开启', 'Microphone on'),
      icon: state.micMute ? 'EC54' : 'E720', check: state.micMute, act: 'mic_mute',
    });
  } else if (state.micChecked) {
    els.push({ tag: 'row', text: t('麦克风不可用', 'Microphone unavailable'), icon: 'E720', dim: true });
  }
  appendScenes(els);

  if (desk.settings.outputs_pos === 'top') {
    appendOutputsSection(els);
    appendAppsSection(els);
  } else {
    appendAppsSection(els);
    appendOutputsSection(els);
  }

  // 底部按钮只打开内置目标。
  els.push({ tag: 'gap' });
  els.push({
    tag: 'columns',
    items: [
      [{ tag: 'button', text: t('插件设置', 'Plugin Settings'), icon: 'E713', open: ':settings' }],
      [{ tag: 'button', text: t('返回控制中心', 'Control Center'), icon: 'E76B', open: ':control' }],
    ],
  });

  desk.panel(els);
}

function draw(forcePanel = false) {
  drawChrome();
  if (state.shown || forcePanel) {
    drawPanel();
  }
}

function applyMasterSnapshot(parsed, isEndpointChanged) {
  if (isEndpointChanged) {
    endpointGen += 1;
    masterIntentGen += 1;
    invalidateAppsView();
  }
  state.hasEndpoint = parsed.hasEndpoint;
  state.masterAvailable = parsed.masterAvailable;
  state.endpointId = parsed.endpointId;
  state.nextOutputId = parsed.nextOutputId;
  state.activeOutputName = parsed.outputName;
  state.outputs = parsed.outputs;
  state.outputsTotal = parsed.outputsTotal;
  state.outputsSig = parsed.outputsSig;
  syncOutputTokens(state.outputs);
  state.master = {
    vol: parsed.master.vol,
    confirmedVol: parsed.master.vol,
    mute: parsed.master.mute,
  };
}

function mergePendingRead(req) {
  const reqSwitchGen = req.reconcileSwitchGen || 0;
  const reqLateGen = req.reconcileLateGen || 0;
  if (!pendingRead) {
    pendingRead = {
      actions: req.actions,
      full: !!req.full,
      silent: req.silent !== false,
      force: !!req.force,
      manualRefresh: !!req.manualRefresh,
      manualConfirm: !!req.manualConfirm,
      confirmGen: req.confirmGen !== undefined ? req.confirmGen : manualConfirmGen,
      preserveError: !!req.preserveError,
      reconciledError: req.reconciledError || '',
      reconcileMaster: !!req.reconcileMaster,
      reconcileApps: !!req.reconcileApps,
      reconcileLateGen: reqLateGen,
      isLateCompensation: !!req.isLateCompensation,
      reconcileSwitchGen: reqSwitchGen,
      reconcileSettings: !!req.reconcileSettings,
      reconcilePlain: !!req.reconcilePlain,
    };
    return;
  }
  pendingRead.full = pendingRead.full || !!req.full;
  if (req.actions.length) pendingRead.actions = pendingRead.actions.concat(req.actions).slice(-MAX_PENDING_ACTIONS);
  pendingRead.silent = pendingRead.silent && req.silent !== false;
  pendingRead.force = pendingRead.force || !!req.force;
  pendingRead.manualRefresh = pendingRead.manualRefresh || !!req.manualRefresh;
  pendingRead.preserveError = pendingRead.preserveError && !req.manualRefresh && !req.reconciledError;
  if (req.manualConfirm) {
    pendingRead.manualConfirm = true;
    pendingRead.confirmGen = req.confirmGen !== undefined ? req.confirmGen : manualConfirmGen;
  }
  if (req.reconciledError) pendingRead.reconciledError = req.reconciledError;
  pendingRead.reconcileMaster = pendingRead.reconcileMaster || !!req.reconcileMaster;
  pendingRead.reconcileApps = pendingRead.reconcileApps || !!req.reconcileApps;
  if (reqLateGen > pendingRead.reconcileLateGen) pendingRead.reconcileLateGen = reqLateGen;
  // 只要合并进了非迟返补偿的新触发源（如手动刷新/新事件），就解除单次补偿限制
  pendingRead.isLateCompensation = pendingRead.isLateCompensation && !!req.isLateCompensation;
  if (reqSwitchGen > pendingRead.reconcileSwitchGen) pendingRead.reconcileSwitchGen = reqSwitchGen;
  pendingRead.reconcileSettings = pendingRead.reconcileSettings || !!req.reconcileSettings;
  pendingRead.reconcilePlain = pendingRead.reconcilePlain || !!req.reconcilePlain;
}

// 统一单飞读取调度：同一时刻最多 1 个在途读取，防止高频通知打满宿主 32 并发上限
function requestRead(req = {}) {
  if (state.unsupported || unloaded) return;
  const normalized = {
    actions: req.actions || [],
    full: req.full !== false,
    silent: req.silent !== false,
    force: !!req.force,
    manualRefresh: !!req.manualRefresh,
    manualConfirm: !!req.manualConfirm,
    confirmGen: req.confirmGen !== undefined ? req.confirmGen : manualConfirmGen,
    preserveError: !!req.preserveError,
    reconciledError: req.reconciledError || '',
    reconcileMaster: !!req.reconcileMaster,
    reconcileApps: !!req.reconcileApps,
    reconcileLateGen: req.reconcileLateGen || 0,
    isLateCompensation: !!req.isLateCompensation,
    reconcileSwitchGen: req.reconcileSwitchGen || 0,
    reconcileSettings: !!req.reconcileSettings,
    reconcilePlain: !!req.reconcilePlain,
  };

  if (!normalized.force && hasPendingMutations()) {
    pendingDrainRefresh = true;
    if (normalized.full) markDirtySessions();
    if (normalized.manualConfirm || normalized.manualRefresh || normalized.actions.length) {
      mergePendingRead(normalized);
    }
    if (!normalized.silent) {
      state.loading = true;
      draw();
    }
    return;
  }

  if (readInFlight) {
    mergePendingRead(normalized);
    if (!normalized.silent) {
      state.loading = true;
      draw();
    }
    return;
  }

  runSingleFlightRead(normalized);
}

function restoreObligations(opts, settingsChanged) {
  if (
    opts.reconcileSwitchGen &&
    state.switchingOutput &&
    !requiresManualConfirmation &&
    opts.reconcileSwitchGen === switchGen
  ) {
    reconcileSwitchGen = opts.reconcileSwitchGen;
  }
  if (opts.reconcileSettings || settingsChanged) mustReconcileSettings = true;
  if (opts.reconcileMaster) mustReconcileMaster = true;
  if (opts.reconcileApps) appsFailureBlocked = true;
  if (opts.reconcileLateGen && opts.reconcileLateGen > pendingLateReconcileGen) {
    pendingLateReconcileGen = opts.reconcileLateGen;
  }
  if (opts.reconcilePlain) pendingDrainRefresh = true;
  if (opts.reconciledError) {
    mustReconcileError = true;
    mustReconcileErrorMsg = opts.reconciledError;
  }
}

function startNextQueuedSwitchIfAny() {
  if (!queuedOutputTargetId || state.switchingOutput || requiresManualConfirmation || hasPendingMutations()) return false;
  const nextId = queuedOutputTargetId;
  queuedOutputTargetId = '';
  if (state.hasEndpoint && state.endpointId === nextId) {
    return false;
  }
  const outDev = state.outputs.find((o) => o.id === nextId);
  if (!outDev) return false;
  beginOutputSwitch(nextId);
  return true;
}

async function runSingleFlightRead(opts) {
  if (unloaded) return;
  const seq = ++refreshSeq;
  const gen = mutationGen;
  const sVer = settingsVer;
  const sGen = switchGen;
  const wasReady = state.ready;
  const wasAppsStale = state.appsStale;
  let becameReady = false;
  let switchJustSettled = false;
  const activeOptSwitch = !!(
    opts.reconcileSwitchGen &&
    state.switchingOutput &&
    !requiresManualConfirmation &&
    opts.reconcileSwitchGen === switchGen
  );
  const startLateGen = Math.max(pendingLateReconcileGen, opts.reconcileLateGen || 0);
  let claimedLateGen = startLateGen;
  const hasLateObligation = startLateGen > lastAttemptedLateReconcileGen;
  const wantFull = opts.full || dirtyTopology || dirtySessions || appsFailureBlocked || opts.reconcileApps || hasLateObligation || mustReconcileSettings || hasActiveSwitchReconcile() || activeOptSwitch || !wasReady;
  const startVolGen = volumeEventGen;
  const startTopoGen = topologyEventGen;
  let startSessGen = sessionsDirtyGen;
  let startAppReconcileGen = appReconcileGen;

  lastAttemptedVolGen = Math.max(lastAttemptedVolGen, startVolGen);
  if (wantFull) {
    lastAttemptedTopoGen = Math.max(lastAttemptedTopoGen, startTopoGen);
    lastAttemptedSessGen = Math.max(lastAttemptedSessGen, startSessGen);
  }

  readInFlight = true;
  if (!opts.silent) {
    state.loading = true;
    if (opts.manualRefresh && dirtyTopology) topologySyncFailed = false;
    if (!opts.reconciledError && !requiresManualConfirmation && !opts.preserveError && opts.manualRefresh) {
      clearError();
    }
    draw();
  }

  try {
    // 阶段 1：拉取主音频快照；在因设置/写入/确认等原因丢弃或解锁前，优先检测锁定态或常规态端点漂移
    const rawAudio = await desk.audio.get();
    if (unloaded) return;
    if (seq !== refreshSeq || topologyEventGen !== startTopoGen) {
      restoreObligations(opts, sVer !== settingsVer);
      return;
    }
    if (sGen !== switchGen) {
      restoreObligations(opts, sVer !== settingsVer);
      return;
    }

    const parsed = parseDGAudio(rawAudio);

    // 人工确认门控期间只要 get() 发现拓扑签名变化，无论设置版本是否变更或是否携带旧确认请求，
    // 都必须先刷新列表、轮换确认代次与输出令牌，并作废旧拓扑上的确认请求
    if (requiresManualConfirmation && parsed.outputsSig !== state.outputsSig) {
      state.ready = true;
      state.initFailed = false;
      state.hasEndpoint = parsed.hasEndpoint;
      state.outputs = parsed.outputs;
      state.outputsTotal = parsed.outputsTotal;
      state.outputsSig = parsed.outputsSig;
      manualConfirmGen += 1;
      rotateOutputTokens();
      if (pendingRead && pendingRead.manualConfirm) {
        pendingRead.manualConfirm = false;
      }
      reconcileSwitchGen = 0;
      if (opts.reconcileSettings || sVer !== settingsVer) mustReconcileSettings = false;
      if (opts.reconcilePlain) pendingDrainRefresh = false;
      if (opts.reconciledError) {
        mustReconcileError = false;
        mustReconcileErrorMsg = '';
      }
      setError(manualConfirmReason, 'gate');
      return;
    }

    const prevEndpointId = state.endpointId;
    const prevHasEndpoint = state.hasEndpoint;
    const epChanged = parsed.endpointId !== prevEndpointId || parsed.hasEndpoint !== prevHasEndpoint;
    const drifted =
      !state.switchingOutput &&
      !requiresManualConfirmation &&
      !!prevEndpointId &&
      parsed.endpointId !== prevEndpointId;

    const shouldDiscardForMutation = gen !== mutationGen;
    const shouldDiscardForSettings = sVer !== settingsVer;
    const shouldDiscardForPending = !opts.force && hasPendingMutations();
    const shouldDiscardForEcho = !wantFull && !opts.actions.length && elapsedSince(lastMasterSlideAt) < VOLUME_ECHO_MS;

    if (drifted) {
      // 只要 get() 已返回不同默认端点，无论本次读取是否继续提交，都必须立刻吊销旧端点控件与旧输出令牌
      if (shouldDiscardForMutation || shouldDiscardForSettings || shouldDiscardForPending || !wantFull) {
        suspendForExternalOutputChange();
        scheduleEventSync(true);
        if (opts.reconcileSettings || shouldDiscardForSettings) mustReconcileSettings = true;
        return;
      }
      endpointGen += 1;
      masterIntentGen += 1;
      cancelAllPendingSliders();
      dropAllNonOutputMutations();
      delete sliderLastEmit.master;
      state.endpointId = '';
      state.masterAvailable = false;
      state.appsStale = true;
      invalidateAppsView();
      outTokenById = Object.create(null);
      outIdByToken = Object.create(null);
      draw();
    }

    if (shouldDiscardForSettings) {
      restoreObligations(opts, true);
      return;
    }
    if (shouldDiscardForMutation) {
      restoreObligations(opts, false);
      return;
    }
    if (shouldDiscardForPending) {
      restoreObligations(opts, false);
      pendingDrainRefresh = true;
      return;
    }
    if (shouldDiscardForEcho) {
      markDirtyMaster();
      scheduleVolumeEchoCheck();
      return;
    }

    // 切换设备确认检查（若未切到目标设备且还有重试次数，直接退避重试，无需额外拉取 sessions）
    let switchSettled = false;
    let switchExhausted = false;
    const isManualUnlock =
      requiresManualConfirmation &&
      opts.manualConfirm &&
      opts.confirmGen === manualConfirmGen;
    const stayLockedManual = requiresManualConfirmation && !isManualUnlock;

    if (state.switchingOutput) {
      if (hasQueuedOutput() || sGen !== switchGen) {
        if (sGen === switchGen && !requiresManualConfirmation) reconcileSwitchGen = sGen;
        return;
      }
      if (expectedEndpointId && (!parsed.hasEndpoint || parsed.endpointId !== expectedEndpointId)) {
        if (switchRetryCount < SWITCH_BACKOFF_MS.length) {
          switchRetryCount += 1;
          reconcileSwitchGen = sGen;
          return;
        }
        switchExhausted = true;
      } else {
        switchSettled = true;
      }
    }

    let parsedSessions = null;
    let sessionsError = false;
    const needSessions =
      !switchExhausted &&
      !stayLockedManual &&
      parsed.hasEndpoint &&
      wantFull && (
        state.shown || !opts.silent || appsFailureBlocked || opts.reconcileApps || hasLateObligation ||
        dirtySessions || opts.reconciledError || activeOptSwitch || opts.reconcileSettings ||
        opts.reconcilePlain || isManualUnlock || epChanged || !wasReady ||
        opts.actions.some((a) => a.id === 'unmute_all')
      );

    if (needSessions) {
      startSessGen = sessionsDirtyGen;
      startAppReconcileGen = appReconcileGen;
      claimedLateGen = Math.max(claimedLateGen, pendingLateReconcileGen);
      lastAttemptedSessGen = Math.max(lastAttemptedSessGen, startSessGen);
      try {
        const rawSessions = await callNativeSessions(!!opts.isLateCompensation);
        parsedSessions = parseSessions(rawSessions, desk.settings.sessions === 'active');
      } catch {
        sessionsError = true;
      }
    }

    // 阶段 1.5：无论 sessions 成功还是失败，统一在提交状态或解锁门控前复核拓扑、代次与顺序
    if (unloaded) return;
    if (seq !== refreshSeq || topologyEventGen !== startTopoGen) {
      restoreObligations(opts, sVer !== settingsVer);
      if (state.switchingOutput && !requiresManualConfirmation && sGen === switchGen) {
        reconcileSwitchGen = sGen;
      }
      return;
    }
    if (sVer !== settingsVer) {
      restoreObligations(opts, true);
      return;
    }
    if (gen !== mutationGen || sGen !== switchGen) {
      restoreObligations(opts, false);
      return;
    }
    if (!opts.force && hasPendingMutations()) {
      restoreObligations(opts, false);
      pendingDrainRefresh = true;
      return;
    }

    // 阶段 2：原子提交状态
    if (switchExhausted) {
      state.ready = true;
      state.initFailed = false;
      if (!wasReady) becameReady = true;
      state.hasEndpoint = parsed.hasEndpoint;
      state.outputs = parsed.outputs;
      state.outputsTotal = parsed.outputsTotal;
      state.outputsSig = parsed.outputsSig;
      syncOutputTokens(state.outputs);
      // 切换未生效时进入人工确认门控、轮换输出令牌并清空排队目标，防止与宿主后台线程交错覆盖
      enterManualConfirmGate(
        t('输出设备切换未生效，请点击刷新确认当前设备', 'Output switch did not take effect; tap Refresh to confirm')
      );
      if (opts.reconcileSettings) mustReconcileSettings = false;
      if (opts.reconcilePlain) pendingDrainRefresh = false;
      if (opts.reconciledError) {
        mustReconcileError = false;
        mustReconcileErrorMsg = '';
      }
      return;
    }

    if (stayLockedManual) {
      state.ready = true;
      state.initFailed = false;
      state.hasEndpoint = parsed.hasEndpoint;
      state.outputs = parsed.outputs;
      state.outputsTotal = parsed.outputsTotal;
      state.outputsSig = parsed.outputsSig;
      syncOutputTokens(state.outputs);
      reconcileSwitchGen = 0;
      if (opts.reconcileSettings) mustReconcileSettings = false;
      if (opts.reconcilePlain) pendingDrainRefresh = false;
      if (opts.reconciledError) {
        mustReconcileError = false;
        mustReconcileErrorMsg = '';
      }
      setError(manualConfirmReason, 'gate');
      return;
    }

    if (switchSettled) {
      switchJustSettled = true;
      state.switchingOutput = false;
      expectedEndpointId = '';
      switchRetryCount = 0;
      reconcileSwitchGen = 0;
      if (pendingRead && pendingRead.reconcileSwitchGen === sGen) {
        pendingRead.reconcileSwitchGen = 0;
      }
      requiresManualConfirmation = false;
      manualConfirmReason = '';
      if (postSwitchTimer) {
        clearTimeout(postSwitchTimer);
        postSwitchTimer = 0;
      }
    } else if (isManualUnlock) {
      requiresManualConfirmation = false;
      manualConfirmReason = '';
      reconcileSwitchGen = 0;
    }

    const hadMasterReconcile = !!(mustReconcileMaster || opts.reconcileMaster);
    const hadAppReconcile = !!(appsFailureBlocked || opts.reconcileApps);

    applyMasterSnapshot(parsed, epChanged);
    mustReconcileMaster = false;

    const appReconcileAdvancedDuringRead = appReconcileGen !== startAppReconcileGen;

    if (!parsed.hasEndpoint) {
      state.appsStale = false;
      invalidateAppsView();
      if (sessionsDirtyGen === startSessGen) dirtySessions = false;
      if (!appReconcileAdvancedDuringRead) {
        appsFailureBlocked = false;
        lastAttemptedLateReconcileGen = Math.max(lastAttemptedLateReconcileGen, claimedLateGen);
      }
    } else if (parsedSessions) {
      if (appReconcileAdvancedDuringRead) {
        // sessions() 在途期间有滞后原生写入完成或新应用失败：严禁提交旧快照解锁控件，并保留最新迟返代次待下一轮补齐
        state.appsStale = true;
        invalidateAppsView();
        dirtySessions = true;
        if (hadAppReconcile) appsFailureBlocked = true;
      } else {
        state.appsStale = false;
        state.apps = parsedSessions.apps;
        state.appsTotal = parsedSessions.appsTotal;
        state.activeAppsCount = parsedSessions.activeAppsCount;
        state.allMutedNonSysIds = parsedSessions.allMutedNonSysIds;
        state.mutedAppsCount = parsedSessions.allMutedNonSysIds.length;
        syncBulkUnmuteGen();
        syncAppTokens(state.apps);
        if (sessionsDirtyGen === startSessGen) dirtySessions = false;
        appsFailureBlocked = false;
        lastAttemptedLateReconcileGen = Math.max(lastAttemptedLateReconcileGen, claimedLateGen);
      }
    } else if (sessionsError) {
      // sessions 读取真实失败：消费本轮已尝试的迟返代次，防止死循环重试
      state.appsStale = true;
      invalidateAppsView();
      dirtySessions = true;
      if (hadAppReconcile) appsFailureBlocked = true;
      lastAttemptedLateReconcileGen = Math.max(lastAttemptedLateReconcileGen, claimedLateGen);
    } else if (epChanged) {
      state.appsStale = true;
      dirtySessions = true;
    }

    state.ready = true;
    if (!wasReady) becameReady = true;
    state.initFailed = false;

    if (volumeEventGen === startVolGen) dirtyMaster = false;
    if (topologyEventGen === startTopoGen) {
      dirtyTopology = false;
      topologySyncFailed = false;
    }
    if (opts.reconcileSwitchGen && opts.reconcileSwitchGen === reconcileSwitchGen) reconcileSwitchGen = 0;
    if (opts.reconcileSettings) mustReconcileSettings = false;
    if (opts.reconcilePlain) pendingDrainRefresh = false;

    if (opts.reconciledError) {
      mustReconcileError = false;
      mustReconcileErrorMsg = '';
      if (hadAppReconcile && sessionsError) {
        setError(t('应用操作失败且无法同步会话状态，请点击刷新', 'App update failed and session sync failed; tap Refresh'), 'mutation');
      } else if (hadAppReconcile && !parsed.hasEndpoint) {
        setError(t('应用操作失败，当前无可用音频输出设备', 'App update failed; no active audio output device'), 'mutation');
      } else if (hadMasterReconcile && !parsed.masterAvailable) {
        setError(
          parsed.hasEndpoint
            ? t('主音量操作失败，当前设备主音量不可用，请点击刷新', 'Master update failed; master volume is unavailable; tap Refresh')
            : t('主音量操作失败，当前无可用音频输出设备', 'Master update failed; no active audio output device'),
          'mutation'
        );
      } else {
        setError(opts.reconciledError, 'mutation');
      }
    } else if (sessionsError && (!opts.silent || state.shown || hadAppReconcile)) {
      setError(t('读取应用会话失败，请点击刷新重试', 'Failed to read app sessions; tap Refresh'), 'sessions');
    } else if (!mustReconcileError) {
      const recoveredSessionErr = wasAppsStale && !!parsedSessions && !appReconcileAdvancedDuringRead && errorKind === 'sessions';
      if (opts.manualRefresh || switchSettled || isManualUnlock || recoveredSessionErr) {
        clearError();
      } else if (!opts.preserveError && errorKind === 'read' && (errorSeenInPanel || !state.error)) {
        clearError();
      }
    }
    // 只在所有代次和端点检查通过后消费一次。丢弃的快照及读取失败均不得触发后续动作。
    onConfirmedOutput(switchSettled);
    for (const action of opts.actions) {
      if (action.gen === endpointGen && isMasterUsable()) runConfirmedAction(action);
    }
  } catch {
    if (seq === refreshSeq && !unloaded) {
      if (gen !== mutationGen || sVer !== settingsVer || sGen !== switchGen || topologyEventGen !== startTopoGen) {
        restoreObligations(opts, sVer !== settingsVer);
        return;
      }
      if (!state.ready) state.initFailed = true;
      if (wantFull && !requiresManualConfirmation && !state.switchingOutput) {
        // 读取真实失败（未被并发变更丢弃）才消费本轮迟返代次，防止失败死循环
        lastAttemptedLateReconcileGen = Math.max(lastAttemptedLateReconcileGen, claimedLateGen);
      }
      const hadAppReconcile = !!(appsFailureBlocked || opts.reconcileApps);
      const hadMasterReconcile = !!(mustReconcileMaster || opts.reconcileMaster);
      if (hadAppReconcile) {
        state.appsStale = true;
        invalidateAppsView();
        dirtySessions = true;
        appsFailureBlocked = true;
      }
      if (hadMasterReconcile) {
        // 主音量写失败且对账读取亦失败：禁用乐观主音量控件，避免暴露未确认的静音/音量状态
        state.masterAvailable = false;
        masterIntentGen += 1;
        cancelPendingSlider('master');
        dropQueuedMasterMutations();
        mustReconcileMaster = true;
      }
      if (dirtyTopology && !state.switchingOutput && !requiresManualConfirmation) {
        topologySyncFailed = true;
      }
      // 合并消费本次读取携带的全部非切换义务，防止设置+失败组合触发连续两次失败读取
      if (opts.reconciledError) {
        mustReconcileError = false;
        mustReconcileErrorMsg = '';
      }
      if (opts.reconcileSettings) mustReconcileSettings = false;
      if (opts.reconcilePlain) pendingDrainRefresh = false;

      if (state.switchingOutput && !hasQueuedOutput()) {
        // 切换确认失败进入人工确认门控并清空排队目标，不自动触发下一目标
        enterManualConfirmGate(
          t('输出设备已切换但同步新状态失败，请点击刷新确认', 'Output switched but state sync failed; tap Refresh to confirm')
        );
      } else if (requiresManualConfirmation) {
        setError(manualConfirmReason, 'gate');
      } else if (opts.reconciledError) {
        if (hadAppReconcile) {
          setError(t('应用操作失败且无法同步会话状态，请点击刷新', 'App update failed and session sync failed; tap Refresh'), 'mutation');
        } else if (hadMasterReconcile) {
          setError(t('主音量操作失败且无法同步状态，请点击刷新', 'Master update failed and state sync failed; tap Refresh'), 'mutation');
        } else {
          setError(t('操作失败且无法同步状态，请点击刷新', 'Update failed and state sync failed; tap Refresh'), 'mutation');
        }
      } else if (activeOptSwitch) {
        reconcileSwitchGen = 0;
        setError(t('输出设备已切换但同步新状态失败，请点击刷新', 'Output switched but state sync failed; tap Refresh'), 'read');
      } else if (opts.reconcileSettings) {
        setError(t('设置已变更但同步状态失败，请点击刷新', 'Settings updated but state sync failed; tap Refresh'), 'read');
      } else if (opts.reconcilePlain) {
        setError(t('同步最新音频状态失败，请点击刷新重试', 'Failed to sync latest audio state; tap Refresh'), 'read');
      } else if (topologySyncFailed) {
        setError(t('音频设备同步失败，请点击刷新重试', 'Failed to sync audio device; tap Refresh'), 'read');
      } else if (!opts.silent || !state.ready || hadAppReconcile || hadMasterReconcile) {
        setError(t('读取音频状态失败，请点击刷新重试', 'Failed to read audio state; tap Refresh'), 'read');
      }
    }
  } finally {
    readInFlight = false;
    state.loading = false;
    if (unloaded) return;
    draw(becameReady);

    // 仅在上一次切换明确成功落地后，才串行发起排队中的下一个输出目标
    if (switchJustSettled && startNextQueuedSwitchIfAny()) {
      // queued switch started
    } else if (!hasPendingMutations()) {
      if (hasActiveSwitchReconcile() || mustReconcileSettings || mustReconcileError || pendingDrainRefresh) {
        schedulePostDrainReconcile();
      } else if (pendingRead) {
        const nextReq = pendingRead;
        pendingRead = null;
        requestRead(nextReq);
      } else if (!eventSyncTimer && !requiresManualConfirmation && !state.switchingOutput) {
        const hasFreshTopo = dirtyTopology && topologyEventGen > lastAttemptedTopoGen;
        const hasFreshMaster = dirtyMaster && volumeEventGen > lastAttemptedVolGen;
        const hasFreshSess = state.shown && dirtySessions && sessionsDirtyGen > lastAttemptedSessGen;
        const hasFreshLate = hasPendingLateReconcile();
        if (hasFreshTopo || hasFreshMaster || hasFreshSess || hasFreshLate) {
          const needFull = hasFreshTopo || hasFreshSess || hasFreshLate;
          if (!needFull && elapsedSince(lastMasterSlideAt) < VOLUME_ECHO_MS) {
            scheduleVolumeEchoCheck();
          } else {
            requestRead({
              full: needFull,
              silent: true,
              force: hasFreshLate,
              reconcileApps: appsFailureBlocked,
              reconcileLateGen: hasFreshLate ? pendingLateReconcileGen : 0,
              isLateCompensation: hasFreshLate && !hasFreshTopo && !hasFreshMaster && !hasFreshSess,
            });
          }
        }
      }
    }
  }
}

function schedulePostDrainReconcile() {
  if (hasPendingMutations() || unloaded) return;
  const activeSwitch = hasActiveSwitchReconcile();
  const hasReconcile = mustReconcileError || activeSwitch || mustReconcileSettings || pendingDrainRefresh;
  const hasFreshLate = !requiresManualConfirmation && !state.switchingOutput && hasPendingLateReconcile();
  const hasFreshDirty =
    !requiresManualConfirmation &&
    !state.switchingOutput &&
    (
      (dirtyTopology && topologyEventGen > lastAttemptedTopoGen) ||
      (dirtyMaster && volumeEventGen > lastAttemptedVolGen) ||
      (state.shown && dirtySessions && sessionsDirtyGen > lastAttemptedSessGen)
    );
  if (!hasReconcile && !hasFreshLate && !hasFreshDirty && !pendingRead) return;

  if (postSwitchTimer) {
    clearTimeout(postSwitchTimer);
    postSwitchTimer = 0;
  }

  const runSync = () => {
    postSwitchTimer = 0;
    if (hasPendingMutations() || unloaded) return;
    const errMsg = mustReconcileError ? mustReconcileErrorMsg : '';
    const swGen = hasActiveSwitchReconcile() ? reconcileSwitchGen : 0;
    const isSettings = mustReconcileSettings;
    const isPlain = pendingDrainRefresh;
    const isMaster = mustReconcileMaster;
    const isApps = appsFailureBlocked;
    const p = pendingRead;
    pendingRead = null;
    const lateGen = !requiresManualConfirmation && !state.switchingOutput
      ? Math.max(hasPendingLateReconcile() ? pendingLateReconcileGen : 0, (p && p.reconcileLateGen) || 0)
      : 0;
    const needFull = !!(errMsg || swGen || isSettings || isPlain || isApps || lateGen || dirtyTopology || (state.shown && dirtySessions) || (p && p.full));
    const isManualConfirm = !!(p && p.manualConfirm);
    const isManualRefresh = !!(p && p.manualRefresh);
    const confirmGen = p ? p.confirmGen : manualConfirmGen;
    const isLateComp = !!(lateGen && !errMsg && !swGen && !isSettings && !isPlain && !isApps && !isManualConfirm && !isManualRefresh && (!p || p.isLateCompensation));
    if (!needFull && !dirtyMaster && !isMaster && !(p && p.actions.length)) return;
    requestRead({
      actions: p && p.actions,
      full: needFull,
      silent: p ? p.silent : true,
      force: !!(errMsg || swGen || isSettings || isPlain || isMaster || isApps || lateGen || isManualConfirm),
      manualRefresh: isManualRefresh,
      manualConfirm: isManualConfirm,
      confirmGen,
      reconciledError: errMsg || '',
      reconcileMaster: isMaster,
      reconcileApps: isApps,
      reconcileLateGen: lateGen,
      isLateCompensation: isLateComp,
      reconcileSwitchGen: swGen,
      reconcileSettings: isSettings,
      reconcilePlain: isPlain,
    });
  };

  if (activeSwitch) {
    const idx = Math.min(switchRetryCount, SWITCH_BACKOFF_MS.length - 1);
    postSwitchTimer = setTimeout(runSync, SWITCH_BACKOFF_MS[idx]);
  } else {
    runSync();
  }
}

function handleMutationFailure(syncedZh, syncedEn, isAppOp = false, myEpGen = endpointGen) {
  if (unloaded) return;
  if (myEpGen !== endpointGen || state.switchingOutput || requiresManualConfirmation) return;
  mustReconcileError = true;
  mustReconcileErrorMsg = t(syncedZh, syncedEn);
  if (isAppOp) {
    // 任意应用写入失败/超时：立即取消其余待发应用滑块并丢弃排队应用写入，推进对账代次并失效应用视图
    cancelPendingAppSliders();
    dropQueuedAppMutations();
    state.appsStale = true;
    invalidateAppsView();
    appsFailureBlocked = true;
    appReconcileGen += 1;
    markDirtySessions();
  } else {
    cancelPendingSlider('master');
    dropQueuedMasterMutations();
    mustReconcileMaster = true;
  }
  setError(t('操作失败，正在同步当前状态…', 'Update failed; syncing state…'), 'mutation');
  draw();
}

async function drainMutationQueue() {
  if (queueRunning || unloaded) return;
  queueRunning = true;
  try {
    while (mutationQueue.length > 0 && !unloaded) {
      const item = mutationQueue.shift();
      if (item.key !== 'output') {
        if (state.switchingOutput || requiresManualConfirmation || dirtyTopology || item.epGen !== endpointGen) {
          continue;
        }
        const isAppItem = item.key.startsWith('app:') || item.key.startsWith('appmute:') || item.key.startsWith('unmuteall:');
        const isMasterItem = item.key.startsWith('master:') || item.key.startsWith('mastermute:');
        if (isAppItem && (state.appsStale || appsFailureBlocked)) continue;
        if (isMasterItem && mustReconcileMaster) continue;
      }
      try {
        const res = await item.run();
        if (unloaded) return;
        const confirmed = item.onSuccess ? item.onSuccess(res) === true : false;
        if (
          confirmed &&
          state.error &&
          !mustReconcileError &&
          !requiresManualConfirmation &&
          errorKind !== 'gate' &&
          (errorKind !== 'mutation' || errorSeenInPanel || item.errSeq === errorSeq)
        ) {
          clearError();
          draw();
        }
      } catch {
        if (unloaded) return;
        if (item.onError) item.onError();
      }
    }
  } finally {
    queueRunning = false;
    if (!unloaded) {
      schedulePostDrainReconcile();
    }
  }
}

function dropQueuedByKey(key) {
  for (let i = mutationQueue.length - 1; i >= 0; i--) {
    if (mutationQueue[i].key === key) {
      mutationQueue.splice(i, 1);
    }
  }
}

function enqueueMutation(key, epGen, run, opts = {}) {
  dropQueuedByKey(key);
  mutationQueue.push({
    key,
    epGen,
    errSeq: errorSeq,
    meta: opts.meta || null,
    run,
    onSuccess: opts.onSuccess,
    onError: opts.onError,
  });
  drainMutationQueue();
}

function emitSliderNow(sliderKey, enqueueFn) {
  if (unloaded) return;
  const now = nowMs();
  sliderLastEmit[sliderKey] = now;
  lastSlideAt = now;
  if (sliderKey === 'master') lastMasterSlideAt = now;
  enqueueFn();
}

function scheduleSlider(sliderKey, enqueueFn, isMuteOnly = false) {
  const elapsed = elapsedSince(sliderLastEmit[sliderKey]);

  if (pendingSliders[sliderKey]) {
    clearTimeout(pendingSliders[sliderKey].timer);
    delete pendingSliders[sliderKey];
  }

  // 30ms 极低节流（对系统时钟回拨免疫）：首帧 0ms 直发，每个 ~100ms 拖动采样几乎零延迟跟手
  if (elapsed >= SLIDER_THROTTLE_MS && !queueRunning) {
    emitSliderNow(sliderKey, enqueueFn);
    return;
  }

  const waitMs = elapsed >= SLIDER_THROTTLE_MS
    ? 25
    : Math.max(15, SLIDER_THROTTLE_MS - elapsed);
  const timer = setTimeout(() => {
    delete pendingSliders[sliderKey];
    emitSliderNow(sliderKey, enqueueFn);
  }, waitMs);
  pendingSliders[sliderKey] = { timer, enqueueFn, isMuteOnly };
}

function cancelPendingSlider(sliderKey) {
  const entry = pendingSliders[sliderKey];
  if (!entry) return;
  clearTimeout(entry.timer);
  delete pendingSliders[sliderKey];
}

function flushPendingSlider(sliderKey) {
  const entry = pendingSliders[sliderKey];
  if (!entry) return;
  clearTimeout(entry.timer);
  delete pendingSliders[sliderKey];
  emitSliderNow(sliderKey, entry.enqueueFn);
}

// 校验 desk.audio.set() 返回的真实硬件快照，防止静默 COM 失败污染 confirmedVol 或跨端点误写；
// 仅当硬件返回与最新意图完全匹配时返回 true（用于安全清除历史错误）
function reconcileReturnedMaster(rawAudio, ep, myEpGen, myMasterIntent, expectedVol, prevConfirmedVol, expectedMute, failZh, failEn) {
  if (unloaded || myEpGen !== endpointGen || state.switchingOutput || requiresManualConfirmation || dirtyTopology || state.endpointId !== ep) {
    return false;
  }

  let parsed = null;
  try {
    parsed = parseDGAudio(rawAudio);
  } catch {
    handleMutationFailure(failZh, failEn, false, myEpGen);
    return false;
  }

  if (parsed.endpointId !== ep) {
    suspendForExternalOutputChange();
    scheduleEventSync(true);
    return false;
  }

  if (!parsed.masterAvailable) {
    handleMutationFailure(failZh, failEn, false, myEpGen);
    return false;
  }

  const actualVol = parsed.master.vol;
  const actualMute = parsed.master.mute;
  state.master.confirmedVol = actualVol;

  // 允许 1% 硬件 dB 量化步进误差，但请求改变音量却返回完全未变的旧值时仍判定失败
  const unchangedWhenMoved =
    expectedVol !== null &&
    prevConfirmedVol !== null &&
    expectedVol !== prevConfirmedVol &&
    actualVol === prevConfirmedVol;
  const volMismatch =
    expectedVol !== null &&
    (Math.abs(actualVol - expectedVol) > 1 || unchangedWhenMoved);
  const muteMismatch = expectedMute !== null && actualMute !== expectedMute;

  if (myMasterIntent === masterIntentGen) {
    if (volMismatch || muteMismatch) {
      state.master.vol = actualVol;
      state.master.mute = actualMute;
      handleMutationFailure(failZh, failEn, false, myEpGen);
      return false;
    }
    state.master.vol = actualVol;
    state.master.mute = actualMute;
    rememberConfirmedVolume(true);
    draw();
    return true;
  }
  return false;
}

// 音量档位、快捷键、设备记忆和场景共享同一条主音量写入路径。只调音量时保留静音状态。
function applyMasterLevel(vol, mute, scene = null) {
  if (unloaded || !isMasterUsable()) return;
  const ep = state.endpointId;
  const gen = endpointGen;
  const intent = ++masterIntentGen;
  ++mutationGen;
  lastSlideAt = lastMasterSlideAt = nowMs();
  cancelPendingSlider('master');
  dropQueuedMasterMutations();
  state.master.vol = vol;
  if (mute !== null) state.master.mute = mute;
  draw();
  const failZh = '主音量调节失败，已同步当前状态';
  const failEn = 'Failed to set master volume, state synced';
  enqueueMutation(`master:${ep}`, gen, async () => {
    const prev = state.master.confirmedVol;
    const opts = { volume: scalarFromPct(vol) };
    if (mute !== null) opts.mute = mute;
    const raw = await desk.audio.set(opts);
    const confirmed = reconcileReturnedMaster(raw, ep, gen, intent, vol, prev, mute, failZh, failEn);
    if (!confirmed || !scene || scene.micMute === null) return confirmed;
    // 场景的最后一步必须等主音量回执正确，且等待麦克风队列时没有新意图或拓扑变更。
    const valid = () => gen === endpointGen && intent === masterIntentGen && isMasterUsable();
    const result = await requestMic('set', scene.micMute, valid);
    if (unloaded || !valid()) return false;
    if (result !== scene.micMute) {
      setError(t('已应用输出设置，麦克风未能同步', 'Output applied, microphone update failed'), 'mutation');
      draw();
      return false;
    }
    return true;
  }, {
    onSuccess: (confirmed) => confirmed,
    onError: () => handleMutationFailure(failZh, failEn, false, gen),
  });
}

function onConfirmedOutput(switchSettled) {
  const scene = switchSettled ? pendingScene : null;
  if (switchSettled) pendingScene = null;
  if (!isMasterUsable()) {
    if (scene) setError(t('主音量不可用，场景未应用', 'Master unavailable, scene not applied'), 'mutation');
    return;
  }
  // endpointId 在切换及外部事件期间会被清空，以最后一个真正确认的端点判断是否发生转换。
  const id = state.endpointId;
  const changed = previousOutputId && previousOutputId !== id;
  previousOutputId = id;
  if (queuedOutputTargetId && queuedOutputTargetId !== id && state.outputs.some((o) => o.id === queuedOutputTargetId)) return;
  if (hasPendingMutations()) return;
  if (scene && scene.outputId === id) {
    applyMasterLevel(scene.masterVol, scene.masterMute, scene);
    return;
  }
  const saved = deviceVolumes[id];
  if (changed && desk.settings.remember_vol === '1' && saved !== undefined && saved !== state.master.confirmedVol) {
    applyMasterLevel(saved, null);
  } else {
    rememberConfirmedVolume();
  }
}

function updateScenes(next) {
  const records = next.map(({ token, ...record }) => record);
  if (saveStored('scenes', records)) scenes.splice(0, scenes.length, ...next);
  draw();
}

async function saveScene(name) {
  const gen = endpointGen;
  const intent = masterIntentGen;
  const outputId = state.endpointId;
  if (!name || !validOutputKey(outputId)) {
    setError(t('请检查场景名称和输出设备', 'Check the scene name and output device'), 'mutation');
    draw();
    return;
  }
  const micMute = await requestMic();
  if (unloaded || gen !== endpointGen || intent !== masterIntentGen || !isMasterUsable() || scenes.length >= MAX_SCENES) return;
  updateScenes(scenes.concat({
    token: String(++tokenSeq), name, outputId, micMute,
    masterVol: state.master.confirmedVol, masterMute: state.master.mute,
  }));
}

// 快捷键和场景没有长期有效的写权限。执行前通过单飞读取核对端点，批量命令也要刷新隐藏面板的会话。
function requestAction(id, value) {
  if (unloaded || !isMasterUsable()) return;
  requestRead({ full: id === 'unmute_all', actions: [{ id, value, gen: endpointGen }] });
}

function runConfirmedAction({ id, value }) {
  if (id === 'toggle_mute') {
    applyMasterMute(!state.master.mute);
  } else if (id === 'vol_up' || id === 'vol_down') {
    const level = clampPct(state.master.vol + (id === 'vol_up' ? 5 : -5));
    if (level !== state.master.vol) applyMasterLevel(level, state.master.mute);
  } else if (id === 'next_output') {
    if (state.nextOutputId) beginOutputSwitch(state.nextOutputId);
  } else if (id === 'unmute_all') {
    handleAction({ act: `unmute_all:${endpointGen}:${syncBulkUnmuteGen()}` });
  } else if (id === 'scene_save') {
    if (scenes.length < MAX_SCENES) saveScene(value);
  } else if (id === 'scene_apply') {
    const scene = scenes.find((s) => s.token === value);
    if (!scene) return;
    if (scene.outputId === state.endpointId) {
      applyMasterLevel(scene.masterVol, scene.masterMute, scene);
    } else if (state.outputs.some((o) => o.id === scene.outputId)) {
      beginOutputSwitch(scene.outputId, scene);
    } else {
      setError(t('场景设备未连接，未更改当前音量', 'Scene output disconnected, volume unchanged'), 'mutation');
    }
  }
}

function applyMasterMute(targetMute) {
  if (requiresManualConfirmation || dirtyTopology || mustReconcileMaster || !state.masterAvailable || !state.endpointId) return;
  ++mutationGen;
  const myMasterIntent = ++masterIntentGen;
  const now = nowMs();
  lastSlideAt = now;
  lastMasterSlideAt = now;
  const ep = state.endpointId;
  const myEpGen = endpointGen;
  state.master.mute = targetMute;
  if (!targetMute && !pendingSliders.master) {
    state.master.vol = state.master.confirmedVol;
  }
  draw();
  if (pendingSliders.master && pendingSliders.master.isMuteOnly) {
    cancelPendingSlider('master');
  } else {
    flushPendingSlider('master');
  }
  enqueueMutation(`mastermute:${ep}`, myEpGen, () => desk.audio.set({ mute: targetMute }), {
    onSuccess: (rawAudio) =>
      reconcileReturnedMaster(
        rawAudio,
        ep,
        myEpGen,
        myMasterIntent,
        null,
        null,
        targetMute,
        '切换静音失败，已同步当前状态',
        'Failed to toggle mute; state synced'
      ),
    onError: () => handleMutationFailure('切换静音失败，已同步当前状态', 'Failed to toggle mute; state synced', false, myEpGen),
  });
}

function beginOutputSwitch(targetId, scene = null) {
  ++mutationGen;
  ++switchGen;
  ++endpointGen;
  ++masterIntentGen;
  ++manualConfirmGen;
  const mySwitchGen = switchGen;
  pendingScene = scene;
  if (requiresManualConfirmation) rotateOutputTokens();
  expectedEndpointId = targetId;
  switchRetryCount = 0;
  reconcileSwitchGen = 0;
  mustReconcileMaster = false;
  appsFailureBlocked = false;
  requiresManualConfirmation = false;
  manualConfirmReason = '';
  pendingRead = null;
  cancelAllPendingSliders();
  dropAllNonOutputMutations();
  lastSlideAt = null;
  lastMasterSlideAt = null;
  delete sliderLastEmit.master;

  state.switchingOutput = true;
  state.endpointId = '';
  state.masterAvailable = false;
  state.appsStale = false;
  invalidateAppsView();
  markDirtyTopology();
  state.loading = true;
  if (errorKind === 'gate') clearError();
  draw();

  enqueueMutation('output', endpointGen, async () => {
    const ok = await desk.audio.output(targetId);
    if (ok !== true) throw new Error('output_rejected');
    return true;
  }, {
    onSuccess: () => {
      if (mySwitchGen !== switchGen) return;
      state.outputs.forEach((o) => {
        o.isDefault = o.id === targetId;
      });
      const activeOut = state.outputs.find((o) => o.id === targetId);
      if (activeOut) state.activeOutputName = activeOut.name || '';
      reconcileSwitchGen = mySwitchGen;
      draw();
    },
    onError: () => {
      if (mySwitchGen !== switchGen) return;
      // 切换指令失败后进入人工确认门控并清空排队目标，避免与宿主后台线程交错
      enterManualConfirmGate(
        t('切换输出设备失败，请点击刷新确认当前设备', 'Failed to switch output; tap Refresh to confirm')
      );
      draw();
    },
  });
}

function scheduleEventSync(isOutputsEvent) {
  if (state.unsupported || unloaded) return;
  if (isOutputsEvent) {
    markDirtyTopology();
  } else {
    markDirtyMaster();
  }
  if (requiresManualConfirmation) return;

  if (eventSyncTimer) clearTimeout(eventSyncTimer);
  eventSyncTimer = setTimeout(() => {
    eventSyncTimer = 0;
    if (unloaded || requiresManualConfirmation) return;
    if (state.switchingOutput) {
      if (dirtyTopology && !hasPendingMutations()) {
        if (postSwitchTimer) {
          clearTimeout(postSwitchTimer);
          postSwitchTimer = 0;
        }
        requestRead({ full: true, silent: true, force: true, reconcileSwitchGen: switchGen });
      }
      return;
    }
    if (hasPendingMutations()) {
      pendingDrainRefresh = true;
      return;
    }
    if (dirtyTopology) {
      requestRead({ full: true, silent: true });
    } else if (dirtyMaster) {
      if (elapsedSince(lastMasterSlideAt) < VOLUME_ECHO_MS) {
        scheduleVolumeEchoCheck();
      } else {
        requestRead({ full: false, silent: true });
      }
    }
  }, EVENT_DEBOUNCE_MS);
}

function scheduleVolumeEchoCheck() {
  if (unloaded) return;
  if (volumeEchoTimer) clearTimeout(volumeEchoTimer);
  volumeEchoTimer = setTimeout(() => {
    volumeEchoTimer = 0;
    if (unloaded || requiresManualConfirmation || state.switchingOutput) return;
    if (hasPendingMasterOrSwitch()) {
      markDirtyMaster();
      pendingDrainRefresh = true;
      return;
    }
    const elapsed = elapsedSince(lastMasterSlideAt);
    if (elapsed < VOLUME_ECHO_MS) {
      scheduleVolumeEchoCheck();
      return;
    }
    if (dirtyMaster) {
      requestRead({ full: false, silent: true });
    }
  }, VOLUME_ECHO_MS + 40);
}

function addMutedId(id) {
  if (!state.allMutedNonSysIds.includes(id)) {
    state.allMutedNonSysIds.push(id);
    state.mutedAppsCount = state.allMutedNonSysIds.length;
  }
}

function removeMutedId(id) {
  const idx = state.allMutedNonSysIds.indexOf(id);
  if (idx >= 0) {
    state.allMutedNonSysIds.splice(idx, 1);
    state.mutedAppsCount = state.allMutedNonSysIds.length;
  }
}

function register(ev, fn) {
  const off = desk.on(ev, fn);
  if (typeof off === 'function') cleanups.push(off);
}

function manageApp(action, token) {
  if (state.appMode !== 'manage' || state.appsStale || appsFailureBlocked) return;
  const app = state.apps.find((a) => a.id === appIdByToken[token]);
  if (!app || !app.key || isHiddenApp(app) !== state.showHidden) return;
  if (action === 'manage') {
    state.managingApp = state.managingApp === token ? '' : token;
  } else if (state.managingApp === token) {
    const key = action === 'pin' ? 'pinned' : 'hidden';
    const current = appPrefs[key];
    const next = current.includes(app.key)
      ? current.filter((name) => name !== app.key)
      : current.concat(app.key).slice(-MAX_SAVED_KEYS);
    if (saveStored('app_prefs', { ...appPrefs, [key]: next })) {
      appPrefs[key] = next;
      state.apps.sort(compareApps);
      state.managingApp = '';
      delete appTokenById[String(app.id)];
      syncAppTokens(state.apps);
    }
  }
  draw();
}

function handleAction({ act, text }) {
  if (state.unsupported || unloaded) return;

  if (act === 'toggle_mic') {
    requestMic('toggle');
    return;
  }
  if (act === 'mic_mute') {
    if (state.micMute !== null && (text === '1' || text === '0')) requestMic('set', text === '1');
    return;
  }

  if (act && act.startsWith('confirm_refresh:')) {
    const g = Number(act.slice(16));
    if (!requiresManualConfirmation || g !== manualConfirmGen) {
      draw();
      return;
    }
    requestMic();
    markDirtySessions();
    requestRead({
      full: true,
      silent: false,
      force: true,
      manualRefresh: true,
      manualConfirm: true,
      confirmGen: g,
    });
    return;
  }

  if (act === 'refresh') {
    if (requiresManualConfirmation) {
      // 人工确认门控期间不接受普通 refresh（防止门控前延迟送达的 refresh 绕过）
      draw();
      return;
    }
    requestMic();
    markDirtySessions();
    requestRead({
      full: true,
      silent: false,
      manualRefresh: true,
    });
    return;
  }

  if (act === 'app_mode') {
    const modeMute = t('快速静音', 'Quick Mute');
    state.appMode = text === t('管理', 'Manage') ? 'manage' : text === modeMute ? 'mute' : 'volume';
    state.managingApp = '';
    draw();
    return;
  }

  if (!state.ready) {
    requestRead({ full: true, silent: false, manualRefresh: true });
    return;
  }

  if (act && act.startsWith('out:')) {
    // 外部拓扑失效且尚未同步完成期间禁止操作旧输出设备（保留主动切换排队及人工确认重选）
    if (dirtyTopology && !state.switchingOutput && !requiresManualConfirmation) {
      draw();
      return;
    }
    const tok = act.slice(4);
    const targetId = outIdByToken[tok];
    const outDev = targetId ? state.outputs.find((o) => o.id === targetId) : null;
    if (!outDev) return;
    if (
      outDev.isDefault &&
      !state.switchingOutput &&
      !requiresManualConfirmation &&
      !dirtyTopology &&
      state.endpointId === targetId
    ) {
      return;
    }
    // 串行化物理输出切换：已有切换在途时仅记录最新目标，待当前切换成功落地后再发
    if (state.switchingOutput) {
      queuedOutputTargetId = targetId === expectedEndpointId ? '' : targetId;
      return;
    }
    queuedOutputTargetId = '';
    beginOutputSwitch(targetId);
    return;
  }

  if (state.switchingOutput || requiresManualConfirmation || dirtyTopology || !state.hasEndpoint || !state.endpointId) {
    return;
  }

  if (act === `show_hidden:${endpointGen}`) {
    state.showHidden = !state.showHidden;
    state.managingApp = '';
    draw();
    return;
  }
  if (/^(manage|pin|hide):\d+$/.test(act)) {
    const [action, token] = act.split(':');
    manageApp(action, token);
    return;
  }
  if (act === `scene_save:${endpointGen}`) {
    if (scenes.length < MAX_SCENES) requestAction('scene_save', displayName(text, 24));
    return;
  }
  if (/^scene_(apply|delete):\d+:\d+$/.test(act)) {
    const [action, gen, token] = act.split(':');
    if (Number(gen) !== endpointGen || !scenes.some((s) => s.token === token)) return;
    if (action === 'scene_delete') updateScenes(scenes.filter((s) => s.token !== token));
    else requestAction(action, token);
    return;
  }

  if (act && act.startsWith('toggle_mute:')) {
    if (Number(act.slice(12)) !== endpointGen) {
      draw();
      return;
    }
    const wantUnmuted = text === '1' ? true : text === '0' ? false : state.master.mute;
    applyMasterMute(!wantUnmuted);
    return;
  }

  if (act && act.startsWith('menu_mute:')) {
    const parts = act.split(':');
    if (parts.length !== 3 || Number(parts[1]) !== endpointGen) {
      draw();
      return;
    }
    if (parts[2] !== '0' && parts[2] !== '1') return;
    applyMasterMute(parts[2] === '1');
    return;
  }

  if (act && act.startsWith('master_mute:')) {
    if (Number(act.slice(12)) !== endpointGen) {
      draw();
      return;
    }
    applyMasterMute(text === '1');
    return;
  }

  if (act && act.startsWith('master_preset:')) {
    const parts = act.split(':');
    if (parts.length !== 3 || Number(parts[1]) !== endpointGen) {
      draw();
      return;
    }
    if (!state.masterAvailable || mustReconcileMaster) return;
    const v = Math.max(1, Math.min(100, Math.round(Number(parts[2]) || 0)));
    applyMasterLevel(v, false);
    return;
  }

  if (act && act.startsWith('master:')) {
    if (Number(act.slice(7)) !== endpointGen) {
      draw();
      return;
    }
    if (!state.masterAvailable || mustReconcileMaster) return;
    ++mutationGen;
    const myMasterIntent = ++masterIntentGen;
    const now = nowMs();
    lastSlideAt = now;
    lastMasterSlideAt = now;
    const ep = state.endpointId;
    const myEpGen = endpointGen;
    const v = clampPct(text);
    if (v === 0) {
      state.master.vol = state.master.confirmedVol;
      state.master.mute = true;
    } else {
      state.master.vol = v;
      state.master.mute = false;
    }
    draw();
    const qKey = v === 0 ? `mastermute:${ep}` : `master:${ep}`;
    scheduleSlider('master', () => {
      if (v > 0) dropQueuedByKey(`mastermute:${ep}`);
      let prevConfirmedAtSend = state.master.confirmedVol;
      enqueueMutation(
        qKey,
        myEpGen,
        () => {
          prevConfirmedAtSend = state.master.confirmedVol;
          return v === 0 ? desk.audio.set({ mute: true }) : desk.audio.set({ volume: scalarFromPct(v), mute: false });
        },
        {
          onSuccess: (rawAudio) =>
            reconcileReturnedMaster(
              rawAudio,
              ep,
              myEpGen,
              myMasterIntent,
              v === 0 ? null : v,
              v === 0 ? null : prevConfirmedAtSend,
              v === 0 ? true : false,
              '主音量调节失败，已同步当前状态',
              'Failed to set master volume; state synced'
            ),
          onError: () => handleMutationFailure('主音量调节失败，已同步当前状态', 'Failed to set master volume; state synced', false, myEpGen),
        }
      );
    }, v === 0);
    return;
  }

  if (act && act.startsWith('unmute_all:')) {
    const curBulkGen = syncBulkUnmuteGen();
    const parts = act.split(':');
    if (
      parts.length !== 3 ||
      Number(parts[1]) !== endpointGen ||
      Number(parts[2]) !== curBulkGen ||
      state.appsStale ||
      appsFailureBlocked
    ) {
      draw();
      return;
    }
    const ep = state.endpointId;
    const myEpGen = endpointGen;
    const targetSet = new Set();
    for (let i = 0; i < state.allMutedNonSysIds.length; i++) {
      const id = state.allMutedNonSysIds[i];
      if (!isAppQuarantined(id)) targetSet.add(id);
    }
    for (let i = 0; i < state.apps.length; i++) {
      const a = state.apps[i];
      if (!a.sys && a.mute && !isAppQuarantined(a.id)) targetSet.add(a.id);
    }

    // 合并队列中尚未执行的单应用取消静音与先前批量取消静音目标（排除隔离中应用）
    for (let i = 0; i < mutationQueue.length; i++) {
      const m = mutationQueue[i];
      if (!m.meta) continue;
      if (m.meta.kind === 'appmute' && m.meta.ep === ep && !m.meta.isSys && m.meta.targetMute === false) {
        if (!isAppQuarantined(m.meta.appId)) targetSet.add(m.meta.appId);
      } else if (m.meta.kind === 'unmuteall' && m.meta.ep === ep && Array.isArray(m.meta.targetIds)) {
        for (let j = 0; j < m.meta.targetIds.length; j++) {
          const id = m.meta.targetIds[j];
          if (!isAppQuarantined(id)) targetSet.add(id);
        }
      }
    }

    const targetIds = Array.from(targetSet);
    if (targetIds.length === 0) return;

    ++mutationGen;
    lastSlideAt = nowMs();
    for (let i = 0; i < state.apps.length; i++) {
      const a = state.apps[i];
      if (a.sys || isAppQuarantined(a.id)) continue;
      const sk = `app:${a.id}`;
      if (pendingSliders[sk] && pendingSliders[sk].isMuteOnly) {
        cancelPendingSlider(sk);
      } else {
        flushPendingSlider(sk);
      }
      if (a.mute && targetSet.has(a.id)) {
        a.mute = false;
        a.vol = a.confirmedVol;
      }
    }

    // 移除已被本次并集接管的非隔离应用静音/取消静音队列项
    for (let i = mutationQueue.length - 1; i >= 0; i--) {
      const m = mutationQueue[i];
      if (m.meta && m.meta.kind === 'appmute' && m.meta.ep === ep && !m.meta.isSys && !isAppQuarantined(m.meta.appId)) {
        mutationQueue.splice(i, 1);
      }
    }

    state.allMutedNonSysIds = state.allMutedNonSysIds.filter((id) => !targetSet.has(id));
    state.mutedAppsCount = state.allMutedNonSysIds.length;
    syncBulkUnmuteGen();
    draw();

    enqueueMutation(
      `unmuteall:${ep}`,
      myEpGen,
      async () => {
        // 使用独立相对定时器控制批量截止时间，彻底免疫系统墙钟回拨
        let bulkExpired = false;
        let bulkFailedTriggered = false;
        let disposeBulkTimer = () => {};
        const bulkDeadlinePromise = new Promise((_, reject) => {
          let timer = setTimeout(() => {
            bulkExpired = true;
            disposeBulkTimer();
            reject(new Error('bulk_timeout'));
          }, BULK_UNMUTE_DEADLINE_MS);
          disposeBulkTimer = () => {
            if (timer) {
              clearTimeout(timer);
              timer = 0;
            }
            activeWatchdogs.delete(disposeBulkTimer);
          };
          activeWatchdogs.add(disposeBulkTimer);
        });
        bulkDeadlinePromise.catch(() => {});

        const suspendOnFirstBulkFailure = () => {
          if (bulkFailedTriggered) return;
          bulkFailedTriggered = true;
          if (!unloaded && myEpGen === endpointGen && !state.switchingOutput && !requiresManualConfirmation) {
            // 批量取消静音首次出现确定失败时，立即挂起应用控件并清空后续排队应用写入，避免批次未结束前继续受理新写入
            cancelPendingAppSliders();
            dropQueuedAppMutations();
            appsFailureBlocked = true;
            state.appsStale = true;
            invalidateAppsView();
            appReconcileGen += 1;
            markDirtySessions();
            setError(t('操作失败，正在同步当前状态…', 'Update failed; syncing state…'), 'mutation');
            draw();
          }
        };

        let failed = 0;
        try {
          for (let i = 0; i < targetIds.length; i++) {
            if (unloaded || myEpGen !== endpointGen || state.switchingOutput || requiresManualConfirmation || dirtyTopology) {
              return { aborted: true };
            }
            if (bulkExpired) {
              failed += targetIds.length - i;
              suspendOnFirstBulkFailure();
              break;
            }
            if (isAppQuarantined(targetIds[i])) {
              failed++;
              suspendOnFirstBulkFailure();
              continue;
            }
            try {
              const ok = await callNativeSetSession(targetIds[i], { mute: false }, bulkDeadlinePromise);
              if (ok !== true) {
                failed++;
                suspendOnFirstBulkFailure();
              }
            } catch {
              failed++;
              suspendOnFirstBulkFailure();
            }
          }
        } finally {
          disposeBulkTimer();
        }
        if (failed > 0) throw new Error('partial_failure');
        return { aborted: false };
      },
      {
        meta: { kind: 'unmuteall', ep, targetIds },
        onSuccess: (res) => {
          if ((res && res.aborted) || myEpGen !== endpointGen || state.switchingOutput || requiresManualConfirmation || dirtyTopology) {
            return false;
          }
          markDirtySessions();
          pendingDrainRefresh = true;
          return true;
        },
        onError: () => handleMutationFailure('取消全部应用静音失败，已同步当前状态', 'Failed to unmute all apps; state synced', true, myEpGen),
      }
    );
    return;
  }

  if (act && act.startsWith('appmute:')) {
    if (state.appsStale || appsFailureBlocked) return;
    const ep = state.endpointId;
    const myEpGen = endpointGen;
    const tok = act.slice(8);
    const appId = appIdByToken[tok];
    const app = appId !== undefined ? state.apps.find((a) => a.id === appId) : null;
    if (!app || isAppQuarantined(app.id)) return;
    ++mutationGen;
    lastSlideAt = nowMs();
    // 开关开启 (text === '1') 表示声音开启，关闭 (text === '0') 表示静音
    const targetMute = text === '0';
    app.mute = targetMute;
    if (!app.sys) {
      if (targetMute) addMutedId(app.id);
      else removeMutedId(app.id);
      syncBulkUnmuteGen();
    }
    const sk = `app:${app.id}`;
    if (pendingSliders[sk] && pendingSliders[sk].isMuteOnly) {
      cancelPendingSlider(sk);
    } else {
      flushPendingSlider(sk);
    }
    if (!targetMute && !pendingSliders[sk]) {
      app.vol = app.confirmedVol;
    }
    draw();
    enqueueMutation(
      `appmute:${ep}:${app.id}`,
      myEpGen,
      async () => {
        const ok = await callNativeSetSession(app.id, { mute: targetMute });
        if (ok !== true) throw new Error('set_session_failed');
        return true;
      },
      {
        meta: { kind: 'appmute', ep, appId: app.id, isSys: !!app.sys, targetMute },
        onSuccess: () => {
          if (myEpGen !== endpointGen || state.endpointId !== ep) return false;
          const cur = state.apps.find((a) => a.id === app.id);
          if (cur && !pendingSliders[sk] && !mutationQueue.some((x) => x.key === `app:${ep}:${app.id}`)) {
            cur.vol = cur.confirmedVol;
            draw();
          }
          return true;
        },
        onError: () => handleMutationFailure('切换应用静音失败，已同步当前状态', 'Failed to toggle app mute; state synced', true, myEpGen),
      }
    );
    return;
  }

  if (act && act.startsWith('app:')) {
    if (state.appsStale || appsFailureBlocked) return;
    const ep = state.endpointId;
    const myEpGen = endpointGen;
    const tok = act.slice(4);
    const appId = appIdByToken[tok];
    const app = appId !== undefined ? state.apps.find((a) => a.id === appId) : null;
    if (!app || isAppQuarantined(app.id)) return;
    ++mutationGen;
    lastSlideAt = nowMs();
    const v = clampPct(text);
    if (v === 0) {
      app.vol = app.confirmedVol;
      app.mute = true;
      if (!app.sys) {
        addMutedId(app.id);
        syncBulkUnmuteGen();
      }
    } else {
      app.vol = v;
      app.mute = false;
      if (!app.sys) {
        removeMutedId(app.id);
        syncBulkUnmuteGen();
      }
    }
    draw();
    const qKey = v === 0 ? `appmute:${ep}:${app.id}` : `app:${ep}:${app.id}`;
    scheduleSlider(`app:${app.id}`, () => {
      if (v > 0) dropQueuedByKey(`appmute:${ep}:${app.id}`);
      enqueueMutation(
        qKey,
        myEpGen,
        async () => {
          const opts = v === 0 ? { mute: true } : { volume: scalarFromPct(v), mute: false };
          const ok = await callNativeSetSession(app.id, opts);
          if (ok !== true) throw new Error('set_session_failed');
          return true;
        },
        {
          meta: v === 0 ? { kind: 'appmute', ep, appId: app.id, isSys: !!app.sys, targetMute: true } : null,
          onSuccess: () => {
            if (myEpGen !== endpointGen || state.endpointId !== ep) return false;
            const cur = state.apps.find((a) => a.id === app.id);
            if (cur) {
              if (v > 0) cur.confirmedVol = v;
              if (!pendingSliders[`app:${app.id}`] && !mutationQueue.some((x) => x.key === `app:${ep}:${app.id}`)) {
                cur.vol = cur.confirmedVol;
                draw();
              }
            }
            return true;
          },
          onError: () => handleMutationFailure('应用音量调节失败，已同步当前状态', 'Failed to set app volume; state synced', true, myEpGen),
        }
      );
    }, v === 0);
  }
}

register('act', handleAction);
if (desk.commands && typeof desk.commands.register === 'function') {
  for (const [id, zh, en] of COMMANDS) {
    const off = desk.commands.register(id, { title: t(zh, en) }, () => {
      if (unloaded || state.unsupported) return;
      if (id === 'toggle_mic') requestMic('toggle');
      else requestAction(id);
    });
    if (typeof off === 'function') cleanups.push(off);
  }
}

register('set', () => {
  if (unloaded) return;
  const nextRemember = desk.settings.remember_vol === '1';
  if (rememberEnabled !== nextRemember) {
    rememberEnabled = nextRemember;
    if (rememberEnabled && !hasPendingMutations()) rememberConfirmedVolume();
    else flushDeviceVolumes();
  }
  const nextSessions = desk.settings.sessions || 'all';
  const needReload = nextSessions !== lastSessionsSetting;
  lastSessionsSetting = nextSessions;
  draw();
  if (needReload && !state.unsupported) {
    settingsVer += 1;
    mustReconcileSettings = true;
    markDirtySessions();
    if (hasPendingMutations()) {
      schedulePostDrainReconcile();
    } else {
      requestRead({ full: true, silent: true, force: true, reconcileSettings: true });
    }
  }
});

register('theme', () => draw(true));

register('volume', () => scheduleEventSync(false));

register('outputs', () => {
  if (state.unsupported || unloaded) return;
  if (!state.switchingOutput && !requiresManualConfirmation) {
    // 外部设备变更立即中止并作废旧端点上的排队写操作，待新端点确认后恢复控件
    suspendForExternalOutputChange();
  } else {
    // 即使在切换或人工确认门控期间，拓扑变化也必须作废在途读取与旧门控/输出令牌，防止旧快照或旧点击绕过门控
    refreshSeq += 1;
    markDirtyTopology();
    if (requiresManualConfirmation) {
      manualConfirmGen += 1;
      rotateOutputTokens();
      draw();
    }
  }
  scheduleEventSync(true);
});

register('show', () => {
  if (unloaded) return;
  state.shown = true;
  drawPanel();
  if (state.unsupported) return;
  requestMic();
  if (requiresManualConfirmation) {
    // 人工确认门控期间不自动刷新，等待用户明确点击「刷新并确认当前设备」或重新选择设备
  } else if (state.switchingOutput) {
    if (!hasPendingMutations() && !readInFlight && !postSwitchTimer) {
      schedulePostDrainReconcile();
    }
  } else if (!hasPendingMutations()) {
    markDirtySessions();
    requestRead({ full: true, silent: false, preserveError: !!state.error });
  } else {
    markDirtySessions();
    pendingDrainRefresh = true;
  }
  clearInterval(panelTimer);
  panelTimer = setInterval(() => {
    if (
      !unloaded &&
      !state.switchingOutput &&
      !requiresManualConfirmation &&
      !hasPendingMutations() &&
      elapsedSince(lastSlideAt) > 1200
    ) {
      requestRead({ full: true, silent: true, preserveError: !!state.error && !state.appsStale });
    }
  }, PANEL_POLL_MS);
});

register('hide', () => {
  if (unloaded) return;
  state.shown = false;
  clearInterval(panelTimer);
  panelTimer = 0;
  // 面板关闭后不保活后台定时器，由 volume/outputs 原生事件按需更新
  drawChrome();
});

register('unload', () => {
  unloaded = true;
  flushDeviceVolumes();
  pendingScene = null;
  pendingRead = null;
  clearInterval(panelTimer);
  clearTimeout(postSwitchTimer);
  clearTimeout(eventSyncTimer);
  clearTimeout(volumeEchoTimer);
  panelTimer = 0;
  postSwitchTimer = 0;
  eventSyncTimer = 0;
  volumeEchoTimer = 0;
  cancelAllPendingSliders();
  for (const dispose of Array.from(activeWatchdogs)) {
    try { dispose(); } catch {}
  }
  activeWatchdogs.clear();
  mutationQueue.length = 0;
  for (let i = 0; i < cleanups.length; i++) {
    try { cleanups[i](); } catch {}
  }
  cleanups.length = 0;
});

draw(true);
if (HAS_NATIVE_AUDIO) {
  requestRead({ full: true, silent: true });
}
