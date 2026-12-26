// DeskGlaze API 5 (v0.2.3+). Quota Island v0.3.0 — Muelle-aligned AI usage UI & settings.
// No web views, remote JS, user-supplied commands, or credential/session access.
const ZH = desk.lang !== 'en';
const L = (zh, en) => (ZH ? zh : en);
const services = [
  {id:'claude', label:'Claude Code', short:'CL', img:'claude.png',      dark:'#D97757', light:'#C44B23'},
  {id:'codex',  label:'Codex',       short:'CX', img:'codex.png',       imgLight:'codex-light.png', dark:'#74B9FF', light:'#0066B8'},
  {id:'gemini', label:'Antigravity', short:'AG', img:'antigravity.png', dark:'#7C8CFF', light:'#5E3BEE'}
];
const logo = (p, darkSurface) => (darkSurface ? p.img : (p.imgLight || p.img));
const reasons = {
  setup:       L('待接入状态栏', 'Setup statusLine'),
  waiting:     L('等待会话响应', 'Waiting for session'),
  login:       L('请在客户端登录', 'Sign in on CLI'),
  missing:     L('未找到客户端', 'CLI not found'),
  timeout:     L('查询超时', 'Query timed out'),
  unsupported: L('此登录方式不支持', 'Unsupported login'),
  upgrade:     L('需要 agy 1.5.22+', 'Needs agy 1.5.22+'),
  limited:     L('请求受限', 'Rate limited'),
  error:       L('查询失败', 'Query failed'),
  format:      L('数据异常', 'Invalid data'),
  unavailable: L('未报告相应额度', 'Quota unavailable'),
  stale:       L('快照已过期', 'Snapshot stale'),
  expired:     L('已过重置时间', 'Reset passed'),
  absent:      L('未报告此周期', 'Window absent'),
  busy:        L('读取中', 'Loading')
};
const now = () => Math.floor(Date.now() / 1000);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const state = Object.create(null);
const AUTO = 300, MANUAL = 30;
let help = false, shown = false, selectedId = null, redrawTimer;
let screen = null;
const wState = Object.assign({x: 64, y: 108, k: 1, hidden: false}, (desk.storage && desk.storage.get('widget')) || {});
let widgetRefreshBox = null, grab = null;
let lastIsleHits = [], lastPanelHits = [];
for (const p of services) state[p.id] = {sample:{status:'busy'}, busy:false, last:0};

function cfgStr(k, def) {
  const v = desk.settings && desk.settings[k];
  return v !== undefined && v !== '' ? String(v) : def;
}
function cfgBool(k, def) {
  const v = desk.settings && desk.settings[k];
  if (v === undefined || v === '') return def;
  return v !== '0' && v !== false && v !== 'false';
}
function saveWidget() {
  if (desk.storage && typeof desk.storage.set === 'function') {
    desk.storage.set('widget', {x: Math.round(wState.x), y: Math.round(wState.y), k: +wState.k.toFixed(2), hidden: !!wState.hidden});
  }
}
function validWindow(w, ts) {
  if (!w) return {why:'absent'};
  if (w.reset != null && !Number.isSafeInteger(w.reset)) return {why:'format'};
  if (w.reset != null && w.reset <= ts) return {why:'expired'};
  if (Number.isFinite(w.pct) && w.pct >= 0 && w.pct <= 100) return w;
  if (Number.isSafeInteger(w.count) && w.count >= 0) return w;
  return {why:'format'};
}
function view(id, ts) {
  const s = state[id], a = s.sample;
  let why = a.status === 'ok' ? '' : (reasons[a.status] ? a.status : 'error');
  if (!why && (!Number.isSafeInteger(a.at) || a.at > ts + 60)) why = 'format';
  if (!why && ts - a.at > (id === 'claude' ? 1800 : 900)) why = 'stale';
  const h = why ? {why} : validWindow(a.limits?.h, ts);
  const w = why ? {why} : validWindow(a.limits?.w, ts);
  return {h, w, why, at: a.at || s.success, busy: s.busy};
}
// Convert remaining percentage to display percentage (Used vs Remaining)
function metricPct(w, usedMode) {
  if (w.why || w.pct == null) return null;
  return usedMode ? clamp(+(100 - w.pct).toFixed(6), 0, 100) : w.pct;
}
function fmtPct(n, compact) {
  const v = compact ? Math.round(n) : +n.toFixed(n % 1 === 0 ? 0 : 1);
  if (n > 0 && v === 0) return compact ? '<1%' : '<0.1%';
  if (n < 100 && v === 100) return compact ? '>99%' : '>99.9%';
  return v + '%';
}
function amount(w, usedMode, compact=false) {
  if (w.why) return '—';
  const p = metricPct(w, usedMode);
  if (p != null) return fmtPct(p, compact);
  return compact ? '—' : w.count + (ZH ? ' 次' : ' left');
}
function pad(n) { return ('0' + n).slice(-2); }
// Muelle style reset date: "26/12 16:01"
function resetDate(unix) {
  const d = new Date(unix * 1000);
  return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}
function resetLine(w) {
  if (w.why) return reasons[w.why];
  if (!w.reset) return L('重置时间 未知', 'Resets unknown');
  return L('重置时间 ', 'Resets ') + resetDate(w.reset);
}
function updatedAgo(unix, ts) {
  if (!unix) return '';
  const diff = Math.max(0, ts - unix);
  if (diff < 60) return L('刚刚更新', 'Updated just now');
  const m = Math.floor(diff / 60);
  if (m < 60) return L('更新于 ' + m + ' min', 'Updated ' + m + 'm ago');
  const h = Math.floor(m / 60);
  return L('更新于 ' + h + ' h', 'Updated ' + h + 'h ago');
}
function countdown(unix, ts) {
  if (!unix || unix <= ts) return '';
  const m = Math.max(1, Math.round((unix - ts) / 60));
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), rm = m % 60;
  if (d > 0) return d + 'd ' + h + 'h';
  if (h > 0) return h + 'h ' + rm + 'm';
  return rm + 'm';
}
function isHidden(v) {
  return !v.busy && (v.why === 'setup' || v.why === 'missing');
}
function barText(items, usedMode, showPct, showWeekly) {
  if (!showPct) return '';
  const parts = [];
  for (const {p, v} of items) {
    if (isHidden(v) || v.h.why) continue;
    const h = amount(v.h, usedMode, true);
    if (h === '—') continue;
    if (showWeekly && !v.w.why && v.w.pct != null) {
      const w = amount(v.w, usedMode, true).replace('%', '');
      parts.push(h.replace('%', '') + '/' + w);
    } else {
      parts.push(h);
    }
  }
  return parts.join(' · ');
}
function hitTest(hits, rawText) {
  const parts = String(rawText || '').split(',').map(Number);
  if (parts.length < 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) return null;
  const [x, y] = parts;
  for (const h of hits) {
    if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h;
  }
  return null;
}

// Collapsed Dynamic Island pill (official v0.2.3 THIN = 26px centered logical height)
// Supports Muelle's style ("classic" vs "ring"), show_pct, and weekly ring toggles.
function islandPill(active, opts) {
  const ready = active.filter(x => !x.v.h.why && amount(x.v.h, opts.used, true) !== '—');
  if (!ready.length) return null;
  const {style, showPct, showWeekly, used} = opts;
  const ringOnly = style === 'ring';
  const showLogo = !ringOnly;
  const showRing = ringOnly || showWeekly;
  const padX = 12, gap = 14;
  const slotW = (showLogo ? 21 : 0) + (showPct ? 35 : 0) + (showRing ? 18 : 0) + (ringOnly && showPct ? 4 : 0);
  const w = Math.max(52, padX * 2 + ready.length * slotW + (ready.length - 1) * gap);
  const ops = [];
  ready.forEach(({p, v}, i) => {
    const x0 = padX + i * (slotW + gap);
    if (i > 0) ops.push('line ' + (x0 - 7) + ' 7 ' + (x0 - 7) + ' 19 0.8 track');
    let cx = x0;
    const hPct = metricPct(v.h, used);
    const wPct = metricPct(v.w, used);
    if (ringOnly) {
      // Ring style (matches Muelle "圆环"): [colored ring] [42%]
      const rPct = showWeekly && wPct != null ? wPct : hPct;
      ops.push('ring ' + (cx + 8) + ' 13 6.2 2.4 1 track');
      if (rPct > 0) ops.push('ring ' + (cx + 8) + ' 13 6.2 2.4 ' + (rPct / 100).toFixed(4) + ' ' + p.dark);
      cx += 20;
      if (showPct) ops.push('text ' + cx + ' 2.5 35 21 12 l fg ' + amount(v.h, used, true));
    } else {
      // Classic style (matches Muelle Image #2): [Logo] [42%] [weekly ring]
      ops.push('img ' + cx + ' 4.5 17 17 4 ' + p.img);
      cx += 21;
      if (showPct) {
        ops.push('text ' + cx + ' 2.5 35 21 12 l fg ' + amount(v.h, used, true));
        cx += 35;
      }
      if (showWeekly) {
        const rPct = wPct != null ? wPct : hPct;
        ops.push('ring ' + (cx + 8) + ' 13 6.2 2.3 1 track');
        if (rPct > 0) ops.push('ring ' + (cx + 8) + ' 13 6.2 2.3 ' + (rPct / 100).toFixed(4) + ' ' + p.dark);
      }
    }
  });
  return {w, draw: ops};
}

// Muelle Image #3 aligned expanded AI Usage board (unified flat surface, dual 5h + 7d bars, clean hairlines)
function buildBoard(W, theme, active, claudeSetup, pending, wait, ts, usedMode, padOuter=false) {
  // theme: 'island' (native dark island), 'glass' (pure translucent Liquid Glass following system light/dark), 'dark' (explicit dark popup)
  const isDark = theme === 'island' || theme === 'dark' || (theme === 'glass' && desk.dark !== false);
  const explicitDark = theme === 'dark';
  const fg    = explicitDark ? '#F2F4F8' : 'fg';
  const fg2   = explicitDark ? '#8E95A6' : 'fg2';
  const trk   = explicitDark ? '#272B36' : 'track';
  const div   = explicitDark ? '#20242E' : 'track';
  const badge = explicitDark ? '#1D212B' : (theme === 'island' ? '#1E222C' : 'track');
  const pill  = explicitDark ? '#252932' : (theme === 'island' ? '#252932' : 'track');
  const ops = [];
  const hits = [];
  const T = (x, y, w, h, sz, al, c, txt) => ops.push(['text', x, y, w, h, sz, al, c, txt].join(' '));
  const px = padOuter || explicitDark ? 18 : 6;
  const cw = W - px * 2;

  // Header row (matches Muelle Image #3: "AI 用量" left, "刷新" pill right)
  const topY = padOuter || explicitDark ? 14 : 2;
  T(px, topY + 2, 140, 22, 14.5, 'l', fg, L('AI 用量', 'AI Usage'));

  const refW = wait && !pending ? 78 : 60;
  const refX = W - px - refW;
  ops.push('rect ' + refX + ' ' + topY + ' ' + refW + ' 24 12 ' + pill);
  T(refX, topY + 3, refW, 18, 11.5, 'c', pending ? 'accent' : fg, pending ? L('刷新中', 'Busy') : wait ? wait + 's' : L('刷新', 'Refresh'));
  hits.push({act: 'refresh', x: refX, y: topY - 2, w: refW, h: 28});

  if (claudeSetup) {
    const clW = 74;
    const clX = refX - clW - 8;
    ops.push('rect ' + clX + ' ' + topY + ' ' + clW + ' 24 12 ' + pill);
    T(clX, topY + 3, clW, 18, 11, 'c', help ? '#D97757' : fg2, help ? L('收起', 'Hide') : '+ Claude');
    hits.push({act: 'setup', x: clX, y: topY - 2, w: clW, h: 28});
  }

  let y = topY + 36;

  // Compact inline Claude setup note when toggled
  if (help && claudeSetup) {
    ops.push('rect ' + px + ' ' + y + ' ' + cw + ' 40 10 ' + badge);
    ops.push('rect ' + px + ' ' + (y + 8) + ' 3 24 1.5 #D97757');
    T(px + 10, y + 4, cw - 18, 16, 11, 'l', fg, L('Claude Code statusLine 接入（不覆盖原配置）', 'Claude Code statusLine (non-destructive)'));
    T(px + 10, y + 20, cw - 18, 16, 10, 'l', fg2, L('将 claude-status.ps1 接入 statusLine（已有状态栏可加 -Quiet）', 'Pipe into claude-status.ps1 (add -Quiet if chaining)'));
    y += 48;
  }

  if (!active.length) {
    T(px, y + 18, cw, 22, 12.5, 'c', fg2, L('暂未检测到可用额度服务', 'No active quota providers found'));
    y += 60;
  } else {
    const tight = active.length >= 3 || (help && claudeSetup);
    const barH = tight ? 5 : 6;
    const barR = barH / 2;
    active.forEach(({p, v}, idx) => {
      const ink = isDark ? p.dark : p.light;
      const hPct = metricPct(v.h, usedMode);
      const wPct = metricPct(v.w, usedMode);
      const rowTop = y;

      // Row 1: rounded icon badge + Provider Name / "5 h" left, crisp big % / "已使用|剩余" right
      const bsz = tight ? 30 : 34;
      const isz = tight ? 20 : 24;
      const iof = (bsz - isz) / 2;
      ops.push('rect ' + px + ' ' + (y + 2) + ' ' + bsz + ' ' + bsz + ' 9 ' + badge);
      ops.push('img ' + (px + iof) + ' ' + (y + 2 + iof) + ' ' + isz + ' ' + isz + ' 4 ' + logo(p, isDark));

      T(px + bsz + 10, y, cw - bsz - 120, 19, tight ? 13.5 : 14.5, 'l', fg, p.label);
      const sub5h = v.busy ? L('读取中…', 'Loading…') : v.why ? reasons[v.why] : '5 h';
      T(px + bsz + 10, y + (tight ? 17 : 19), cw - bsz - 120, 16, 11.5, 'l', fg2, sub5h);

      T(W - px - 120, y - 2, 120, 26, v.h.count != null ? 16 : (tight ? 19 : 22), 'r', v.h.why ? fg2 : fg, amount(v.h, usedMode, false));
      const metricLbl = v.h.count != null ? L('剩余次数', 'left') : (usedMode ? L('已使用', 'used') : L('剩余', 'left'));
      T(W - px - 120, y + (tight ? 18 : 21), 120, 15, 10.5, 'r', fg2, v.h.why ? '' : metricLbl);

      // Row 2: 5h full-width colored progress bar + right-aligned "重置时间 DD/MM HH:mm"
      const b5y = y + (tight ? 36 : 42);
      ops.push('rect ' + px + ' ' + b5y + ' ' + cw + ' ' + barH + ' ' + barR + ' ' + trk);
      if (hPct > 0) ops.push('rect ' + px + ' ' + b5y + ' ' + Math.max(barH, cw * hPct / 100).toFixed(2) + ' ' + barH + ' ' + barR + ' ' + ink);
      if (!v.why) T(px, b5y + barH + 3, cw, 15, 10.5, 'r', fg2, resetLine(v.h));

      // Subtle inner hairline separating 5h and 7d (matches Muelle Image #3)
      const inLineY = b5y + barH + (tight ? 19 : 22);
      ops.push('line ' + px + ' ' + inLineY + ' ' + (W - px) + ' ' + inLineY + ' 0.8 ' + div);

      // Row 3: "7 d · X%" left, "重置时间 DD/MM HH:mm" right, then 7d full-width colored progress bar
      const wTxtY = inLineY + (tight ? 4 : 6);
      const wLabel = '7 d · ' + amount(v.w, usedMode, true);
      T(px, wTxtY, 130, 16, tight ? 11.5 : 12, 'l', v.w.why ? fg2 : fg, wLabel);
      if (!v.why) T(W - px - 180, wTxtY, 180, 15, 10.5, 'r', fg2, resetLine(v.w));
      const b7y = wTxtY + (tight ? 17 : 19);
      ops.push('rect ' + px + ' ' + b7y + ' ' + cw + ' ' + barH + ' ' + barR + ' ' + trk);
      if (wPct > 0) ops.push('rect ' + px + ' ' + b7y + ' ' + Math.max(barH, cw * wPct / 100).toFixed(2) + ' ' + barH + ' ' + barR + ' ' + ink);

      const blockEnd = b7y + barH;
      hits.push({act: 'pick', id: p.id, x: px, y: rowTop, w: cw, h: blockEnd - rowTop});

      if (idx < active.length - 1) {
        const sepY = blockEnd + (tight ? 8 : 11);
        ops.push('line ' + px + ' ' + sepY + ' ' + (W - px) + ' ' + sepY + ' 0.8 ' + div);
        y = sepY + (tight ? 8 : 11);
      } else {
        y = blockEnd + (tight ? 8 : 12);
      }
    });
  }

  // Bottom centered footer (Muelle Image #3: "更新于 8 min", or selected service countdown)
  const latestAt = active.reduce((m, x) => Math.max(m, x.v.at || 0), 0);
  let foot = pending ? L('正在刷新…', 'Refreshing…') : updatedAgo(latestAt, ts);
  if (selectedId) {
    const sel = active.find(x => x.p.id === selectedId);
    if (sel) {
      const hCd = countdown(sel.v.h.reset, ts), wCd = countdown(sel.v.w.reset, ts);
      const parts = [sel.p.label];
      if (hCd) parts.push('5h ' + L('剩 ', '') + hCd);
      if (wCd) parts.push('7d ' + L('剩 ', '') + wCd);
      foot = parts.join('  ·  ');
    }
  }
  if (foot) {
    T(px, y, cw, 16, 11, 'c', fg2, foot);
    y += 20;
  }

  const totalH = clamp(y + (padOuter || explicitDark ? 8 : 2), 80, 336);
  // Prepend dark matte rounded backdrop only when explicitDark (darkpop=1 on top-bar popup); Liquid Glass widget never paints an opaque cover
  const finalOps = explicitDark
    ? ['rect 0 0 ' + W + ' ' + totalH + ' 18 #101218', ...ops]
    : ops;
  return {h: totalH, ops: finalOps, hits};
}

// Desktop widget (desk.layer API 5): ALWAYS pure Liquid Glass (zero opaque background box) with Muelle dual-bar layout
function drawWidget(active, pending, wait, ts, usedMode) {
  if (typeof desk.layer !== 'function') return;
  const mode = cfgStr('widget', 'desktop');
  if (mode === 'off' || wState.hidden) {
    desk.layer('quota', null);
    widgetRefreshBox = null;
    return;
  }
  const W = 324, k = wState.k;
  const board = buildBoard(W, 'glass', active, false, pending, wait, ts, usedMode, true);
  const scaleOp = (op) => {
    if (k === 1) return op;
    const toks = op.split(' ');
    const tag = toks[0];
    const mul = (idx) => toks[idx] = (+(Number(toks[idx]) * k).toFixed(2));
    if (tag === 'rect' || tag === 'line') { mul(1); mul(2); mul(3); mul(4); mul(5); }
    else if (tag === 'img') { mul(1); mul(2); mul(3); mul(4); mul(5); }
    else if (tag === 'text') { mul(1); mul(2); mul(3); mul(4); mul(5); }
    else if (tag === 'ring') { mul(1); mul(2); mul(3); mul(4); }
    else if (tag === 'icon') { mul(1); mul(2); mul(3); }
    return toks.join(' ');
  };
  const scaledOps = board.ops.map(scaleOp);
  const refHit = board.hits.find(h => h.act === 'refresh');
  widgetRefreshBox = refHit ? {x: refHit.x * k, y: refHit.y * k, w: refHit.w * k, h: refHit.h * k} : null;

  const H = board.h;
  const sw = screen ? screen.w : 1920, sh = screen ? screen.h : 1080;
  wState.x = clamp(wState.x, 8, Math.max(8, sw - W * k - 8));
  wState.y = clamp(wState.y, 38, Math.max(38, sh - H * k - 8));
  const cfg = {x: wState.x, y: wState.y, w: W * k, h: H * k, glass: 22 * k, draw: scaledOps};
  if (mode === 'desktop') cfg.level = 'desktop';
  desk.layer('quota', cfg);
}

function updateMenu() {
  if (typeof desk.menu !== 'function') return;
  const mode = cfgStr('widget', 'desktop');
  const menu = [{text: L('立即刷新', 'Refresh now'), icon: 'E72C', act: 'refresh'}];
  if (mode !== 'off') {
    menu.push({sep: true});
    menu.push({text: wState.hidden ? L('显示桌面组件', 'Show desktop widget') : L('隐藏桌面组件', 'Hide desktop widget'), icon: 'E7B3', act: 'toggle_widget'});
    menu.push({text: L('重置组件位置与大小', 'Reset widget position'), icon: 'E777', act: 'reset_widget'});
  }
  desk.menu(menu);
}

function draw() {
  const ts = now(), items = services.map(p => ({p, v: view(p.id, ts)}));
  const where = cfgStr('where', 'island');
  const style = cfgStr('style', 'classic');
  const showPct = cfgBool('show_pct', true);
  const showWeekly = cfgBool('weekly', true);
  const usedMode = cfgStr('metric', 'used') !== 'remain';
  const darkPop = cfgBool('darkpop', true);

  const useIsland = where === 'island' || where === 'passive' || where === 'both';
  const useBar = where === 'bar' || where === 'both';
  const top = barText(items, usedMode, showPct, showWeekly);

  if (useBar) desk.bar(top ? {icon:'E945', text:top} : {icon:'E945'});
  else desk.bar(null);

  const active = items.filter(x => !isHidden(x.v));
  const claudeSetup = items[0].v.why === 'setup';
  const pending = items.some(x => x.v.busy);
  const wait = Math.max(0, ...services.map(p => state[p.id].last + MANUAL - ts));
  if (selectedId && !active.some(x => x.p.id === selectedId)) selectedId = null;

  if (useIsland) {
    const pill = islandPill(active, {style, showPct, showWeekly, used: usedMode});
    const latestAt = active.reduce((m, x) => Math.max(m, x.v.at || 0), 0);
    const sub = pending ? L('正在刷新…', 'Refreshing…') : updatedAgo(latestAt, ts) || L('AI 用量', 'AI Usage');
    const isle = {
      text: top || L('AI 用量', 'AI Usage'),
      sub,
      icon: 'E945',
      level: where === 'passive' ? 'passive' : 'active',
      bare: true
    };
    if (pill) {
      isle.w = pill.w;
      isle.draw = pill.draw;
    } else {
      const withPct = active.filter(x => x.v.h.pct != null);
      let pick = null;
      for (const x of withPct) {
        const cur = metricPct(x.v.h, usedMode);
        if (!pick || (usedMode ? cur > metricPct(pick.v.h, usedMode) : cur < metricPct(pick.v.h, usedMode))) pick = x;
      }
      if (pick) { isle.value = Math.round(metricPct(pick.v.h, usedMode)); isle.color = pick.p.dark; }
    }
    desk.island(isle);
  } else if (typeof desk.island === 'function') {
    desk.island(null);
  }

  const boardW = useIsland && !useBar ? 460 : 344;
  const boardTheme = useIsland && !useBar ? 'island' : (darkPop ? 'dark' : 'glass');
  const board = buildBoard(boardW, boardTheme, active, claudeSetup, pending, wait, ts, usedMode, false);
  if (useIsland && !useBar) lastIsleHits = board.hits;
  else lastPanelHits = board.hits;
  desk.panel([{tag:'canvas', w: boardW, size: board.h, act: useIsland && !useBar ? 'isle_tap' : 'panel_tap', draw: board.ops}]);

  drawWidget(active, pending, wait, ts, usedMode);
  updateMenu();

  clearTimeout(redrawTimer);
  const times = active.flatMap(x => [x.v.h.reset, x.v.w.reset]).filter(n => n > ts);
  const next = Math.min((shown || (cfgStr('widget', 'desktop') !== 'off' && !wState.hidden)) && wait && !pending ? 1 : 30, ...times.map(n => n - ts));
  redrawTimer = setTimeout(draw, Math.max(1, next) * 1000);
}

function failureKind(msg) {
  const s = String(msg || '');
  if (/api[ _-]?key|not supported|unavailable for/i.test(s)) return 'unsupported';
  if (/not logged|not signed|sign.?in|login|log.?in|unauthori[zs]ed|unauthenticated|authenticat|401|credentials/i.test(s)) return 'login';
  if (/429|too many requests/i.test(s)) return 'limited';
  if (/timeout|timed out/i.test(s)) return 'timeout';
  return 'error';
}
function parseReset(time) {
  if (time == null) return null;
  if (typeof time === 'number') return Number.isSafeInteger(time) && time >= 1e8 && time < 1e11 ? time : null;
  if (typeof time === 'string') {
    if (/^\d{9,11}$/.test(time)) return Number(time);
    if (/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(time)) {
      const ms = Date.parse(time);
      if (Number.isFinite(ms)) return Math.floor(ms / 1000);
    }
  }
  return null;
}
function makeLimit(val, reset, kind) {
  const at = parseReset(reset);
  if (reset != null && at == null) return null;
  if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) return null;
  if (kind === 'count') {
    if (val > 999999999 || val !== Math.floor(val)) return null;
    return {count: val, reset: at};
  }
  if (kind === 'fraction' && val <= 1) return {pct: +(100 * val).toFixed(6), reset: at};
  return null;
}
function convertGemini(report) {
  if (!report || typeof report !== 'object') return null;
  if (report.command && report.command.name !== 'usage') return null;
  const groups = report.command ? report.command.data && report.command.data.groups : report.groups;
  if (!Array.isArray(groups)) return null;
  const found = [];
  for (const g of groups) {
    if (!g || g.disabled || /claude|gpt/i.test(g.name || '')) continue;
    const buckets = Array.isArray(g.buckets) ? g.buckets : [];
    const common = /^gemini(?: models?| 模型)?$/i.test(g.name || '');
    if (!common && !buckets.some(b => b && /^gemini-(?:weekly|5h)$/.test(b.id || ''))) continue;
    const limits = {};
    let dup = false;
    for (const b of buckets) {
      if (!b || b.disabled || /^(?:3p|claude|gpt)-/.test(b.id || '')) continue;
      const win = String(b.window || '');
      const key = /^(?:5h|five[_ -]?hour|5[_ -]?hour)$/i.test(win) ? 'h'
        : /^(?:weekly|7d|seven[_ -]?day)$/i.test(win) ? 'w' : '';
      if (!key) continue;
      const fraction = b.remaining_fraction !== undefined ? b.remaining_fraction
        : b.remainingFraction !== undefined ? b.remainingFraction
        : b.remaining && b.remaining.remainingFraction;
      const count = b.remaining_amount !== undefined ? b.remaining_amount : b.remainingAmount;
      const reset = b.reset_time !== undefined ? b.reset_time : b.resetTime;
      const v = fraction != null ? makeLimit(fraction, reset, 'fraction') : makeLimit(count, reset, 'count');
      if (v) {
        if (limits[key]) { dup = true; break; }
        limits[key] = v;
      }
    }
    if (dup) return null;
    if (limits.h || limits.w) found.push(limits);
  }
  return found.length === 1 ? found[0] : null;
}
function agyCmd(args) {
  const env = 'set NoDefaultCurrentDirectoryInExePath=1&set AGY_CLI_DISABLE_AUTO_UPDATE=true&set NO_BROWSER=1&set BROWSER=none&set CI=1&set NO_COLOR=1&cd /d "%SystemRoot%"';
  const fixed = '"%LOCALAPPDATA%\\agy\\bin\\agy.exe"';
  return 'cmd.exe /d /c "' + env + '&if exist ' + fixed + ' (' + fixed + ' ' + args + ' <nul 2>&1 || echo __QUOTA_EXIT__) else (where /q agy.exe && (agy.exe ' + args + ' <nul 2>&1 || echo __QUOTA_EXIT__) || echo __QUOTA_MISSING__)&exit /b 0"';
}
async function readGemini() {
  const vRaw = String(await desk.run(agyCmd('--version'), {timeout: 5}) || '').trim();
  if (vRaw === '__QUOTA_MISSING__') return {status: 'missing'};
  if (/(?:^|\r?\n)__QUOTA_EXIT__$/.test(vRaw)) return {status: failureKind(vRaw)};
  const m = /(?:^|[^\d])(\d+)\.(\d+)\.(\d+)/.exec(vRaw);
  if (!m) return {status: 'upgrade'};
  const maj = +m[1], min = +m[2], pat = +m[3];
  if (maj < 1 || (maj === 1 && (min < 5 || (min === 5 && pat < 22)))) return {status: 'upgrade'};
  const uRaw = String(await desk.run(agyCmd('usage --json'), {timeout: 22}) || '').trim();
  if (uRaw === '__QUOTA_MISSING__') return {status: 'missing'};
  if (/(?:^|\r?\n)__QUOTA_EXIT__$/.test(uRaw)) return {status: failureKind(uRaw)};
  if (uRaw.length > 1048576) return {status: 'format'};
  let r;
  try { r = JSON.parse(uRaw); } catch (_) { return {status: failureKind(uRaw)}; }
  if (!r || r.error || (typeof r.status === 'string' && /fail|error/i.test(r.status))) {
    return {status: failureKind(uRaw)};
  }
  const limits = convertGemini(r);
  return limits ? {status: 'ok', at: now(), limits} : {status: 'unavailable'};
}
async function read(p, pause) {
  const s = state[p.id], ts = now();
  if (s.busy || (ts >= s.last && ts - s.last < pause)) return;
  s.busy = true; s.last = ts;
  try {
    let a;
    if (p.id === 'gemini') {
      a = await readGemini();
    } else {
      const result = await desk.run('powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "{dir}\\read.ps1" -Provider ' + p.id, {timeout: 22});
      a = JSON.parse(result.trim());
    }
    if (!a || typeof a.status !== 'string') throw new Error('invalid response');
    s.sample = a;
    if (a.status === 'ok') s.success = a.at;
  } catch (e) { s.sample = {status: failureKind(e && e.message ? e.message : e)}; }
  finally { s.busy = false; draw(); }
}
function refresh(pause) {
  for (const p of services) read(p, pause);
  draw();
}

function handleTap(hits, text) {
  const h = hitTest(hits, text);
  if (!h) return;
  if (h.act === 'refresh') refresh(MANUAL);
  else if (h.act === 'setup') { help = !help; draw(); }
  else if (h.act === 'pick') { selectedId = selectedId === h.id ? null : h.id; draw(); }
}

desk.on('act', ({act, text}) => {
  if (act === 'refresh') refresh(MANUAL);
  else if (act === 'setup') { help = !help; draw(); }
  else if (act === 'isle_tap') handleTap(lastIsleHits, text);
  else if (act === 'panel_tap') handleTap(lastPanelHits, text);
  else if (act === 'toggle_widget') { wState.hidden = !wState.hidden; saveWidget(); draw(); }
  else if (act === 'reset_widget') { wState.x = 64; wState.y = 108; wState.k = 1; wState.hidden = false; saveWidget(); draw(); }
});

desk.on('layer', e => {
  if (e.name !== 'quota') return;
  if (e.type === 'wheel') {
    wState.k = clamp(wState.k + e.delta * 0.08, 0.75, 1.5);
    saveWidget();
    return draw();
  }
  if (e.button !== 0) return;
  if (e.type === 'down') {
    grab = {dx: e.x - wState.x, dy: e.y - wState.y, sx: e.x, sy: e.y, moved: false};
  }
  if (e.type === 'move' && grab) {
    if (Math.hypot(e.x - grab.sx, e.y - grab.sy) > 5) grab.moved = true;
    if (grab.moved) {
      wState.x = e.x - grab.dx;
      wState.y = e.y - grab.dy;
      desk.layer('quota', {x: wState.x, y: wState.y});
    }
  }
  if (e.type === 'up' && grab) {
    const wasMoved = grab.moved;
    const lx = e.x - wState.x, ly = e.y - wState.y;
    grab = null;
    if (wasMoved) {
      saveWidget();
      draw();
    } else if (widgetRefreshBox && lx >= widgetRefreshBox.x && lx <= widgetRefreshBox.x + widgetRefreshBox.w && ly >= widgetRefreshBox.y && ly <= widgetRefreshBox.y + widgetRefreshBox.h) {
      refresh(MANUAL);
    }
  }
});

desk.on('space', v => {
  const was = screen;
  screen = v;
  if (!was || was.w !== v.w || was.h !== v.h) draw();
});
desk.on('show', () => { shown = true; refresh(120); });
desk.on('hide', () => { shown = false; help = false; selectedId = null; draw(); });
desk.on('theme', draw);
desk.on('set', draw);
setInterval(() => refresh(MANUAL), AUTO * 1000);
refresh(0);
