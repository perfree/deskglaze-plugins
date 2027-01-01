// 音乐律动（原音频可视化）：基于 DeskGlaze API 12 的动态按需 4096 点 RFFT（最高 256 频段）与紧凑批量画布原语（bars/rbars/mgrid/curveu）。
// v6 极限性能版：每组件单条紧凑指令 + 12-bit URL-safe Base64 数值流（零坐标重复、零色标重复、零冗余 HWND）。
(() => {
const REQUIRED_API = 12;
const hostOk =
  (desk.api === undefined || Number(desk.api) >= REQUIRED_API) &&
  typeof desk.media?.onSpectrum === 'function' &&
  desk.media.onSpectrum.length >= 2 &&
  typeof desk.layer === 'function';
if (!hostOk) {
  const isZh = desk.lang === 'zh';
  const msg = isZh
    ? '当前 DeskGlaze 版本不支持此插件，请升级到支持 API 12 的版本（0.3.0+）'
    : 'This DeskGlaze version does not support this plugin (requires API 12 / 0.3.0+)';
  desk.bar?.({ text: isZh ? '需升级' : 'Outdated', icon: 'E7BA' });
  desk.panel?.([
    { tag: 'title', text: isZh ? '音乐律动' : 'Music Rhythm', right: 'API 12+' },
    { tag: 'text', text: msg },
  ]);
  return;
}

const BANDS = 256;
const WAVE_N = 128;
const MAX_PARTICLES = 96;
const SNAP_DIST = 14;
const STACK_GAP = 12;

const WIDGETS = [
  { id: 'line', zh: '渐变曲线', en: 'Gradient Curve', w: 520, h: 120, wide: true, glass: -1 },
  { id: 'mirror', zh: '发光镜像柱', en: 'Mirror Bars', w: 520, h: 124, wide: true, glass: -1 },
  { id: 'vinyl', zh: '旋转黑胶环', en: 'Vinyl Ring', w: 260, h: 260, wide: false, glass: -1 },
  { id: 'layers', zh: '三层发光波形', en: 'Layered Wave', w: 520, h: 138, wide: true, glass: -1 },
  { id: 'pill', zh: '胶囊宽音柱', en: 'Glass Pill Bars', w: 460, h: 102, wide: true, glass: 32 },
  { id: 'matrix', zh: '点阵律动', en: 'LED Matrix', w: 480, h: 112, wide: true, glass: -1 },
  { id: 'particles', zh: '低音粒子喷发', en: 'Bass Particles', w: 520, h: 148, wide: true, glass: -1 },
];
const WIDGET_MAP = new Map(WIDGETS.map(w => [w.id, w]));
const OPT_KEYS = new Set(['click_through', 'auto_tune']);

const DENSITY = {
  low: { mirror: 32, pill: 16, vinyl: 48, cols: 20, rows: 8, curvePts: 64, layerPts: 64 },
  mid: { mirror: 64, pill: 24, vinyl: 64, cols: 28, rows: 8, curvePts: 80, layerPts: 72 },
  high: { mirror: 96, pill: 32, vinyl: 80, cols: 36, rows: 9, curvePts: 96, layerPts: 84 },
  ultra: { mirror: 128, pill: 48, vinyl: 96, cols: 48, rows: 10, curvePts: 112, layerPts: 96 },
  max: { mirror: 256, pill: 64, vinyl: 128, cols: 56, rows: 12, curvePts: 128, layerPts: 112 },
};

const PALETTES = {
  cyber: ['#FF2E97', '#9B51E0', '#4A90E2', '#38D3F5'],
  neon: ['#9B6BFF', '#7E57FF', '#5878FF', '#3AB8FF'],
  sunset: ['#FF5E62', '#FF9966', '#D946EF', '#6366F1'],
};

const ALPHA_HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0').toUpperCase());
const TILT_FRAC = Float32Array.from({ length: BANDS }, (_, i) => i / (BANDS - 1));
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const B64_PAIR = Array.from({ length: 4096 }, (_, q) => B64[(q >> 6) & 63] + B64[q & 63]);

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const n1 = v => Math.round(v * 10) / 10;
const n2 = v => Math.round(v * 100) / 100;
const zh = () => desk.lang === 'zh';
const tr = (a, b) => (zh() ? a : b);
const optBool = (k, d) => (desk.settings[k] === undefined ? d : desk.settings[k] === '1' || desk.settings[k] === true);
const optNum = (k, d) => { const x = Number(desk.settings[k]); return Number.isFinite(x) ? x : d; };
const hexOk = s => (typeof s === 'string' && /^#[0-9A-Fa-f]{6}$/.test(s.trim()) ? s.trim().toUpperCase() : null);

function encU12(src, n, signed = false) {
  let s = '';
  if (signed) {
    for (let i = 0; i < n; i++) {
      const v = clamp(src[i], -1, 1) * 0.5 + 0.5;
      s += B64_PAIR[(v * 4095 + 0.5) | 0];
    }
  } else {
    for (let i = 0; i < n; i++) {
      const v = clamp(src[i], 0, 1);
      s += B64_PAIR[(v * 4095 + 0.5) | 0];
    }
  }
  return s;
}

function hexToRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgbToHex(r, g, b) {
  return `#${ALPHA_HEX[clamp(Math.round(r), 0, 255)]}${ALPHA_HEX[clamp(Math.round(g), 0, 255)]}${ALPHA_HEX[clamp(Math.round(b), 0, 255)]}`;
}
function withAlpha(hex, a) {
  const idx = clamp(Math.round(a * 255), 0, 255);
  return hex.startsWith('#') && hex.length === 7 ? `${hex}${ALPHA_HEX[idx]}` : `${hex}@${n2(clamp(a, 0, 1))}`;
}
function mixHex(a, b, t) {
  const [r1, g1, b1] = hexToRgb(a), [r2, g2, b2] = hexToRgb(b);
  return rgbToHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}
function sampleColors(stops, t) {
  const u = clamp(t, 0, 1);
  if (stops.length === 1) return stops[0];
  const f = u * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(f));
  return mixHex(stops[i], stops[i + 1], f - i);
}
function lighten(hex, amt) { return mixHex(hex, '#FFFFFF', clamp(amt, 0, 1)); }
function darken(hex, amt) { return mixHex(hex, '#18142C', clamp(amt, 0, 1)); }
function solidPaint(stops, t, a = 1) {
  if (!stops) return a >= 0.999 ? 'accent' : `accent@${n2(clamp(a, 0, 1))}`;
  const c = sampleColors(stops, t);
  return a >= 0.999 ? c : withAlpha(c, a);
}
function gradPaint(deg, stops, alpha = 1) {
  if (!stops) return alpha >= 0.999 ? 'accent' : `accent@${n2(clamp(alpha, 0, 1))}`;
  const cols = stops.map(c => (alpha >= 0.999 ? c : withAlpha(c, alpha)));
  return `g(${deg},${cols.join(',')})`;
}

// 运行态
let space = { w: 1920, h: 1080, bar: null, dock: null };
let spaceKey = '';
let media = { title: '', artist: '', playing: false, hasCover: false, tone: '' };
let positions = desk.storage.get('pos', {}) || {};
let drag = null;
let mounted = new Set();
let covered = new Map();
let settledWidgets = new Set();
let offSpec = null;
let subKey = '';
let layoutKey = '';
let lastFrameAt = 0;
let idleSettled = true;
let vinylDeg = 0;
let prevBass = 0;
let kickCool = 0;
let particles = [];
let lastPartSize = null;
let lastCols = 0;
let lastWaveSub = false;
let palCache = { key: '', data: null };
let themeRev = 0;
const geom = {
  mirror: { key: '', n: 0, prefix: '' },
  pill: { key: '', n: 0, prefix: '' },
  line: { key: '', n: 0, prefixSpec: '', prefixWave: '' },
  layers: { key: '', n: 0, bg: '', pBack: '', pMid: '', pFront: '', base: '' },
  vinyl: { key: '', half: 0, prefix: '', staticTail: '', cx: 0, cy: 0, coverR: 0, sc: 1 },
  matrix: { key: '', cols: 0, prefix: '' },
};

// 预分配缓冲（热路径零数组分配）
const cur = new Float32Array(BANDS);
const env1 = new Float32Array(BANDS);
const env2 = new Float32Array(BANDS);
const prevRaw = new Float32Array(BANDS);
const waveCur = new Float32Array(WAVE_N);
const matrixPeak = new Float32Array(64);
const dsMirror = new Float32Array(256);
const dsPill = new Float32Array(64);
const dsVinyl = new Float32Array(64);
const dsMatrix = new Float32Array(64);
const smCurve = new Float32Array(128);
const smLayer = new Float32Array(112);

let bassCur = 0, peakCur = 0, frameMaxDelta = 1, energyActive = false;

// 智能自适应状态
let autoRms = 0.25;
let autoPeak = 0.65;
let autoClip = 0;
let autoFlux = 0.04;
let autoGain = 1.0;
let autoSmoothBias = 0;
let autoTilt = 0.22;
let rawBassPrev = 0;
let autoSeeded = false;

function resetAutoState() {
  autoRms = 0.25;
  autoPeak = 0.65;
  autoClip = 0;
  autoFlux = 0.04;
  autoGain = 1.0;
  autoSmoothBias = 0;
  autoTilt = 0.22;
  rawBassPrev = 0;
  autoSeeded = false;
  prevRaw.fill(0);
}

function softKnee(x) {
  return x <= 0.82 ? x : 0.82 + 0.18 * Math.tanh((x - 0.82) / 0.18);
}

function getDensityKey() { return DENSITY[desk.settings.density] ? desk.settings.density : 'high'; }
function getDensity() { return DENSITY[getDensityKey()]; }
function getPaletteStops() {
  const mode = desk.settings.palette || 'cyber';
  if (PALETTES[mode]) return PALETTES[mode];
  if (mode === 'custom') {
    const a = hexOk(desk.settings.c1) || '#FF2E97';
    const b = hexOk(desk.settings.c2) || '#38D3F5';
    return [a, mixHex(a, b, 0.5), b];
  }
  if (mode === 'album' && hexOk(media.tone)) {
    const base = hexOk(media.tone);
    return [lighten(base, 0.25), base, darken(base, 0.22)];
  }
  return null;
}

function getPal() {
  const mode = desk.settings.palette || 'cyber';
  const densKey = getDensityKey();
  const c1 = mode === 'custom' ? (hexOk(desk.settings.c1) || '#FF2E97') : '';
  const c2 = mode === 'custom' ? (hexOk(desk.settings.c2) || '#38D3F5') : '';
  const tone = mode === 'album' ? (hexOk(media.tone) || '') : '';
  const key = `${mode}|${densKey}|${c1}|${c2}|${tone}|${themeRev}`;
  if (palCache.key === key && palCache.data) return palCache.data;

  const stops = getPaletteStops();
  const particleColors = new Array(64);
  for (let i = 0; i < 64; i++) particleColors[i] = stops ? sampleColors(stops, i / 63) : 'accent';
  const fillColor = stops ? sampleColors(stops, 0.35) : '#8B5CF6';
  const data = {
    key,
    stops,
    mirrorPaint: gradPaint(0, stops, 1),
    vinylPaint: gradPaint(0, stops, 0.94),
    matrixPaint: gradPaint(0, stops, 0.95),
    matrixPeakPaint: solidPaint(stops, 0.05, 0.95),
    particleColors,
    partBar: gradPaint(0, stops, 1),
    lineStroke: stops ? gradPaint(0, stops, 1) : 'g(0,accent@1,accent@1)',
    lineBase: solidPaint(stops, 0.5, 0.14),
    layerBack: solidPaint(stops, 0.95, 0.38),
    layerMid: solidPaint(stops, 0.62, 0.62),
    layerStroke: stops ? gradPaint(0, stops.slice(0, 3), 1) : 'g(0,accent@1,accent@1)',
    layerFill: stops
      ? `g(90,${withAlpha(fillColor, 0.44)},${withAlpha(darken(fillColor, 0.55), 0.08)})`
      : 'g(90,accent@0.42,accent@0.06)',
    layerBase: solidPaint(stops, 0.45, 0.42),
    pillPaint: stops ? `g(90,${stops[0]},${stops[stops.length - 1]})` : 'g(90,accent@1,accent@0.55)',
    vinylLabel: stops ? darken(sampleColors(stops, 0.35), 0.35) : 'accent@0.65',
  };
  palCache = { key, data };
  return data;
}

function widgetEnabled(id) { return optBool(`on_${id}`, id === 'mirror'); }
function activeWidgets() { return WIDGETS.filter(w => widgetEnabled(w.id)); }
function widgetScale() { return clamp(optNum('scale', 1), 0.6, 1.8); }
function widthPct() { return clamp(optNum('width_pct', 60), 20, 100); }
function widgetLevel() { return desk.settings.level === 'top' ? undefined : 'desktop'; }
function anchorMode() { return desk.settings.anchor || 'free'; }
function clickThrough() { return optBool('click_through', false); }
function autoTuneOn() { return optBool('auto_tune', true); }

function safeLeft() {
  return space.dock?.pos === 1 ? space.dock.x + space.dock.w + 8 : 0;
}
function safeRight() {
  const sw = space.w || 1920;
  return space.dock?.pos === 2 ? Math.max(safeLeft() + 120, space.dock.x - 8) : sw;
}
function safeTop() {
  let y = 12;
  if (space.bar && !space.bar.low) y = Math.max(y, space.bar.y + space.bar.h + 8);
  if (space.dock?.pos === 3) y = Math.max(y, space.dock.y + space.dock.h + 8);
  return y;
}
function safeBottom() {
  let y = (space.h || 1080) - 12;
  if (space.dock?.pos === 0) y = Math.min(y, space.dock.y - 8);
  if (space.bar?.low) y = Math.min(y, space.bar.y - 8);
  return Math.max(safeTop() + 64, y);
}

function widgetSize(meta) {
  const s = widgetScale();
  const sw = space.w || 1920, sh = space.h || 1080;
  if (!meta.wide) {
    const d = Math.round(clamp(meta.w * s, 120, Math.min(sw, sh) * 0.85));
    return { w: d, h: d };
  }
  const pct = widthPct();
  const availW = Math.max(220, safeRight() - safeLeft());
  const w = pct >= 99.5 ? availW : Math.round(clamp(availW * (pct / 100), 220, availW));
  const h = Math.round(clamp(meta.h * s, 64, sh * 0.6));
  return { w, h };
}

function anchorPos(meta, w, h) {
  const sl = safeLeft(), sr = safeRight(), sh = space.h || 1080;
  const cx = widthPct() >= 99.5 && meta.wide ? sl : Math.round(sl + (sr - sl - w) / 2);
  const mode = anchorMode();
  if (mode === 'bottom') return { x: cx, y: Math.max(safeTop(), safeBottom() - h) };
  if (mode === 'center') return { x: cx, y: Math.round((sh - h) / 2) };
  if (mode === 'top') return { x: cx, y: safeTop() };
  return null;
}

function defaultPos(id, w, h) {
  const sl = safeLeft(), sr = safeRight(), sh = space.h || 1080;
  const availW = sr - sl;
  const cx = Math.round(sl + (availW - w) / 2);
  const bot = safeBottom();
  const map = {
    line: [cx, bot - h - 18],
    mirror: [cx, bot - h - 10],
    vinyl: [Math.round(sl + availW * 0.10), Math.round(sh * 0.56)],
    layers: [cx, Math.round(sh * 0.50)],
    pill: [cx, bot - h - 14],
    matrix: [Math.round(sr - w - 32), bot - h - 14],
    particles: [cx, Math.round(sh * 0.34)],
  };
  const [x, y] = map[id] || [cx, bot - h - 14];
  return { x: clamp(x, sl, Math.max(sl, sr - w)), y: clamp(y, 0, Math.max(0, sh - h)) };
}

function getPos(meta) {
  const sl = safeLeft(), sr = safeRight(), sh = space.h || 1080;
  const { w, h } = widgetSize(meta);
  const ap = anchorPos(meta, w, h);
  if (ap) return ap;
  const p = positions[meta.id];
  const x = meta.wide && widthPct() >= 99.5 ? sl : (p && Number.isFinite(p.x) ? p.x : defaultPos(meta.id, w, h).x);
  const y = p && Number.isFinite(p.y) ? p.y : defaultPos(meta.id, w, h).y;
  return { x: clamp(x, sl, Math.max(sl, sr - w)), y: clamp(y, 0, Math.max(0, sh - h)) };
}

function setPosLocal(id, x, y) {
  positions[id] = { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
}
function savePos(id, x, y) {
  setPosLocal(id, x, y);
  desk.storage.set('pos', positions);
}
function saveAllPos() {
  desk.storage.set('pos', positions);
}

function snapRect(id, x, y, w, h) {
  const sw = space.w || 1920, sh = space.h || 1080;
  const sl = safeLeft(), sr = safeRight(), top = safeTop(), bot = safeBottom();
  const xTargets = [0, sl, sl + (sr - sl - w) / 2, sr - w, sw - w];
  const yTargets = [0, top, (sh - h) / 2, bot - h, sh - h];
  for (const other of activeWidgets()) {
    if (other.id === id) continue;
    const os = widgetSize(other), op = getPos(other);
    xTargets.push(op.x, op.x + os.w - w, op.x + (os.w - w) / 2, op.x + os.w + STACK_GAP, op.x - w - STACK_GAP);
    yTargets.push(op.y, op.y + os.h - h, op.y + (os.h - h) / 2, op.y + os.h + STACK_GAP, op.y - h - STACK_GAP);
  }
  const snapAxis = (val, list) => {
    let best = val, dist = SNAP_DIST;
    for (const t of list) {
      const d = Math.abs(t - val);
      if (d <= dist) { best = t; dist = d; }
    }
    return best;
  };
  return {
    x: clamp(snapAxis(x, xTargets), sl, Math.max(sl, sr - w)),
    y: clamp(snapAxis(y, yTargets), 0, Math.max(0, sh - h)),
  };
}

function autoArrange(mode) {
  const active = activeWidgets();
  if (!active.length) return;
  const sl = safeLeft(), sr = safeRight(), sh = space.h || 1080;
  const top = safeTop(), bot = safeBottom();
  const availH = Math.max(64, bot - top);

  const stackY = (list, fromBottom) => {
    const total = list.reduce((s, m) => s + widgetSize(m).h, 0);
    const maxGap = list.length > 1 ? Math.floor((availH - total) / (list.length - 1)) : STACK_GAP;
    const gap = clamp(maxGap, 2, STACK_GAP);
    let y = fromBottom ? bot : top;
    const items = fromBottom ? list.slice().reverse() : list;
    for (const m of items) {
      const { w, h } = widgetSize(m);
      if (fromBottom) {
        y -= h;
        setPosLocal(m.id, Math.round(sl + (sr - sl - w) / 2), clamp(y, top, Math.max(top, bot - h)));
        y -= gap;
      } else {
        setPosLocal(m.id, Math.round(sl + (sr - sl - w) / 2), clamp(y, top, Math.max(top, bot - h)));
        y += h + gap;
      }
    }
  };

  if (mode === 'centerX') {
    for (const m of active) {
      const { w } = widgetSize(m), p = getPos(m);
      setPosLocal(m.id, Math.round(sl + (sr - sl - w) / 2), p.y);
    }
  } else if (mode === 'centerY') {
    for (const m of active) {
      const { h } = widgetSize(m), p = getPos(m);
      setPosLocal(m.id, p.x, Math.round((sh - h) / 2));
    }
  } else if (mode === 'dockBottom') {
    stackY(active.filter(x => x.wide), true);
    for (const m of active.filter(x => !x.wide)) {
      const { h } = widgetSize(m);
      setPosLocal(m.id, sl + 32, Math.max(top, bot - h - 12));
    }
  } else if (mode === 'barTop') {
    stackY(active.filter(x => x.wide), false);
    for (const m of active.filter(x => !x.wide)) {
      setPosLocal(m.id, sl + 32, top);
    }
  } else if (mode === 'tidy') {
    stackY(active.filter(x => x.wide), true);
    const round = active.filter(x => !x.wide);
    for (let i = 0; i < round.length; i++) {
      const { w, h } = widgetSize(round[i]);
      const x = i % 2 === 0 ? sl + 32 : Math.max(sl, sr - w - 32);
      setPosLocal(round[i].id, x, Math.round((sh - h) / 2));
    }
  }
  desk.settings.anchor = 'free';
  desk.set('anchor', 'free');
  saveAllPos();
  settledWidgets.clear();
  syncSub(true);
}

function downsampleInto(src, dst, n) {
  const len = src.length;
  for (let i = 0; i < n; i++) {
    const a = (i * len) / n, b = ((i + 1) * len) / n;
    const i0 = Math.floor(a), i1 = Math.min(len - 1, Math.ceil(b) - 1);
    let m = 0;
    for (let k = i0; k <= i1; k++) if (src[k] > m) m = src[k];
    dst[i] = m;
  }
  return dst;
}

function sampleCurveInto(src, dst, outCount, minV, maxV) {
  const n = src.length;
  if (outCount === n) {
    for (let i = 0; i < n; i++) dst[i] = clamp(src[i], minV, maxV);
    return dst;
  }
  if (n < 2) {
    for (let i = 0; i < outCount; i++) dst[i] = 0;
    return dst;
  }
  const scale = (n - 1) / (outCount - 1);
  for (let i = 0; i < outCount; i++) {
    const pos = i * scale;
    const idx = Math.floor(pos);
    const t = pos - idx;
    const p0 = src[idx > 0 ? idx - 1 : 0];
    const p1 = src[idx];
    const p2 = src[idx + 1 < n ? idx + 1 : n - 1];
    const p3 = src[idx + 2 < n ? idx + 2 : n - 1];
    const t2 = t * t, t3 = t2 * t;
    dst[i] = clamp(
      0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3),
      minV,
      maxV,
    );
  }
  return dst;
}

// 1. 渐变曲线（单条 curveu：省略所有 X 坐标）
function drawLine(w, h, pal) {
  const n = getDensity().curvePts;
  const fullSpan = w >= safeRight() - safeLeft() - 2;
  const key = `${w}|${h}|${n}|${fullSpan ? 1 : 0}|${pal.key}`;
  const g = geom.line;
  if (g.key !== key) {
    const padX = fullSpan ? 0 : 8;
    const span = Math.max(10, w - padX * 2);
    const step = span / (n - 1);
    const baseY = h - 14, midY = h * 0.5;
    g.key = key; g.n = n;
    g.prefixSpec = `line ${n1(padX)} ${n1(baseY)} ${n1(w - padX)} ${n1(baseY)} 1 ${pal.lineBase} round;curveu 2.6 ${n1(padX)} ${step.toFixed(3)} ${n1(baseY)} ${n1(h - 26)} 0.92 6 ${pal.lineStroke} none 0 `;
    g.prefixWave = `line ${n1(padX)} ${n1(midY)} ${n1(w - padX)} ${n1(midY)} 1 ${pal.lineBase} round;curveu 2.6 ${n1(padX)} ${step.toFixed(3)} ${n1(midY)} ${n1(h * 0.40)} 0.92 6 ${pal.lineStroke} none 1 `;
  }
  if (desk.settings.line_mode === 'wave') {
    return g.prefixWave + encU12(sampleCurveInto(waveCur, smCurve, n, -1, 1), n, true);
  }
  return g.prefixSpec + encU12(sampleCurveInto(cur, smCurve, n, 0, 1), n, false);
}

// 2. 高密镜像柱 + 倒影（单条 bars m：256 柱约 580 B！）
function drawMirror(w, h, pal) {
  const n = getDensity().mirror;
  const fullSpan = w >= safeRight() - safeLeft() - 2;
  const key = `${w}|${h}|${n}|${fullSpan ? 1 : 0}|${pal.key}`;
  const g = geom.mirror;
  if (g.key !== key) {
    const padX = fullSpan ? 6 : Math.min(12, Math.max(4, (w / n) * 2.0));
    const span = Math.max(10, w - padX * 2);
    const pitch = span / n;
    const gap = Math.min(n > 128 ? 2.6 : 4.0, pitch * 0.24);
    const barW = Math.max(0.4, (span - gap * (n - 1)) / n);
    const glowR = barW < 3 ? 0 : barW < 5 ? 2.8 : barW < 9 ? 4.5 : 6;
    const minH = Math.min(barW, 3.0);
    g.key = key; g.n = n;
    g.prefix = `bars m ${n1(padX)} ${n1(h * 0.54)} ${n1(span)} ${n2(gap)} ${n2(barW)} ${n1(h * 0.42)} ${n1(h * 0.30)} ${n2(minH)} ${glowR} 0.5 ${pal.mirrorPaint} `;
  }
  return g.prefix + encU12(downsampleInto(cur, dsMirror, n), n, false);
}

// 3. 旋转黑胶 + 专辑封面 + 环形柱（单条 rbars：128 柱约 450 B！）
function drawVinyl(w, h, pal) {
  const n = getDensity().vinyl;
  const half = n / 2;
  const key = `${w}|${h}|${n}|${pal.key}`;
  const g = geom.vinyl;
  if (g.key !== key) {
    const cx = w * 0.5, cy = h * 0.5;
    const sc = Math.min(w, h) / 260;
    const discR = 76 * sc, ringR = 82 * sc, coverR = 54 * sc;
    const barW = clamp(((2 * Math.PI * ringR) / n) * 0.56, 1.0 * sc, 5.2 * sc);
    const cx1 = n1(cx), cy1 = n1(cy);
    g.key = key; g.half = half; g.cx = cx; g.cy = cy; g.coverR = coverR; g.sc = sc;
    g.prefix = `rbars ${cx1} ${cy1} ${n1(ringR)} ${n2(barW)} ${n2(4 * sc)} ${n2(39 * sc)} ${n1(3.2 * sc)} ${pal.vinylPaint} `;
    g.staticTail = `;circle ${cx1} ${cy1} ${n1(discR)} #0E0E12;ring ${cx1} ${cy1} ${n1(discR - 3 * sc)} ${n1(1.2 * sc)} 1 #FFFFFF@0.12;ring ${cx1} ${cy1} ${n1(discR - 8 * sc)} ${n1(1 * sc)} 1 #FFFFFF@0.07;ring ${cx1} ${cy1} ${n1(discR - 13 * sc)} ${n1(1 * sc)} 1 #FFFFFF@0.06;ring ${cx1} ${cy1} ${n1(discR - 18 * sc)} ${n1(1 * sc)} 1 #FFFFFF@0.05`;
  }
  const base = g.prefix + encU12(downsampleInto(cur, dsVinyl, half), half, false) + g.staticTail;
  if (media.hasCover) {
    const cSize = n1(g.coverR * 2);
    return `${base};cover ${n1(g.cx - g.coverR)} ${n1(g.cy - g.coverR)} ${cSize} ${cSize} ${n1(g.coverR)} ${n1(vinylDeg)}`;
  }
  const cx1 = n1(g.cx), cy1 = n1(g.cy), sc = g.sc, coverR = g.coverR;
  const dotRad = (vinylDeg * Math.PI) / 180;
  return `${base};circle ${cx1} ${cy1} ${n1(coverR)} ${pal.vinylLabel};ring ${cx1} ${cy1} ${n1(coverR - 4 * sc)} ${n1(1.5 * sc)} 1 #FFFFFF@0.18;circle ${n1(g.cx + Math.cos(dotRad) * coverR * 0.56)} ${n1(g.cy + Math.sin(dotRad) * coverR * 0.56)} ${n1(3.2 * sc)} #FFFFFF@0.65;circle ${cx1} ${cy1} ${n1(8 * sc)} #111116;circle ${cx1} ${cy1} ${n1(3 * sc)} #FFFFFF@0.5`;
}

// 4. 三层发光波形（3 条 curveu）
function drawLayers(w, h, pal) {
  const n = getDensity().layerPts;
  const fullSpan = w >= safeRight() - safeLeft() - 2;
  const key = `${w}|${h}|${n}|${fullSpan ? 1 : 0}|${pal.key}`;
  const g = geom.layers;
  if (g.key !== key) {
    const padX = fullSpan ? 0 : 10;
    const span = Math.max(10, w - padX * 2);
    const step = span / (n - 1);
    const baseY = h - 10, maxH = h - 24;
    const geo = `${n1(padX)} ${step.toFixed(3)} ${n1(baseY)} ${n1(maxH)} 0.92`;
    g.key = key; g.n = n;
    g.bg = `rect 0 0 ${n1(w)} ${n1(h)} ${fullSpan ? 0 : 12} #0C0B14@0.58`;
    g.pBack = `;curveu 1.4 ${geo} 0 ${pal.layerBack} none 0 `;
    g.pMid = `;curveu 1.9 ${geo} 2 ${pal.layerMid} none 0 `;
    g.pFront = `;curveu 2.6 ${geo} 7 ${pal.layerStroke} ${pal.layerFill} 0 `;
    g.base = `;line ${n1(padX)} ${n1(baseY)} ${n1(w - padX)} ${n1(baseY)} 1.2 ${pal.layerBase} round`;
  }
  return g.bg +
    g.pBack + encU12(sampleCurveInto(env2, smLayer, n, 0, 1), n, false) +
    g.pMid + encU12(sampleCurveInto(env1, smLayer, n, 0, 1), n, false) +
    g.pFront + encU12(sampleCurveInto(cur, smLayer, n, 0, 1), n, false) +
    g.base;
}

// 5. 毛玻璃胶囊宽音柱（单条 bars u：64 柱约 220 B！）
function drawPill(w, h, pal) {
  const n = getDensity().pill;
  const key = `${w}|${h}|${n}|${pal.key}`;
  const g = geom.pill;
  if (g.key !== key) {
    const padX = Math.min(20, Math.max(8, (w / n) * 2.0));
    const span = Math.max(10, w - padX * 2);
    const pitch = span / n;
    const gap = Math.min(7, pitch * 0.22);
    const barW = Math.max(0.8, (span - gap * (n - 1)) / n);
    const glow = barW < 3 ? 0 : 4;
    const minH = Math.min(barW, 5);
    g.key = key; g.n = n;
    g.prefix = `bars u ${n1(padX)} ${n1(h - 14)} ${n1(span)} ${n2(gap)} ${n2(barW)} ${n1(h - 28)} 0 ${n2(minH)} ${glow} 0.48 ${pal.pillPaint} `;
  }
  return g.prefix + encU12(downsampleInto(cur, dsPill, n), n, false);
}

// 6. LED 点阵律动（单层单条 mgrid：含底点/亮灯/峰值挂点，56×12 约 280 B，零额外 HWND！）
function drawMatrix(w, h, pal) {
  const dens = getDensity();
  const cols = dens.cols, rows = dens.rows;
  const key = `${w}|${h}|${cols}|${rows}|${pal.key}`;
  const g = geom.matrix;
  if (g.key !== key) {
    g.key = key; g.cols = cols;
    g.prefix = `mgrid 0 0 ${n1(w)} ${n1(h)} ${cols} ${rows} ${pal.matrixPeakPaint} ${pal.matrixPaint} `;
  }
  const vals = downsampleInto(cur, dsMatrix, cols);
  return `${g.prefix}${encU12(vals, cols, false)} ${encU12(matrixPeak, cols, false)}`;
}

// 7. 低音触发粒子喷发
function drawParticles(w, h, pal) {
  const barY = n1(h - 14);
  const barW = Math.max(40, (w - 32) * (0.28 + peakCur * 0.72));
  let out = `rect ${n1((w - barW) * 0.5)} ${barY} ${n1(barW)} 4 2 ${pal.partBar} ${n1(3 + bassCur * 10)}`;
  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    const alpha = clamp(p.life, 0, 1) * 0.92;
    const base = pal.particleColors[p.ci];
    const col = pal.stops ? withAlpha(base, alpha) : `accent@${n2(alpha)}`;
    out += `;circle ${n1(p.x)} ${n1(p.y)} ${n1(p.r * (0.55 + 0.45 * p.life))} ${col}${p.r > 2.4 ? ' 4' : ''}`;
  }
  return out;
}

function drawWidget(meta, w, h, pal) {
  switch (meta.id) {
    case 'line': return drawLine(w, h, pal);
    case 'mirror': return drawMirror(w, h, pal);
    case 'vinyl': return drawVinyl(w, h, pal);
    case 'layers': return drawLayers(w, h, pal);
    case 'pill': return drawPill(w, h, pal);
    case 'matrix': return drawMatrix(w, h, pal);
    case 'particles': return drawParticles(w, h, pal);
    default: return '';
  }
}

function spawnParticles(count, w, h, energy) {
  const cx = w * 0.5, baseY = h - 16;
  for (let i = 0; i < count; i++) {
    const spread = (Math.random() - 0.5) * (w * 0.85);
    const p = {
      x: cx + spread * 0.75,
      y: baseY,
      vx: (Math.random() - 0.5) * 180 * (0.6 + energy * 0.7),
      vy: -(120 + Math.random() * 205) * (0.65 + energy * 0.65),
      r: 1.6 + Math.random() * 2.8,
      life: 0.7 + Math.random() * 0.55,
      decay: 0.8 + Math.random() * 0.75,
      ci: Math.floor(Math.random() * 64),
    };
    if (particles.length >= MAX_PARTICLES) particles[Math.floor(Math.random() * MAX_PARTICLES)] = p;
    else particles.push(p);
  }
}

function updateParticles(dt, bass, silent) {
  if (!widgetEnabled('particles')) {
    particles.length = 0;
    lastPartSize = null;
    return;
  }
  const { w: pw, h: ph } = widgetSize(WIDGET_MAP.get('particles'));
  if (lastPartSize && (lastPartSize.w !== pw || lastPartSize.h !== ph) && particles.length) {
    const sx = pw / lastPartSize.w, sy = ph / lastPartSize.h;
    for (let i = 0; i < particles.length; i++) {
      particles[i].x *= sx;
      particles[i].y *= sy;
    }
  }
  lastPartSize = { w: pw, h: ph };

  kickCool = Math.max(0, kickCool - dt);
  const delta = bass - prevBass;
  prevBass = bass;
  if (!silent) {
    if ((delta > 0.085 && bass > 0.28 && kickCool <= 0) || (bass > 0.68 && kickCool <= 0)) {
      spawnParticles(Math.round(10 + bass * 16), pw, ph, bass);
      kickCool = 0.09;
    } else if (peakCur > 0.22 && Math.random() < dt * 9) {
      spawnParticles(1, pw, ph, peakCur * 0.7);
    }
  }
  const gravity = 240;
  const dragK = 1 - Math.min(0.9, dt * 1.4);
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.vy += gravity * dt;
    p.vx *= dragK;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= p.decay * dt;
    if (p.life <= 0 || p.y > ph + 12 || p.x < -12 || p.x > pw + 12) {
      const last = particles.pop();
      if (i < particles.length) particles[i] = last;
    }
  }
}

function renderAll(hideOnSilent = false, forceMount = false, onlyActiveChange = false) {
  const active = activeWidgets();
  const activeIds = new Set(active.map(w => w.id));
  if (drag && (!activeIds.has(drag.id) || hideOnSilent)) drag = null;

  for (const id of [...mounted]) {
    if (!activeIds.has(id)) {
      desk.layer(id, null);
      mounted.delete(id);
      covered.delete(id);
      settledWidgets.delete(id);
    }
  }
  if (hideOnSilent) {
    for (const meta of active) {
      if (mounted.delete(meta.id)) {
        covered.delete(meta.id);
        settledWidgets.delete(meta.id);
        desk.layer(meta.id, null);
      }
    }
    return;
  }
  const s = widgetScale();
  const level = widgetLevel();
  const hit = !clickThrough();
  const pal = getPal();
  for (const meta of active) {
    const isNew = !mounted.has(meta.id);
    if (!isNew && !forceMount && covered.get(meta.id)) continue;
    if (onlyActiveChange && !isNew && !forceMount && settledWidgets.has(meta.id)) {
      if (meta.id !== 'particles' || particles.length === 0) continue;
    }
    const { w, h } = widgetSize(meta);
    if (isNew || forceMount) {
      const p = getPos(meta);
      const patch = { x: p.x, y: p.y, w, h, level: level ?? 'top', hit, glass: meta.glass > 0 ? Math.round(meta.glass * s) : null };
      if (!covered.get(meta.id) || isNew) patch.draw = drawWidget(meta, w, h, pal);
      desk.layer(meta.id, patch);
      mounted.add(meta.id);
      if (patch.draw !== undefined) {
        if (!energyActive && idleSettled && (meta.id !== 'particles' || particles.length === 0)) settledWidgets.add(meta.id);
        else settledWidgets.delete(meta.id);
      }
    } else {
      desk.layer(meta.id, { draw: drawWidget(meta, w, h, pal) });
      if (!energyActive && frameMaxDelta < 0.001 && (meta.id !== 'particles' || particles.length === 0)) settledWidgets.add(meta.id);
      else settledWidgets.delete(meta.id);
    }
  }
}

function onSpectrum(d) {
  const silent = !!d.silent;
  const now = Date.now();
  const dt = lastFrameAt ? clamp((now - lastFrameAt) / 1000, 0.005, 0.08) : 1 / 60;
  lastFrameAt = now;

  const baseGain = clamp(optNum('gain', 1.2), 0.5, 2.5);
  const baseSmooth = clamp(optNum('smooth', 0.55), 0.1, 0.9);
  const autoOn = autoTuneOn();
  const src = Array.isArray(d.bands) ? d.bands : [];
  const srcLen = src.length;

  let effGain = baseGain;
  let effSmooth = baseSmooth;
  let effTilt = 0.22;

  if (!silent && autoOn && srcLen > 0) {
    let sumSq = 0, maxVal = 0, clipCnt = 0, fluxSum = 0;
    let lowSum = 0, lowCnt = 0, highSum = 0, highCnt = 0;
    const splitIdx = srcLen * 0.55;
    for (let i = 0; i < BANDS; i++) {
      const si = srcLen === BANDS ? i : Math.min(srcLen - 1, Math.floor((i * srcLen) / BANDS));
      const v = clamp(src[si] || 0, 0, 1);
      sumSq += v * v;
      if (v > maxVal) maxVal = v;
      if (v >= 0.94) clipCnt++;
      if (autoSeeded) {
        const diff = v - prevRaw[i];
        if (diff > 0) fluxSum += diff;
      }
      prevRaw[i] = v;
      if (si < splitIdx) { lowSum += v; lowCnt++; }
      else { highSum += v; highCnt++; }
    }
    const rms = Math.sqrt(sumSq / BANDS);
    const flux = fluxSum / BANDS;
    const clipFrac = clipCnt / BANDS;
    const bassJump = autoSeeded ? (d.bass || 0) - rawBassPrev : 0;
    rawBassPrev = d.bass || 0;
    autoSeeded = true;

    if (maxVal > 0.025) {
      const pkK = maxVal > autoPeak ? 1 - Math.exp(-dt / 0.12) : 1 - Math.exp(-dt / 3.0);
      const rmK = rms > autoRms ? 1 - Math.exp(-dt / 0.40) : 1 - Math.exp(-dt / 2.6);
      autoPeak += (maxVal - autoPeak) * pkK;
      autoRms += (rms - autoRms) * rmK;
      autoFlux += (flux - autoFlux) * (1 - Math.exp(-dt / 0.35));
      autoClip += (clipFrac - autoClip) * (1 - Math.exp(-dt / 0.22));

      const peakTarget = 0.82 / Math.max(0.28, autoPeak);
      const rmsTarget = 0.38 / Math.max(0.10, autoRms);
      const rawGain = clamp(peakTarget * 0.55 + rmsTarget * 0.45 - autoClip * 1.4, 0.55, 2.2);
      const gainK = 1 - Math.exp(-dt / (rawGain < autoGain ? 0.10 : 0.65));
      autoGain += (rawGain - autoGain) * gainK;

      const targetBias = clamp((0.04 - autoFlux) * 8.0, -0.30, 0.25);
      autoSmoothBias += (targetBias - autoSmoothBias) * (1 - Math.exp(-dt / 0.45));

      const lowAvg = lowCnt ? lowSum / lowCnt : 0;
      const highAvg = highCnt ? highSum / highCnt : 0;
      const hiRatio = highAvg / Math.max(0.08, lowAvg);
      const targetTilt = clamp(0.42 - hiRatio * 0.35, 0.0, 0.42);
      autoTilt += (targetTilt - autoTilt) * (1 - Math.exp(-dt / 0.80));
    } else {
      autoGain += (1.0 - autoGain) * (1 - Math.exp(-dt / 2.0));
    }

    effGain = clamp(baseGain * autoGain, 0.4, 3.2);
    const kickBoost = bassJump > 0.09 ? 0.12 : 0;
    effSmooth = clamp(baseSmooth + autoSmoothBias - kickBoost, 0.08, 0.92);
    effTilt = autoTilt;
  }

  const attack = 1 - Math.exp(-dt / (0.010 + effSmooth * 0.034));
  const release = 1 - Math.exp(-dt / (0.040 + effSmooth * 0.20));
  const env1K = 1 - Math.exp(-dt / 0.14);
  const env2K = 1 - Math.exp(-dt / 0.42);
  const waveK = 1 - Math.exp(-dt / 0.022);
  const bassK = 1 - Math.exp(-dt / 0.038);
  const peakK = 1 - Math.exp(-dt / 0.043);

  let maxDelta = 0, maxCur = 0;
  for (let i = 0; i < BANDS; i++) {
    const si = srcLen === BANDS ? i : (srcLen > 0 ? Math.min(srcLen - 1, Math.floor((i * srcLen) / BANDS)) : -1);
    const v0 = si >= 0 ? (src[si] || 0) : 0;
    const tilt = v0 > 0.01 ? 1 + effTilt * TILT_FRAC[i] : 1;
    const scaled = silent ? 0 : v0 * effGain * tilt;
    const raw = silent ? 0 : clamp(autoOn ? softKnee(scaled) : scaled, 0, 1);
    const prev = cur[i];
    const next = prev + (raw - prev) * (raw > prev ? attack : release);
    cur[i] = next;
    env1[i] += (next - env1[i]) * env1K;
    env2[i] += (next - env2[i]) * env2K;
    const ad = Math.abs(next - prev);
    if (ad > maxDelta) maxDelta = ad;
    if (next > maxCur) maxCur = next;
  }

  const waveSrc = Array.isArray(d.wave) ? d.wave : [];
  for (let i = 0; i < WAVE_N; i++) {
    const target = silent || i >= waveSrc.length ? 0 : clamp((waveSrc[i] || 0) * Math.min(effGain, 1.8), -1, 1);
    const prev = waveCur[i];
    const next = prev + (target - prev) * waveK;
    waveCur[i] = next;
    const ad = Math.abs(next - prev);
    if (ad > maxDelta) maxDelta = ad;
  }

  const cols = getDensity().cols;
  if (cols !== lastCols) { matrixPeak.fill(0); lastCols = cols; }
  const mVals = downsampleInto(cur, dsMatrix, cols);
  for (let i = 0; i < cols; i++) {
    if (mVals[i] >= matrixPeak[i]) matrixPeak[i] = mVals[i];
    else if (matrixPeak[i] > 0) {
      const prev = matrixPeak[i];
      matrixPeak[i] = Math.max(0, prev - dt * 0.65);
      if (prev - matrixPeak[i] > maxDelta) maxDelta = prev - matrixPeak[i];
    }
  }

  bassCur += (clamp((silent ? 0 : d.bass || 0) * effGain, 0, 1) - bassCur) * bassK;
  peakCur += (clamp((silent ? 0 : d.peak || 0) * effGain, 0, 1) - peakCur) * peakK;
  energyActive = !silent && (maxCur > 0.002 || bassCur > 0.002 || peakCur > 0.002);
  frameMaxDelta = maxDelta;

  if (energyActive && widgetEnabled('vinyl')) {
    vinylDeg = (vinylDeg + dt * (24 + bassCur * 18)) % 360;
    settledWidgets.delete('vinyl');
  }
  updateParticles(dt, bassCur, silent);

  if (silent) {
    resetSpectrumState();
    renderAll(optBool('hide_idle', false), false, false);
    return;
  }

  idleSettled = false;
  if (energyActive || maxDelta >= 0.001) settledWidgets.clear();
  renderAll(false, false, true);
}

function resetSpectrumState() {
  cur.fill(0); env1.fill(0); env2.fill(0); waveCur.fill(0); matrixPeak.fill(0);
  bassCur = 0; peakCur = 0; particles.length = 0;
  lastFrameAt = 0; prevBass = 0; kickCool = 0;
  resetAutoState();
  idleSettled = true;
  energyActive = false;
  settledWidgets.clear();
}

function setFullWidthY(id, y) {
  const prevX = positions[id]?.x;
  const ry = Math.round(y * 10) / 10;
  positions[id] = Number.isFinite(prevX) ? { x: prevX, y: ry } : { y: ry };
}

function detachAnchor(keepId) {
  if (anchorMode() === 'free') return;
  const fullW = widthPct() >= 99.5;
  for (const m of activeWidgets()) {
    if (m.id === keepId) continue;
    const p = getPos(m);
    if (m.wide && fullW) setFullWidthY(m.id, p.y);
    else setPosLocal(m.id, p.x, p.y);
  }
  desk.settings.anchor = 'free';
  desk.set('anchor', 'free');
  saveAllPos();
}

function calcLayoutKey() {
  return `${widgetScale()}|${widthPct()}|${anchorMode()}|${widgetLevel() || 'top'}|${clickThrough() ? 1 : 0}|${spaceKey}`;
}

function syncSub(forceMount = false) {
  const active = activeWidgets();
  if (!active.length) {
    if (offSpec) { offSpec(); offSpec = null; subKey = ''; }
    resetSpectrumState();
    layoutKey = calcLayoutKey();
    renderAll(true, false, false);
    return;
  }
  const fps = clamp(Math.round(optNum('fps', 60)), 15, 60);
  const wave = widgetEnabled('line') && desk.settings.line_mode === 'wave';
  if (!wave && lastWaveSub) waveCur.fill(0);
  lastWaveSub = wave;

  const cols = getDensity().cols;
  if (cols !== lastCols) { matrixPeak.fill(0); lastCols = cols; }

  const key = `${fps}:${wave ? 1 : 0}`;
  if (key !== subKey) {
    if (offSpec) { offSpec(); offSpec = null; }
    subKey = key;
    offSpec = desk.media.onSpectrum({ bands: BANDS, fps, wave }, onSpectrum);
  }
  const nextLayout = calcLayoutKey();
  const needMount = forceMount || nextLayout !== layoutKey;
  layoutKey = nextLayout;
  settledWidgets.clear();
  renderAll(idleSettled && optBool('hide_idle', false), needMount, false);
}

function drawPanel() {
  const items = [
    { tag: 'title', text: tr('音乐律动', 'Music Rhythm'), right: `${activeWidgets().length} / ${WIDGETS.length}` },
  ];
  for (const w of WIDGETS) {
    items.push({ tag: 'switch', text: tr(w.zh, w.en), check: widgetEnabled(w.id), act: `toggle:${w.id}` });
  }
  const tuneRight = autoTuneOn()
    ? tr(`自动 ×${autoGain.toFixed(2)}`, `Auto ×${autoGain.toFixed(2)}`)
    : tr('手动', 'Manual');
  items.push({ tag: 'title', text: tr('控制与自适应', 'Controls'), right: tuneRight });
  items.push({ tag: 'switch', text: tr('鼠标穿透（锁定防误触）', 'Click-Through (Lock)'), check: clickThrough(), act: 'opt:click_through' });
  items.push({ tag: 'switch', text: tr('智能自适应（灵敏度/平滑）', 'Smart Auto Gain/Smooth'), check: autoTuneOn(), act: 'opt:auto_tune' });
  items.push({ tag: 'title', text: tr('快速布局', 'Quick Layout'), right: `${Math.round(widthPct())}%` });
  items.push({ tag: 'columns', items: [[{ tag: 'button', text: tr('水平居中', 'Center X'), act: 'layout:centerX' }], [{ tag: 'button', text: tr('垂直居中', 'Center Y'), act: 'layout:centerY' }]] });
  items.push({ tag: 'columns', items: [[{ tag: 'button', text: tr('贴近 Dock', 'Snap Bottom'), act: 'layout:dockBottom' }], [{ tag: 'button', text: tr('贴近顶栏', 'Snap Top'), act: 'layout:barTop' }]] });
  items.push({ tag: 'columns', items: [[{ tag: 'button', text: tr('整屏宽度', 'Full Width'), act: 'fullWidth' }], [{ tag: 'button', text: tr('自动排布', 'Auto Tidy'), act: 'layout:tidy' }]] });
  items.push({ tag: 'button', text: tr('重置全部位置', 'Reset Positions'), act: 'reset' });
  desk.panel(items);
}

desk.bar({ text: '', icon: 'E8D6' });

desk.on('act', ({ act, text }) => {
  if (typeof act !== 'string') return;
  if (act.startsWith('toggle:')) {
    const id = act.slice(7);
    if (!WIDGET_MAP.has(id)) return;
    const val = text === '1' ? '1' : '0';
    desk.settings[`on_${id}`] = val;
    desk.set(`on_${id}`, val);
    syncSub(false);
    drawPanel();
  } else if (act.startsWith('opt:')) {
    const key = act.slice(4);
    if (!OPT_KEYS.has(key)) return;
    const val = text === '1' ? '1' : '0';
    desk.settings[key] = val;
    desk.set(key, val);
    if (key === 'click_through') drag = null;
    if (key === 'auto_tune' && val === '0') resetAutoState();
    syncSub(key === 'click_through');
    drawPanel();
  } else if (act.startsWith('layout:')) {
    autoArrange(act.slice(7));
    drawPanel();
  } else if (act === 'fullWidth') {
    const next = widthPct() >= 99.5 ? '60' : '100';
    desk.settings.width_pct = next;
    desk.set('width_pct', next);
    syncSub(true);
    drawPanel();
  } else if (act === 'reset') {
    positions = {};
    desk.storage.remove('pos');
    desk.settings.anchor = 'free';
    desk.set('anchor', 'free');
    syncSub(true);
    drawPanel();
  }
});

desk.on('set', () => {
  if (clickThrough()) drag = null;
  if (!autoTuneOn()) resetAutoState();
  syncSub(false);
  drawPanel();
});

desk.on('theme', () => {
  themeRev++;
  palCache.key = '';
  settledWidgets.clear();
  if (activeWidgets().length && (!idleSettled || !optBool('hide_idle', false))) renderAll(false, false, false);
});

desk.on('media', d => {
  media = {
    title: d.title || '',
    artist: d.artist || '',
    playing: !!d.playing,
    hasCover: !!d.hasCover,
    tone: d.tone || '',
  };
  settledWidgets.clear();
  if (activeWidgets().length && (!idleSettled || !optBool('hide_idle', false))) renderAll(false, false, false);
});

desk.on('space', s => {
  if (!s.w || !s.h || s.full) return;
  const b = s.bar ? [s.bar.x, s.bar.y, s.bar.w, s.bar.h, s.bar.low ? 1 : 0].join(',') : '';
  const dk = s.dock ? [s.dock.x, s.dock.y, s.dock.w, s.dock.h, s.dock.pos].join(',') : '';
  const nextKey = `${s.w}x${s.h}|${b}|${dk}`;
  if (nextKey === spaceKey) return;
  spaceKey = nextKey;
  space = { w: s.w, h: s.h, bar: s.bar || null, dock: s.dock || null };
  if (activeWidgets().length && (!idleSettled || !optBool('hide_idle', false))) syncSub(true);
});

desk.on('layer', e => {
  const meta = WIDGET_MAP.get(e.name);
  if (!meta) return;
  if (e.type === 'cover') {
    const prev = covered.get(e.name);
    covered.set(e.name, !!e.covered);
    if (prev && !e.covered) {
      settledWidgets.delete(e.name);
      if (!idleSettled || !optBool('hide_idle', false)) renderAll(false, false, false);
    }
    return;
  }
  if (e.type === 'place' && Number.isFinite(e.x) && Number.isFinite(e.y)) {
    if (meta.wide && widthPct() >= 99.5) setFullWidthY(e.name, e.y);
    else setPosLocal(e.name, e.x, e.y);
    if (anchorMode() !== 'free') detachAnchor(e.name);
    else saveAllPos();
    desk.layer(e.name, { x: e.x, y: e.y });
    return;
  }
  if (clickThrough()) {
    if (drag) drag = null;
    return;
  }
  if (e.type === 'down' && e.button === 0) {
    const p = getPos(meta);
    drag = { id: e.name, mx: e.x, my: e.y, x: p.x, y: p.y, moved: false };
  } else if (e.type === 'move' && drag && drag.id === e.name) {
    const { w, h } = widgetSize(meta);
    const sl = safeLeft(), sr = safeRight(), sh = space.h || 1080;
    const isFullW = meta.wide && widthPct() >= 99.5;
    let nx = isFullW ? sl : drag.x + (e.x - drag.mx);
    let ny = drag.y + (e.y - drag.my);
    if (optBool('snap', true)) {
      const snapped = snapRect(e.name, nx, ny, w, h);
      nx = isFullW ? sl : snapped.x;
      ny = snapped.y;
    } else {
      nx = clamp(nx, sl, Math.max(sl, sr - w));
      ny = clamp(ny, 0, Math.max(0, sh - h));
    }
    drag.moved = drag.moved || Math.abs(e.x - drag.mx) > 1 || Math.abs(e.y - drag.my) > 1;
    if (isFullW) setFullWidthY(e.name, ny);
    else setPosLocal(e.name, nx, ny);
    desk.layer(e.name, { x: nx, y: ny });
  } else if (e.type === 'up' && drag && drag.id === e.name) {
    if (drag.moved) {
      if (anchorMode() !== 'free') {
        detachAnchor(e.name);
      } else if (positions[e.name]) {
        saveAllPos();
      }
    }
    drag = null;
  }
});

syncSub(true);
drawPanel();
})();
