// DeskGlaze 防息屏（Keep Awake）+ 电源计划快切插件（纯本地运行，不联网）
const EN = desk.lang === 'en';
const PS = 'powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "{dir}\\caff.ps1"';
const PULSE_MS = 20000;
const RETRY_PULSE_MS = 5000;
const GUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

function t(zh, en) {
  return EN ? en : zh;
}

function getCustomMins() {
  const n = Math.round(Number(desk.settings.custom_min) || 45);
  return Math.max(5, Math.min(240, n));
}

function getPresets() {
  const cm = getCustomMins();
  return [
    { key: '30m',    mins: 30,  zh: '30 分钟',       en: '30 min' },
    { key: '1h',     mins: 60,  zh: '1 小时',        en: '1 hr' },
    { key: '2h',     mins: 120, zh: '2 小时',        en: '2 hrs' },
    { key: 'custom', mins: cm,  zh: `自定 ${cm}分`,  en: `Custom ${cm}m` },
    { key: 'inf',    mins: 0,   zh: '一直',          en: 'Always' },
  ];
}

function presetByKey(k) {
  const list = getPresets();
  return list.find((p) => p.key === k) || list[0];
}

function presetByLabel(lbl) {
  const list = getPresets();
  return list.find((p) => p.zh === lbl || p.en === lbl) || list[0];
}

function presetLabel(p) {
  return EN ? p.en : p.zh;
}

const saved = desk.storage.get('caffeine', { enabled: false, untilTs: 0, totalMs: 0, preset: '30m' });
if (saved.enabled && saved.untilTs > 0 && saved.untilTs <= Date.now()) {
  saved.enabled = false;
  saved.untilTs = 0;
  saved.totalMs = 0;
  desk.storage.set('caffeine', saved);
}

const state = {
  manualEnabled: !!saved.enabled,
  autoFullscreen: false,
  autoApps: new Set(),
  autoSchedule: false,
  get enabled() {
    return this.manualEnabled || this.autoFullscreen || this.autoApps.size > 0 || this.autoSchedule;
  },
  pulseStatus: 'idle', // idle | pending | ok | error
  pulseFailCount: 0,
  pulseError: '',
  untilTs: saved.enabled ? Number(saved.untilTs) || 0 : 0,
  totalMs: saved.enabled ? Number(saved.totalMs) || 0 : 0,
  preset: saved.preset || '30m',
  battery: null,
  locked: false,
  suspended: false,
  scheduleHint: '',
  plans: [],
  plansLoaded: false,
  plansLoadFailed: false,
  activeGuid: '',
  pendingGuid: '',
  planError: '',
  loading: false,
  shown: false,
};

const disposers = [];
let unloaded = false;
let powerSeq = 0;
let powerReady = false;
let appNames = new Set();
let scheduleText;
let schedule = null;
const preferred = desk.storage.get('caffeinePlans', {});

let tickTimer = 0;
let pulseTimer = 0;
let retryPulseTimer = 0;
let pulseInFlight = false;
let pulseRerun = false;
let pulseEpoch = 0;
let lastKeepDisplay = desk.settings.keep_display === '0' ? '0' : '1';

let planGen = 0;
let planRefreshSeq = 0;
let planStatusInFlight = false;
let planQueueRunning = false;
let queuedPlanGuid = '';
let mustReconcilePlan = false;
let mustReconcilePlanError = '';
let pendingPlanRefresh = false;
let pendingCycles = 0;
let lastTileSub = '';

function saveState() {
  // 沿用 1.1 的存储格式。自动触发不写入手动开关，也不改变截止时间。
  desk.storage.set('caffeine', {
    enabled: state.manualEnabled,
    untilTs: state.untilTs,
    totalMs: state.totalMs,
    preset: state.preset,
  });
}

function planIcon(name) {
  const n = (name || '').toLowerCase();
  if (n.includes('节能') || n.includes('saver') || n.includes('eco')) return 'EC4A';
  if (n.includes('高性') || n.includes('卓越') || n.includes('性能') || n.includes('high') || n.includes('ultimate')) return 'E945';
  return 'E9D9';
}

function activePlanName() {
  const p = state.plans.find((x) => x.guid === state.activeGuid);
  if (p) return p.name;
  return state.plansLoadFailed ? t('读取失败', 'Read failed') : t('已关闭', 'Off');
}

function formatRemain(ms) {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function shortRemain(ms) {
  const mins = Math.max(1, Math.ceil(ms / 60000));
  if (mins >= 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? t(`剩 ${h}时${m}分`, `${h}h ${m}m left`) : t(`剩 ${h} 小时`, `${h}h left`);
  }
  return t(`剩 ${mins} 分钟`, `${mins}m left`);
}

function computeTileSub(now) {
  if (!state.enabled) return activePlanName();
  if (state.pulseStatus === 'pending') return t('正在启用…', 'Activating…');
  if (state.pulseStatus === 'error') return t('心跳失败', 'Pulse failed');
  if (!state.manualEnabled) return t('自动防息屏', 'Auto awake');
  if (state.untilTs > 0) return shortRemain(Math.max(0, state.untilTs - now));
  return t('保持唤醒中', 'Keeping awake');
}

function hasPendingPlanWrites() {
  return planQueueRunning || !!queuedPlanGuid;
}

function helperErrorText(code, fallbackZh, fallbackEn) {
  if (code === 'helper_unavailable') {
    return t('当前 PowerShell 环境受限，无法加载电源接口', 'PowerShell environment restricted; power helper unavailable');
  }
  return t(fallbackZh, fallbackEn);
}

function draw(includePanel = true) {
  if (unloaded) return;
  const now = Date.now();
  const timed = state.manualEnabled && state.untilTs > 0;
  const leftMs = timed ? Math.max(0, state.untilTs - now) : 0;
  const confirmedActive = state.enabled && state.pulseStatus === 'ok';
  const showBar = desk.settings.bar !== '0';
  const showBarTimer = showBar && desk.settings.bar_timer !== '0';

  const tileSub = computeTileSub(now);
  lastTileSub = tileSub;

  desk.control({
    text: tileSub,
    icon: state.pulseStatus === 'error' ? 'E7BA' : 'EC32',
    check: confirmedActive,
    act: 'toggle',
  });

  if (showBar) {
    // 顶栏不硬编码固定颜色，兼容浅色/深色/透明顶栏及 look_bar_ink 设置
    desk.bar({
      icon: state.pulseStatus === 'error' ? 'E7BA' : 'EC32',
      text: confirmedActive && timed && showBarTimer ? formatRemain(leftMs) : '',
    });
  } else {
    desk.bar(null);
  }

  // 灵动岛状态指示：仅在当前模式心跳已确认生效后上岛，留空 color 自动适配所有主题与混合背景
  if (confirmedActive && desk.settings.island !== '0') {
    const isle = {
      text: timed ? t(`防息屏 ${formatRemain(leftMs)}`, `Awake ${formatRemain(leftMs)}`) : t('防息屏已开启', 'Keeping awake'),
      sub: desk.settings.keep_display === '0' ? t('仅阻止休眠', 'Sleep prevented') : t('阻止息屏与休眠', 'Display & sleep prevented'),
      icon: 'EC32',
      level: 'passive',
    };
    if (timed && state.totalMs > 0) {
      isle.value = Math.max(1, Math.min(100, Math.round((leftMs / state.totalMs) * 100)));
    }
    desk.island(isle);
  } else {
    desk.island(null);
  }

  if (!includePanel) return;

  const els = [];

  els.push({
    tag: 'title',
    text: t('防息屏与电源', 'Awake & Power'),
    icon: 'EC32',
    right: t('← 控制中心', '← Control'),
    open: ':control',
  });

  const activeErr = state.pulseError || state.planError;
  if (activeErr) {
    els.push({
      tag: 'row',
      text: activeErr,
      icon: 'E7BA',
      bold: true,
    });
  }

  const auto = [];
  if (state.autoFullscreen) auto.push(t('全屏', 'Fullscreen'));
  if (state.autoApps.size) auto.push(t('指定应用', 'Apps'));
  if (state.autoSchedule) auto.push(t('日程', 'Schedule'));
  let swSub;
  if (lowBattery()) {
    swSub = t('低电量保护中', 'Low battery protection');
  } else if (!state.enabled) {
    swSub = t('按所选时长阻止自动休眠', 'Keep awake for the selected duration');
  } else if (state.pulseStatus === 'pending') {
    swSub = t('正在确认防息屏状态…', 'Confirming keep-awake pulse…');
  } else if (state.pulseStatus === 'error') {
    swSub = t('防息屏心跳未确认，保护可能未生效', 'Keep-awake pulse failed; protection unconfirmed');
  } else if (timed) {
    swSub = t(`手动计时剩余 ${formatRemain(leftMs)}`, `${formatRemain(leftMs)} remaining`);
  } else if (!state.manualEnabled) {
    swSub = t('可另开手动计时', 'Start a separate manual timer');
  } else {
    swSub = t('持续生效中 · 需手动关闭', 'Active indefinitely');
  }

  els.push({
    tag: 'switch',
    text: t('手动防息屏', 'Manual Keep Awake'),
    sub: swSub,
    icon: 'EC32',
    check: state.manualEnabled,
    act: 'power',
    bold: true,
  });
  if (auto.length) {
    els.push({ tag: 'text', text: t('自动防息屏 · ', 'Auto awake · ') + auto.join(' / ') });
  }
  if (state.scheduleHint) els.push({ tag: 'text', text: state.scheduleHint, dim: true });

  const presets = getPresets();
  els.push({
    tag: 'select',
    options: presets.map(presetLabel),
    value: presetLabel(presetByKey(state.preset)),
    act: 'preset',
  });

  els.push({
    tag: 'title',
    text: t('电源计划', 'Power Plans'),
    right: state.loading ? t('刷新中…', 'Refreshing…') : t('刷新', 'Refresh'),
    act: 'refresh',
  });
  const battery = state.battery;
  if (battery) {
    const source = battery.ac ? t('已插电', 'AC power') : t('使用电池', 'On battery');
    const charging = battery.charging ? t(' · 充电中', ' · Charging') : '';
    els.push({ tag: 'text', text: `${source} · ${battery.percent}%${charging}`, dim: true });
  }

  if (!state.plansLoaded && state.plansLoadFailed) {
    els.push({ tag: 'text', text: t('读取电源计划失败，请点击刷新重试', 'Failed to read power plans; tap Refresh'), dim: true });
  } else if (!state.plansLoaded) {
    els.push({ tag: 'text', text: t('正在读取电源计划…', 'Loading power plans…'), dim: true });
  } else if (state.plans.length === 0) {
    els.push({ tag: 'text', text: t('系统未公开可用电源计划', 'No power plans exposed by Windows'), dim: true });
  } else {
    state.plans.slice(0, 32).forEach((p, idx) => {
      const isConfirmed = p.guid === state.activeGuid;
      const isPending = p.guid === state.pendingGuid;
      els.push({
        tag: 'row',
        text: p.name,
        right: isPending
          ? t('切换中…', 'Switching…')
          : isConfirmed
            ? t('当前', 'Active')
            : t('切换', 'Use'),
        icon: planIcon(p.name),
        bold: isConfirmed,
        check: isConfirmed,
        act: `plan:${idx}`,
      });
      if (desk.settings.ac_auto_plan === '1') {
        const ac = preferred.ac === p.guid;
        const dc = preferred.battery === p.guid;
        els.push(
          { tag: 'button', text: ac ? t('插电默认', 'AC default') : t('设为插电默认', 'Set for AC'), check: ac, act: `ac:${idx}` },
          { tag: 'button', text: dc ? t('电池默认', 'Battery default') : t('设为电池默认', 'Set for battery'), check: dc, act: `battery:${idx}` },
        );
      }
    });
    if (state.plans.length === 1) {
      els.push({
        tag: 'text',
        text: t('当前设备仅公开 1 个电源计划（常见于现代待机设备）', 'Only 1 plan exposed (typical on Modern Standby devices)'),
        dim: true,
      });
    }
  }

  els.push({ tag: 'gap' });
  els.push({
    tag: 'columns',
    items: [
      [{ tag: 'button', text: t('电源与睡眠设置', 'Power Settings'), icon: 'E713', open: 'ms-settings:powersleep' }],
      [{ tag: 'button', text: t('返回控制中心', 'Control Center'), icon: 'E76B', open: ':control' }],
    ],
  });

  desk.panel(els);
}

async function runCaff(args, kind = 'mutation', timeout = 10) {
  const out = await desk.run(`${PS} ${args}`, { timeout });
  const lines = String(out || '').trim().split(/\r?\n/).filter(Boolean);
  if (lines.length === 0) {
    throw new Error('empty_output');
  }
  const res = JSON.parse(lines[lines.length - 1]);
  if (!res || typeof res !== 'object') {
    throw new Error('invalid_json');
  }
  if (res.ok === false) {
    throw new Error(res.error || 'command_failed');
  }
  if (kind === 'mutation') {
    if (res.ok !== true) {
      throw new Error(res.error || 'command_failed');
    }
  } else if (kind === 'status') {
    if (res.ok !== true || !Array.isArray(res.plans)) {
      throw new Error('invalid_status');
    }
  }
  return res;
}

async function refreshPlans(silent = false, opts = {}) {
  if (unloaded) return;
  if (!opts.force && hasPendingPlanWrites()) {
    pendingPlanRefresh = true;
    return;
  }
  if (silent && !opts.force && planStatusInFlight) return;

  const seq = ++planRefreshSeq;
  const gen = planGen;
  planStatusInFlight = true;
  if (!silent) {
    state.loading = true;
    if (!opts.reconciledError) state.planError = '';
    draw(true);
  }
  try {
    const res = await runCaff('status', 'status', 10);
    if (seq !== planRefreshSeq) return;
    if (gen !== planGen) {
      if (opts.reconcilePlan) mustReconcilePlan = true;
      if (opts.reconciledError) mustReconcilePlanError = opts.reconciledError;
      return;
    }
    if (!opts.force && hasPendingPlanWrites()) {
      pendingPlanRefresh = true;
      return;
    }

    state.plansLoaded = true;
    state.plansLoadFailed = false;
    state.plans = res.plans.slice(0, 32)
      .filter(p => p && typeof p.guid === 'string' && GUID_RE.test(p.guid))
      .map(p => ({ guid: p.guid.toLowerCase(), name: String(p.name || '') }));
    state.activeGuid = typeof res.active === 'string' ? res.active.toLowerCase() : '';
    state.pendingGuid = '';
    if (opts.reconcilePlan) mustReconcilePlan = false;
    if (opts.reconciledError) {
      mustReconcilePlanError = '';
      state.planError = opts.reconciledError;
    } else if (!mustReconcilePlanError) {
      state.planError = '';
    }
    if (pendingCycles) cycleKnownPlans(pendingCycles);
  } catch (e) {
    if (unloaded) return;
    const code = e && e.message ? e.message : 'status_failed';
    console.error('caff status failed:', code);
    if (seq === planRefreshSeq) {
      if (gen !== planGen) {
        if (opts.reconcilePlan) mustReconcilePlan = true;
        if (opts.reconciledError) mustReconcilePlanError = opts.reconciledError;
        return;
      }
      if (!state.plansLoaded) state.plansLoadFailed = true;
      pendingCycles = 0;
      state.pendingGuid = '';
      if (opts.reconciledError) {
        mustReconcilePlan = false;
        mustReconcilePlanError = '';
        state.planError = helperErrorText(
          code,
          '切换电源计划失败且无法同步状态，请点击刷新',
          'Plan switch failed and sync failed; tap Refresh'
        );
      } else if (opts.reconcilePlan) {
        mustReconcilePlan = false;
        state.planError = helperErrorText(
          code,
          '已切换但同步电源计划失败，请点击刷新',
          'Switched but plan sync failed; tap Refresh'
        );
      } else if (!silent || !state.plansLoaded) {
        state.planError = helperErrorText(
          code,
          '读取电源计划失败，请重试',
          'Failed to load power plans; please retry'
        );
      }
    }
  } finally {
    if (seq === planRefreshSeq) {
      planStatusInFlight = false;
      state.loading = false;
      draw(true);
      if (!hasPendingPlanWrites() && (mustReconcilePlan || mustReconcilePlanError || pendingPlanRefresh)) {
        runPostPlanDrainReconcile();
      }
    }
  }
}

function runPostPlanDrainReconcile() {
  if (unloaded || hasPendingPlanWrites()) return;
  const errMsg = mustReconcilePlanError;
  const needPlan = mustReconcilePlan;
  const needPlain = pendingPlanRefresh;
  if (!errMsg && !needPlan && !needPlain) return;
  pendingPlanRefresh = false;
  refreshPlans(true, {
    force: true,
    reconciledError: errMsg || '',
    reconcilePlan: needPlan,
  });
}

async function drainPlanQueue() {
  if (planQueueRunning) return;
  planQueueRunning = true;
  try {
    while (!unloaded && queuedPlanGuid) {
      const guid = queuedPlanGuid;
      queuedPlanGuid = '';
      state.pendingGuid = guid;
      draw(true);
      try {
        await runCaff(`plan ${guid}`, 'mutation', 10);
        if (unloaded) return;
        // 仅在切换确认成功后更新已确认 activeGuid
        state.activeGuid = guid;
        if (!queuedPlanGuid) state.pendingGuid = '';
        mustReconcilePlan = true;
        if (!mustReconcilePlanError) state.planError = '';
        draw(true);
      } catch (e) {
        if (unloaded) return;
        const code = e && e.message ? e.message : 'plan_failed';
        console.error('switch plan failed:', code);
        // 切换失败绝不把目标计划标成 activeGuid，保留上次已确认状态并允许立即重试
        if (!queuedPlanGuid) state.pendingGuid = '';
        mustReconcilePlan = true;
        mustReconcilePlanError = helperErrorText(
          code,
          '切换电源计划失败，已同步当前状态',
          'Failed to switch power plan; state synced'
        );
        state.planError = t('切换电源计划失败，正在同步当前状态…', 'Failed to switch power plan; syncing state…');
        draw(true);
      }
    }
  } finally {
    planQueueRunning = false;
    runPostPlanDrainReconcile();
  }
}

function enqueuePlanSwitch(guid, sourceChanged = false) {
  if (unloaded || typeof guid !== 'string' || !GUID_RE.test(guid)) return;
  pendingCycles = 0;
  // 插拔电源时缓存可能已过期（用户在 Windows 中切换过计划），只去重进行中的写入。
  if (guid === state.pendingGuid) return;
  if (!sourceChanged && !state.pendingGuid && guid === state.activeGuid) return;
  planGen += 1;
  state.planError = '';
  queuedPlanGuid = guid;
  state.pendingGuid = guid;
  draw(true);
  drainPlanQueue();
}

function cycleKnownPlans(steps) {
  pendingCycles = 0;
  if (state.plans.length < 2) return;
  const current = state.plans.findIndex(p => p.guid === (state.pendingGuid || state.activeGuid));
  enqueuePlanSwitch(state.plans[(current + steps) % state.plans.length].guid);
}

function cyclePlan() {
  // 后台不轮询，快捷键需以 Windows 当前计划为准。连按时合并读取，按待切换目标继续轮换。
  if (state.plansLoaded && (hasPendingPlanWrites() || (state.shown && !planStatusInFlight))) {
    cycleKnownPlans(1);
  } else {
    pendingCycles++;
    if (!planStatusInFlight) refreshPlans(true);
  }
}

async function sendPulse() {
  if (unloaded || state.suspended || !state.enabled) return;
  if (state.untilTs > 0 && Date.now() >= state.untilTs) {
    finishExpired();
    if (!state.enabled) return;
  }
  if (pulseInFlight) {
    pulseRerun = true;
    return;
  }
  if (retryPulseTimer) {
    clearTimeout(retryPulseTimer);
    retryPulseTimer = 0;
  }
  const myEpoch = pulseEpoch;
  const keepDisp = desk.settings.keep_display === '0' ? '0' : '1';
  pulseInFlight = true;
  try {
    await runCaff(`pulse ${keepDisp}`, 'mutation', 8);
    if (myEpoch !== pulseEpoch || !state.enabled) return;
    state.pulseStatus = 'ok';
    state.pulseFailCount = 0;
    state.pulseError = '';
    draw(true);
  } catch (e) {
    if (myEpoch !== pulseEpoch || !state.enabled) return;
    const code = e && e.message ? e.message : 'pulse_failed';
    console.error('caff pulse failed:', code);
    state.pulseFailCount += 1;
    state.pulseStatus = 'error';
    state.pulseError = state.pulseFailCount >= 3
      ? helperErrorText(
          code,
          '防息屏心跳连续失败，保护可能未生效',
          'Keep-awake pulse failed repeatedly; protection unconfirmed'
        )
      : helperErrorText(
          code,
          '防息屏心跳失败，正在重试…',
          'Keep-awake pulse failed; retrying…'
        );
    draw(true);
    if (state.pulseFailCount < 3 && !retryPulseTimer) {
      retryPulseTimer = setTimeout(() => {
        retryPulseTimer = 0;
        if (myEpoch === pulseEpoch && state.enabled) sendPulse();
      }, RETRY_PULSE_MS);
    }
  } finally {
    pulseInFlight = false;
    // 跨会话/跨模式统一检查：只要当前仍处于启用状态且存在待发心跳，立即按最新配置发送
    if (pulseRerun) {
      pulseRerun = false;
      if (state.enabled) sendPulse();
    }
  }
}

function stopTimers() {
  pulseEpoch++;
  pulseRerun = false;
  clearInterval(pulseTimer);
  clearInterval(tickTimer);
  clearTimeout(retryPulseTimer);
  pulseTimer = tickTimer = retryPulseTimer = 0;
  state.pulseFailCount = 0;
  state.pulseError = '';
  state.pulseStatus = 'idle';
}

function tick() {
  if (unloaded || !state.untilTs) return;
  const now = Date.now();
  if (now >= state.untilTs) {
    finishExpired();
  } else if (state.shown) {
    draw(true);
  } else {
    const needSecondTick = desk.settings.island !== '0'
      || (desk.settings.bar !== '0' && desk.settings.bar_timer !== '0');
    if (needSecondTick || computeTileSub(now) !== lastTileSub) draw(false);
  }
}

function lowBattery() {
  const limit = Number(desk.settings.low_battery);
  const b = state.battery;
  return limit > 0 && !!b && !b.ac && !b.charging && b.percent <= limit;
}

function blocked() {
  return (state.locked && desk.settings.stop_on_lock === '1') || lowBattery();
}

function clearManual() {
  state.manualEnabled = false;
  state.untilTs = state.totalMs = 0;
  saveState();
}

// 只有最后一个来源退出才停止心跳。改变显示模式后必须重新确认，旧心跳不能点亮方块。
function syncAwake() {
  if (unloaded) return;
  if (state.enabled && blocked()) {
    state.autoFullscreen = state.autoSchedule = false;
    state.autoApps.clear();
    if (state.manualEnabled) clearManual();
    if (lowBattery()) {
      desk.notify({
        title: t('已停止防息屏以节省电量', 'Keep Awake stopped to save battery'),
        sub: state.battery.percent + t('% 电量 · 接通电源后可重新开启', '% remaining · Plug in to start again'),
        icon: 'EC32',
      });
    }
  }
  if (state.untilTs > 0 && Date.now() >= state.untilTs) {
    finishExpired();
    return;
  }

  const keepDisplay = desk.settings.keep_display === '0' ? '0' : '1';
  const ready = !state.suspended && (powerReady || !(Number(desk.settings.low_battery) > 0));
  if (pulseTimer && (!state.enabled || !ready || keepDisplay !== lastKeepDisplay)) stopTimers();
  lastKeepDisplay = keepDisplay;
  if (state.enabled && !pulseTimer) {
    state.pulseStatus = 'pending';
    if (ready) {
      pulseTimer = setInterval(sendPulse, PULSE_MS);
      sendPulse();
    }
  } else if (!state.enabled) {
    state.pulseStatus = 'idle';
  }
  if (ready && state.untilTs > 0 && !tickTimer) tickTimer = setInterval(tick, 1000);
  if (!state.untilTs && tickTimer) {
    clearInterval(tickTimer);
    tickTimer = 0;
  }
  draw(true);
}

function finishExpired() {
  if (!state.manualEnabled) return;
  clearManual();
  syncAwake();
  if (desk.settings.notify_end !== '0') {
    desk.notify({
      title: t('防息屏计时已结束', 'Keep Awake timer finished'),
      sub: state.enabled
        ? t('自动防息屏仍在生效', 'Automatic Keep Awake is still on')
        : t('系统已恢复正常自动息屏与休眠设置', 'Normal display sleep settings restored'),
      icon: 'EC32',
    });
  }
}

function setManual(on, preset = state.preset) {
  state.preset = preset;
  if (on) {
    state.manualEnabled = true;
    state.totalMs = presetByKey(preset).mins * 60000;
    state.untilTs = state.totalMs ? Date.now() + state.totalMs : 0;
    if (!blocked()) saveState();
  } else {
    clearManual();
  }
  syncAwake();
}

async function readPower(refreshVisiblePlans = false) {
  const seq = ++powerSeq;
  const gen = planGen;
  let power;
  try {
    power = await desk.system.power();
  } catch (e) {
    if (seq !== powerSeq || unloaded) return;
    console.error('caffeine power:', e);
  }
  if (seq !== powerSeq || unloaded) return;
  powerReady = true;
  const previous = state.battery;
  if (power) state.battery = power.battery;
  syncAwake();

  // 第一次读数只建立基线。电量变化、切换计划引发的 power 事件都不覆盖手动选择。
  const b = state.battery;
  if (previous && b && previous.ac !== b.ac && desk.settings.ac_auto_plan === '1'
      && gen === planGen && !pendingCycles) {
    enqueuePlanSwitch(b.ac ? preferred.ac : preferred.battery, true);
  }
  // 写入队列结束时一定会回读，避免同一次电源变化再启动一个 status 进程。
  if (refreshVisiblePlans && state.shown && !hasPendingPlanWrites()) refreshPlans(true);
}

function exeName(value) {
  return String(value || '').trim().split(/[\\/]/).pop().toLowerCase().replace(/\.exe$/, '');
}

function updateApp({ exe, id }, started) {
  const name = exeName(exe);
  if (!appNames.has(name) || id == null || unloaded) return;
  const key = name + '/' + id;
  if (started) {
    if (blocked() || state.autoApps.has(key)) return;
    state.autoApps.add(key);
  } else if (!state.autoApps.delete(key)) {
    return;
  }
  syncAwake();
}

const appDisposers = [];

function configureApps() {
  appNames = new Set((desk.settings.auto_apps || '').split(/[,，]/).map(exeName).filter(Boolean));
  for (const key of state.autoApps) {
    if (!appNames.has(key.split('/')[0])) state.autoApps.delete(key);
  }
  if (!appNames.size) {
    dispose(appDisposers);
  } else if (!appDisposers.length) {
    appDisposers.push(
      desk.on('app.started', e => updateApp(e, true)),
      desk.on('app.closed', e => updateApp(e, false)),
    );
  }
}

function parseSchedule(text) {
  const match = /^(?:(工作日|weekdays|每天|daily)\s+)?((?:[01]\d|2[0-3]):[0-5]\d)-((?:[01]\d|2[0-3]):[0-5]\d)$/i.exec(text);
  if (!match || match[2] === match[3]) return null;
  const [, prefix, start, end] = match;
  return { start, end, weekdays: /^(工作日|weekdays)$/i.test(prefix), overnight: start > end };
}

// 返回本次日程的本地开始日期，区分跨夜延续与休眠时错过的下一次日程。
function scheduleStartDay(range) {
  const now = new Date();
  const time = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
  if (range.overnight && time < range.end) {
    now.setDate(now.getDate() - 1);
  } else if (time < range.start || (!range.overnight && time >= range.end)) {
    return '';
  }
  if (range.weekdays && (now.getDay() === 0 || now.getDay() === 6)) return '';
  return now.toDateString();
}

function cancelSchedule() {
  schedule = null;
  state.autoSchedule = false;
  desk.schedule.cancel('awake_start');
  desk.schedule.cancel('awake_end');
}

function configureSchedule() {
  const text = (desk.settings.schedule || '').trim();
  if (text === scheduleText) return;
  scheduleText = text;
  cancelSchedule();
  state.scheduleHint = '';
  if (!text) return;
  const range = parseSchedule(text);
  if (!range) {
    state.scheduleHint = t('日程无效，请填写不同的起止时间，如 09:00-18:00', 'Invalid schedule. Try 09:00-18:00 with distinct times.');
    return;
  }
  schedule = range;
  const bind = (id, time, start) => {
    const fire = () => {
      if (unloaded || schedule !== range) return;
      state.autoSchedule = start && !blocked();
      if (state.autoSchedule) range.startedOn = new Date().toDateString();
      syncAwake();
    };
    const opts = { missed: 'skip' };
    if (range.weekdays) {
      // 工作日按开始日计，跨夜时周五的结束事件落在周六。
      const days = !start && range.overnight ? [2, 3, 4, 5, 6] : [1, 2, 3, 4, 5];
      desk.schedule.weekly(id, days, time, fire, opts);
    } else {
      desk.schedule.daily(id, time, fire, opts);
    }
  };
  bind('awake_start', range.start, true);
  bind('awake_end', range.end, false);
  range.startedOn = scheduleStartDay(range);
  state.autoSchedule = !!range.startedOn && !blocked();
}

function configure() {
  if (desk.settings.auto_fullscreen !== '1') state.autoFullscreen = false;
  configureApps();
  configureSchedule();
  syncAwake();
}

function act({ act, text }) {
  if (unloaded) return;
  if (act === 'toggle' || act === 'power' || act === 'toggle_awake') {
    const on = text === '1' ? true : text === '0' ? false : !state.manualEnabled;
    setManual(on);
  } else if (act === 'awake_30m' || act === 'awake_1h') {
    setManual(true, act === 'awake_30m' ? '30m' : '1h');
  } else if (act === 'preset') {
    setManual(state.manualEnabled, presetByLabel(text).key);
  } else if (act === 'cycle_plan') {
    cyclePlan();
  } else if (act === 'refresh') {
    if (hasPendingPlanWrites()) {
      pendingPlanRefresh = true;
      state.loading = true;
      draw(true);
    } else {
      refreshPlans(false);
    }
  } else {
    const match = /^(plan|ac|battery):(\d+)$/.exec(act);
    if (!match) return;
    const plan = state.plans[Number(match[2])];
    if (!plan || !GUID_RE.test(plan.guid)) return;
    const kind = match[1];
    if (kind === 'plan') {
      enqueuePlanSwitch(plan.guid);
    } else if (desk.settings.ac_auto_plan === '1') {
      preferred[kind] = preferred[kind] === plan.guid ? '' : plan.guid;
      desk.storage.set('caffeinePlans', preferred);
      draw(true);
    }
  }
}

function dispose(list) {
  for (const off of list.splice(0)) {
    try { if (typeof off === 'function') off(); } catch {}
  }
}

function unload() {
  if (unloaded) return;
  unloaded = true;
  powerSeq++;
  planRefreshSeq++;
  queuedPlanGuid = '';
  stopTimers();
  cancelSchedule();
  dispose(appDisposers);
  dispose(disposers);
}

if (typeof desk.commands?.register === 'function') {
  for (const [id, title] of [
    ['toggle_awake', t('开关防息屏', 'Toggle Keep Awake')],
    ['awake_30m', t('防息屏 30 分钟', 'Keep Awake 30 min')],
    ['awake_1h', t('防息屏 1 小时', 'Keep Awake 1 hr')],
    ['cycle_plan', t('切换下一个电源计划', 'Cycle Power Plan')],
  ]) {
    disposers.push(desk.commands.register(id, { title }, () => act({ act: id })));
  }
}

if (typeof desk.hints === 'function') {
  try {
    desk.hints('schedule', [
      { label: t('工作日 09:00-18:00', 'Weekdays 09:00-18:00'), value: t('工作日 09:00-18:00', 'weekdays 09:00-18:00') },
      { label: t('每天 09:00-22:00', 'Daily 09:00-22:00'), value: t('每天 09:00-22:00', 'daily 09:00-22:00') },
      { label: t('清空', 'Clear'), value: '' },
    ]);
  } catch {}
}

disposers.push(
  desk.on('act', act),
  desk.on('set', configure),
  desk.on('theme', () => draw(true)),
  desk.on('show', () => {
    state.shown = true;
    readPower();
    refreshPlans(false);
  }),
  desk.on('hide', () => { state.shown = false; }),
  desk.on('power', () => readPower(true)),
  desk.on('system.lock', () => {
    state.locked = true;
    if (desk.settings.stop_on_lock === '1') syncAwake();
  }),
  desk.on('system.unlock', () => { state.locked = false; }),
  desk.on('system.suspend', () => {
    state.suspended = true;
    powerSeq++;
    syncAwake();
  }),
  desk.on('system.resume', () => {
    state.suspended = false;
    powerReady = false;
    stopTimers();
    // 跳过错过的开始事件，同时防止休眠期间漏掉结束事件而一直保持唤醒。
    if (state.autoSchedule && (!schedule || schedule.startedOn !== scheduleStartDay(schedule))) state.autoSchedule = false;
    syncAwake();
    readPower(true);
  }),
  desk.on('fullscreen.changed', isFull => {
    if (desk.settings.auto_fullscreen !== '1') return;
    state.autoFullscreen = isFull && !blocked();
    syncAwake();
  }),
  desk.on('unload', unload),
);

configure();
readPower();
