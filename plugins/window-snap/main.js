/// <reference path="../../sdk/deskglaze.d.ts" />
// DeskGlaze API 11 · 窗口分屏 / Window Snap
const ZH = /^zh\b/i.test(String(desk.lang || 'zh'));
const t = (zh, en) => ZH ? zh : en;
const NAME = t('窗口分屏', 'Window Snap');
const ICON = 'E8A9';
const CUSTOM_COMMANDS = ['custom_1', 'custom_2', 'custom_3', 'custom_4'];
const LAYOUT_COMMANDS = ['layout_1', 'layout_2', 'layout_3'];
const COMMANDS = new Map([
  ['snap_left', t('左半屏', 'Snap Left')],
  ['snap_right', t('右半屏', 'Snap Right')],
  ['snap_center', t('居中大窗', 'Center Window')],
  ['snap_max', t('最大化 / 还原', 'Maximize / Restore')],
  ['snap_tl', t('左上四分屏', 'Top-Left Quarter')],
  ['snap_tr', t('右上四分屏', 'Top-Right Quarter')],
  ['snap_bl', t('左下四分屏', 'Bottom-Left Quarter')],
  ['snap_br', t('右下四分屏', 'Bottom-Right Quarter')],
  ['move_next', t('移至下一块屏', 'Move to Next Screen')],
  ['undo_snap', t('撤销上次分屏', 'Undo Last Snap')],
  ['pair_side', t('双窗并排', 'Tile Top Two Windows')],
  ['swap_pair', t('交换双窗位置', 'Swap Top Two Windows')],
  ...CUSTOM_COMMANDS.map((id, i) => [id, t('自定义分屏 ', 'Custom Snap ') + (i + 1)]),
  ['edit_custom_grid', t('可视化编辑分屏', 'Visual Split Editor')],
  ...LAYOUT_COMMANDS.map((id, i) => [id, t('恢复布局 ', 'Restore Layout ') + (i + 1)]),
]);
const LIMIT_LAYOUTS = 6, LIMIT_WINDOWS = 24, LIMIT_CUSTOM = 8;
const LIMIT_UNDO = 5, LIMIT_RULES = 12;
const NO_WINDOW = t('没有可操作的窗口', 'No eligible window');
const NO_SCREEN = t('无法获取屏幕信息', 'Screen information unavailable');
const UNSUPPORTED = t('窗口管理不可用，请检查权限和版本', 'Check window permissions and API version');
const FAILED = t('窗口操作失败，请重试', 'Window action failed. Try again.');
const TIMEOUT = t('系统响应超时，请重试', 'System timed out. Try again.');
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const array = value => Array.isArray(value) ? value : [];
const enabled = key => (desk.settings?.[key] ?? '1') === '1';
function centerPct() {
  const pct = Number(desk.settings?.center_pct);
  return pct === 75 || pct === 85 ? pct : 65;
}

let unloaded = false, shown = false, status = '', refreshError = '';
let lastFocusedWindow = null, selected = null;
let screens = [], windows = [], bounds = new Map();
let panelTimer = null, refreshQueued = false, refreshDirty = false, flashTimer = null;
let queue = Promise.resolve();
const history = new Map();
const activeWatchdogs = new Set();
const cleanups = [];

function sanitizeLabel(value, max) {
  if (typeof value !== 'string') return '';
  const chars = Array.from(value.replace(/[\x00-\x1f\x7f-\x9f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/g, '').trim());
  return chars.length <= max ? chars.join('') : chars.slice(0, max - 1).join('') + '…';
}

const TEMPLATES = [
  { label: t('默认：70/30 + 居中 80%', 'Default: 70/30 + 80% center'),
    value: t('左70%:0,0,70,100; 右30%:70,0,30,100; 居中80%:10,5,80,90',
      'Left 70%:0,0,70,100; Right 30%:70,0,30,100; Center 80%:10,5,80,90') },
  { label: t('编程三区', 'Coding: 3 zones'),
    value: t('代码:0,0,65,100; 预览:65,0,35,50; 终端:65,50,35,50',
      'Code:0,0,65,100; Preview:65,0,35,50; Terminal:65,50,35,50') },
  { label: t('带鱼屏 25/50/25', 'Ultrawide 25/50/25'),
    value: t('左侧:0,0,25,100; 中间:25,0,50,100; 右侧:75,0,25,100',
      'Left:0,0,25,100; Middle:25,0,50,100; Right:75,0,25,100') },
  { label: t('非对称 60/40 + 顶部横条', 'Asymmetric 60/40 + top strip'),
    value: t('左侧:0,0,60,100; 右上:60,0,40,45; 右下:60,45,40,55; 顶部:0,0,100,45',
      'Left:0,0,60,100; Top right:60,0,40,45; Bottom right:60,45,40,55; Top:0,0,100,45') },
];

function registerCustomHints() {
  if (typeof desk.hints !== 'function') return;
  try {
    desk.hints('custom_presets', [...TEMPLATES,
      { label: t('清空自定义分屏', 'Clear custom snaps'), value: '' },
    ]);
    desk.hints('auto_rules', [
      { label: t('代码靠左，微信用预设 1', 'Code on the left, WeChat in zone 1'),
        value: 'Code.exe:snap_left; WeChat.exe:custom_1' },
      { label: t('浏览器和记事本并排', 'Browser and Notepad side by side'),
        value: 'msedge.exe:snap_left; notepad.exe:snap_right' },
      { label: t('关闭自动分屏', 'Disable auto-snap'), value: '' },
    ]);
  } catch {}
}

function parseCustomPresets(text) {
  const presets = [];
  let invalid = 0, overflow = 0;
  for (const part of text.split(/[;；\r\n]+/)) {
    const entry = part.trim();
    if (!entry) continue;
    const colon = Math.max(entry.lastIndexOf(':'), entry.lastIndexOf('：'));
    const rawName = colon < 0 ? '' : entry.slice(0, colon);
    const fields = entry.slice(colon + 1).split(/[,，]/).map(s => s.trim().replace(/%$/, '').trim());
    if (fields.length !== 4 || !fields.every(s => /^\d+(?:\.\d+)?$/.test(s))) {
      invalid++;
      continue;
    }
    const [x, y, w, h] = fields.map(Number);
    if (![x, y, w, h].every(Number.isFinite) || x < 0 || x >= 100 || y < 0 || y >= 100 ||
        w < 5 || h < 5 || x + w > 100.0001 || y + h > 100.0001) {
      invalid++;
      continue;
    }
    if (presets.length === LIMIT_CUSTOM) {
      overflow++;
      continue;
    }
    const name = sanitizeLabel(rawName, 16) || Math.round(w) + '×' + Math.round(h) + '%';
    presets.push({ name, x, y, x2: Math.min(100, x + w), y2: Math.min(100, y + h) });
  }
  return { presets, invalid, overflow };
}

function identity(item) {
  const exe = sanitizeLabel(typeof item?.exe === 'string' ? item.exe.split(/[\\/]/).pop() : '', 128);
  const title = sanitizeLabel(item?.title, 256);
  if ((!exe && !title) || /^deskglaze(?:\.exe)?$/i.test(exe || title)) return null;
  return { exe, title };
}

const appName = win => win.exe.replace(/\.exe$/i, '') || t('窗口', 'Window');
const sameWindow = (a, b) => a && b && a.id === b.id && a.exe === b.exe;
function sameRect(a, b, tolerance = 0) {
  return a === b || (a && b && Math.abs(a.x - b.x) <= tolerance && Math.abs(a.y - b.y) <= tolerance &&
    Math.abs(a.w - b.w) <= tolerance && Math.abs(a.h - b.h) <= tolerance);
}

class SnapError extends Error {}
function requireLoaded() {
  if (unloaded) throw new SnapError(FAILED);
}

// Cancel local waits on unload, including the worker RPCs without a host deadline.
function withTimeout(call, ms = 5000) {
  requireLoaded();
  return new Promise((resolve, reject) => {
    const cancel = () => finish(reject, new SnapError(TIMEOUT));
    const timer = setTimeout(cancel, ms);
    activeWatchdogs.add(cancel);
    function finish(done, value) {
      if (!activeWatchdogs.delete(cancel)) return;
      clearTimeout(timer);
      done(value);
    }
    try {
      Promise.resolve(call()).then(v => finish(resolve, v), e => finish(reject, e));
    } catch (e) { finish(reject, e); }
  });
}

async function windowCall(method, ...args) {
  if (typeof desk.windows?.[method] !== 'function') throw new SnapError(UNSUPPORTED);
  const result = await withTimeout(() => desk.windows[method](...args), 5000);
  requireLoaded();
  if (result === false) throw new SnapError(FAILED);
  return result;
}

function settle() {
  requireLoaded();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { activeWatchdogs.delete(cancel); resolve(); }, 50);
    const cancel = () => { clearTimeout(timer); activeWatchdogs.delete(cancel); reject(new SnapError(FAILED)); };
    activeWatchdogs.add(cancel);
  });
}

// space is screen-local in logical pixels, except the physical desktop origin.
// Both APIs use the same HWND, but serialize it in different bases.
function readScreens(raw, fromSpace) {
  const result = [], seen = new Set(), visible = new Map();
  for (const s of array(raw)) {
    if (typeof s?.id !== 'string' || !s.id || seen.has(s.id)) continue;
    const scale = fromSpace ? s.scale : (Number.isFinite(s.dpi) ? s.dpi / 96 : 1);
    const x = fromSpace ? s.left : s.x, y = fromSpace ? s.top : s.y;
    if (![x, y, s.w, s.h, scale].every(Number.isFinite) || scale <= 0 || scale > 16 ||
        s.w <= 0 || s.h <= 0 || s.w > 131072 || s.h > 131072) continue;
    const w = Math.round(s.w * (fromSpace ? scale : 1)), h = Math.round(s.h * (fromSpace ? scale : 1));
    if (!w || !h) continue;
    seen.add(s.id);
    result.push({ id: s.id, home: fromSpace ? s.home : s.primary, x, y, w, h, scale, fromSpace,
      bar: fromSpace ? s.bar : null, dock: fromSpace ? s.dock : null });
    if (!fromSpace) continue;
    for (const win of array(s.windows)) {
      if (typeof win?.id !== 'string' || win.id.length > 16 || !/^[0-9a-f]+$/i.test(win.id)) continue;
      const id = BigInt('0x' + win.id).toString(10);
      if (id === '0' || visible.has(id) || ![win.x, win.y, win.w, win.h].every(Number.isFinite) ||
          win.w <= 0 || win.h <= 0) continue;
      const rect = { x: Math.round(x + win.x * scale), y: Math.round(y + win.y * scale),
        w: Math.round(win.w * scale), h: Math.round(win.h * scale) };
      if (Object.values(rect).every(Number.isSafeInteger) && rect.w && rect.h) visible.set(id, rect);
    }
  }
  if (!fromSpace) result.sort((a, b) => Number(!!b.home) - Number(!!a.home) || a.x - b.x);
  screens = result;
  bounds = visible;
}

async function ensureScreens() {
  if (screens[0]?.fromSpace) return;
  if (typeof desk.system?.screens !== 'function') throw new SnapError(NO_SCREEN);
  try {
    const raw = await withTimeout(() => desk.system.screens(), 5000);
    requireLoaded();
    // A newer space event wins even if it arrived during the RPC.
    if (!screens[0]?.fromSpace) readScreens(raw, false);
  } catch (e) {
    if (!screens[0]?.fromSpace) throw e instanceof SnapError ? e : new SnapError(NO_SCREEN);
  }
  if (!screens.length) throw new SnapError(NO_SCREEN);
}

async function readWindows() {
  const list = await windowCall('list');
  if (!Array.isArray(list)) throw new SnapError(FAILED);
  const valid = new Map();
  for (const item of list) {
    if (typeof item?.id !== 'string' || !/^[1-9]\d{0,19}$/.test(item.id) || valid.has(item.id)) continue;
    const info = identity(item);
    if (info) valid.set(item.id, { id: item.id, ...info });
  }
  windows = Array.from(valid.values());
  selected = windows.find(w => sameWindow(w, selected)) || null;
  for (const [id, entry] of history) if (!sameWindow(entry, valid.get(id))) history.delete(id);
}

function visibleWindows() {
  const byId = new Map(windows.map(win => [win.id, win]));
  return Array.from(bounds.keys(), id => byId.get(id)).filter(Boolean);
}

function target() {
  if (selected) return selected;
  const ordered = visibleWindows();
  const focus = lastFocusedWindow;
  const match = focus && ordered.find(w =>
    (!focus.exe || appName(w).toLowerCase() === appName(focus).toLowerCase()) &&
    (!focus.title || w.title === focus.title));
  return match || ordered[0] || windows[0];
}

function screenFor(rect) {
  if (!rect) return screens[0];
  const x = rect.x + rect.w / 2, y = rect.y + rect.h / 2;
  return screens.find(s => x >= s.x && x < s.x + s.w && y >= s.y && y < s.y + s.h) || screens[0];
}

// Include the inset of floating bars and docks. When they share an edge,
// reserve their union so overlapping surfaces aren't counted twice.
function inset(screen, item, vertical, end) {
  const length = vertical ? screen.h : screen.w;
  const start = vertical ? item.y : item.x, thickness = vertical ? item.h : item.w;
  if (!Number.isFinite(thickness) || thickness <= 0) return 0;
  const pos = Number.isFinite(start) ? start * screen.scale : NaN;
  const size = thickness * screen.scale;
  const offset = end ? length - pos - size : pos;
  return Math.round(size + (offset > 0 && offset < length / 2 ? offset : 0));
}

function workArea(screen) {
  let left = 0, right = 0, top = 0, bottom = 0;
  const { bar, dock, x, y, w, h, scale } = screen;
  if (enabled('dodge')) {
    if (!screen.fromSpace) top = Math.round(36 * scale);
    if (bar?.low) bottom = inset(screen, bar, true, true);
    else if (bar) top = inset(screen, bar, true, false);
    if (dock?.pos === 0) bottom = Math.max(bottom, inset(screen, dock, true, true));
    if (dock?.pos === 1) left = inset(screen, dock, false, false);
    if (dock?.pos === 2) right = inset(screen, dock, false, true);
  }
  left = Math.min(left, Math.max(0, w - 320));
  top = Math.min(top, Math.max(0, h - 240));
  return { x: x + left, y: y + top, w: Math.max(320, w - left - right), h: Math.max(240, h - top - bottom) };
}

function physical({ x, y, w, h }) {
  if (![x, y, w, h].every(Number.isFinite)) throw new SnapError(NO_SCREEN);
  return { x: clamp(Math.round(x), -65536, 65536), y: clamp(Math.round(y), -65536, 65536),
    w: clamp(Math.round(w), 100, 16384), h: clamp(Math.round(h), 80, 16384) };
}

// [columns, rows, first column, first row, column span]
const GRIDS = new Map([
  ['snap_left', [2, 1, 0, 0]], ['snap_right', [2, 1, 1, 0]],
  ['snap_top', [1, 2, 0, 0]], ['snap_bottom', [1, 2, 0, 1]],
  ['snap_tl', [2, 2, 0, 0]], ['snap_tr', [2, 2, 1, 0]],
  ['snap_bl', [2, 2, 0, 1]], ['snap_br', [2, 2, 1, 1]],
  ['third_left', [3, 1, 0, 0]], ['third_center', [3, 1, 1, 0]], ['third_right', [3, 1, 2, 0]],
  ['two_left', [3, 1, 0, 0, 2]], ['two_right', [3, 1, 1, 0, 2]],
]);

function screenGap(screen) {
  return Math.round(clamp(Number(desk.settings?.gap) || 0, 0, 16) * screen.scale);
}

function customRect(preset, screen) {
  const a = workArea(screen), gap = screenGap(screen);
  function axis(origin, total, minSize, p1, p2) {
    const edge = (pct, g) => Math.round((total - g) * pct / 100);
    let g = gap;
    while (g > 0 && edge(p2, g) - edge(p1, g) - g < minSize) g--;
    const start = edge(p1, g) + g;
    const len = clamp(edge(p2, g) - start, minSize, total);
    return [clamp(origin + start, origin, origin + total - len), len];
  }
  const [x, w] = axis(a.x, a.w, 100, preset.x, preset.x2);
  const [y, h] = axis(a.y, a.h, 80, preset.y, preset.y2);
  return physical({ x, y, w, h });
}

function preset(act, screen) {
  const a = workArea(screen);
  const gap = screenGap(screen);
  if (act === 'snap_center') {
    const pct = centerPct() / 100;
    const w = Math.min(Math.round(a.w * pct), Math.max(100, a.w - 2 * gap));
    const h = Math.min(Math.round(a.h * pct), Math.max(80, a.h - 2 * gap));
    return physical({ x: a.x + (a.w - w) / 2, y: a.y + (a.h - h) / 2, w, h });
  }
  const [cols, rows, col, row, span = 1] = GRIDS.get(act);
  // Round shared boundaries once, leaving exactly one gap between neighbors.
  const g = Math.min(gap, Math.floor((a.w - cols * 100) / (cols + 1)), Math.floor((a.h - rows * 80) / (rows + 1)));
  const x = i => Math.round((a.w - g) * i / cols);
  const y = i => Math.round((a.h - g) * i / rows);
  return physical({ x: a.x + x(col) + g, y: a.y + y(row) + g,
    w: x(col + span) - x(col) - g, h: y(row + 1) - y(row) - g });
}

function relative(rect, screen) {
  const a = workArea(screen), ratio = n => Math.round(n * 1e6) / 1e6;
  return { rx: ratio((rect.x - a.x) / a.w), ry: ratio((rect.y - a.y) / a.h),
    rw: ratio(rect.w / a.w), rh: ratio(rect.h / a.h) };
}

function projected(r, screen) {
  const a = workArea(screen);
  const w = clamp(Math.round(r.rw * a.w), 100, a.w), h = clamp(Math.round(r.rh * a.h), 80, a.h);
  return physical({ x: a.x + clamp(r.rx * a.w, 0, a.w - w), y: a.y + clamp(r.ry * a.h, 0, a.h - h), w, h });
}

const ZONE_COLORS = ['#448AFF', '#00B998', '#955CFF', '#EF7050', '#178DD4', '#D25193', '#CA8B12', '#4C63E6'];
let gridTimer = null;
function clearGrid() {
  if (gridTimer === null) return;
  clearTimeout(gridTimer);
  gridTimer = null;
  try { desk.layer('snap_grid', null); } catch {}
}

function previewGrid() {
  if (gridTimer !== null) return clearGrid();
  if (!shown || !customPresets.length) return;
  const win = target(), screen = screenFor(win && currentRect(win));
  if (!screen || typeof desk.layer !== 'function') {
    feedback(screen ? UNSUPPORTED : NO_SCREEN);
    return panel();
  }
  const { scale } = screen, draw = [], labels = [];
  const width = screen.w / scale, height = screen.h / scale;
  customPresets.forEach((p, i) => {
    const rect = customRect(p, screen), color = ZONE_COLORS[i];
    const x = (rect.x - screen.x) / scale, y = (rect.y - screen.y) / scale;
    const w = rect.w / scale, h = rect.h / scale;
    draw.push(['rect', x, y, w, h, 4, color + '20'].join(' '),
      ['poly 3', color, x + 2, y + 2, x + w - 2, y + 2, x + w - 2, y + h - 2,
        x + 2, y + h - 2, x + 2, y + 2].join(' '));
    // Keep numbers above all fills, including zones with a shared corner.
    const start = clamp(x + Math.min(20, w / 2), 16, width - 16);
    let cx = start, cy = clamp(y + Math.min(20, h / 2), 16, height - 16);
    const step = cy > height / 2 ? -32 : 32;
    for (let tries = 0; tries < 16 && labels.some(l => Math.abs(l.cx - cx) < 32 && Math.abs(l.cy - cy) < 32); tries++) {
      cx += 32;
      if (cx > x + w - 16) { cx = start; cy = clamp(cy + step, 16, height - 16); }
    }
    labels.push({ cx, cy, color });
  });
  labels.forEach(({ cx, cy, color }, i) => draw.push(['circle', cx, cy, 14, color].join(' '),
    ['text', cx - 14, cy - 14, '28 28 17 c #FFFFFF', i + 1].join(' ')));
  try {
    desk.layer('snap_grid', { screen: screen.id, x: 0, y: 0, w: width, h: height, hit: false, draw });
    gridTimer = setTimeout(clearGrid, 2500);
  } catch { feedback(FAILED); panel(); }
}

// Keep the popup draft independent of the live presets and their action tokens.
let editor = null;
const MIN_ZONE = 5;
const HANDLE_DIRS = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const fmtPct = n => String(Math.round(n * 10000) / 10000);
const zoneName = (z, i) => z.name || t('区域 ', 'Zone ') + (i + 1);
const zoneInfo = z => [z.x, z.y].map(fmtPct).join('，') + ' · ' + [z.w, z.h].map(fmtPct).join('×') + '%';

function boundedZone(base, x, y, w, h) {
  // Subtracting decimal edges can leave a nominal 5% span just below the minimum.
  x = clamp(x, 0, 100 - MIN_ZONE);
  y = clamp(y, 0, 100 - MIN_ZONE);
  return { ...base, x, y, w: clamp(w, MIN_ZONE, 100 - x), h: clamp(h, MIN_ZONE, 100 - y) };
}

function editableZones(presets) {
  return presets.map((p, colorIdx) => boundedZone(
    { name: p.name.replace(/[:：;；,，]/g, ' ').trim(), colorIdx }, p.x, p.y, p.x2 - p.x, p.y2 - p.y));
}

function serializeZones(zones) {
  const names = zones.map((z, i) => Array.from(zoneName(z, i)));
  const coords = zones.map(z => [z.x, z.y, z.w, z.h].map(fmtPct).join(','));
  const encode = () => coords.map((rect, i) => (names[i].length ? names[i].join('') + ':' : '') + rect).join('; ');
  // Shorten the longest labels first, never split a Unicode character or truncate a coordinate.
  let value = encode();
  while (value.length > 300) {
    const longest = names.reduce((a, b) => a.length >= b.length ? a : b);
    if (!longest.length) break;
    longest.pop();
    value = encode();
  }
  return value;
}

function closeEditor() {
  if (!editor) return;
  editor = null;
  try { desk.layer('snap_editor', null); } catch {}
}

function saveEditor(ed) {
  const value = serializeZones(ed.zones);
  if (value.length > 300) {
    ed.notice = t('超过 300 字，请减少区域', 'Over 300 characters. Remove a zone.');
    return drawEditor(ed);
  }
  try {
    if (desk.set('custom_presets', value) === false) throw new Error();
  } catch {
    ed.notice = t('保存失败，请重试', 'Could not save. Try again.');
    return drawEditor(ed);
  }
  clearGrid();
  applyCustomPresets(value);
  closeEditor();
  feedback(t('已保存自定义分屏', 'Custom snaps saved'));
  menu();
  panel();
}

function aspectLabel({ w, h }) {
  for (const [a, b] of [[16, 9], [16, 10], [21, 9], [32, 9], [4, 3], [3, 2], [5, 4], [1, 1]]) {
    const ratio = w >= h ? a / b : b / a;
    if (Math.abs(w / h / ratio - 1) < 0.025) return w >= h ? a + ':' + b : b + ':' + a;
  }
  return (w / h).toFixed(2) + ':1';
}

function editorLayout(ed, screen) {
  const sw = Math.floor(screen.w / screen.scale), sh = Math.floor(screen.h / screen.scale);
  const winW = Math.max(1, Math.min(660, sw - 32)), winH = Math.max(1, Math.min(450, sh - 48));
  const x = clamp(ed.x ?? Math.round((sw - winW) / 2), 0, sw - winW);
  const y = clamp(ed.y ?? Math.round((sh - winH) / 2), 0, sh - winH);
  // On very small logical desktops, scale the controls with the drawing and hit tests.
  const zoom = Math.min(1, winW / 310, winH / 260), w = winW / zoom, h = winH / zoom;
  const rows = w < 520 ? [['add', 'delete', 'snap', 'template'], ['clear', 'cancel', 'save']]
    : [['add', 'delete', 'snap', 'template', 'clear', 'cancel', 'save']];
  const pad = w < 400 || h < 300 ? 8 : 16, bh = h < 300 ? 24 : 32;
  const toolbarY = h - pad - rows.length * (bh + 6) + 6, buttons = [];
  rows.forEach((row, j) => {
    const bw = (w - 2 * pad + 6) / row.length - 6;
    row.forEach((act, i) => buttons.push({
      act, x: pad + i * (bw + 6), y: toolbarY + j * (bh + 6), w: bw, h: bh,
    }));
  });
  const infoY = toolbarY - 29, top = 42, area = workArea(screen);
  const scale = Math.max(0.001, Math.min((w - 40) / area.w, (infoY - top - 28) / area.h));
  const cw = area.w * scale, ch = area.h * scale;
  const canvas = { x: (w - cw) / 2, y: (top + infoY - ch) / 2, w: cw, h: ch };
  Object.assign(ed, { screen, area, dodge: enabled('dodge'), sw, sh, x, y, w, h, winW, winH, zoom, pad, buttons, infoY, canvas,
    close: { x: w - 42, y: 4, w: 34, h: 34 } });
}

function refreshEditorScreen() {
  if (!editor || !screens.length) return;
  const old = editor.screen, screen = screens.find(s => s.id === old.id) || screens[0];
  if (screen.id === old.id && screen.scale === old.scale && screen.w === old.w && screen.h === old.h &&
      editor.dodge === enabled('dodge') && sameRect(editor.area, workArea(screen))) return;
  editor.drag = editor.draft = null;
  editor.guides = {};
  editorLayout(editor, screen);
  drawEditor(editor);
}

async function toggleEditor() {
  if (editor) return closeEditor();
  clearGrid();
  if (typeof desk.layer !== 'function') throw new SnapError(UNSUPPORTED);
  if (!screens.length) await ensureScreens();
  if (screens.length > 1 && (!shown || !windows.length)) {
    // A shortcut may run before the first panel refresh. An empty desktop still supports editing.
    try { await readWindows(); } catch { requireLoaded(); }
  }
  const win = target(), screen = screenFor(win && currentRect(win));
  if (!screen) throw new SnapError(NO_SCREEN);
  const ed = { zones: editableZones(customPresets), selected: customPresets.length ? 0 : -1,
    step: 5, template: 0, notice: '', drag: null, draft: null, guides: {} };
  editorLayout(ed, screen);
  drawEditor(ed);
  editor = ed;
}

function zonePixels(c, z) {
  return { x: c.x + c.w * z.x / 100, y: c.y + c.h * z.y / 100, w: c.w * z.w / 100, h: c.h * z.h / 100 };
}

function handles({ x, y, w, h }) {
  return HANDLE_DIRS.map(dir => ({ dir,
    x: x + (dir.includes('w') ? 0 : dir.includes('e') ? w : w / 2),
    y: y + (dir.includes('n') ? 0 : dir.includes('s') ? h : h / 2),
  }));
}

function zoneTabs(ed) {
  // Numbered selectors keep even fully overlapping zones accessible.
  const step = Math.min(27, (ed.w - 2 * ed.pad - 125) / LIMIT_CUSTOM);
  return ed.zones.map((z, i) => ({ x: ed.pad + i * step, y: ed.infoY, w: step - 3, h: 22 }));
}

function drawEditor(ed) {
  const { screen, x, y, w, h, canvas: c, zones, selected, guides, draft } = ed;
  const dark = desk.dark, ink = dark ? '#F2F7FF' : '#182539', muted = dark ? '#BBC9DD' : '#465872';
  const tint = dark ? '#FFFFFF13' : '#183B650F', accent = dark ? '#86CCFF' : '#105CE0';
  const draw = [];
  function add(...parts) {
    draw.push(parts.map(p => typeof p === 'number' ? Math.round(p * ed.zoom * 100) / 100 : p).join(' '));
  }
  function box(r, radius, fill) { add('rect', r.x, r.y, r.w, r.h, radius, fill); }
  function label(r, size, color, text) { add('text', r.x, r.y, r.w, r.h, size, 'c', color, text); }
  function axis(vertical, pct, width, color) {
    const px = c.x + c.w * pct / 100, py = c.y + c.h * pct / 100;
    if (vertical) add('line', px, c.y, px, c.y + c.h, width, color);
    else add('line', c.x, py, c.x + c.w, py, width, color);
  }

  add('rect', 0, 0, w, h, 18, dark ? '#10192774' : '#F5F9FF80');
  add('text', 16, 0, w - 166, 42, w < 360 ? 13 : 16, 'l', ink,
    t('可视化分屏编辑器', 'Visual Split Editor'));
  add('rect', w - 149, 10, 60, 22, 7, tint);
  add('text', w - 149, 10, 60, 22, 12, 'c', muted, aspectLabel(screen));
  add('text', w - 86, 0, 40, 42, 13, 'c', ink, zones.length + '/' + LIMIT_CUSTOM);
  label(ed.close, 17, muted, '✕');
  add('line', 16, 42, w - 16, 42, 1, tint);

  add('rect', c.x - 8, c.y - 8, c.w + 16, c.h + 16, 10, dark ? '#53647B66' : '#59749530');
  box(c, 4, dark ? '#0C1626' : '#F9FCFF');
  if (ed.dodge) {
    const dock = screen.dock?.pos;
    add('rect', c.x + c.w * .15, screen.bar?.low ? c.y + c.h + 3 : c.y - 5, c.w * .7, 2, 1, muted + '99');
    if (dock === 1 || dock === 2) {
      add('rect', dock === 1 ? c.x - 6 : c.x + c.w + 2, c.y + c.h * .3, 4, c.h * .4, 2, muted + 'AA');
    } else add('rect', c.x + c.w * .35, c.y + c.h + 2, c.w * .3, 4, 2, muted + 'AA');
  }
  for (let i = 5; i < 100; i += 5) {
    if (i === 50) continue;
    axis(true, i, 1, tint);
    axis(false, i, 1, tint);
  }
  for (const pct of [33, 50, 67]) {
    axis(true, pct, pct === 50 ? 1.5 : 1, muted + '68');
    axis(false, pct, pct === 50 ? 1.5 : 1, muted + '68');
  }

  function paintZone(z, active) {
    const r = zonePixels(c, z), color = ZONE_COLORS[z.colorIdx];
    const right = r.x + r.w, bottom = r.y + r.h, bevel = Math.min(4, r.w / 3, r.h / 3);
    const edge = active ? accent : color;
    box(r, bevel, color + (active ? '50' : '29'));
    add('poly', active ? 2.5 : 1.5, edge, r.x + bevel, r.y, right - bevel, r.y, right, r.y + bevel,
      right, bottom - bevel, right - bevel, bottom, r.x + bevel, bottom, r.x, bottom - bevel,
      r.x, r.y + bevel, r.x + bevel, r.y);
  }
  zones.forEach((z, i) => { if (i !== selected) paintZone(z, false); });
  const current = zones[selected];
  if (current) paintZone(current, true);
  if (draft) paintZone(draft, true);

  // Reserve the selected label first. Try another row or just a badge if
  // zones overlap. The strip below always gives the selected zone's values.
  const grips = current ? handles(zonePixels(c, current)) : [];
  const labels = grips.map(p => ({ x: p.x - 5, y: p.y - 5, w: 10, h: 10 }));
  function paintLabel(z, i) {
    const r = zonePixels(c, z), name = zoneName(z, i), info = zoneInfo(z);
    const detail = r.w >= 124 && r.h >= 64;
    const width = Math.min(r.w - 16, Math.max(detail ? 112 : 64, 40 + Array.from(name).length * (ZH ? 13 : 8)));
    const height = detail ? 48 : 28;
    const fits = rect => labels.every(l => rect.x >= l.x + l.w + 3 || rect.y >= l.y + l.h + 3 ||
      l.x >= rect.x + rect.w + 3 || l.y >= rect.y + rect.h + 3);
    let labelRect;
    for (const compact of [false, true]) {
      if (!compact && (width < 60 || r.h < height + 12)) continue;
      const lw = compact ? 20 : width, lh = compact ? 20 : height;
      const dx = Math.min(8, (r.w - lw) / 2), dy = Math.min(8, (r.h - lh) / 2);
      for (let ly = r.y + dy; ly <= r.y + r.h - lh - dy + .01 && !labelRect; ly += lh + 4) {
        for (let lx = r.x + dx; lx <= r.x + r.w - lw - dx + .01; lx += lw + 4) {
          const candidate = { x: lx, y: ly, w: lw, h: lh };
          if ((compact && i === selected) || fits(candidate)) { labelRect = candidate; break; }
        }
      }
      if (labelRect) break;
    }
    if (!labelRect) return;
    labels.push(labelRect);
    const compact = labelRect.w === 20, cx = labelRect.x + (compact ? 10 : 15), cy = labelRect.y + (compact ? 10 : 14);
    if (!compact) {
      box(labelRect, 7, dark ? '#0B192BC0' : '#FFFFFFD6');
      add('text', cx + 15, cy - 11, width - 34, 22, 13, 'l', ink, name);
      if (detail) add('text', cx - 8, cy + 10, width - 12, 20, 11, 'l', muted, info);
    }
    add('circle', cx, cy, 9.5, i === selected ? '#175FCC' : ZONE_COLORS[z.colorIdx]);
    add('text', cx - 10, cy - 10, 20, 20, 12, 'c', '#FFFFFF', String(i + 1));
  }
  if (current) paintLabel(current, selected);
  zones.forEach((z, i) => { if (i !== selected) paintLabel(z, i); });
  if (guides.x != null) axis(true, guides.x, 2, dark ? '#64FFE6' : '#00836C');
  if (guides.y != null) axis(false, guides.y, 2, dark ? '#64FFE6' : '#00836C');
  for (const p of grips) {
    add('circle', p.x, p.y, 5, '#1455BD');
    add('circle', p.x, p.y, 3.5, '#FFFFFF');
  }

  const tabs = zoneTabs(ed);
  tabs.forEach((r, i) => {
    box(r, 6, i === selected ? '#175FCC' : ZONE_COLORS[zones[i].colorIdx] + '30');
    label(r, 12, i === selected ? '#FFFFFF' : ink, String(i + 1));
  });
  const start = tabs.length ? tabs.at(-1).x + tabs.at(-1).w + 8 : ed.pad;
  const detail = draft || current;
  const hint = detail ? (w > 490 && !draft ? zoneName(current, selected) + '   ' : '') + zoneInfo(detail)
    : t('在空白处拖出分屏区域，或选择模板', 'Drag to draw a zone or choose a template');
  add('text', start, ed.infoY, w - ed.pad - start, 22, 12, tabs.length ? 'r' : 'c',
    ed.notice ? ink : muted, ed.notice || hint);

  const titles = { add: t('+ 添加', '+ Add'), delete: t('删除', 'Delete'), snap: t('吸附 ', 'Snap ') + ed.step + '%',
    template: t('模板', 'Template'), clear: t('清空', 'Clear'), cancel: t('取消', 'Cancel'), save: t('保存', 'Save') };
  for (const r of ed.buttons) {
    const save = r.act === 'save', disabled = !zones.length && (r.act === 'delete' || r.act === 'clear');
    box(r, 8, save ? '#175FCC' : r.act === 'snap' ? accent + '1C' : tint);
    label(r, r.w < 72 ? 11 : 13, save ? '#FFFFFF' : disabled ? muted + '88' : r.act === 'snap' ? accent : ink, titles[r.act]);
  }
  desk.layer('snap_editor', { screen: screen.id, x, y, w: ed.winW, h: ed.winH, glass: 18, material: 'frost', hit: true, draw });
}

function newZone(ed) {
  return { name: '', colorIdx: ZONE_COLORS.findIndex((_, i) => !ed.zones.some(z => z.colorIdx === i)) };
}

const FULL_GRID = t('最多 8 个区域', 'Limit of 8 zones');
function editorAction(ed, act) {
  if (act === 'cancel') return closeEditor();
  if (act === 'save') return saveEditor(ed);
  ed.notice = '';
  if (act === 'add') {
    if (ed.zones.length >= LIMIT_CUSTOM) ed.notice = FULL_GRID;
    else {
      const offset = 5 + ed.zones.length * 5;
      const [x, y] = [[5, 5], [55, 5], [5, 55], [55, 55]].find(([x, y]) =>
        ed.zones.every(z => x + 40 <= z.x || y + 40 <= z.y || z.x + z.w <= x || z.y + z.h <= y)) || [offset, offset];
      ed.zones.push({ ...newZone(ed), x, y, w: 40, h: 40 });
      ed.selected = ed.zones.length - 1;
    }
  } else if (act === 'delete' && ed.selected >= 0) {
    ed.zones.splice(ed.selected, 1);
    ed.selected = ed.zones.length ? Math.max(0, ed.selected - 1) : -1;
  } else if (act === 'snap') ed.step = ed.step === 5 ? 1 : 5;
  else if (act === 'template') {
    const template = TEMPLATES[ed.template];
    ed.template = (ed.template + 1) % TEMPLATES.length;
    ed.zones = editableZones(parseCustomPresets(template.value).presets);
    ed.selected = 0;
    ed.notice = template.label;
  } else if (act === 'clear') {
    ed.zones = [];
    ed.selected = -1;
  }
  drawEditor(ed);
}

// Measure magnetic attraction before grid rounding. When translating, both
// edges compete for the nearest guide and the original span stays fixed.
function snapped(value, lo, hi, span, axis, drag, guides) {
  value = clamp(value, lo, hi);
  // At a hard stop, keep the exact boundary even when the fixed edge is off-grid.
  const atLimit = value === lo || value === hi;
  let result = atLimit ? value : clamp(Math.round(value / drag.step) * drag.step, lo, hi);
  let distance = atLimit ? 1e-9 : 2.00001;
  for (const line of drag.lines[axis]) {
    for (const pos of span ? [line, line - span] : [line]) {
      const d = Math.abs(value - pos);
      if (pos < lo || pos > hi || d >= distance) continue;
      result = pos;
      distance = d;
      guides[axis] = line;
    }
  }
  return result;
}

function beginZoneDrag(ed, mode, x, y, dir = '') {
  const c = ed.canvas, base = mode === 'draw_new' ? newZone(ed) : { ...ed.zones[ed.selected] };
  const lines = { x: [0, 33, 50, 67, 100], y: [0, 33, 50, 67, 100] };
  ed.zones.forEach((z, i) => {
    if (i === ed.selected && mode !== 'draw_new') return;
    lines.x.push(z.x, z.x + z.w);
    lines.y.push(z.y, z.y + z.h);
  });
  ed.drag = { mode, x, y, dir, base, lines, step: ed.step };
  if (mode === 'draw_new') {
    base.x = snapped((x - c.x) * 100 / c.w, 0, 100, 0, 'x', ed.drag, {});
    base.y = snapped((y - c.y) * 100 / c.h, 0, 100, 0, 'y', ed.drag, {});
  }
}

function editorDown(ed, x, y) {
  const inside = r => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  if (inside(ed.close)) return closeEditor();
  const button = ed.buttons.find(inside);
  if (button) return editorAction(ed, button.act);
  const tab = zoneTabs(ed).findIndex(inside);
  if (tab >= 0) {
    ed.selected = tab;
    ed.notice = '';
    return drawEditor(ed);
  }

  const c = ed.canvas, rects = ed.zones.map(z => zonePixels(c, z)), current = rects[ed.selected];
  let redraw = !!ed.notice;
  ed.notice = '';
  if (current) {
    // Pick the nearest handle where hit areas overlap on small zones.
    let handle, radius = inside(current) ? Math.min(11, current.w * .35, current.h * .35) : 11;
    for (const p of handles(current)) {
      const distance = Math.hypot(x - p.x, y - p.y);
      if (distance <= radius) { handle = p.dir; radius = distance; }
    }
    if (handle) {
      if (redraw) drawEditor(ed);
      return beginZoneDrag(ed, 'resize', x, y, handle);
    }
  }
  let index = current && inside(current) ? ed.selected : rects.length - 1;
  while (index >= 0 && !inside(rects[index])) index--;
  if (index >= 0) {
    redraw = redraw || ed.selected !== index;
    ed.selected = index;
    beginZoneDrag(ed, 'move', x, y);
  } else if (inside(c)) {
    if (ed.zones.length < LIMIT_CUSTOM) beginZoneDrag(ed, 'draw_new', x, y);
    else { ed.notice = FULL_GRID; redraw = true; }
  } else if (y >= 0 && y <= 42) ed.drag = { mode: 'drag_window', x, y };
  if (redraw) drawEditor(ed);
}

function dragZone(ed, x, y, up) {
  const { canvas: c, drag, selected } = ed, { mode, base, dir } = drag;
  const guides = {};
  function interval(axis, start, span, delta, length, low, high, pointer) {
    const snap = (value, lo, hi, size = 0) => snapped(value, lo, hi, size, axis, drag, guides);
    if (mode === 'draw_new') {
      const end = snap(pointer * 100 / length, 0, 100);
      return [Math.min(start, end), Math.abs(end - start)];
    }
    const shift = delta * 100 / length;
    if (!shift) return [start, span];
    if (mode === 'move') return [snap(start + shift, 0, 100 - span, span), span];
    if (dir.includes(low)) {
      const pos = snap(start + shift, 0, start + span - MIN_ZONE);
      return [pos, start + span - pos];
    }
    if (dir.includes(high)) return [start, snap(start + span + shift, start + MIN_ZONE, 100) - start];
    return [start, span];
  }
  const [left, w] = interval('x', base.x, base.w, x - drag.x, c.w, 'w', 'e', x - c.x);
  const [top, h] = interval('y', base.y, base.h, y - drag.y, c.h, 'n', 's', y - c.y);
  const drawing = mode === 'draw_new', previous = drawing ? ed.draft : ed.zones[selected];
  const zone = drawing && !up ? { ...base, x: left, y: top, w, h } : boundedZone(base, left, top, w, h);
  const old = ed.guides;
  ed.guides = up ? {} : guides;
  if (drawing && up) {
    if (w >= MIN_ZONE - 1e-9 && h >= MIN_ZONE - 1e-9) {
      ed.zones.push(zone);
      ed.selected = ed.zones.length - 1;
    }
    ed.draft = null;
  } else if (drawing) ed.draft = zone;
  else ed.zones[selected] = zone;
  // Moves arrive at display cadence. Skip all paint work while snapped in the same place.
  if ((drawing && up) || !sameRect(previous, zone) || old.x !== ed.guides.x || old.y !== ed.guides.y) drawEditor(ed);
}

function onEditorLayer(e) {
  const ed = editor;
  if (!ed || e?.name !== 'snap_editor') return;
  const up = e.type === 'up';
  if (!Number.isFinite(e.x) || !Number.isFinite(e.y)) {
    if (up && ed.drag) {
      ed.drag = ed.draft = null;
      ed.guides = {};
      drawEditor(ed);
    }
    return;
  }
  // The host reports logical coordinates relative to the monitor, including during capture.
  const x = (e.x - ed.x) / ed.zoom, y = (e.y - ed.y) / ed.zoom;
  if (e.type === 'down' && e.button === 0) return editorDown(ed, x, y);
  if (!ed.drag || (e.type !== 'move' && !up)) return;
  if (ed.drag.mode === 'drag_window') {
    const nx = clamp(Math.round(e.x - ed.drag.x * ed.zoom), 0, ed.sw - ed.winW);
    const ny = clamp(Math.round(e.y - ed.drag.y * ed.zoom), 0, ed.sh - ed.winH);
    if (nx !== ed.x || ny !== ed.y) {
      ed.x = nx;
      ed.y = ny;
      desk.layer('snap_editor', { x: nx, y: ny });
    }
  } else dragZone(ed, x, y, up);
  if (up) ed.drag = null;
}

function clearFlash() {
  if (flashTimer !== null) clearTimeout(flashTimer);
  flashTimer = null;
  try { desk.animation?.cancel?.('snap_flash'); } catch {}
  try { desk.layer?.('snap_flash', null); } catch {}
}

function flash(rect, screen) {
  if (unloaded || !enabled('flash') || typeof desk.layer?.animate !== 'function') return;
  if (flashTimer !== null) clearFlash();
  const w = rect.w / screen.scale, h = rect.h / screen.scale;
  try {
    desk.layer('snap_flash', {
      screen: screen.id, x: (rect.x - screen.x) / screen.scale, y: (rect.y - screen.y) / screen.scale,
      w, h, hit: false, opacity: 0.9,
      draw: ['rect 0 0 ' + w + ' ' + h + ' 6 #409EFF22',
        ['poly 3 accent', 2, 2, w - 2, 2, w - 2, h - 2, 2, h - 2, 2, 2].join(' ')],
    });
    flashTimer = setTimeout(clearFlash, 280);
    Promise.resolve(desk.layer.animate('snap_flash', { opacity: 0 }, { duration: 260, easing: 'out' })).catch(() => {});
  } catch { clearFlash(); }
}

function sameObserved(saved, observed) {
  return Array.isArray(saved) ? saved.some(r => sameRect(r, observed)) : sameRect(saved, observed);
}

// SetWindowPos is asynchronous. A second shortcut can arrive before space
// has reported the first move. Prefer the request only while that sample is stale.
function currentRect(win) {
  const observed = bounds.get(win.id), last = history.get(win.id);
  if (last?.requested && sameObserved(last.observed, observed) && Date.now() - last.time < 1200) return last.requested;
  return observed;
}

function remember(win, state, before) {
  const undo = history.get(win.id)?.undo || [];
  // Only consume an undo step after the host has accepted the move.
  if (state.action === 'undo_snap') undo.pop();
  else if (before) {
    undo.push(before);
    if (undo.length > LIMIT_UNDO) undo.shift();
  }
  history.delete(win.id);
  history.set(win.id, { id: win.id, exe: win.exe, time: Date.now(), undo, ...state });
  if (history.size > 20) history.delete(history.keys().next().value);
}

function isMaximized(win, screen) {
  const last = history.get(win.id), r = bounds.get(win.id);
  if (last && sameObserved(last.observed, r) && (!r || Date.now() - last.time < 1200)) return last.maximized;
  if (!r || !screen) return false;
  const a = workArea(screen), tolerance = Math.round(10 * screen.scale);
  return r.x <= a.x + tolerance && r.y <= a.y + tolerance &&
    r.x + r.w >= a.x + a.w - tolerance && r.y + r.h >= a.y + a.h - Math.round(56 * screen.scale);
}

async function place(win, rect, screen, action, before = currentRect(win), launch) {
  const preRestore = bounds.get(win.id);
  const wasMax = !!launch && isMaximized(win, screen);
  if (wasMax) launch.expectRestore = win.id;
  // API 11 does not expose IsZoomed. Restore before every move, even when
  // the window looks normal, and give its own UI thread time to settle.
  try {
    await windowCall('restore', win.id);
    await settle();
  } finally {
    if (launch) launch.expectRestore = null;
  }
  if (launch && launch.expired(win.id)) {
    if (wasMax && !launch.moved.has(win.id) && !(history.get(win.id)?.time >= launch.time)) {
      remember(win, { observed: [preRestore, bounds.get(win.id)], maximized: false, action: 'auto' }, before);
    }
    return;
  }
  const preMove = bounds.get(win.id);
  await windowCall('move', win.id, rect);
  const postMove = bounds.get(win.id);
  remember(win, { observed: [preRestore, preMove, postMove], requested: rect, maximized: false, action }, before);
  if (launch) return; // Do not steal focus from another app on startup.
  await windowCall('activate', win.id);
  if (action !== 'layout') flash(rect, screen);
}

function parseAutoRules(text) {
  const rules = new Map();
  for (const entry of text.split(/[;；\r\n]+/)) {
    const parts = entry.split(/[:：]/);
    if (parts.length !== 2) continue;
    const [exe, act] = parts.map(s => s.trim().toLowerCase());
    if (!/^[^\\/:*?"<>|\x00-\x1f]+\.exe$/.test(exe) || rules.has(exe)) continue;
    if (!GRIDS.has(act) && act !== 'snap_center' && act !== 'snap_max' && !CUSTOM_COMMANDS.includes(act)) continue;
    rules.set(exe, act);
    if (rules.size === LIMIT_RULES) break;
  }
  return rules;
}

// app.started / app.closed describe an app's first / last visible window.
// Their numeric app ID is not a decimal HWND from windows.list().
const launchedApps = new Set(), pendingLaunches = new Map();
const eventExe = event => identity(event)?.exe.toLowerCase();
let autoText = '', autoRules = new Map(), autoOff = [];

async function autoSnap(launch) {
  const { exe, act, time, moved } = launch;
  const custom = CUSTOM_COMMANDS.indexOf(act);
  // A slow RPC or queued layout must not cause an unexpected move much later.
  const expired = (winId = '') => pendingLaunches.get(exe) !== launch || Date.now() - time > 2500 ||
    (custom >= 0 && !customPresets[custom]) ||
    (!!winId && (moved.has(winId) || history.get(winId)?.time >= time));
  launch.expired = expired;
  if (expired()) return;
  await readWindows();
  if (expired()) return;
  const win = visibleWindows().find(w => w.exe.toLowerCase() === exe);
  if (!win || expired(win.id)) return;
  const before = currentRect(win), screen = screenFor(before);
  if (act === 'snap_max') {
    if (isMaximized(win, screen)) return;
    const observed = bounds.get(win.id);
    await windowCall('maximize', win.id);
    remember(win, { observed, maximized: true }, before);
    return;
  }
  const rect = custom >= 0 ? customRect(customPresets[custom], screen) : preset(act, screen);
  if (!sameRect(rect, before)) await place(win, rect, screen, 'auto', before, launch);
}

function onAppStarted(event) {
  const exe = eventExe(event), act = autoRules.get(exe);
  if (!act || launchedApps.has(exe) || unloaded) return;
  launchedApps.add(exe);
  const launch = { exe, act, time: Date.now(), moved: new Set() };
  pendingLaunches.set(exe, launch);
  // One delayed lookup per launch, with no background scanning or retry loop.
  launch.timer = setTimeout(() => {
    launch.timer = null;
    queue = queue.then(async () => {
      try { await autoSnap(launch); } catch {} // A launch may already have exited.
      finally { if (pendingLaunches.get(exe) === launch) pendingLaunches.delete(exe); }
    });
  }, 450);
}

function cancelLaunch(exe) {
  launchedApps.delete(exe);
  const launch = pendingLaunches.get(exe);
  if (!launch) return;
  if (launch.timer !== null) clearTimeout(launch.timer);
  pendingLaunches.delete(exe);
}

function stopAutoRules() {
  for (const off of autoOff) {
    try { off(); } catch {}
  }
  autoOff = [];
  for (const exe of pendingLaunches.keys()) cancelLaunch(exe);
  launchedApps.clear();
  autoRules.clear();
}

function syncAutoRules() {
  const text = String(desk.settings?.auto_rules ?? '').trim();
  if (text === autoText) return;
  stopAutoRules();
  autoText = text;
  autoRules = parseAutoRules(text);
  if (autoRules.size) autoOff = [desk.on('app.started', onAppStarted),
    desk.on('app.closed', event => cancelLaunch(eventExe(event)))];
}

function pairRects(screen) {
  const [a, b] = customPresets;
  if (a && b && !a.y && !b.y && a.y2 === 100 && b.y2 === 100) {
    const [left, right] = a.x < b.x ? [a, b] : [b, a];
    if (!left.x && right.x2 === 100 && Math.abs(left.x2 - right.x) < 0.0001) {
      const l = customRect(left, screen), r = customRect(right, screen);
      // Minimum window sizes can make even complementary percentages overlap.
      if (l.x + l.w <= r.x) return left === a ? [l, r] : [r, l];
    }
  }
  return [preset('snap_left', screen), preset('snap_right', screen)];
}

async function runPair(act, screen) {
  // space groups windows by screen. Use the host's global list for a swap.
  const candidates = act === 'pair_side'
    ? visibleWindows().filter(w => screenFor(currentRect(w)) === screen)
    : windows.filter(w => bounds.has(w.id));
  const [first, second] = candidates;
  if (!second) throw new SnapError(act === 'pair_side'
    ? t('当前屏幕需要两个可见窗口', 'Two visible windows are needed on this screen')
    : t('需要两个可见窗口', 'Two visible windows are needed'));
  // Snapshot both rectangles before either restore can change the space sample.
  const a = currentRect(first), b = currentRect(second);
  const [toA, toB] = act === 'pair_side' ? pairRects(screen) : [physical(b), physical(a)];
  await place(second, toB, screenFor(toB), act, b);
  await place(first, toA, screenFor(toA), act, a);
}

async function runWindowAction(act, arg) {
  if (act === 'pick') {
    const win = windows.find(w => sameWindow(w, arg));
    if (!win) throw new SnapError(NO_WINDOW);
    await windowCall('activate', win.id);
    selected = win;
    return;
  }
  // The first space event may arrive during a slow screens() fallback.
  // Resolve both the HWND and its bounds from the same, most recent sample.
  if (windows.length && act !== 'minimize' && act !== 'snap_max') await ensureScreens();
  const win = target();
  if (!win) throw new SnapError(NO_WINDOW);
  const rect = currentRect(win), last = history.get(win.id);
  if (act === 'minimize') {
    pendingLaunches.get(win.exe.toLowerCase())?.moved.add(win.id);
    await windowCall('minimize', win.id);
    return;
  }
  if (act === 'snap_max') {
    const observed = bounds.get(win.id);
    const maximize = !isMaximized(win, screenFor(rect));
    await windowCall(maximize ? 'maximize' : 'restore', win.id);
    remember(win, { observed, maximized: maximize }, rect);
    await windowCall('activate', win.id);
    return;
  }
  const source = screenFor(rect);
  if (act === 'pair_side' || act === 'swap_pair') return runPair(act, source);
  if (act === 'custom') return place(win, customRect(arg, source), source, 'custom');
  if (act === 'quick_center') {
    // The logical-to-physical round trip may shift an edge by a pixel.
    const centered = last?.action === 'snap_center' && last.undo.length && sameRect(rect, last.requested, Math.ceil(source.scale));
    act = centered ? 'undo_snap' : 'snap_center';
  }
  if (act === 'undo_snap') {
    if (!last?.undo.length) throw new SnapError(t('此窗口暂无可撤销的分屏', 'No snap to undo for this window'));
    const original = physical(last.undo.at(-1));
    return place(win, original, screenFor(original), act);
  }
  if (act === 'move_next' || act === 'move_prev' || act === 'move_to') {
    if (screens.length < 2) throw new SnapError(t('未检测到其他屏幕', 'No other screen detected'));
    const offset = act === 'move_next' ? 1 : -1;
    const dest = act === 'move_to' ? screens.find(s => s.id === arg)
      : screens[(screens.indexOf(source) + offset + screens.length) % screens.length];
    if (!dest) throw new SnapError(NO_SCREEN);
    if (source === dest) return;
    const moved = rect ? projected(relative(rect, source), dest) : preset('snap_center', dest);
    return place(win, moved, dest, act);
  }
  return place(win, preset(act, source), source, act);
}

// Store portable ratios and small title hints, never window handles.
function fitsStorage(layouts) {
  let bytes = 0;
  for (const ch of JSON.stringify({ layouts })) {
    const n = ch.codePointAt(0);
    bytes += n < 128 ? 1 : n < 2048 ? 2 : n < 65536 ? 3 : 4;
    if (bytes > 64 * 1024) return false;
  }
  return true;
}

function loadLayouts() {
  const loaded = [];
  try {
    for (const data of array(desk.storage.get('layouts', [])).slice(0, LIMIT_LAYOUTS)) {
      const name = sanitizeLabel(data?.name, 32), items = [];
      for (const item of array(data?.windows).slice(0, LIMIT_WINDOWS)) {
        const exe = sanitizeLabel(item?.exe, 128);
        if (!exe || typeof item.screenId !== 'string' || item.screenId.length > 256) continue;
        const { rx, ry, rw, rh } = item;
        if (![rx, ry, rw, rh].every(Number.isFinite) || rw <= 0 || rh <= 0) continue;
        items.push({ exe, titleHint: sanitizeLabel(item.titleHint, 56), screenId: item.screenId, rx, ry, rw, rh });
      }
      if (!name || !items.length) continue;
      const entry = { name, windows: items };
      if (fitsStorage([...loaded, entry])) loaded.push(entry);
    }
  } catch {}
  return loaded;
}

let layouts = loadLayouts();

function storeLayouts(next) {
  if (!fitsStorage(next)) throw new SnapError(t('布局空间已满，请先删除一个布局', 'Storage full. Delete a layout first.'));
  try { desk.storage.set('layouts', next); }
  catch { throw new SnapError(t('布局保存失败', 'Could not save layouts')); }
  layouts = next;
}

function saveLayout(text, replace) {
  if (!replace && layouts.length >= LIMIT_LAYOUTS) throw new SnapError(t('已存满 6 个布局，请先删除一个', 'Six layouts saved. Delete one first.'));
  const items = [];
  for (const win of visibleWindows()) {
    const rect = currentRect(win), screen = screenFor(rect);
    if (!win.exe || !rect || !screen || screen.id.length > 256) continue;
    items.push({ exe: win.exe, titleHint: sanitizeLabel(win.title, 56), screenId: screen.id, ...relative(rect, screen) });
    if (items.length === LIMIT_WINDOWS) break;
  }
  if (!items.length) throw new SnapError(t('没有可保存的可见窗口', 'No visible windows to save'));
  if (replace) {
    storeLayouts(layouts.map(l => l === replace ? { name: l.name, windows: items } : l));
    return t('已更新布局 · ', 'Updated layout · ') + replace.name;
  }
  let name = sanitizeLabel(text, 32);
  if (!name) {
    let n = 1;
    do { name = t('布局 ', 'Layout ') + n++; } while (layouts.some(l => l.name === name));
  }
  storeLayouts([{ name, windows: items }, ...layouts]);
  return t('已保存 ', 'Saved ') + items.length + t(' 个窗口', ' windows');
}

// Score matching pairs globally so a weak early match cannot steal another
// document's exact title. Bigrams also work with unsegmented Chinese titles.
function titleScore(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 2;
  const pairs = s => {
    const chars = Array.from(s);
    return new Set(chars.slice(1).map((ch, i) => chars[i] + ch));
  };
  const left = pairs(a), right = pairs(b);
  let common = 0;
  for (const pair of left) if (right.has(pair)) common++;
  return 2 * common / (left.size + right.size || 1);
}

function matchWindows(saved) {
  const pairs = [];
  for (const item of saved) {
    for (const win of windows) {
      if (item.exe.toLowerCase() !== win.exe.toLowerCase()) continue;
      const score = titleScore(item.titleHint.toLowerCase(), sanitizeLabel(win.title, 56).toLowerCase());
      pairs.push({ item, win, score });
    }
  }
  pairs.sort((a, b) => b.score - a.score);
  const matches = new Map(), used = new Set();
  for (const { item, win } of pairs) {
    if (matches.has(item) || used.has(win.id)) continue;
    matches.set(item, win);
    used.add(win.id);
  }
  return matches;
}

async function restoreLayout(layout) {
  await ensureScreens();
  const matches = matchWindows(layout.windows);
  let restored = 0;
  // Activate back-to-front, ending on the first saved visible window.
  for (const item of layout.windows.slice().reverse()) {
    const win = matches.get(item);
    if (!win) continue;
    const screen = screens.find(s => s.id === item.screenId) || screens[0];
    if (!screen || unloaded) break;
    try {
      await place(win, projected(item, screen), screen, 'layout');
      restored++;
    } catch (e) {
      if (unloaded || e?.message === TIMEOUT || e?.message === UNSUPPORTED) break;
      // A closed or inaccessible window should not block its neighbors.
    }
  }
  return t('已恢复 ', 'Restored ') + restored + '/' + layout.windows.length + t(' 个窗口', ' windows');
}

// Keep names, screen IDs and HWNDs out of actions. Reserve the numbered shortcut slots.
let sequence = Math.max(CUSTOM_COMMANDS.length, LAYOUT_COMMANDS.length);
let layoutActions = Object.create(null), panelActions = Object.create(null);
let customActions = Object.create(null);
let customText = null, customPresets = [], customInvalid = 0, customOverflow = 0;

function syncCustomPresets() {
  applyCustomPresets(String(desk.settings?.custom_presets ?? ''));
}

function applyCustomPresets(text) {
  // Keep freshly published action tokens valid when the host echoes our save.
  if (text === customText) return;
  customText = text;
  const { presets, invalid, overflow } = parseCustomPresets(text);
  customPresets = presets;
  customInvalid = invalid;
  customOverflow = overflow;
  customActions = Object.create(null);
  for (const p of customPresets) {
    p.act = 'custom_' + ++sequence;
    customActions[p.act] = ['custom', p];
  }
}

const layoutIds = new WeakMap();
function layoutId(layout) {
  if (!layoutIds.has(layout)) layoutIds.set(layout, ++sequence);
  return layoutIds.get(layout);
}

function menu() {
  const item = act => ({ text: COMMANDS.get(act), act });
  const items = [...['snap_left', 'snap_right', 'snap_center', 'snap_max'].map(item), { sep: true },
    ...['snap_tl', 'snap_tr', 'snap_bl', 'snap_br'].map(item), { sep: true },
    item('pair_side'), item('swap_pair')];
  if (screens.length > 1) items.push(item('move_next'));
  items.push(item('undo_snap'));
  if (customPresets.length) items.push({ sep: true });
  for (const p of customPresets.slice(0, 4)) items.push({ text: p.name, act: p.act });
  layoutActions = Object.create(null);
  if (layouts.length) items.push({ sep: true });
  for (const [i, layout] of layouts.entries()) {
    const id = layoutId(layout);
    layoutActions['layout_' + id] = ['layout', layout];
    layoutActions['update_' + id] = ['update', layout];
    layoutActions['delete_' + id] = ['delete', layout];
    if (i < 4) items.push({ text: t('恢复 · ', 'Restore · ') + layout.name, act: 'layout_' + id });
  }
  // Leave room for the separator and Settings in the 30-item menu.
  while (items.length > 28 || items.at(-1)?.sep) items.pop();
  items.push({ sep: true }, { text: t('插件设置', 'Plugin Settings'), icon: 'E713', open: ':settings' });
  desk.menu(items);
}

function bar() {
  const win = selected || (!shown && lastFocusedWindow) || target();
  const mode = desk.settings?.bar || '1';
  const label = win ? sanitizeLabel(appName(win), 16) : '';
  desk.bar(mode === '0' ? null : { icon: ICON, text: mode === '2' ? label : '' });
  const count = screens.length;
  desk.control({ icon: ICON, text: NAME, act: 'quick_center',
    sub: label || (count ? count + t(' 块屏幕', count === 1 ? ' screen' : ' screens') : t('居中 / 还原', 'Center / Restore')) });
}

function panel() {
  const win = target(), source = win && screenFor(currentRect(win));
  const button = (act, text, check = false) => ({ tag: 'button', text, act, check });
  const title = (text, right = '') => ({ tag: 'title', text, right });
  const line = { tag: 'line' };
  const items = [title(NAME, source ? t('屏幕 ', 'Screen ') + (screens.indexOf(source) + 1) : ''),
    { tag: 'row', icon: ICON, text: win ? sanitizeLabel(appName(win), 30) : NO_WINDOW,
      sub: win ? sanitizeLabel(win.title, 54) : '', right: t('刷新', 'Refresh'), act: 'refresh' }];
  if (refreshError || status) items.push({ tag: 'text', text: refreshError || status, size: 12 });
  if (selected) items.push(button('follow', t('取消选定，跟随前台窗口', 'Follow active window')));
  items.push(title(t('分屏', 'Snap'), centerPct() + '% ' + t('居中', 'center')),
    button('snap_left', t('左半', 'Left ½')), button('snap_right', t('右半', 'Right ½')),
    button('snap_top', t('上半', 'Top ½')), button('snap_bottom', t('下半', 'Bottom ½')), line,
    button('snap_tl', t('↖ 左上', '↖ TL')), button('snap_tr', t('↗ 右上', '↗ TR')),
    button('snap_bl', t('↙ 左下', '↙ BL')), button('snap_br', t('↘ 右下', '↘ BR')), line,
    button('snap_center', t('居中', 'Center')), button('snap_max', win && isMaximized(win, source)
      ? t('还原', 'Restore') : t('最大化', 'Maximize')),
    button('minimize', t('最小化', 'Minimize')), button('undo_snap', t('撤销', 'Undo')), line,
    button('pair_side', COMMANDS.get('pair_side')), button('swap_pair', COMMANDS.get('swap_pair')));
  if (enabled('ultrawide')) {
    items.push(title(t('三等分', 'Thirds')), button('third_left', t('左 ⅓', 'Left ⅓')),
      button('third_center', t('中 ⅓', 'Middle ⅓')), button('third_right', t('右 ⅓', 'Right ⅓')), line,
      button('two_left', t('左 ⅔', 'Left ⅔')), button('two_right', t('右 ⅔', 'Right ⅔')));
  }
  items.push(title(t('自定义分屏', 'Custom snaps'), customPresets.length + '/' + LIMIT_CUSTOM),
    button('edit_custom_grid', t('可视化编辑分屏', 'Visual split editor')));
  if (customPresets.length) items.push(button('preview_grid', t('预览自定义网格', 'Preview custom grid')));
  customPresets.forEach((p, i) => {
    if (i % 4 === 0) items.push(line);
    items.push(button(p.act, p.name));
  });
  if (customInvalid || customOverflow) {
    const skipped = [];
    if (customInvalid) skipped.push(customInvalid + t(' 项无效', ' invalid'));
    if (customOverflow) skipped.push(customOverflow + t(' 项超额', ' extra'));
    items.push({ tag: 'text', size: 12, text: t('已跳过预设（', 'Skipped presets (') + skipped.join(t('、', ', ')) + t('）', ')') });
  }
  items.push(line, { tag: 'button', text: t('在设置中编辑分屏', 'Edit custom snaps in Settings'), open: ':settings' });
  panelActions = Object.create(null);
  if (screens.length > 1) {
    items.push(title(t('跨屏移动', 'Move to screen')), button('move_prev', t('上一块屏', 'Previous')),
      button('move_next', t('下一块屏', 'Next')), line);
    screens.slice(0, 32).forEach((s, i) => {
      if (i && i % 4 === 0) items.push(line);
      const key = 'screen_' + ++sequence;
      panelActions[key] = ['move_to', s.id];
      items.push(button(key, t('屏幕 ', 'Screen ') + (i + 1), s === source));
    });
  }
  items.push(title(t('工作区布局', 'Workspace layouts'), layouts.length + '/' + LIMIT_LAYOUTS));
  if (layouts.length < LIMIT_LAYOUTS) {
    items.push({ tag: 'input', text: t('布局名称，按回车保存', 'Layout name, Enter to save'), act: 'save_layout' },
      button('save_auto', t('自动命名并保存', 'Save with automatic name')));
  }
  for (const layout of layouts) {
    const id = layoutId(layout);
    items.push({ tag: 'row', icon: ICON, text: layout.name, right: layout.windows.length + t(' 个窗口', ' windows'),
      act: 'layout_' + id }, button('update_' + id, t('更新布局', 'Update layout')), button('delete_' + id, t('删除', 'Delete')));
  }
  const others = windows.filter(w => !sameWindow(w, win)).slice(0, 12);
  if (others.length) items.push(title(t('选择其他窗口', 'Select another window')));
  for (const other of others) {
    const key = 'pick_' + ++sequence;
    panelActions[key] = ['pick', other];
    items.push({ tag: 'row', text: sanitizeLabel(appName(other), 18), sub: sanitizeLabel(other.title, 48), act: key });
  }
  desk.panel(items);
}

function feedback(message) {
  status = message;
  if (!shown && message) {
    try { Promise.resolve(desk.notify?.({ title: NAME, sub: message, icon: ICON })).catch(() => {}); } catch {}
  }
}

async function execute(act, arg) {
  if (act === 'edit_custom_grid') return toggleEditor();
  const layoutSlot = LAYOUT_COMMANDS.indexOf(act);
  if (layoutSlot >= 0) {
    arg = layouts[layoutSlot];
    if (!arg) throw new SnapError(COMMANDS.get(act) + t('：此位置尚未保存布局', ': No layout saved in this slot'));
    act = 'layout';
  }
  const slot = CUSTOM_COMMANDS.indexOf(act);
  if (slot >= 0) {
    arg = customPresets[slot];
    if (!arg) throw new SnapError(COMMANDS.get(act) + t(' 尚未配置，请在插件设置中添加', ' is not configured. Add it in Plugin Settings.'));
    act = 'custom';
  }
  if (act === 'custom' && !customPresets.includes(arg)) return;
  if (act === 'delete' || act === 'layout' || act === 'update') {
    if (!layouts.includes(arg)) return;
    if (act === 'delete') {
      storeLayouts(layouts.filter(l => l !== arg));
      return t('布局已删除', 'Layout deleted');
    }
  }
  if (act === 'follow') selected = null;
  await readWindows();
  requireLoaded();
  if (act === 'refresh' || act === 'follow') {
    if (shown) await ensureScreens();
    return;
  }
  if (act === 'save_layout' || act === 'save_auto') return saveLayout(act === 'save_layout' ? arg : '');
  if (act === 'update') return saveLayout('', arg);
  if (act === 'layout') return restoreLayout(arg);
  return runWindowAction(act, arg);
}

// The queue owns every window mutation, including selection and whole layouts.
// Resolve opaque tokens now, but re-enumerate HWNDs at execution time.
function dispatch(act, text, refreshOnly = false) {
  if (unloaded || typeof act !== 'string') return;
  // Use the panel's current sample immediately. Never show a queued preview after hide.
  if (act === 'preview_grid') return previewGrid();
  if (act === 'edit_custom_grid' && editor) return closeEditor();
  const token = panelActions[act] || layoutActions[act] || customActions[act];
  if (token) [act, text] = token;
  else if (!COMMANDS.has(act) && !GRIDS.has(act) &&
    !['minimize', 'move_prev', 'quick_center', 'refresh', 'follow', 'save_auto', 'save_layout'].includes(act)) return;
  queue = queue.then(async () => {
    if (unloaded || (refreshOnly && !shown)) return;
    refreshError = '';
    try {
      const message = await execute(act, text);
      if (!unloaded && !refreshOnly) feedback(message || '');
    } catch (e) {
      if (unloaded) return;
      const message = e instanceof SnapError ? e.message : FAILED;
      if (refreshOnly) refreshError = message;
      else feedback(message);
    }
    if (unloaded) return;
    bar();
    menu();
    if (shown) panel();
  }).catch(() => { if (!unloaded) status = FAILED; });
  return queue;
}

function cancelRefresh() {
  if (panelTimer !== null) clearTimeout(panelTimer);
  panelTimer = null;
  refreshDirty = false;
}

function refreshSoon() {
  // A layout can trigger a focus event per window. Keep at most one
  // automatic refresh waiting behind the mutation queue, and run one
  // follow-up refresh if events arrive while a refresh is already active.
  if (!shown || unloaded) return;
  if (refreshQueued) {
    refreshDirty = true;
    return;
  }
  if (panelTimer !== null) return;
  panelTimer = setTimeout(() => {
    panelTimer = null;
    if (!shown || unloaded) return;
    refreshQueued = true;
    refreshDirty = false;
    dispatch('refresh', '', true).then(() => {
      refreshQueued = false;
      if (refreshDirty && shown && !unloaded) {
        refreshDirty = false;
        refreshSoon();
      }
    });
  }, 120);
}

function onSpace(event) {
  const previous = bounds, before = screens;
  const win = shown && target();
  const screen = win && screenFor(currentRect(win));
  const maximized = win && isMaximized(win, screen);
  readScreens(event?.screens, true);
  refreshEditorScreen();
  // The first bounds can arrive after app.started. Watch subsequent movement
  // only during the launch delay, so a user's drag always takes precedence.
  if (pendingLaunches.size) {
    for (const [id, rect] of bounds) {
      if (!previous.has(id) || sameRect(previous.get(id), rect)) continue;
      for (const launch of pendingLaunches.values()) {
        if (launch.expectRestore === id) launch.expectRestore = null;
        else launch.moved.add(id);
      }
    }
  }
  if (before.length !== screens.length) { bar(); menu(); }
  if (!shown) return;
  const order = Array.from(previous.keys());
  const topologyChanged = before.length !== screens.length || before.some((s, i) => s.id !== screens[i].id);
  if (topologyChanged || previous.size !== bounds.size || Array.from(bounds.keys()).some((id, i) => id !== order[i])) {
    refreshSoon();
  } else if (win) {
    const current = screenFor(currentRect(win));
    if (screen?.id !== current?.id || maximized !== isMaximized(win, current)) panel();
  }
}

function onWindow(event) {
  const info = identity(event);
  if (!info) return;
  lastFocusedWindow = info;
  bar();
  refreshSoon();
}

function unload() {
  unloaded = true;
  shown = false;
  cancelRefresh();
  clearGrid();
  closeEditor();
  stopAutoRules();
  for (const cancel of activeWatchdogs) cancel();
  clearFlash();
  for (const off of cleanups) {
    try { if (typeof off === 'function') off(); } catch {}
  }
  cleanups.length = 0;
  history.clear();
  bounds.clear();
  panelActions = layoutActions = Object.create(null);
  customActions = Object.create(null);
}

syncCustomPresets();
syncAutoRules();
registerCustomHints();
cleanups.push(desk.on('space', onSpace), desk.on('window', onWindow),
  desk.on('layer', onEditorLayer),
  desk.on('theme', () => { if (editor) drawEditor(editor); }),
  desk.on('act', event => dispatch(event?.act, event?.text)),
  desk.on('set', () => {
    clearGrid();
    syncCustomPresets();
    refreshEditorScreen();
    syncAutoRules();
    if (!enabled('flash') && flashTimer !== null) clearFlash();
    bar();
    menu();
    if (shown) panel();
  }),
  desk.on('show', () => {
    shown = true;
    return dispatch('refresh', '', true);
  }),
  // Clicking the editor hides the top-bar panel. The popup owns its own lifetime.
  desk.on('hide', () => { shown = false; cancelRefresh(); clearGrid(); }),
  desk.on('unload', unload));
if (typeof desk.commands?.register === 'function') {
  for (const [id, title] of COMMANDS) cleanups.push(desk.commands.register(id, { title }, () => dispatch(id)));
}
bar();
menu();
panel();
