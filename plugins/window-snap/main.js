/// <reference path="../../sdk/deskglaze.d.ts" />
// DeskGlaze API 11 · 窗口分屏 / Window Snap
const ZH = /^zh\b/i.test(String(desk.lang || 'zh'));
const t = (zh, en) => ZH ? zh : en;
const NAME = t('窗口分屏', 'Window Snap');
const ICON = 'E8A9';
const CUSTOM_COMMANDS = ['custom_1', 'custom_2', 'custom_3', 'custom_4'];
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
  ...CUSTOM_COMMANDS.map((id, i) => [id, t('自定义分屏 ', 'Custom Snap ') + (i + 1)]),
]);
const LIMIT_LAYOUTS = 6, LIMIT_WINDOWS = 24, LIMIT_CUSTOM = 8;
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

function registerCustomHints() {
  if (typeof desk.hints !== 'function') return;
  try {
    desk.hints('custom_presets', [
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
      { label: t('清空自定义分屏', 'Clear custom snaps'), value: '' },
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

function remember(win, state) {
  history.delete(win.id);
  history.set(win.id, { id: win.id, exe: win.exe, time: Date.now(), ...state });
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

async function place(win, rect, screen, action) {
  const preRestore = bounds.get(win.id), before = currentRect(win);
  // API 11 does not expose IsZoomed. Restore before every move, even when
  // the window looks normal, and give its own UI thread time to settle.
  await windowCall('restore', win.id);
  await settle();
  const preMove = bounds.get(win.id);
  await windowCall('move', win.id, rect);
  const postMove = bounds.get(win.id);
  remember(win, { observed: [preRestore, preMove, postMove], requested: rect, undo: action === 'undo_snap' ? null : before, maximized: false, action });
  await windowCall('activate', win.id);
  if (action !== 'layout') flash(rect, screen);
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
    await windowCall('minimize', win.id);
    return;
  }
  if (act === 'snap_max') {
    const observed = bounds.get(win.id);
    const maximize = !isMaximized(win, screenFor(rect));
    await windowCall(maximize ? 'maximize' : 'restore', win.id);
    remember(win, { observed, maximized: maximize, undo: rect });
    await windowCall('activate', win.id);
    return;
  }
  const source = screenFor(rect);
  if (act === 'custom') return place(win, customRect(arg, source), source, 'custom');
  if (act === 'quick_center') {
    // The logical-to-physical round trip may shift an edge by a pixel.
    const centered = last?.action === 'snap_center' && last.undo && sameRect(rect, last.requested, Math.ceil(source.scale));
    act = centered ? 'undo_snap' : 'snap_center';
  }
  if (act === 'undo_snap') {
    if (!last?.undo) throw new SnapError(t('此窗口暂无可撤销的分屏', 'No snap to undo for this window'));
    const original = physical(last.undo);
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

function saveLayout(text) {
  if (layouts.length >= LIMIT_LAYOUTS) throw new SnapError(t('已存满 6 个布局，请先删除一个', 'Six layouts saved. Delete one first.'));
  const items = [];
  for (const win of visibleWindows()) {
    const rect = currentRect(win), screen = screenFor(rect);
    if (!win.exe || !rect || !screen || screen.id.length > 256) continue;
    items.push({ exe: win.exe, titleHint: sanitizeLabel(win.title, 56), screenId: screen.id, ...relative(rect, screen) });
    if (items.length === LIMIT_WINDOWS) break;
  }
  if (!items.length) throw new SnapError(t('没有可保存的可见窗口', 'No visible windows to save'));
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

// Keep names, screen IDs and HWNDs out of actions. Reserve custom_1 through custom_4 for shortcuts.
let sequence = CUSTOM_COMMANDS.length;
let layoutActions = Object.create(null), panelActions = Object.create(null);
let customActions = Object.create(null);
let customPresets = [], customInvalid = 0, customOverflow = 0;

function syncCustomPresets() {
  const { presets, invalid, overflow } = parseCustomPresets(String(desk.settings?.custom_presets ?? ''));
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
    ...['snap_tl', 'snap_tr', 'snap_bl', 'snap_br'].map(item), { sep: true }];
  if (screens.length > 1) items.push(item('move_next'));
  items.push(item('undo_snap'));
  if (customPresets.length) items.push({ sep: true });
  for (const p of customPresets.slice(0, 4)) items.push({ text: p.name, act: p.act });
  layoutActions = Object.create(null);
  if (layouts.length) items.push({ sep: true });
  for (const [i, layout] of layouts.entries()) {
    const id = layoutId(layout);
    layoutActions['layout_' + id] = ['layout', layout];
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
    button('minimize', t('最小化', 'Minimize')), button('undo_snap', t('撤销', 'Undo')));
  if (enabled('ultrawide')) {
    items.push(title(t('三等分', 'Thirds')), button('third_left', t('左 ⅓', 'Left ⅓')),
      button('third_center', t('中 ⅓', 'Middle ⅓')), button('third_right', t('右 ⅓', 'Right ⅓')), line,
      button('two_left', t('左 ⅔', 'Left ⅔')), button('two_right', t('右 ⅔', 'Right ⅔')));
  }
  if (customPresets.length || customInvalid || customOverflow) {
    items.push(title(t('自定义分屏', 'Custom snaps'), customPresets.length + '/' + LIMIT_CUSTOM));
    customPresets.forEach((p, i) => {
      if (i === 4) items.push(line);
      items.push(button(p.act, p.name));
    });
    if (customInvalid || customOverflow) {
      const skipped = [];
      if (customInvalid) skipped.push(customInvalid + t(' 项无效', ' invalid'));
      if (customOverflow) skipped.push(customOverflow + t(' 项超额', ' extra'));
      items.push({ tag: 'text', size: 12, text: t('已跳过预设（', 'Skipped presets (') + skipped.join(t('、', ', ')) + t('）', ')') });
    }
    items.push(line, { tag: 'button', text: t('在设置中编辑分屏', 'Edit custom snaps in Settings'), open: ':settings' });
  }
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
      act: 'layout_' + id }, button('delete_' + id, t('删除 · ', 'Delete · ') + sanitizeLabel(layout.name, 22)));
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
  const slot = CUSTOM_COMMANDS.indexOf(act);
  if (slot >= 0) {
    arg = customPresets[slot];
    if (!arg) throw new SnapError(COMMANDS.get(act) + t(' 尚未配置，请在插件设置中添加', ' is not configured. Add it in Plugin Settings.'));
    act = 'custom';
  }
  if (act === 'custom' && !customPresets.includes(arg)) return;
  if (act === 'delete' || act === 'layout') {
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
  if (act === 'layout') return restoreLayout(arg);
  return runWindowAction(act, arg);
}

// The queue owns every window mutation, including selection and whole layouts.
// Resolve opaque tokens now, but re-enumerate HWNDs at execution time.
function dispatch(act, text, refreshOnly = false) {
  if (unloaded || typeof act !== 'string') return;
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
registerCustomHints();
cleanups.push(desk.on('space', onSpace), desk.on('window', onWindow),
  desk.on('act', event => dispatch(event?.act, event?.text)),
  desk.on('set', () => {
    syncCustomPresets();
    if (!enabled('flash') && flashTimer !== null) clearFlash();
    bar();
    menu();
    if (shown) panel();
  }),
  desk.on('show', () => {
    shown = true;
    return dispatch('refresh', '', true);
  }),
  desk.on('hide', () => { shown = false; cancelRefresh(); }),
  desk.on('unload', unload));
if (typeof desk.commands?.register === 'function') {
  for (const [id, title] of COMMANDS) cleanups.push(desk.commands.register(id, { title }, () => dispatch(id)));
}
bar();
menu();
panel();
