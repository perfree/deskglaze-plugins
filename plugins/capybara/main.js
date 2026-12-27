// 卡皮巴拉 v1.2。带橘子的 capy0/1 各 12×8 格，无橘子的 capy2 单张 16×11，动作编号均为 0–174。
// 位置一律指脚底正中间；坐标是逻辑像素，屏幕左上角是 0,0。
const L = (zh, en) => (String(desk.lang || '').startsWith('zh') ? zh : en);
const any = v => v[Math.floor(Math.random() * v.length)];
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = t => t * t * (3 - 2 * t);
const grabbed = item => !!item.grab;
const time = () => Date.now() / 1000;
const n1 = v => (+v).toFixed(1);
const safeText = s => String(s).replace(/;/g, '；').replace(/[\r\n\t]+/g, ' ');

// ---------- 动作图：统一按 168×146 逻辑尺寸绘制，脚底在 140，身子连橘子宽 122、高 118 ----------
const CELL = { w: 168, h: 146, foot: 140, bw: 122, bh: 118 };
/** 第 n 格画在 x,y，宽 w 高 h；宽是负数就左右翻过来；可选 deg 为顺时针旋转角度 */
const frame = (x, y, w, h, n, deg = 0, bare = false) => bare
  ? `sprite ${n1(x)} ${n1(y)} ${(+w).toFixed(2)} ${(+h).toFixed(2)} 16 11 ${n} capy2.png${deg ? ` ${deg}` : ''}`
  : `sprite ${n1(x)} ${n1(y)} ${(+w).toFixed(2)} ${(+h).toFixed(2)} 12 8 ${n % 96} capy${Math.floor(n / 96)}.png${deg ? ` ${deg}` : ''}`;
/** 动作：[从第几格起, 几格, 一秒几格, 只放一遍] */
const ACTS = {
  idle: [0, 24, 9], walk: [24, 16, 0], run: [40, 10, 0], turn: [50, 8, 26, 1], front: [58, 12, 8], sit: [70, 16, 6], sleep: [86, 16, 6],
  lie: [102, 6, 12, 1], crouch: [108, 1, 1, 1], land: [112, 2, 11, 1], sitting: [114, 5, 16, 1], glad: [119, 14, 12], held: [133, 12, 13], cling: [133, 4, 4], eat: [145, 12, 9], look: [157, 9, 0], shake: [166, 9, 13, 1],
};
/** 走一轮、跑一轮迈出多远（动作图上的像素）：步子跟着路程走，脚不打滑 */
const STRIDE = { walk: 27, run: 72 };

// 无橘子动作图的脑门落点 [脚底以上高度, 朝前偏移]。骑手的爪子在原图中比中心靠后 6 像素。
const STANDING = [84.5, 7.2];
const SEATS = {
  sit: [88.5, 4], idle: STANDING, walk: STANDING, run: STANDING, turn: STANDING,
  look: STANDING, shake: STANDING, glad: [86.5, 5], eat: [80.5, 10],
  sleep: [74.5, 8], lie: [79, 8], front: [84, 0], sitting: [86, 5],
};
function stackSeat(host, rider, seat = {}) {
  const [seatH, hostDx] = SEATS[host.act] ?? SEATS.sitting;
  seat.x = host.x + host.face * hostDx * host.k + rider.face * 6 * rider.k;
  seat.y = host.y - seatH * host.k;
  return seat;
}
// 以落稳后的坐姿预留整段高度，塔尖还要留出皇冠的位置。
function fitsTowerAt(order, seatY) {
  for (let i = 0; i < order.length - 1; i++) seatY -= SEATS.sit[0] * order[i].fullK;
  const top = order[order.length - 1];
  return seatY - (CELL.bh + top.extraOranges * 20) * top.fullK >= barBottom(space) + 8;
}
const stackSurface = at => at === 'floor' || at === 'dock' || at === 'win';

// 两套贴图的差分中心 [相对中线的横移, 离脚底高度]，让皇冠跟随原图中橘子的起伏。
const FRUIT_CENTERS = [
  8,100, 8,100, 8,100, 8,100, 8,100, 8,100, 8,100, 6,100, 6,100, 6,100, 6,100, 6,100,
  6,99, 6,99, 8,99, 8,98, 8,98, 8,98, 8,98, 8,98, 8,99, 8,99, 8,99, 8,99,
  6,100, 8,102, 9,102, 12,102, 14,100, 14,100, 12,100, 10,100, 6,100, 4,101, 2,101, 4,100, 4,99, 6,98, 6,98, 6,100,
  2,112, 0,116, 2,116, 6,112, 10,101, 14,94, 14,92, 12,94, 9,100, 4,104,
  8,99, 10,100, 10,100, 10,100, 10,100, 8,99, 4,99, 2,99,
  0,99, 2,99, 6,98, 6,98, 6,98, 2,99, 0,99, -2,99, -6,98, -6,98, -6,98, -2,99,
  4,104, 4,104, 4,104, 4,104, 4,104, 4,104, 4,104, 4,104, 4,104, 4,104, 4,103, 4,103, 4,104, 4,103, 4,103, 4,104,
  10,90, 8,90, 8,91, 8,91, 8,91, 8,91, 8,91, 8,90, 10,90, 10,89, 10,89, 10,88, 10,88, 10,88, 10,89, 10,89,
  8,99, 8,98, 8,96, 8,94, 10,92, 10,90, 13,78, 0,112, 4,106, 12,103, 16,73, 5,108,
  8,100, 6,100, 6,102, 6,102, 4,104,
  6,92, 9,100, 12,109, 12,110, 12,108, 10,106, 9,98, 6,92, 2,98, 0,108, -2,109, -2,104, 0,104, 2,97,
  0,112, 0,112, 0,114, 0,114, 0,114, 0,112, 0,112, 0,112, -2,110, -2,110, -2,110, 0,112,
  14,94, 12,95, 14,94, 16,93, 14,94, 12,95, 14,94, 16,93, 14,94, 12,95, 14,94, 16,93,
  -4,101, -2,103, 2,103, 8,100, 8,100, 8,99, 22,92, 16,92, 12,91,
  8,100, 12,100, -10,93, 20,100, 20,101, -20,86, 20,100, 16,101, -2,96,
];

// ---------- 设置与性能预算 ----------
// 严格控制在 16 块图层上限以内：最多 5 宠物 + 5 气泡 + 3 局部特效槽 + 2 物理橘子 = 15 块
// 顶栏弹窗与右键的快捷修改优先经 desk.set 双向同步到插件设置页；旧版主程序无 desk.set 时平滑降级到 storage.quick
const quick = {};
const opt = (k, d) => (quick[k] !== undefined ? quick[k] : desk.settings[k]) ?? d;
const pendingSets = new Map();
let lastSettings = { ...desk.settings };
function setOpt(k, v) {
  spotsCache.clear();
  const sv = String(v);
  if (typeof desk.set === 'function') {
    if (String(desk.settings[k]) !== sv) {
      // 主程序可能合并连续写入，也可能先回显较早的整份设置。
      const pending = pendingSets.get(k) ?? { before: String(desk.settings[k]), sent: new Set() };
      pending.sent.add(sv);
      pendingSets.set(k, pending);
      desk.settings[k] = lastSettings[k] = sv;
      desk.set(k, sv);
    }
    if (quick[k] !== undefined) { delete quick[k]; desk.storage.set('quick', quick); }
  } else {
    quick[k] = sv;
    desk.storage.set('quick', quick);
  }
}
const on = k => String(opt(k, '1')) !== '0';
const lively = () => clamp(Number(opt('lively', 1)) || 1, 0.4, 2.5);
const count = () => Math.round(clamp(Number(opt('count', 2)) || 2, 1, 5));
const FX_MODES = ['glass', 'comic', 'pastel', 'pixel', 'minimal', 'off'];
const fxMode = () => { const m = String(opt('fx', 'glass')); return FX_MODES.includes(m) ? m : 'glass'; };
const HAT_MODES = ['none', 'sprout', 'flower', 'towel', 'crown', 'mix'];
const MIX_HATS = ['crown', 'flower', 'sprout', 'towel', 'none'];
const hatMode = () => { const h = String(opt('hat', 'none')); return HAT_MODES.includes(h) ? h : 'none'; };
function petHat(i) {
  const h = hatMode();
  return h === 'mix' ? MIX_HATS[i % 5] : h;
}
const PIN_ZONES = ['free', 'dock', 'bar', 'floor', 'win', 'wall'];
const pinZone = () => { const z = String(opt('pin', 'free')); return PIN_ZONES.includes(z) ? z : 'free'; };
const petZone = p => {
  if (!p || p.mode === 'gone') return null;
  const z = p.onWall ? 'wall' : p.at;
  return PIN_ZONES.includes(z) && z !== 'free' ? z : null;
};
let lastPinChoice = desk.storage.get('lastPin', null);
function rememberPin(zone) {
  lastPinChoice = zone;
  desk.storage.set('lastPin', zone);
}
const PHYS = {
  soft:   { gain: 0.32, maxV: 2950, g: 1900, wallR: 0.48, floorR: 0.24, maxBounce: 1, bounceMin: 860, barBreak: 1480, winBreak: 1580, hardV: 1460, sq: 0.42, patSq: 0.04, wallCling: 1300, wallBounce: 2050, slideMin: 380, bowlingMin: 680, bowling: 0.52, freeze: 0.032 },
  normal: { gain: 0.38, maxV: 3350, g: 2050, wallR: 0.62, floorR: 0.35, maxBounce: 2, bounceMin: 760, barBreak: 1580, winBreak: 1680, hardV: 1540, sq: 0.72, patSq: 0.05, wallCling: 1360, wallBounce: 2250, slideMin: 320, bowlingMin: 580, bowling: 0.78, freeze: 0.042 },
  bouncy: { gain: 0.46, maxV: 3800, g: 2150, wallR: 0.76, floorR: 0.46, maxBounce: 2, bounceMin: 640, barBreak: 1680, winBreak: 1760, hardV: 1620, sq: 1.0,  patSq: 0.08, wallCling: 1260, wallBounce: 2180, slideMin: 260, bowlingMin: 480, bowling: 1.0,  freeze: 0.048 },
  off:    { gain: 0.30, maxV: 2100, g: 2000, wallR: 0.25, floorR: 0,    maxBounce: 0, bounceMin: 9e9, barBreak: 9e9,  winBreak: 9e9,  hardV: 1650, sq: 0,    patSq: 0,    wallCling: 0,    wallBounce: 0,    slideMin: 9e9, bowlingMin: 9e9, bowling: 0,    freeze: 0 },
};
const phys = () => {
  const key = String(opt('physics', 'soft'));
  return Object.prototype.hasOwnProperty.call(PHYS, key) ? PHYS[key] : PHYS.soft;
};
const playfulPhysics = () => on('creative') && phys() !== PHYS.off;
// 原地滑动采样窗口，稳定采样时复用刚过期的点。
function recordMove(path, e) {
  let point;
  while (path.length && now - path[0].t >= 0.12) point = path.shift();
  point ??= {};
  point.x = e.x; point.y = e.y; point.t = now;
  path.push(point);
}
/** 拖拽出手测速：保留方向 + tanh 柔化曲线 + 45ms 防 IPC 尖峰窗口，让高 DPI/高刷鼠标轻中重力度分层更宽 */
function throwVel(path, endX, endY, gain, maxV, out = {}) {
  out.vx = out.vy = 0;
  let i = path.length;
  while (i && now - path[i - 1].t < 0.105) i--;
  const a = path[i], last = path[path.length - 1];
  if (!a || (now - last.t > 0.065 && Math.hypot(endX - last.x, endY - last.y) < 6)) return out;
  const dx = endX - a.x, dy = endY - a.y, dist = Math.hypot(dx, dy);
  if (dist < 8) return out;
  const span = Math.max(now - a.t, 0.045);
  const speed = maxV * Math.tanh(((dist / span) * gain) / maxV);
  out.vx = (dx / dist) * speed; out.vy = (dy / dist) * speed;
  return out;
}
const fpsSetting = () => {
  const v = String(opt('fps', 'auto'));
  return v === '30' || v === '60' ? v : 'auto';
};
/** 运动动画目标帧间隔（ms）；静止/待机不走这里，仍按动作本身低帧率休眠 */
function motionMs() {
  if (space?.saver) return 33;
  const f = fpsSetting();
  if (f === '30') return 33;
  if (f === '60') return 16;
  const hz = clamp(Number(space?.hz) || 60, 30, 240);
  return Math.max(4, Math.floor(1000 / hz));
}
/** 几只大小不一样，像一家子 */
const BUILD = [1, 0.72, 0.88, 0.62, 0.8];
const baseSize = i => (clamp(Number(opt('size', 112)) || 112, 40, 220) / CELL.w) * BUILD[i];

// ---------- 图层管理器：避免重复删除、杜绝 NaN ----------
const liveLayers = new Set();
const capturedLayers = new Set();
const layerZ = new Map();
let zSerial = 0;
function setLayer(name, v) {
  if (v == null) {
    // SetCapture 依赖原窗口。保护也覆盖设置回显、全屏与省电切换的清理路径。
    if (capturedLayers.has(name)) return;
    for (const p of pets) if (p.name === name && (p.grab || p.mode === 'held')) return;
    for (const t of toys) if (t.slot === name && t.grab) return;
    if (!liveLayers.delete(name)) return;
    layerZ.delete(name);
    desk.layer(name, null);
    return;
  }
  if (!liveLayers.has(name)) {
    if (liveLayers.size >= 15) return;
    liveLayers.add(name);
    layerZ.set(name, ++zSerial);
  }
  desk.layer(name, v);
}

// 仅在松手附着或起跳落座之后调用。更新坐标不会改变宿主的窗口顺序。
function ensureStackZ(base) {
  for (let down = base, d = 0; down.stackRider && d < 4; d++) {
    const up = down.stackRider;
    if (!up.grab && !capturedLayers.has(up.name) && up.mode !== 'held' && (layerZ.get(up.name) ?? 0) <= (layerZ.get(down.name) ?? 0)) {
      setLayer(up.name, null);
      up.shown = '';
      up.draw();
      if (up.talk && up.talk.until > now) {
        setLayer(`say${up.i}`, null);
        up.drawTalk(true);
      }
    }
    down = up;
  }
}

// ---------- 布局与可站立区域 ----------
function cut(l, r, holes) {
  let v = [[l, r]];
  for (const [a, b] of holes) v = v.flatMap(([x, y]) => (b <= x || a >= y ? [[x, y]] : [[x, a], [b, y]].filter(([p, q]) => q > p)));
  return v.filter(([a, b]) => b - a >= 4);
}
const box = o => ({ l: o.x, r: o.x + o.w, t: o.y, b: o.y + o.h, id: o.id });
const validRect = o => o && [o.x, o.y, o.w, o.h].every(Number.isFinite) && o.w > 0 && o.h > 0;
const floorY = s => (s?.bar?.low ? s.bar.y : s?.h ?? 1080);
const barBottom = s => (s?.bar && !s.bar.low ? s.bar.y + s.bar.h : 0);
let spaceSeq = 0, spaceBoxes = null;
const spotsCache = new Map();
const noSpots = Object.freeze([]);
function layoutBoxes(s) {
  return {
    winsBoxes: (s.windows ?? []).map(box),
    dockBox: s.dock && box(s.dock),
    islandBox: s.island && box(s.island),
    barItemBoxes: (s.bar?.items ?? []).map(i => box({ x: s.bar.x + i.x - 6, w: i.w + 12, y: s.bar.y, h: s.bar.h })),
  };
}

/** 拖动已固定的宠物时，按各候选区域固定后的规则找支撑，真正落稳才写设置。 */
function spots(s, k, manual = false) {
  if (!s || s.full) return noSpots;
  const pinned = pinZone(), floorTop = on('floor_top'), onBar = on('onbar'), onWin = on('onwin');
  const key = `${spaceSeq}|${Math.round(k * 10000)}|${manual ? 1 : 0}|${pinned}|${floorTop ? 1 : 0}|${onBar ? 1 : 0}|${onWin ? 1 : 0}`;
  const cached = s === space && spotsCache.get(key);
  if (cached) return cached;
  const { winsBoxes: wins, dockBox: dock, islandBox, barItemBoxes } = s === space ? spaceBoxes : layoutBoxes(s);
  const out = [], isle = islandBox ? [islandBox] : [], open = s.island?.open ? isle : [];
  const add = (at, l, r, y, sk, solid, id) => {
    const w = (CELL.bw * sk) / 2, h = CELL.bh * sk;
    const holes = solid.filter(b => b.t < y && b.b > y - h).map(b => [b.l - w, b.r + w]);
    for (const [a, b] of cut(l + w, r - w, holes)) out.push(Object.freeze({ at, id, y, l: a, r: b, k: sk }));
  };
  const top = barBottom(s), floor = floorY(s);
  const repin = manual && pinned !== 'free';
  const stayBottom = floorTop || pinned === 'floor' || repin;
  if (s.bar && s.bar.h > 2 && (onBar || pinned === 'bar' || repin)) {
    add('bar', s.bar.x, s.bar.x + s.bar.w, s.bar.y + s.bar.h, Math.min(k, (s.bar.h - 2) / CELL.bh), [...isle, ...barItemBoxes]);
  }
  const things = [...wins, ...open];
  if (dock && s.dock.pos === 0) add('dock', dock.l, dock.r, dock.t, k, (stayBottom || pinned === 'dock') ? open : things);
  // 底部置顶或固定底部模式：窗口不再把屏幕底边挖成“悬崖”，仅礼让底部 Dock 实体区域
  const floorHoles = stayBottom ? (dock && s.dock.pos === 0 ? [dock] : []) : (dock ? [...things, dock] : things);
  add('floor', 0, s.w, floor, k, floorHoles);
  if (onWin || pinned === 'win' || repin) for (const w of wins) {
    if (w.t - CELL.bh * k < top || w.t > floor - 4) continue;
    add('win', Math.max(0, w.l), Math.min(s.w, w.r), w.t, k, [...things.filter(o => o !== w), ...(dock ? [dock] : [])], w.id);
  }
  if (s === space) spotsCache.set(key, Object.freeze(out));
  return out;
}

const arc = (a, b, h, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t - h * 4 * t * (1 - t) });
/** 抛物线起跳高度：保证轨迹最高点高出起点与终点中较高者 lift 像素，落向目标上方 */
function jumpH(fromY, toY, lift) {
  const dy = Math.abs(fromY - toY);
  return (dy / 2 + lift + Math.sqrt(lift * (dy + lift))) / 2;
}
function clear(s, a, b, h, k) {
  if (on('floor_top') || pinZone() === 'floor' || (a.at === 'dock' && pinZone() === 'dock')) {
    // 底部置顶或固定底部模式下无需因遮挡窗口而被迫“瞬移”，只需确保不飞出屏幕上沿即可跳
    for (let i = 1; i < 12; i++) if (arc(a, b, h, i / 12).y - CELL.bh * k < 0) return false;
    return true;
  }
  const w = (CELL.bw * k) / 2 - 3, tall = CELL.bh * k;
  const wins = s === space ? spaceBoxes.winsBoxes : layoutBoxes(s).winsBoxes;
  for (let i = 1; i < 16; i++) {
    const p = arc(a, b, h, i / 16);
    if (p.y - tall < 0) return false;
    for (const o of wins) if (o.l < p.x + w && o.r > p.x - w && o.t < p.y - 3 && o.b > p.y - tall) return false;
  }
  return true;
}
const inside = (p, x, slack = 2) => x >= p.l - slack && x <= p.r + slack;

// ---------- 局部矢量特效系统（最多 3 块小包围盒图层，60 FPS 限频，用完即毁） ----------
const FX_SLOTS = ['fx0', 'fx1', 'fx2'];
const fxBursts = [];
let fxNextDraw = 0;

/** 构造闭合星芒/动漫冲击徽章折线坐标（支持上下不同半径，防止顶栏处被屏幕上沿裁平） */
function starPts(cx, cy, spikes, rxOut, ryOut, rxIn, ryIn, rot = 0, jitter = null, minY = -9999) {
  const pts = [];
  const total = spikes * 2;
  for (let i = 0; i <= total; i++) {
    const idx = i % total;
    const a = rot + (idx / total) * Math.PI * 2;
    const j = jitter ? jitter[idx] : 1;
    const isOut = idx % 2 === 0;
    const rx = (isOut ? rxOut : rxIn) * j;
    const ry = (isOut ? ryOut : ryIn) * j;
    pts.push(`${n1(cx + Math.cos(a) * rx)} ${n1(Math.max(minY, cy + Math.sin(a) * ry))}`);
  }
  return pts.join(' ');
}

/** 半圆/弧形冲击波折线（用于顶栏向下扩散或地面向上扩散，避免多余半圆突进顶栏/屏幕外） */
function arcPts(cx, cy, rx, ry, a0, a1, steps = 16) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    pts.push(`${n1(cx + Math.cos(a) * rx)} ${n1(cy + Math.sin(a) * ry)}`);
  }
  return pts.join(' ');
}

/** 动漫粗描边文字（4向墨线 + 偏置硬阴影 + 亮色字芯） */
function drawComicText(draw, x, y, w, h, sz, txt, fg, ink = '#141418') {
  const s = safeText(txt);
  draw.push(`text ${n1(x + 2.4)} ${n1(y + 2.4)} ${n1(w)} ${n1(h)} ${n1(sz)} c ${ink} ${s}`);
  draw.push(`text ${n1(x - 1.5)} ${n1(y - 1.3)} ${n1(w)} ${n1(h)} ${n1(sz)} c ${ink} ${s}`);
  draw.push(`text ${n1(x + 1.5)} ${n1(y - 1.3)} ${n1(w)} ${n1(h)} ${n1(sz)} c ${ink} ${s}`);
  draw.push(`text ${n1(x - 1.5)} ${n1(y + 1.4)} ${n1(w)} ${n1(h)} ${n1(sz)} c ${ink} ${s}`);
  draw.push(`text ${n1(x + 1.5)} ${n1(y + 1.4)} ${n1(w)} ${n1(h)} ${n1(sz)} c ${ink} ${s}`);
  draw.push(`text ${n1(x)} ${n1(y)} ${n1(w)} ${n1(h)} ${n1(sz)} c ${fg} ${s}`);
}

/** 动漫锯齿拟声词冲击徽章（偏置黑影 + 亮黄/红锯齿填充 + 粗墨线描边 + 描边大字） */
function drawComicBadge(draw, cx, cy, txt, scale, fill = '#FFE600', rim = '#FF3B30') {
  if (scale < 0.15) return;
  const chars = [...txt].reduce((n, c) => n + (c.charCodeAt(0) > 255 ? 1.05 : 0.6), 0);
  const rx = Math.max(42, chars * 12 + 22) * scale;
  const ry = 25 * scale;
  const jitter = [1.06, 0.96, 1.12, 0.93, 1.04, 0.96, 1.1, 0.94, 1.05, 0.96, 1.11, 0.94, 1.04, 0.95, 1.08, 0.94, 1.06, 0.95, 1.1, 0.94];
  // 偏置漫画黑影 + 亮黄星芯 + 红边锯齿 + 粗墨外框
  draw.push(`poly ${n1(5.0 * scale)} #141418 ${starPts(cx + 3 * scale, cy + 3 * scale, 10, rx, ry, rx * 0.74, ry * 0.68, 0.14, jitter)}`);
  draw.push(`rect ${n1(cx - rx * 0.7)} ${n1(cy - ry * 0.62)} ${n1(rx * 1.4)} ${n1(ry * 1.24)} ${n1(12 * scale)} ${fill}`);
  draw.push(`poly ${n1(6.2 * scale)} ${fill} ${starPts(cx, cy, 10, rx * 0.88, ry * 0.86, rx * 0.64, ry * 0.6, 0.14, jitter)}`);
  draw.push(`poly ${n1(3.0 * scale)} ${rim} ${starPts(cx, cy, 10, rx * 0.96, ry * 0.95, rx * 0.73, ry * 0.67, 0.14, jitter)}`);
  draw.push(`poly ${n1(2.4 * scale)} #141418 ${starPts(cx, cy, 10, rx, ry, rx * 0.76, ry * 0.7, 0.14, jitter)}`);
  const sz = clamp(18.5 * scale, 9, 23);
  drawComicText(draw, cx - rx, cy - sz * 0.66, rx * 2, sz * 1.38, sz, txt, '#FFFFFF', '#141418');
}

/** 动漫/玻璃四角星芒 */
function drawSparkle4(draw, cx, cy, r, c, ink = null) {
  if (r < 2) return;
  const w = Math.max(1.1, r * 0.22);
  if (ink) {
    draw.push(`line ${n1(cx - r)} ${n1(cy)} ${n1(cx + r)} ${n1(cy)} ${n1(w + 1.8)} ${ink}`);
    draw.push(`line ${n1(cx)} ${n1(cy - r)} ${n1(cx)} ${n1(cy + r)} ${n1(w + 1.8)} ${ink}`);
  }
  draw.push(`line ${n1(cx - r)} ${n1(cy)} ${n1(cx + r)} ${n1(cy)} ${n1(w)} ${c}`);
  draw.push(`line ${n1(cx)} ${n1(cy - r)} ${n1(cx)} ${n1(cy + r)} ${n1(w)} ${c}`);
  draw.push(`circle ${n1(cx)} ${n1(cy)} ${n1(Math.max(1.2, r * 0.24))} #FFFFFF`);
}

/** 旋转三角形玻璃碎片折线 */
function shardTri(cx, cy, r, ang, aspect = 0.55) {
  const c0 = Math.cos(ang), s0 = Math.sin(ang);
  const p1 = [cx + c0 * r * 1.35, cy + s0 * r * 1.35];
  const p2 = [cx + Math.cos(ang + 2.35) * r * aspect, cy + Math.sin(ang + 2.35) * r * aspect];
  const p3 = [cx + Math.cos(ang - 2.2) * r * (aspect + 0.25), cy + Math.sin(ang - 2.2) * r * (aspect + 0.25)];
  return `${n1(p1[0])} ${n1(p1[1])} ${n1(p2[0])} ${n1(p2[1])} ${n1(p3[0])} ${n1(p3[1])} ${n1(p1[0])} ${n1(p1[1])}`;
}

const CANDY = ['#FF8FAB', '#FFC2D1', '#80ED99', '#FFE66D', '#72EFDD', '#FFFFFF'];
const ARCADE = ['#FF3B5C', '#FFD93D', '#38E54D', '#4DD2FF', '#FFFFFF'];
const PIXEL_INK = '#1A1A2E';
// 3×5 点阵。每一行的低三位从左往右读，连续像素合并成一条矩形。
const GLYPHS = {
  '1': [2, 6, 2, 2, 7], '0': [7, 5, 5, 5, 7], '+': [0, 2, 7, 2, 0],
  U: [5, 5, 5, 5, 7], P: [7, 5, 7, 4, 4], C: [7, 4, 4, 4, 7],
  R: [6, 5, 6, 5, 5], I: [7, 2, 2, 2, 7], T: [7, 2, 2, 2, 2],
  K: [5, 5, 6, 5, 5], O: [2, 5, 5, 5, 2], Z: [7, 1, 2, 4, 7],
  '!': [2, 2, 2, 0, 2], '?': [7, 1, 2, 0, 2],
};
const snapPixel = v => Math.round(v / 2) * 2;
function pixelRect(draw, x, y, w, h, color) {
  draw.push(`rect ${snapPixel(x)} ${snapPixel(y)} ${w} ${h} 0 ${color}`);
}

function pixelWord(draw, text, x, y, color) {
  const left = snapPixel(x) - (text.length * 8 - 2);
  for (let outline = 2; outline >= 0; outline -= 2) {
    for (let i = 0; i < text.length; i++) {
      const glyph = GLYPHS[text[i]];
      for (let row = 0; row < 5; row++) {
        for (let col = 0; col < 3; col++) {
          if (!(glyph[row] & (4 >> col))) continue;
          const first = col;
          while (col < 2 && (glyph[row] & (4 >> (col + 1)))) col++;
          pixelRect(draw, left + i * 16 + first * 4 - outline, y + row * 4 - outline,
            (col - first + 1) * 4 + outline * 2, 4 + outline * 2, outline ? PIXEL_INK : color);
        }
      }
    }
  }
}

function drawPixelFx(draw, b, t) {
  const { lx, ly, kind, items } = b;
  const fade = 1 - t, travel = 1 - fade * fade;
  for (let i = 0; i < items.bits.length; i++) {
    const p = items.bits[i], r = Math.max(2, snapPixel(p.size * (1 - t * 0.8)));
    const x = snapPixel(lx + p.x * travel), y = snapPixel(ly + p.y * travel + items.gravity * t * t);
    if (kind === 'wind') {
      pixelRect(draw, x - 10, y, 20, 2, p.color);
    } else if (kind === 'love') {
      pixelRect(draw, x - 3 * r, y - r, 6 * r, 2 * r, PIXEL_INK);
      pixelRect(draw, x - 2 * r, y - 2 * r, 2 * r, 2 * r, ARCADE[0]);
      pixelRect(draw, x + r, y - 2 * r, r, 2 * r, ARCADE[0]);
      pixelRect(draw, x - 2 * r, y - r, 4 * r, 2 * r, ARCADE[0]);
      pixelRect(draw, x - r, y + r, 2 * r, r, ARCADE[0]);
      pixelRect(draw, x - 2 * r, y - 2 * r, r, r, '#FFFFFF');
    } else if (i % 3 === 0 || kind === 'dizzy') {
      pixelRect(draw, x - 2 * r - 2, y - 4, 4 * r + 4, 8, PIXEL_INK);
      pixelRect(draw, x - 4, y - 2 * r - 2, 8, 4 * r + 4, PIXEL_INK);
      pixelRect(draw, x - 2 * r, y - 2, 4 * r, 4, p.color);
      pixelRect(draw, x - 2, y - 2 * r, 4, 4 * r, p.color);
      pixelRect(draw, x - 2, y - 2, 4, 4, '#FFFFFF');
    } else {
      pixelRect(draw, x - r - 2, y - r - 2, 2 * r + 4, 2 * r + 4, PIXEL_INK);
      pixelRect(draw, x - r, y - r, 2 * r, 2 * r, p.color);
    }
  }
  if (items.word && t < 0.88) {
    const x = clamp(lx, 44, b.w - 44), y = clamp(ly - 26 - 30 * travel, 4, b.h - 26);
    pixelWord(draw, items.word, x, y, t < 0.15 ? '#FFFFFF' : '#FFD93D');
  }
}

function drawCandyFx(draw, b, t) {
  const { lx, ly, kind, items } = b;
  const fade = 1 - t, travel = 1 - fade * fade, broken = kind === 'break';
  for (let i = 0; i < 3; i++) {
    const f = (t - i * 0.075) / 0.75;
    if (f < 0 || f >= 1) continue;
    const radius = 8 + (broken ? 100 : 52) * (1 - (1 - f) ** 2);
    const w = n1(0.6 + 3.4 * (1 - f)), color = CANDY[i * 2];
    if (broken) draw.push(`poly ${w} ${color} ${arcPts(lx, ly, radius, radius * 0.62, 0, Math.PI)}`);
    else if (kind === 'slam') {
      draw.push(`poly ${w} ${color} ${arcPts(lx, ly - radius * 0.26, radius * 1.4, radius * 0.26, 0, 2 * Math.PI, 24)}`);
    } else draw.push(`ring ${n1(lx)} ${n1(ly)} ${n1(radius)} ${w} 1 ${color}`);
  }
  for (let i = 0; i < items.bits.length; i++) {
    const p = items.bits[i], r = p.size * (1 - t * 0.85);
    const x = lx + p.x * travel, y = ly + p.y * travel + items.gravity * t * t;
    if (i % 3 === 0) drawSparkle4(draw, x, y, r * 2, p.color);
    else if (broken) {
      const w = r * (1.7 + 0.8 * Math.cos(t * 12 + i));
      draw.push(`rect ${n1(x - w / 2)} ${n1(y - r * 0.65)} ${n1(w)} ${n1(r * 1.3)} ${n1(r * 0.44)} ${p.color}`);
    } else {
      draw.push(`circle ${n1(x)} ${n1(y)} ${n1(r)} ${p.color}`,
        `circle ${n1(x - r * 0.28)} ${n1(y - r * 0.3)} ${n1(r * 0.33)} #FFFFFF`);
    }
  }
}

function spawnFx(kind, cx, cy, extra = {}) {
  const style = fxMode();
  if (style === 'off' || !space || space.full || space.saver || space.idle) return;
  // 塔散开时多人同时翻滚，给撞击、星环等一次性反馈留出槽位。
  if (kind === 'wind' && fxBursts.some(b => b.kind === 'wind' && now - b.start < 0.09)) return;
  let w = 180, h = 120, dur = 0.48, anchorY = 0.5, items = [];
  const impact = kind === 'break' || kind === 'slam' || kind === 'wall' || kind === 'hit';
  if (style === 'pixel' || (style === 'pastel' && impact)) {
    const broken = kind === 'break', slam = kind === 'slam', wall = kind === 'wall';
    const palette = style === 'pixel' ? ARCADE : CANDY;
    w = broken ? 284 : impact ? 216 : 150;
    h = broken ? 194 : impact ? 156 : 108;
    anchorY = broken ? 0.26 : slam || !impact ? 0.83 : 0.5;
    dur = broken ? 0.72 : impact ? 0.56 : kind === 'wind' ? 0.24 : 0.72;
    const word = broken ? '1UP!' : slam ? '+100!' : kind === 'hit' ? any(['CRIT!', 'KO!'])
      : kind === 'question' ? '?' : kind === 'zzz' ? 'ZZ' : '';
    const bits = [], n = broken ? 18 : impact ? 12 : kind === 'love' ? 3 : 6;
    for (let i = 0; i < n; i++) {
      const a = (i + 0.5) * (impact && !broken && !slam ? 2 : 1) * Math.PI / n;
      let x = Math.cos(a) * rand(0.42, 0.9) * w / 2;
      let y = Math.sin(a) * rand(0.5, 0.9) * h * (broken ? 0.51 : slam ? 0.68 : 0.4);
      if (wall) x = Math.abs(x) * (extra.dir || 1);
      if (slam || !impact) y = -y - 12;
      if (kind === 'wind') { x = Math.sign(extra.vx || 1) * rand(12, 58); y = rand(-30, 8); }
      bits.push({ x, y, size: rand(3.2, 6.4), color: palette[i % palette.length] });
    }
    items = { bits, word, gravity: broken ? 36 : impact ? 14 : 0 };
  } else if (kind === 'break') {
    if (style === 'comic') {
      w = 340; h = 215; dur = 0.7; anchorY = 0.26;
      // 1. 动漫放射集中线（向四周和下方爆射）
      const speedLines = [];
      const slCount = 16;
      for (let i = 0; i < slCount; i++) {
        const a = -0.22 + (i / (slCount - 1)) * (Math.PI + 0.44) + rand(-0.06, 0.06);
        const palette = ['#141418', '#FF3B30', '#FFE600', '#FFFFFF'];
        speedLines.push({
          a, r0: rand(14, 30), r1: rand(78, 138), w: rand(2.0, 4.4),
          c: palette[i % palette.length], delay: rand(0, 0.05),
        });
      }
      // 2. 粗墨线动漫闪电裂纹
      const cracks = [];
      for (let i = 0; i < 6; i++) {
        const baseA = 0.14 + (i / 5) * (Math.PI - 0.28) + rand(-0.08, 0.08);
        const pts = [[0, 0]];
        let px = 0, py = 0;
        for (let j = 1; j <= 3; j++) {
          const len = rand(18, 34), da = baseA + (j % 2 ? 0.34 : -0.34) + rand(-0.1, 0.1);
          px += Math.cos(da) * len; py += Math.abs(Math.sin(da)) * len;
          pts.push([px, py]);
        }
        cracks.push({ pts, w: rand(2.2, 3.2), c: i % 2 ? '#FFF24D' : '#FFFFFF' });
      }
      // 3. 漫画飞溅碎块与四角星芒
      const chunks = [];
      for (let i = 0; i < 11; i++) {
        const a = 0.08 + (i / 10) * (Math.PI - 0.16) + rand(-0.1, 0.1), sp = rand(140, 320);
        chunks.push({
          x: Math.cos(a) * rand(12, 26), y: Math.sin(a) * rand(4, 16), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.72,
          r: rand(4.2, 7.6), c: any(['#FFE600', '#FF5733', '#5AC8FA', '#FFFFFF']),
        });
      }
      const sparkles = Array.from({ length: 5 }, (_, i) => {
        const a = 0.2 + (i / 4) * (Math.PI - 0.4) + rand(-0.12, 0.12);
        return { a, dist: rand(52, 118), r: rand(6.5, 11), c: i % 2 ? '#FFE600' : '#FFFFFF', delay: rand(0.02, 0.14) };
      });
      const starJitter = Array.from({ length: 24 }, (_, i) => (i % 2 === 0 ? rand(0.86, 1.2) : rand(0.85, 1.05)));
      items = {
        speedLines, cracks, chunks, sparkles, starJitter,
        badgeOffX: rand(-14, 14),
        stamp: any([L('咔嚓!', 'CRACK!'), L('轰隆!', 'SMASH!'), L('哐当!', 'WHAM!')]),
      };
    } else if (style === 'glass') {
      w = 295; h = 190; dur = 0.72; anchorY = 0.24;
      // 蛛网状主裂纹 + 两圈环向横裂纹
      const rayCount = 8;
      const cracks = [];
      const ringPts1 = [], ringPts2 = [];
      for (let i = 0; i < rayCount; i++) {
        const baseA = 0.06 + (i / (rayCount - 1)) * (Math.PI - 0.12) + rand(-0.05, 0.05);
        const pts = [[0, 0]];
        let px = 0, py = 0;
        for (let j = 1; j <= 3; j++) {
          const len = rand(18, 34), da = baseA + rand(-0.24, 0.24);
          px += Math.cos(da) * len; py += Math.abs(Math.sin(da)) * len;
          pts.push([px, py]);
          if (j === 1) ringPts1.push([px, py]);
          if (j === 2) ringPts2.push([px, py]);
        }
        cracks.push({ pts, w: rand(1.5, 2.3), c: i % 2 ? '#D9F4FF' : '#FFFFFF' });
      }
      // 水平破口线（贴合顶栏/窗顶边缘）
      cracks.push({ pts: [[-rand(38, 62), 0], [0, 2], [rand(38, 62), 0]], w: 2.2, c: '#FFFFFF' });
      // 旋转飞溅尖角玻璃片 + 反光星芒
      const shards = [];
      for (let i = 0; i < 13; i++) {
        const a = rand(0.12, Math.PI - 0.12), sp = rand(95, 270);
        shards.push({
          x: rand(-22, 22), y: rand(-2, 10), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.75 + rand(20, 90),
          r: rand(4.5, 9.5), ang: rand(0, 6.28), vr: rand(-10, 10), aspect: rand(0.42, 0.68),
          c: any(['#FFFFFF', '#D9F4FF', '#B5E6FF', '#EEF9FF']),
        });
      }
      const glints = Array.from({ length: 4 }, () => ({ x: rand(-68, 68), y: rand(10, 66), r: rand(5, 8.5), delay: rand(0.03, 0.2) }));
      items = { cracks, webs: [ringPts1, ringPts2], shards, glints };
    } else {
      // minimal 极简：利落双色细裂纹 + 单细环 + 少量微碎屑
      w = 210; h = 130; dur = 0.44; anchorY = 0.28;
      const cracks = [];
      for (let i = 0; i < 4; i++) {
        const baseA = 0.25 + (i / 3) * (Math.PI - 0.5) + rand(-0.08, 0.08);
        const pts = [[0, 0]];
        let px = 0, py = 0;
        for (let j = 1; j <= 2; j++) {
          const len = rand(15, 25), da = baseA + rand(-0.22, 0.22);
          px += Math.cos(da) * len; py += Math.abs(Math.sin(da)) * len;
          pts.push([px, py]);
        }
        cracks.push({ pts, w: 1.5, c: '#FFFFFF' });
      }
      const shards = Array.from({ length: 5 }, () => ({
        x: rand(-18, 18), y: rand(0, 8), vx: rand(-150, 150), vy: rand(40, 190),
        r: rand(2.5, 4.2), ang: rand(0, 6.28), vr: rand(-7, 7), aspect: 0.55, c: '#FFFFFF',
      }));
      items = { cracks, shards };
    }
  } else if (kind === 'slam') {
    w = style === 'comic' ? 280 : 240; h = style === 'comic' ? 124 : 96; dur = style === 'minimal' ? 0.34 : 0.52; anchorY = 0.85;
    const n = style === 'minimal' ? 4 : style === 'comic' ? 12 : 8;
    const puffs = [];
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1;
      puffs.push({ x: side * rand(8, 28), y: -rand(2, 10), vx: side * rand(80, 240), vy: -rand(35, 160), r: rand(3.2, style === 'comic' ? 7.8 : 5.5), c: any(style === 'comic' ? ['#FFF7D6', '#FFE066', '#FFFFFF'] : ['#F2ECE4', '#E6DDD1', '#FFFFFF']) });
    }
    const rays = style === 'comic' ? Array.from({ length: 8 }, (_, i) => ({ a: -Math.PI + 0.22 + (i / 7) * (Math.PI - 0.44), r1: rand(46, 86), c: i % 2 ? '#141418' : '#FFE600' })) : [];
    items = { puffs, rays, ring: style !== 'minimal', stamp: style === 'comic' && extra.hard ? any([L('咚!', 'THUD!'), L('嘭!', 'BAM!')]) : null };
  } else if (kind === 'wall') {
    w = style === 'comic' ? 150 : 120; h = style === 'comic' ? 150 : 120; dur = 0.34;
    const dir = extra.dir || 1, n = style === 'minimal' ? 3 : 8, sparks = [];
    for (let i = 0; i < n; i++) {
      sparks.push({ x: 0, y: rand(-18, 18), vx: dir * rand(70, 210), vy: rand(-140, 140), r: rand(2.2, style === 'comic' ? 4.8 : 4), c: any(style === 'comic' ? ['#FFE600', '#FF5733', '#FFFFFF'] : ['#FFFFFF', '#D9F4FF', '#FFE066']) });
    }
    const rays = style === 'comic' ? Array.from({ length: 6 }, (_, i) => ({ a: (dir > 0 ? 0 : Math.PI) + (-0.9 + (i / 5) * 1.8), r1: rand(34, 62), c: i % 2 ? '#141418' : '#FFE600' })) : [];
    items = { sparks, rays, dir };
  } else if (kind === 'hit') {
    w = style === 'comic' ? 190 : 150; h = style === 'comic' ? 155 : 130; dur = 0.46;
    const sparks = [];
    for (let i = 0; i < (style === 'minimal' ? 4 : 10); i++) {
      const a = (i / 10) * Math.PI * 2 + rand(-0.18, 0.18), sp = rand(95, 225);
      sparks.push({ x: 0, y: 0, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: rand(2.5, 5), c: any(['#FFE600', '#FF5733', '#FFFFFF']) });
    }
    const rays = style === 'comic' ? Array.from({ length: 8 }, (_, i) => ({ a: (i / 8) * Math.PI * 2 + 0.2, r1: rand(44, 72), c: i % 2 ? '#141418' : '#FFE600' })) : [];
    items = { sparks, rays, ring: style !== 'minimal', stamp: style === 'comic' ? L('砰!', 'BONK!') : null };
  } else if (kind === 'love') {
    w = 130; h = 110; dur = 0.72;
    const glyphs = [];
    const syms = extra.combo >= 4 ? ['♥', '♪', '★', '♥'] : ['♥', '♪', '✦'];
    for (let i = 0; i < (style === 'minimal' ? 2 : syms.length); i++) {
      glyphs.push({ x: rand(-26, 26), y: rand(6, 20), vx: rand(-26, 26), vy: -rand(45, 78), s: syms[i], c: syms[i] === '♥' ? '#FF5E7E' : syms[i] === '★' ? '#FFB800' : '#FF9500' });
    }
    items = { glyphs };
  } else if (kind === 'dizzy') {
    w = 130; h = 68; dur = 0.95;
    items = { stars: [0, 2.09, 4.18] };
  } else if (kind === 'dust') {
    w = 96; h = 56; dur = 0.28;
    const puffs = Array.from({ length: style === 'minimal' ? 2 : 4 }, () => ({ x: rand(-8, 8), y: rand(-4, 4), vx: (extra.dir || 1) * rand(25, 80), vy: -rand(15, 55), r: rand(2.2, 4.4), c: '#F2ECE4' }));
    items = { puffs };
  } else if (kind === 'zzz') {
    w = 72; h = 72; dur = 1.4;
    items = { z: true };
  } else if (kind === 'sweat') {
    w = 54; h = 76; dur = 0.68; anchorY = 0.28;
    items = { dir: extra.dir || 1 };
  } else if (kind === 'spark') {
    w = 132; h = 86; dur = 0.31; anchorY = 0.82;
    items = Array.from({ length: style === 'minimal' ? 3 : 7 }, (_, i) => ({
      vx: (extra.dir || 1) * rand(36, 185), vy: -rand(60, 170), smoke: i % 3 === 0,
    }));
  } else if (kind === 'wind') {
    w = 196; h = 196; dur = 0.24;
    items = { angle: Math.atan2(-(extra.vy ?? 0), -(extra.vx ?? 1)) };
  } else if (kind === 'question') {
    w = 68; h = 74; dur = 0.72;
    items = { glyph: any(['?', '!']) };
  } else if (kind === 'crown_pop') {
    w = 116; h = 116; dur = 0.48;
  }
  const ox = clamp(style === 'pixel' ? snapPixel(cx - w / 2) : cx - w / 2, 0, Math.max(0, space.w - w));
  const oy = clamp(style === 'pixel' ? snapPixel(cy - h * anchorY) : cy - h * anchorY, 0, Math.max(0, space.h - h));
  let slot = FX_SLOTS.find(s => !fxBursts.some(b => b.slot === s));
  if (!slot) {
    const transient = name => name === 'wind' || name === 'dust' || name === 'spark';
    const replace = fxBursts.findIndex(b => now - b.start >= b.dur || transient(b.kind));
    if (replace < 0 && transient(kind)) return;
    slot = fxBursts.splice(Math.max(0, replace), 1)[0].slot;
  }
  fxBursts.push({ slot, kind, style, x: ox, y: oy, w, h, lx: cx - ox, ly: cy - oy, start: now, dur, items });
}

function clearAllFx() {
  fxNextDraw = 0;
  fxBursts.length = 0;
  for (const s of FX_SLOTS) setLayer(s, null);
}

function stepFx() {
  if (!fxBursts.length) { fxNextDraw = 0; return 1000; }
  if (now < fxNextDraw) return Math.max(8, (fxNextDraw - now) * 1000);
  fxNextDraw = now + 0.016; // 特效绘制上限锁定 60 FPS，不随 200Hz 重复重绘矢量画布
  for (let i = fxBursts.length - 1; i >= 0; i--) {
    const b = fxBursts[i], el = now - b.start, t = el / b.dur;
    if (t >= 1) { setLayer(b.slot, null); fxBursts.splice(i, 1); continue; }
    const draw = [], fade = 1 - t, { lx, ly, items } = b;
    if (b.style === 'pixel') drawPixelFx(draw, b, t);
    else if (b.style === 'pastel' && items.bits) drawCandyFx(draw, b, t);
    else if (b.kind === 'break') {
      if (b.style === 'comic') {
        // 1. 首帧动漫冲击闪光（贴合破口向下半扇炸开，绝不在屏幕上沿被裁平）
        if (t < 0.28) {
          const ft = t / 0.28, pop = Math.sin(ft * Math.PI);
          const ro = 24 + ease(Math.min(1, ft * 1.6)) * 52, ri = ro * 0.44;
          const ry = Math.min(ro * 0.72, Math.max(22, ly - 6));
          draw.push(`poly ${n1(Math.max(1.2, 4.4 * pop))} #141418 ${starPts(lx, ly + 4, 12, ro * 1.15, ry * 1.08, ri * 1.15, ry * 0.48, 0.1, items.starJitter, 5)}`);
          draw.push(`poly ${n1(Math.max(0.8, 2.8 * pop))} #FFE600 ${starPts(lx, ly + 4, 12, ro, ry, ri, ry * 0.44, 0.1, items.starJitter, 6)}`);
          if (ft < 0.65) draw.push(`circle ${n1(lx)} ${n1(ly + 4)} ${n1(16 * (1 - ft / 0.65))} #FFFFFF`);
        }
        // 1b. 向下扩散的半弧动漫冲击波
        if (t < 0.46) {
          const rt = t / 0.46, rx = 18 + ease(rt) * 76, ry = 14 + ease(rt) * 58, lw = Math.max(0.8, 4.4 * (1 - rt));
          const wave = arcPts(lx, ly + 2, rx, ry, 0.05, Math.PI - 0.05, 16);
          draw.push(`poly ${n1(lw + 2.2 * (1 - rt))} #141418 ${wave}`);
          draw.push(`poly ${n1(lw)} #FFE600 ${wave}`);
        }
        // 2. 漫画放射集中线（向外高速划出并收细）
        if (t < 0.56) {
          for (const sl of items.speedLines) {
            const st = clamp((t - sl.delay) / 0.5, 0, 1);
            if (st <= 0 || st >= 1) continue;
            const head = sl.r0 + ease(Math.min(1, st * 1.7)) * (sl.r1 - sl.r0);
            const tail = sl.r0 + ease(Math.max(0, (st - 0.18) / 0.82)) * (sl.r1 - sl.r0);
            const lw = sl.w * (1 - st * 0.72);
            if (head - tail < 3 || lw < 0.6) continue;
            draw.push(`line ${n1(lx + Math.cos(sl.a) * tail)} ${n1(Math.max(4, ly + Math.sin(sl.a) * tail))} ${n1(lx + Math.cos(sl.a) * head)} ${n1(Math.max(4, ly + Math.sin(sl.a) * head))} ${n1(lw)} ${sl.c}`);
          }
        }
        // 3. 粗墨线动漫闪电裂纹（黑底 + 亮黄/白芯，深浅壁纸皆高对比）
        if (t < 0.82) {
          const grow = Math.min(1, t * 5.2), cf = 1 - Math.max(0, (t - 0.42) / 0.4);
          for (const cr of items.cracks) {
            const coords = cr.pts.map(([px, py]) => `${n1(lx + px * grow)} ${n1(ly + py * grow)}`).join(' ');
            const lw = cr.w * cf;
            if (lw < 0.5) continue;
            draw.push(`poly ${n1(lw + 2.4 * cf)} #141418 ${coords}`);
            draw.push(`poly ${n1(lw)} ${cr.c} ${coords}`);
          }
        }
        // 4. 粗墨边漫画方块碎块 + 四角动漫星芒
        for (const s of items.chunks) {
          const sx = lx + s.x + s.vx * el, sy = ly + s.y + s.vy * el + 520 * el * el;
          const sr = s.r * (1 - t * 0.85);
          if (sr < 1.4 || sx < -10 || sx > b.w + 10 || sy > b.h + 10) continue;
          const bw = sr * 1.9, bh = sr * 1.45;
          draw.push(`rect ${n1(sx - bw / 2 - 1.4)} ${n1(sy - bh / 2 - 1.4)} ${n1(bw + 2.8)} ${n1(bh + 2.8)} 2 #141418`);
          draw.push(`rect ${n1(sx - bw / 2)} ${n1(sy - bh / 2)} ${n1(bw)} ${n1(bh)} 1.2 ${s.c}`);
        }
        for (const sp of items.sparkles) {
          const st = clamp((t - sp.delay) / 0.52, 0, 1);
          if (st <= 0 || st >= 1) continue;
          const sr = sp.r * Math.sin(st * Math.PI);
          const dist = sp.dist * (0.55 + 0.45 * ease(st));
          drawSparkle4(draw, lx + Math.cos(sp.a) * dist, ly + Math.sin(sp.a) * dist, sr, sp.c, '#141418');
        }
        // 5. 弹性弹出的动漫拟声词锯齿冲击徽章
        if (items.stamp && t >= 0.02 && t < 0.78) {
          const bt = (t - 0.02) / 0.76;
          const sc = bt < 0.18 ? (0.35 + ease(bt / 0.18) * 0.82)
            : bt < 0.34 ? (1.17 - ((bt - 0.18) / 0.16) * 0.17)
            : bt < 0.74 ? 1.0
            : Math.max(0, 1 - (bt - 0.74) / 0.26);
          const bx = clamp(lx + items.badgeOffX, 64, b.w - 64);
          const by = clamp(ly + 66 - ease(Math.min(1, bt * 2.6)) * 12, 36, b.h - 34);
          drawComicBadge(draw, bx, by, items.stamp, sc);
        }
      } else if (b.style === 'glass') {
        // 破玻璃：冲击白光 + 向下半弧冲击波 + 蛛网双色裂纹 + 旋转尖角玻璃碎片 + 晶芒
        const grow = Math.min(1, t * 5.0);
        if (t < 0.16) {
          const ft = 1 - t / 0.16;
          draw.push(`circle ${n1(lx)} ${n1(ly + 2)} ${n1(13 * ft)} #FFFFFF`);
        }
        if (t < 0.46) {
          const rt = t / 0.46, rx = 14 + ease(rt) * 72, ry = 10 + ease(rt) * 52, lw = Math.max(0.7, 3.4 * (1 - rt));
          draw.push(`poly ${n1(lw + 1.2)} #1D2D3D ${arcPts(lx + 1, ly + 2, rx, ry, 0.04, Math.PI - 0.04, 16)}`);
          draw.push(`poly ${n1(lw)} #D9F4FF ${arcPts(lx, ly + 1, rx, ry, 0.04, Math.PI - 0.04, 16)}`);
        }
        if (t < 0.88) {
          const cf = 1 - Math.max(0, (t - 0.46) / 0.42);
          // 蛛网环向横裂纹
          for (const web of items.webs) {
            if (web.length < 2) continue;
            const sh = web.map(([px, py]) => `${n1(lx + px * grow + 1)} ${n1(ly + py * grow + 1)}`).join(' ');
            const fg = web.map(([px, py]) => `${n1(lx + px * grow)} ${n1(ly + py * grow)}`).join(' ');
            draw.push(`poly ${n1(Math.max(0.5, 1.5 * cf))} #1D2D3D ${sh}`);
            draw.push(`poly ${n1(Math.max(0.4, 1.0 * cf))} #CFF0FF ${fg}`);
          }
          // 主放射裂纹
          for (const cr of items.cracks) {
            const sh = cr.pts.map(([px, py]) => `${n1(lx + px * grow + 1.1)} ${n1(ly + py * grow + 1.1)}`).join(' ');
            const fg = cr.pts.map(([px, py]) => `${n1(lx + px * grow)} ${n1(ly + py * grow)}`).join(' ');
            draw.push(`poly ${n1(Math.max(0.7, (cr.w + 1.1) * cf))} #1D2D3D ${sh}`);
            draw.push(`poly ${n1(Math.max(0.5, cr.w * cf))} ${cr.c} ${fg}`);
          }
        }
        for (const s of items.shards) {
          const sx = lx + s.x + s.vx * el, sy = ly + s.y + s.vy * el + 490 * el * el;
          const sr = s.r * (1 - t * 0.8);
          if (sr < 1.1 || sx < -10 || sx > b.w + 10 || sy > b.h + 10) continue;
          const ang = s.ang + s.vr * el;
          draw.push(`poly ${n1(Math.max(0.7, sr * 0.28))} #1D2D3D ${shardTri(sx + 0.9, sy + 0.9, sr, ang, s.aspect)}`);
          draw.push(`poly ${n1(Math.max(0.6, sr * 0.24))} ${s.c} ${shardTri(sx, sy, sr, ang, s.aspect)}`);
        }
        for (const g of items.glints) {
          const gt = clamp((t - g.delay) / 0.36, 0, 1);
          if (gt <= 0 || gt >= 1) continue;
          drawSparkle4(draw, lx + g.x, ly + g.y, g.r * Math.sin(gt * Math.PI), '#FFFFFF');
        }
      } else {
        // minimal 极简破屏：利落向下半弧 + 双色细裂纹 + 少量微碎屑
        const grow = Math.min(1, t * 4.8);
        if (t < 0.45) {
          const rt = t / 0.45, rx = 10 + ease(rt) * 48, ry = 8 + ease(rt) * 34;
          draw.push(`poly ${n1(Math.max(0.6, 2.4 * (1 - rt)))} #26303C ${arcPts(lx + 0.8, ly + 1, rx, ry, 0.06, Math.PI - 0.06, 14)}`);
          draw.push(`poly ${n1(Math.max(0.5, 1.8 * (1 - rt)))} #FFFFFF ${arcPts(lx, ly, rx, ry, 0.06, Math.PI - 0.06, 14)}`);
        }
        if (t < 0.8) {
          const cf = 1 - Math.max(0, (t - 0.38) / 0.42);
          for (const cr of items.cracks) {
            const sh = cr.pts.map(([px, py]) => `${n1(lx + px * grow + 0.8)} ${n1(ly + py * grow + 0.8)}`).join(' ');
            const fg = cr.pts.map(([px, py]) => `${n1(lx + px * grow)} ${n1(ly + py * grow)}`).join(' ');
            draw.push(`poly ${n1(Math.max(0.5, 1.8 * cf))} #26303C ${sh}`);
            draw.push(`poly ${n1(Math.max(0.4, 1.2 * cf))} ${cr.c} ${fg}`);
          }
        }
        for (const s of items.shards) {
          const sx = lx + s.x + s.vx * el, sy = ly + s.y + s.vy * el + 430 * el * el, sr = s.r * fade;
          if (sr >= 0.8 && sx >= -6 && sx <= b.w + 6 && sy <= b.h + 6) draw.push(`poly ${n1(Math.max(0.6, sr * 0.35))} ${s.c} ${shardTri(sx, sy, sr, s.ang + s.vr * el, s.aspect)}`);
        }
      }
    } else if (b.kind === 'slam') {
      const gy = b.h - 16;
      if (items.ring && t < 0.48) {
        const rt = t / 0.48, rx = 14 + ease(rt) * 66, ry = 10 + ease(rt) * 34;
        const wave = arcPts(lx, gy, rx, ry, -Math.PI + 0.06, -0.06, 14);
        if (b.style === 'comic') draw.push(`poly ${n1(Math.max(1.0, 5.0 * (1 - rt)))} #141418 ${wave}`);
        draw.push(`poly ${n1(Math.max(0.7, 3.2 * (1 - rt)))} ${b.style === 'comic' ? '#FFE600' : '#FFF4D6'} ${wave}`);
      }
      if (b.style === 'comic' && t < 0.42) {
        const rt = t / 0.42;
        for (const ray of items.rays) {
          const h1 = 16 + ease(Math.min(1, rt * 1.6)) * ray.r1, t1 = 14 + ease(Math.max(0, (rt - 0.2) / 0.8)) * ray.r1;
          if (h1 - t1 > 3) draw.push(`line ${n1(lx + Math.cos(ray.a) * t1)} ${n1(gy + Math.sin(ray.a) * t1)} ${n1(lx + Math.cos(ray.a) * h1)} ${n1(gy + Math.sin(ray.a) * h1)} ${n1(Math.max(0.8, 3 * (1 - rt)))} ${ray.c}`);
        }
      }
      for (const p of items.puffs) {
        const px = lx + p.x + p.vx * el, py = gy + p.y + p.vy * el + 270 * el * el, r = p.r * fade;
        if (r >= 0.8) {
          if (b.style === 'comic') draw.push(`circle ${n1(px)} ${n1(py)} ${n1(r + 1.4)} #141418`);
          draw.push(`circle ${n1(px)} ${n1(py)} ${n1(r)} ${p.c}`);
        }
      }
      if (items.stamp && t < 0.68) {
        const bt = t / 0.68;
        const sc = bt < 0.2 ? (0.4 + ease(bt / 0.2) * 0.72) : bt < 0.72 ? 0.96 : Math.max(0, 1 - (bt - 0.72) / 0.28);
        drawComicBadge(draw, clamp(lx, 56, b.w - 56), clamp(gy - 52 - ease(Math.min(1, bt * 2)) * 10, 30, gy - 22), items.stamp, sc * 0.86, '#FFE600', '#FF6B2B');
      }
    } else if (b.kind === 'wall' || b.kind === 'hit') {
      if (items.ring && t < 0.52) {
        const rt = t / 0.52;
        if (b.style === 'comic') draw.push(`ring ${n1(lx)} ${n1(ly)} ${n1(8 + ease(rt) * 44)} ${n1(Math.max(1.0, 4.6 * (1 - rt)))} 1 #141418`);
        draw.push(`ring ${n1(lx)} ${n1(ly)} ${n1(8 + ease(rt) * 42)} ${n1(Math.max(0.7, 3.0 * (1 - rt)))} 1 #FFE600`);
      }
      if (items.rays?.length && t < 0.5) {
        const rt = t / 0.5;
        for (const ray of items.rays) {
          const h1 = 8 + ease(Math.min(1, rt * 1.6)) * ray.r1, t1 = 6 + ease(Math.max(0, (rt - 0.2) / 0.8)) * ray.r1;
          if (h1 - t1 > 2) draw.push(`line ${n1(lx + Math.cos(ray.a) * t1)} ${n1(ly + Math.sin(ray.a) * t1)} ${n1(lx + Math.cos(ray.a) * h1)} ${n1(ly + Math.sin(ray.a) * h1)} ${n1(Math.max(0.8, 2.8 * (1 - rt)))} ${ray.c}`);
        }
      }
      for (const s of items.sparks) {
        const sx = lx + s.x + s.vx * el, sy = ly + s.y + s.vy * el, r = s.r * fade;
        if (r >= 0.8) {
          if (b.style === 'comic') draw.push(`circle ${n1(sx)} ${n1(sy)} ${n1(r + 1.3)} #141418`);
          draw.push(`circle ${n1(sx)} ${n1(sy)} ${n1(r)} ${s.c}`);
        }
      }
      if (items.stamp && t < 0.72) {
        const bt = t / 0.72;
        const sc = bt < 0.2 ? (0.4 + ease(bt / 0.2) * 0.72) : bt < 0.72 ? 0.96 : Math.max(0, 1 - (bt - 0.72) / 0.28);
        drawComicBadge(draw, clamp(lx, 52, b.w - 52), clamp(ly - 8 - ease(Math.min(1, bt * 2)) * 8, 28, b.h - 28), items.stamp, sc * 0.84, '#FFE600', '#FF3B30');
      }
    } else if (b.kind === 'love') {
      for (const g of items.glyphs) {
        const gx = lx + g.x + g.vx * el, gy = ly + g.y + g.vy * el, sz = 14 * (0.65 + 0.55 * fade);
        if (sz >= 7) draw.push(`text ${n1(gx - 12)} ${n1(gy - 12)} 24 24 ${n1(sz)} c ${g.c} ${g.s}`);
      }
    } else if (b.kind === 'dizzy') {
      const ang = el * 7.5;
      for (const a0 of items.stars) {
        const a = ang + a0, sx = lx + Math.cos(a) * 34, sy = ly + Math.sin(a) * 11, sz = 11 + Math.sin(a) * 2.5;
        draw.push(`text ${n1(sx - 10)} ${n1(sy - 10)} 20 20 ${n1(sz * (0.4 + 0.6 * fade))} c #FFB800 ★`);
      }
    } else if (b.kind === 'dust') {
      for (const p of items.puffs) {
        const px = lx + p.x + p.vx * el, py = ly + p.y + p.vy * el, r = p.r * fade;
        if (r >= 0.7) draw.push(`circle ${n1(px)} ${n1(py)} ${n1(r)} ${p.c}`);
      }
    } else if (b.kind === 'sweat') {
      const x = lx + items.dir * Math.sin(t * Math.PI) * 6, y = ly + t * t * 38;
      const r = 5 * Math.sin(Math.PI * Math.min(0.99, t * 0.8 + 0.18));
      draw.push(`line ${n1(x)} ${n1(y - r * 1.6)} ${n1(x)} ${n1(y)} ${n1(r)} #68C9FF`,
        `circle ${n1(x)} ${n1(y)} ${n1(r)} #42AEF5`, `circle ${n1(x - r * 0.35)} ${n1(y - r * 0.4)} ${n1(r * 0.33)} #FFFFFF`);
    } else if (b.kind === 'spark') {
      for (const p of items) {
        const x = lx + p.vx * el, y = ly + p.vy * el + 115 * el * el;
        if (p.smoke) draw.push(`circle ${n1(x)} ${n1(y)} ${n1(1 + 5 * fade)} #FFFFFF`);
        else drawSparkle4(draw, x, y, 5 * fade, '#FFBD48');
      }
    } else if (b.kind === 'wind') {
      const c = Math.cos(items.angle), s = Math.sin(items.angle);
      for (const side of [-1, 0, 1]) {
        const pts = [];
        for (let j = 0; j <= 6; j++) {
          const dx = 6 + 45 * t + j * 7 * fade, dy = side * (13 + j * j * 0.24);
          pts.push(n1(lx + dx * c - dy * s), n1(ly + dx * s + dy * c));
        }
        draw.push(`poly ${n1(0.6 + 1.6 * fade)} ${side ? '#FFFFFF' : '#BEEFFF'} ${pts.join(' ')}`);
      }
    } else if (b.kind === 'question') {
      // text 原语不能旋转，用斜折线画问号或惊叹号。
      const x = lx + Math.sin(t * 5) * 4, y = ly - t * 16, k = 0.75 + 0.4 * fade;
      const shape = items.glyph === '?' ? [[-6,-6], [-4,-10], [2,-11], [6,-8], [5,-3], [0,1], [0,4]] : [[0,-11], [0,4]];
      const pts = shape.map(([u, v]) => `${n1(x + (u - v * 0.24) * k)} ${n1(y + v * k)}`).join(' ');
      for (const [w, color] of [[6, '#624028'], [3, '#FFE686']]) {
        draw.push(`poly ${n1(w * k)} ${color} ${pts}`, `circle ${n1(x - 2.4 * k)} ${n1(y + 10 * k)} ${n1(w * k * 0.53)} ${color}`);
      }
    } else if (b.kind === 'crown_pop') {
      const r = 6 + 36 * (1 - fade * fade);
      draw.push(`ring ${n1(lx)} ${n1(ly)} ${n1(r)} ${n1(0.5 + 2.4 * fade)} 1 #FFC34D`);
      for (let j = 0; j < 5; j++) {
        const a = j * Math.PI * 0.4 + t;
        drawSparkle4(draw, lx + Math.cos(a) * r, ly + Math.sin(a) * r, 7 * fade, '#FFE38C');
      }
    } else if (b.kind === 'zzz') {
      const rise = t * 34, sz1 = 10 + t * 5, sz2 = 8 + t * 4;
      draw.push(`text ${n1(lx - 12 + Math.sin(t * 5) * 4)} ${n1(b.h - 24 - rise)} 24 20 ${n1(sz1)} c #FFFFFF Z`);
      if (t > 0.25) draw.push(`text ${n1(lx + 4 - Math.sin(t * 5) * 4)} ${n1(b.h - 14 - rise * 0.7)} 20 18 ${n1(sz2)} c #E3EDF8 z`);
    }
    if (draw.length) setLayer(b.slot, { x: b.x, y: b.y, w: b.w, h: b.h, hit: false, draw });
    else setLayer(b.slot, null);
  }
  if (!fxBursts.length) { fxNextDraw = 0; return 1000; }
  return 16;
}

// ---------- 可追逐、可拨动的物理橘子（按宠物数动态最多 5 颗，严守总图层 <= 15/16） ----------
const TOY_SLOTS = ['toy0', 'toy1', 'toy2', 'toy3', 'toy4'];
const toys = [];
// 逗引成功时橘子已被吃掉，但承接鼠标的透明窗口要一直保留到 up/cancel。
const caughtSlots = new Set();
const maxToys = (n = pets.length) => Math.max(0, clamp(15 - n * 2 - FX_SLOTS.length, 2, TOY_SLOTS.length) - caughtSlots.size);
function orangeRadius() {
  return clamp(Math.round(14.5 * baseSize(0)), 8, 14);
}

function trimOranges(cap = maxToys()) {
  cap = Math.max(0, cap);
  while (toys.length > cap) {
    // 优先淘汰离所有卡皮巴拉最远且最老的橘子，尽量不删嘴边那一颗
    const victim = toys.filter(t => !t.grab).sort((a, b) => {
      const ca = pets.some(p => p.chaseToy === a && Math.abs(p.x - a.x) < 160) ? 1 : 0;
      const cb = pets.some(p => p.chaseToy === b && Math.abs(p.x - b.x) < 160) ? 1 : 0;
      return ca - cb || a.born - b.born;
    })[0];
    if (!victim) break; // 鼠标捕获中的逗引橘子不能被弹出的橘子挤掉
    removeOrange(victim);
  }
}

function spawnOrange(x, y, vx, vy) {
  if (!space || space.full) return null;
  trimOranges(maxToys() - 1);
  if (toys.length >= maxToys()) return null;
  const slot = TOY_SLOTS.find(s => !caughtSlots.has(s) && !toys.some(t => t.slot === s));
  const r = orangeRadius();
  // 连续点扔多颗橘子时尽量错开落点，避免叠在同一处
  let sx = x;
  if (sx == null) {
    let bestX = rand(space.w * 0.16, space.w * 0.84), bestGap = -1;
    for (let i = 0; i < 6; i++) {
      const cand = rand(space.w * 0.14, space.w * 0.86);
      const minGap = toys.length ? Math.min(...toys.map(t => Math.abs(t.x - cand))) : 9999;
      if (minGap > bestGap) { bestGap = minGap; bestX = cand; }
      if (minGap > 180) break;
    }
    sx = bestX;
  }
  const sy = y ?? (barBottom(space) + 24);
  const origin = clamp(sx, r + 8, space.w - r - 8);
  for (let i = 0; i <= 2 * toys.length; i++) {
    const offset = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (2 * r + 2);
    sx = clamp(origin + offset, r + 8, space.w - r - 8);
    if (toys.every(t => Math.hypot(sx - t.x, sy - t.y) >= r + t.r + 1)) break;
  }
  const o = {
    slot, r,
    x: sx, y: sy, rally: 0, lastPasser: null, juggles: 0, lastJuggleAt: 0,
    vx: vx ?? rand(-320, 320),
    vy: vy ?? rand(-140, 40),
    rot: 0, rotBin: 0, born: now, groundedAt: null, kicks: 0, grab: null, last: now, drawn: false, move: {},
  };
  toys.push(o);
  drawOrange(o, true);
  return o;
}

function orangeArt(cx, cy, r, rotRad) {
  const d = r * 2.28;
  const deg = ((Math.round(((rotRad * 180) / Math.PI) / 4) * 4) % 360 + 360) % 360;
  return [`sprite ${n1(cx - d / 2)} ${n1(cy - d * 0.54)} ${n1(d)} ${n1(d)} 1 1 0 orange.png${deg ? ` ${deg}` : ''}`];
}

// 以对应帧的橘心为原点，在宠物的局部坐标里画装扮。墙面、翻滚和面板共用一套图形。
function hatArt(kind, cx, cy, k, deg, hasFruit) {
  const draw = [];
  if (kind === 'none') return draw;
  const rad = deg * Math.PI / 180, c = Math.cos(rad) * k, s = Math.sin(rad) * k;
  const base = hasFruit ? (kind === 'towel' ? 7 : -10) : 13;
  const xy = (x, y) => `${n1(cx + x * c - (y + base) * s)} ${n1(cy + x * s + (y + base) * c)}`;
  const stroke = (w, color, ...points) => {
    let path = `poly ${n1(w * k)} ${color}`;
    for (let i = 0; i < points.length; i += 2) path += ' ' + xy(points[i], points[i + 1]);
    draw.push(path);
  };
  const dot = (x, y, r, color) => draw.push(`circle ${xy(x, y)} ${n1(r * k)} ${color}`);
  if (kind === 'sprout') {
    stroke(2.8, '#4D9E36', 0, 1, -1, -5, 1, -12);
    stroke(6.6, '#6BCB4B', -1, -7, -6, -11, -11, -12);
    stroke(6.8, '#8CE063', 1, -10, 5, -14, 11, -15);
    stroke(1.6, '#4D9E36', -8, -11, -1, -7, 1, -10, 7, -14);
    dot(8, -16, 1.3, '#E7FFBE');
  } else if (kind === 'flower') {
    for (let i = 0; i < 5; i++) {
      const a = i * Math.PI * 0.4 - Math.PI / 2;
      dot(6.4 * Math.cos(a), -8 + 6.4 * Math.sin(a), 5, '#FF9EBB');
    }
    dot(0, -8, 4.1, '#FFE066');
    dot(-1, -9, 1.4, '#FFF5D0');
  } else if (kind === 'towel') {
    // 粗圆头笔划叠成两层折巾，转到墙面时条纹也跟着转。
    stroke(10, '#4A3B32', -13, 0, 13, 0);
    stroke(7.5, '#F7F5F0', -13, 0, 13, 0);
    stroke(2, '#7CC6FE', -9, -3, -9, 3);
    stroke(2, '#7CC6FE', 9, -3, 9, 3);
    stroke(1.5, '#C7D7E2', -5, 1, 13, 1);
    stroke(1.5, '#FFFFFF', -5, -2, 12, -2);
  } else if (kind === 'crown') {
    const rim = [-10, 0, -13, -13, -6, -7, 0, -17, 6, -7, 13, -13, 10, 0, -10, 0];
    stroke(4.5, '#5C3D08', ...rim);
    stroke(6.5, '#FFD13B', -8, -4, 8, -4);
    stroke(3.5, '#FFD13B', -3, -7, 0, -12, 3, -7);
    stroke(2, '#FFD13B', ...rim);
    dot(-7, -4, 2, '#4DD2FF');
    dot(0, -6, 2.7, '#FF4D6D');
    dot(7, -4, 2, '#4DD2FF');
  }
  return draw;
}

function drawOrange(o, force = false) {
  if (!force && o.drawn && o.drawX === o.x && o.drawY === o.y && o.drawRot === o.rot) return;
  o.drawX = o.x; o.drawY = o.y; o.drawRot = o.rot;
  const s = o.r * 2 + 12, x = +(o.x - s / 2).toFixed(1), y = +(o.y - s / 2).toFixed(1);
  const bin = Math.round(((o.rot * 180) / Math.PI) / 4) % 90;
  const rotChanged = bin !== o.rotBin;
  const redraw = !o.drawn || force || rotChanged;
  if (!redraw && o.move.x === x && o.move.y === y) return;
  o.move.x = x; o.move.y = y;
  const v = redraw ? { x, y } : o.move;
  if (redraw) {
    const cx = s / 2, cy = s / 2;
    Object.assign(v, {
      w: s, h: s, hit: true, near: 0,
      draw: orangeArt(cx, cy, o.r, o.rot),
    });
    o.drawn = true;
    o.rotBin = bin;
  }
  setLayer(o.slot, v);
}

function removeOrange(o) {
  const i = toys.indexOf(o);
  if (i < 0 || o.grab) return;
  toys.splice(i, 1);
  endLure(o);
  if (capturedLayers.has(o.slot)) {
    caughtSlots.add(o.slot);
    setLayer(o.slot, { draw: [] });
  } else setLayer(o.slot, null);
  for (const p of pets) if (p.chaseToy === o) p.chaseToy = null;
}

function clearAllToys() {
  for (const o of toys.slice()) {
    if (o.grab) endLure(o);
    else removeOrange(o);
  }
}

/** 尽量为每只卡皮巴拉分配离自己最近且不扎堆的橘子：若多只正追同一颗旧橘子，仅保留最近的那一只，其余自动分头去追新橘子 */
function assignOranges(allowBar = false, except = null) {
  const free = toys.filter(t => !t.grab);
  if (!free.length) return false;
  const byToy = new Map();
  for (const p of pets) {
    if (p.chaseToy && toys.includes(p.chaseToy) && p.mode !== 'gone') {
      if (!byToy.has(p.chaseToy)) byToy.set(p.chaseToy, []);
      byToy.get(p.chaseToy).push(p);
    }
  }
  const keep = new Set();
  for (const [toy, list] of byToy) {
    list.sort((a, b) => Math.hypot(toy.x - a.x, toy.y - a.y) - Math.hypot(toy.x - b.x, toy.y - b.y));
    keep.add(list[0]);
  }
  const claimed = new Map();
  for (const t of toys) claimed.set(t, 0);
  for (const p of keep) claimed.set(p.chaseToy, (claimed.get(p.chaseToy) || 0) + 1);

  const candidates = pets.filter(p =>
    p !== except && p.mode !== 'gone' && p.mode !== 'held' && p.mode !== 'fall' && p.mode !== 'slide' && p.mode !== 'wallslide'
    && !(p.mode === 'rest' && p.act === 'eat')
    && !keep.has(p)
    && (allowBar || (p.at !== 'bar' && (p.mode === 'rest' || p.mode === 'walk') && p.act !== 'sleep' && !p.then)),
  );
  candidates.sort((a, b) => (a.at === 'bar' ? 1 : 0) - (b.at === 'bar' ? 1 : 0));
  let assigned = keep.size > 0;
  for (const p of candidates) {
    const pick = free.slice().sort((a, b) => {
      const ca = claimed.get(a) || 0, cb = claimed.get(b) || 0;
      const da = Math.hypot(a.x - p.x, a.y - p.y), db = Math.hypot(b.x - p.x, b.y - p.y);
      return (ca - cb) * 520 + (da - db);
    })[0];
    if (pick && (p.chaseToy === pick || p.chase(pick, allowBar))) {
      claimed.set(pick, (claimed.get(pick) || 0) + 1);
      assigned = true;
    }
  }
  return assigned;
}

const orangeHead = {};
function stepToys() {
  if (!toys.length || !space || space.full) return 1000;
  const floor = floorY(space), dock = space.dock?.pos === 0 ? spaceBoxes.dockBox : null;
  let moving = false, held = false;
  for (let i = toys.length - 1; i >= 0; i--) {
    const o = toys[i], dt = Math.min(0.05, Math.max(0.001, now - o.last));
    o.last = now;
    if (o.receiver && (now > o.passUntil || o.receiver.chaseToy !== o)) o.receiver = null;
    // 只要还有卡皮巴拉在积极追赶，就自动续命不半路消失
    for (const p of pets) if (p.chaseToy === o && (p.mode === 'walk' || p.mode === 'hop')) {
      o.born = Math.max(o.born, now - 10);
      break;
    }
    if (now - o.born > 35 && !o.grab) { removeOrange(o); continue; }
    if (o.grab) { held = true; continue; }
    const wasY = o.y;
    // 屏幕上方外侧同样用紧凑回拉重力，避免甩出屏幕上沿后久久不回
    o.vy += (o.y < 0 ? 5200 : 2100) * dt;
    o.x += o.vx * dt;
    o.y += o.vy * dt;
    if (Math.abs(o.vx) > 6) o.rot += (o.vx * dt) / o.r;
    if (o.x < o.r + 4 || o.x > space.w - o.r - 4) { o.x = clamp(o.x, o.r + 4, space.w - o.r - 4); o.vx *= -0.72; }
    // 如果 Dock 刚升起盖住了橘子，把橘子托到 Dock 上沿或顺滑推到外侧，不埋在 Dock 后面
    let ground = floor;
    if (dock && o.x >= dock.l - o.r && o.x <= dock.r + o.r) {
      if (wasY + o.r <= dock.t + 12 && o.y + o.r >= dock.t) ground = dock.t;
      else if (o.y + o.r > dock.t + 12) { o.y = dock.t - o.r; o.vy = Math.min(o.vy, -180); ground = dock.t; }
    }
    if (o.y + o.r >= ground) {
      o.y = ground - o.r;
      if (o.receiver && now >= o.passAt - 0.06 && Math.abs(o.receiver.x - o.x) < o.receiver.half + o.r) {
        // 接球点落在鼻尖，先卸掉落地反弹速度，下一步由接球者决定回顶或吃掉。
        o.vx = o.vy = 0;
        o.passAt = now;
      } else if (Math.abs(o.vy) > 150) { o.vy *= -0.52; o.vx *= 0.86; }
      else { o.vy = 0; o.vx *= Math.exp(-3.2 * dt); if (Math.abs(o.vx) < 8) o.vx = 0; }
    }
    // born 会被追逐续期，单独记录连续接地时间，避免刚弹出、正传球的橘子被吃掉。
    if (o.y + o.r >= ground && o.vy === 0) o.groundedAt ??= now;
    else o.groundedAt = null;
    if (Math.abs(o.vx) > 2 || Math.abs(o.vy) > 2 || o.y < 0) moving = true;
    // 接力传球有指定接收者。其它飞行橘子每帧只允许一只宠物触球。
    if (o.groundedAt != null || o.receiver || Math.hypot(o.vx, o.vy) <= 140 || now - o.born <= 0.04 || now - o.lastJuggleAt <= 0.16) continue;
    for (const p of pets) {
      if (p.grab || p.stackRider || p.act === 'sleep' || p.act === 'eat'
          || (o.poppedBy === p && now - o.born < 0.35)
          || (p.mode !== 'rest' && p.mode !== 'walk' && p.mode !== 'wallcling' && p.mode !== 'stack')) continue;
      const head = p.headPos(orangeHead);
      if (Math.hypot(o.x - head.x, o.y - head.y) > 32 * p.k + o.r) continue;
      if (!p.hasOrange && o.vy > -60) {
        removeOrange(o);
        p.restoreOrange();
        p.squash(1.12, 0.88);
        spawnFx('crown_pop', head.x, head.y);
        p.say(L('稳稳接住！', 'Clean catch!'), 1.4);
        p.next = 0;
        break;
      }
      if (playfulPhysics() && !p.stackHost && !p.onWall && o.vy > 110 && o.juggles < 2 && toys.length <= 2) {
        o.juggles++; o.lastJuggleAt = now;
        o.y = head.y - o.r - 4;
        o.vy = -rand(380, 480);
        o.vx = clamp(o.vx * 0.4 + rand(-90, 90), -240, 240);
        p.squash(1.1, 0.9);
        spawnFx('crown_pop', head.x, head.y);
        p.say(L(`颠球 x${o.juggles}！`, `Juggle x${o.juggles}!`), 1.1);
        p.next = 0; moving = true;
        break;
      }
    }
  }
  // 多颗橘子之间柔和弹性碰撞，不叠成一个圆
  for (let i = 0; i < toys.length; i++) {
    const a = toys[i];
    if (a.grab) continue;
    for (let j = i + 1; j < toys.length; j++) {
      const b = toys[j];
      if (b.grab) continue;
      const dx = b.x - a.x, dy = b.y - a.y, minD = a.r + b.r + 2;
      const d = Math.hypot(dx, dy);
      if (d < minD) {
        const nx = d ? dx / d : 1, ny = d ? dy / d : 0, push = (minD - d) * 0.5;
        a.x -= nx * push; a.y -= ny * push;
        b.x += nx * push; b.y += ny * push;
        const rvx = b.vx - a.vx, rvy = b.vy - a.vy, vn = rvx * nx + rvy * ny;
        if (vn < 0) {
          const imp = -0.82 * vn;
          a.vx -= imp * nx; a.vy -= imp * ny;
          b.vx += imp * nx; b.vy += imp * ny;
          moving = true;
        }
      }
    }
  }
  for (const o of toys) drawOrange(o);
  return moving ? motionMs() : held ? 32 : 120;
}

function toyMouseEvent(o, e) {
  if (e.type === 'cancel') { o.grab = null; endLure(o); return; }
  if (e.button !== 0 && e.type !== 'move') return;
  if (e.type === 'down') {
    o.grab = { x: e.x, y: e.y, holdStart: now, stillSince: now, stillPos: { x: o.x, y: o.y }, crew: [],
      path: [{ x: e.x, y: e.y, t: now }] };
    o.born = now; o.groundedAt = null; o.vx = o.vy = o.rally = 0; o.lastPasser = o.receiver = null;
    for (const p of pets) if (p.chaseToy === o) { p.chaseToy = null; p.then = null; }
  }
  if (e.type === 'move' && o.grab) {
    o.x = e.x; o.y = e.y; o.vx = 0; o.vy = 0;
    const g = o.grab;
    if (Math.hypot(o.x - g.stillPos.x, o.y - g.stillPos.y) > 36) {
      g.stillPos.x = o.x; g.stillPos.y = o.y; g.stillSince = now;
    }
    recordMove(g.path, e);
    drawOrange(o);
  }
  if (e.type === 'up' && o.grab) {
    const tv = throwVel(o.grab.path, e.x, e.y, 0.34, 1750);
    o.x = e.x; o.y = e.y; o.grab = null; o.born = now;
    endLure(o);
    if (on('creative') && Math.hypot(tv.vx, tv.vy) < 360 && wearOrange(o)) return;
    if (Math.hypot(tv.vx, tv.vy) > 40) {
      o.vx = tv.vx;
      o.vy = tv.vy;
    } else {
      // 轻点一下橘子：往上弹一跳并吸引空闲卡皮巴拉来追
      o.vx = rand(-320, 320); o.vy = -520;
    }
    assignOranges(false);
  }
}

// ---------- 时段问候小台词 ----------
function timeLine() {
  const h = new Date().getHours();
  if (h >= 23 || h < 5) return any([L('这么晚还不睡呀', 'Up late tonight?'), L('夜深啦，早点歇', 'Time to wind down'), L('困困的…', 'Getting sleepy...')]);
  if (h >= 6 && h <= 10) return any([L('早安，今天也稳稳的', 'Morning, stay chill'), L('新的一天开始啦', 'Fresh new day')]);
  if (h >= 11 && h <= 13) return any([L('该干饭啦', 'Lunchtime!'), L('中午吃点啥', "What's for lunch?")]);
  if (h >= 17 && h <= 19) return any([L('快下班了吗', 'Wrapping up?'), L('傍晚风真舒服', 'Nice evening breeze')]);
  return any([L('…', '…'), L('不急，慢慢来', 'No rush'), L('橘子还在头上', 'Orange still balanced'), L('今天也很稳', 'All chill today'), L('发会儿呆', 'Just vibing')]);
}

// ---------- 状态 ----------
let space = null, now = time(), pets = [], picked = null, fed = desk.storage.get('fed', 0);
const canPeer = typeof desk.send === 'function';
let paperPlaneOnline = false, planeDropTipAt = 0, planeLandTipAt = 0, planeBonkTipAt = 0;
let planeGustTipAt = 0, planeRingTipAt = 0, planeBallReturnAt = 0;
let windGustDir = 1, windGustStart = 0, windGustUntil = 0;
let planeFan = null;
let lastAirdropCallAt = 0, lastTowerBeaconAt = 0;

function sendPlane(data) {
  if (!canPeer) return false;
  try { desk.send('paper-plane', data); return true; } catch { return false; }
}
// 只迁移宿主会接受的旧值，否则本地设置会被宿主拒绝的值覆盖。
{
  const saved = desk.storage.get('quick', {}) ?? {};
  const allowed = { floor_top: ['0', '1'], dodge: ['0', '1'], pin: PIN_ZONES,
    physics: Object.keys(PHYS), fx: FX_MODES, hat: HAT_MODES, fps: ['auto', '60', '30'] };
  for (const [k, choices] of Object.entries(allowed)) {
    const value = String(saved[k]);
    if (!choices.includes(value)) continue;
    if (typeof desk.set === 'function') setOpt(k, value);
    else quick[k] = value;
  }
  if (Object.keys(saved).length !== Object.keys(quick).length) desk.storage.set('quick', quick);
}
if (pinZone() !== 'free' && lastPinChoice !== pinZone()) rememberPin(pinZone());

// ---------- 同伴救援：逐帧复用预测结果，最后一小段沿用上次的落点 ----------
const catchPrediction = {};
function predictFallX(falling, targetY, out = catchPrediction) {
  const dy = targetY - falling.y;
  if (!space || falling.mode !== 'fall' || falling.removed || falling.v <= -380 || dy < 68) return null;
  const P = phys(), v = falling.v;
  const t = (Math.sqrt(v * v + 2 * P.g * dy) - v) / P.g;
  if (t < 0.08 || t > 1.45) return null;
  const left = falling.half, right = space.w - left;
  const x = falling.x + falling.vx * t;
  out.x = x < left ? left + (left - x) * P.wallR : x > right ? right - (x - right) * P.wallR : x;
  out.t = t;
  return out;
}

function towerTop(base) {
  while (base.stackRider) base = base.stackRider;
  return base;
}

function catchBase(c) {
  return !c.removed && !c.grab && !c.stackHost && (c.mode === 'rest' || c.mode === 'walk')
    && stackSurface(c.at) && c.act !== 'sleep' && now - c.lastHitBy >= 0.45;
}

function needsCatch(p) {
  return p.mode === 'fall' && !p.removed && !p.grab && !p.disbanding;
}

function readyToCatch(c) {
  return catchBase(c) && !c.userMoved && c.act !== 'eat' && !inFormation(c) && !c.lureToy
    && !c.followTarget && !c.rollUntil && towerTop(c).stackDepth() < 4;
}

function stopCatching(c) {
  c.catchTarget = null;
  if ((c.mode === 'rest' && c.act === 'look') || (c.mode === 'walk' && c.act === 'run' && !c.followTarget && !c.lureToy)) {
    c.mode = 'rest'; c.act = 'idle'; c.goal = undefined; c.since = now; c.until = now + 0.6;
  }
  c.next = 0;
}

function updateCatchers() {
  const enabled = pets.length >= 2 && on('creative') && space && !space.full && !space.idle && !space.saver;
  let hasFall = false;
  for (let i = 0; i < pets.length; i++) {
    const p = pets[i], target = p.catchTarget;
    if (target && (!enabled || !needsCatch(target) || !readyToCatch(p) || !p.here)) stopCatching(p);
    if (needsCatch(p)) hasFall = true;
  }
  if (!enabled || !hasFall) return;
  for (let i = 0; i < pets.length; i++) {
    const falling = pets[i];
    if (!needsCatch(falling)) continue;
    let c = null, goalX = 0, best = Infinity;
    for (let j = 0; j < pets.length; j++) {
      const p = pets[j], bound = p.catchTarget === falling;
      if (p === falling || (!bound && (p.catchTarget || !readyToCatch(p)))) continue;
      const q = p.here;
      if (!q) continue;
      const top = towerTop(p);
      const seatY = top.y - (SEATS[top.act] ?? SEATS.sitting)[0] * top.k;
      const pred = predictFallX(falling, seatY, catchPrediction);
      if (!pred) {
        if (!bound) continue;
        c = p; goalX = clamp(p.catchGoal, q.l, q.r);
        break;
      }
      const dx = Math.abs(pred.x - top.x);
      if (!bound && (!inside(q, pred.x, p.half * 1.4) || (p.stackRider
          ? dx > (top.half + falling.half) * 0.9 : dx > Math.max(210, pred.t * 365 * p.k)))) continue;
      const goal = clamp(pred.x - (p.face * SEATS.sit[1] * p.k + falling.face * 6 * falling.fullK), q.l, q.r);
      const score = p.stackRider ? dx : Math.abs(goal - p.x) / p.k;
      if (bound || score < best) { c = p; goalX = goal; best = score; }
      if (bound) break;
    }
    if (!c) continue;
    if (!c.catchTarget) {
      c.catchTarget = falling;
      c.chaseToy = c.then = c.meet = null;
      c.plan.length = 0; c.back = false; c.far = 0; c.hoverStart = 0;
    }
    c.catchGoal = goalX;
    c.next = 0;
    if (!c.stackRider && Math.abs(goalX - c.x) > 16) {
      c.mode = 'walk'; c.act = 'run'; c.goal = goalX; c.face = goalX < c.x ? -1 : 1;
    } else {
      c.mode = 'rest'; c.act = 'look'; c.goal = undefined;
      c.face = falling.x >= c.x ? 1 : -1;
      c.until = now + 0.5;
      if (now - c.lastCatchCallAt >= 3.2) {
        c.lastCatchCallAt = now;
        c.squash(1.08, 0.92);
        c.say(any([L('我来接住你！', "I'll catch you!"), L('往我头上落！', 'Aim for my head!'), L('接着呢别怕！', 'Gotcha covered!')]));
      }
    }
  }
}

class Pet {
  constructor(i) {
    this.i = i; this.name = `pet${i}`;
    Object.assign(this, {
      x: 0, y: 0, k: baseSize(i), scaleMul: 1, face: any([-1, 1]), at: null, id: undefined,
      mode: 'gone', act: 'idle', since: now, until: 0, plan: [], far: 0, places: [],
      shown: '', paint: {}, move: {}, lastNear: 0, lastBarTurn: 0, next: 0, talk: null, mouse: null, removed: false, userMoved: false,
      // 物理与创意状态
      vx: 0, v: 0, sx: 1, sy: 1, freezeUntil: 0, bounces: 0, maxImpactV: 0,
      barBroken: false, winBroken: new Set(), wallDir: 0, wallEnd: 0, wallGoalY: 0, wallCatch: false, wallDecel: 0, wallStopY: 0,
      stackHost: null, stackRider: null, stackPreview: false, nextSweat: 0, waveAt: 0,
      seat: {}, wheelCount: 0, wheelResetAt: 0, lastSwapAt: 0,
      ledge: null, winAnchor: null, lastWinRideSay: 0,
      catchTarget: null, catchGoal: 0, lastCatchCallAt: -Infinity, disbanding: false,
      nearSample: null, nextBreezeAt: 0, nextOrbitAt: 0, orbitSum: 0, orbitStart: 0,
      manualStack: false, stackStayUntil: 0, nextCarryAt: 0, paperHatUntil: 0,
      hasOrange: true, extraOranges: 0, orangeRegrowAt: 0, chaseToy: null, lureToy: null,
      crownSettleAt: 0, lureSettled: false, lastLureTurn: 0,
      tilt: 0, spinV: 0, nextWind: 0, bowlingChain: 0, chainUntil: 0, rollUntil: 0,
      followTarget: null, trainUntil: 0, nextBounce: 0, cheerAt: 0, grab: null,
      lastHitBy: 0, lastDodge: 0, hoverStart: 0, hoverPos: null,
      patCount: 0, lastPat: 0, shakeLog: [], nextZzz: 0, dreaming: false,
    });
  }
  get fullK() { return clamp(baseSize(this.i) * this.scaleMul, 0.24, 1.85); }
  get half() { return (CELL.bw * this.k) / 2; }
  get headH() { return CELL.bh * this.k; }
  get here() {
    if (this.mode !== 'rest' && this.mode !== 'walk' && this.mode !== 'slide') return;
    for (const p of this.places) if (p.at === this.at && p.id === this.id && inside(p, this.x)) return p;
  }
  mates(p) { return pets.filter(o => o !== this && o.mode !== 'gone' && o.mode !== 'held' && o.mode !== 'stack' && o.at === p.at && Math.abs(o.y - p.y) < 2); }
  stackDepth() { let d = 0, h = this.stackHost; while (h && d < 5) { d++; h = h.stackHost; } return d; }
  stackRoot() {
    let p = this;
    for (let d = 0; d < 4 && p.stackHost; d++) p = p.stackHost;
    return p;
  }
  tower() {
    const tower = [this];
    for (let p = this.stackRider; p && tower.length < 5; p = p.stackRider) tower.push(p);
    return tower;
  }
  stackProtected() {
    let p = this.stackRoot();
    for (let d = 0; p && d < 5; d++, p = p.stackRider) {
      if (now < p.paperHatUntil || (p.manualStack && now < p.stackStayUntil)) return true;
    }
    return false;
  }
  riderLoad() {
    let load = 0, p = this.stackRider;
    for (let d = 0; p && d < 4; d++, p = p.stackRider) load += p.k;
    return load;
  }
  canHost(expectRider = null, guard = 0) {
    if (guard > 4 || this.removed || !pets.includes(this)) return false;
    if (!expectRider && this.grab) return false;
    if (this.stackRider && this.stackRider !== expectRider) return false;
    // 端塔时整条链的 at 都可能为空。先沿链验证现有骑手，再检查地面支撑。
    if (this.mode === 'held') return !!(expectRider && this.grab?.carryTower);
    if (this.mode === 'stack') return !!this.stackHost && this.stackHost.canHost(this, guard + 1);
    if (!stackSurface(this.at)) return false;
    if (this.mode === 'rest') return true;
    return this.mode === 'walk' && !!expectRider && this.act === 'walk' && !expectRider.stackRider;
  }
  fitsStack(host) {
    if (!host || host === this || !host.canHost()) return false;
    const root = host.stackRoot();
    if (root === this || root.mode !== 'rest' || root.grab) return false;
    if (this.stackRider && !(this.mode === 'held' && this.grab?.carryTower)) return false;
    let seatY = host.y - (SEATS[host.act] ?? SEATS.sitting)[0] * host.k;
    let depth = host.stackDepth() + 1, top = this;
    while (top.stackRider && depth < 5) {
      seatY -= SEATS.sit[0] * top.fullK;
      top = top.stackRider;
      depth++;
    }
    return depth < 5 && seatY - (CELL.bh + top.extraOranges * 20) * top.fullK >= barBottom(space) + 8;
  }
  // 由底座一次向上传播。每一层只加一份相邻层的摆幅差，避免累计成 d*(d+1)/2。
  syncStackPos(d = 0, sway = 0) {
    if (d === 0 && this.stackHost) {
      const base = this.stackRoot();
      if (!base.stackHost) base.syncStackPos();
      return;
    }
    const up = this.stackRider;
    if (!up || d >= 4) return;
    if (!d) {
      if (this.mode !== 'held' && up.stackRider && playfulPhysics()) sway += Math.sin(now * 1.2 + this.i);
      if (now < windGustUntil) sway += windGustDir * 3.8 * Math.sin((now - windGustStart) * 5.2);
    }
    const seat = stackSeat(this, up, up.seat);
    up.x = seat.x + sway * 0.9;
    up.y = seat.y;
    up.at = this.at; up.id = this.id;
    if (!up.rollUntil) up.tilt = sway * (d + 1) * 0.8;
    up.syncStackPos(d + 1, sway);
  }
  attachToStack(host, manual = false) {
    const carrying = manual && this.mode === 'held' && this.grab?.carryTower;
    if ((this.grab && !carrying) || this.removed || !this.fitsStack(host)) return false;
    if (carrying) this.grab = null; // 松手预览和高度检查结束后再清除端塔标记。
    this.detachHost();
    // 先连好两端，再分派弹出的橘子，避免把新底座也派去追。
    host.stackRider = this;
    this.manualStack = manual;
    this.stackStayUntil = now + (manual ? rand(60, 90) : rand(16, 28));
    Object.assign(this, {
      stackHost: host, mode: 'stack', act: 'sit', since: now, until: this.stackStayUntil,
      k: this.fullK, back: false, trip: null, then: null, meet: null, goal: undefined, plan: [],
      chaseToy: null, followTarget: null, vx: 0, v: 0, spinV: 0, tilt: 0, next: 0,
    });
    host.popHeadOrange();
    const base = host.stackRoot();
    const tower = base.tower();
    for (let i = 0; i < tower.length; i++) {
      const p = tower[tower.length - 1 - i];
      if (carrying && p.stackHost) p.keepStackSeat();
      p.waveAt = now + i * 0.052; p.waveStrength = 0.2 * Math.pow(0.82, i);
      p.next = 0; p.until = Math.max(p.until, now + 5);
      p.lastDodge = now; p.hoverStart = 0;
    }
    base.syncStackPos();
    this.onUserSettled(base.at, true);
    for (const p of tower) {
      p.draw();
      if (p.talk) p.updateTalk();
    }
    ensureStackZ(base);
    if (paperPlaneOnline && tower.length >= 3 && now - lastTowerBeaconAt > 12) {
      lastTowerBeaconAt = now;
      const top = tower[tower.length - 1];
      sendPlane({ t: 'tower_beacon', name: top.name, x: Math.round(top.x), y: Math.round(top.headPos().y), layers: tower.length });
    }
    if (now >= (this.victoryUntil ?? 0)) this.say(any([L('叠高高！', 'Stacked!'), L('视野真好', 'Nice view!')]), 1.6);
    return true;
  }
  keepStackSeat() {
    this.userMoved = false; this.manualStack = true;
    this.k = this.fullK;
    this.places = spots(space, this.k);
    this.stackStayUntil = Math.max(this.stackStayUntil, now + rand(60, 90));
    this.lastDodge = now; this.hoverStart = 0;
  }
  landTower(subTower) {
    let spot, distance = Infinity;
    for (const q of this.places) {
      if (!stackSurface(q.at) || !inside(q, this.x, 28) || q.y < this.y - 56 || q.y > this.y + 95) continue;
      const d = this.away(q);
      if (d < distance) { spot = q; distance = d; }
    }
    if (!spot || !fitsTowerAt(subTower, spot.y)) return false;
    this.mode = 'rest'; this.act = 'sit'; this.since = now; this.until = now + rand(8, 14);
    this.plan = []; this.trip = null;
    this.land(spot, this.x);
    for (let i = 1; i < subTower.length; i++) subTower[i].keepStackSeat();
    this.syncStackPos();
    for (let i = 0; i < subTower.length; i++) {
      const p = subTower[i];
      p.waveAt = now + i * 0.055; p.waveStrength = 0.16 * Math.pow(0.85, i); p.next = 0;
      p.draw();
      if (p.talk) p.updateTalk();
    }
    ensureStackZ(this);
    subTower[subTower.length - 1].say(L('整座搬家成功！', 'Tower relocated!'));
    return true;
  }
  // 贴图中心绕画布中的 sprite 中点旋转。墙上和空中的皇冠也使用同一个坐标变换。
  fruitPos(n = this.cell(), level = 0, angle = this.angle(), qx = 1, qy = 1, wobble = 0, out = {}) {
    const rad = angle * Math.PI / 180, c = Math.cos(rad), s = Math.sin(rad);
    const dx = this.face * FRUIT_CENTERS[n * 2] * this.k * qx + wobble;
    const pivot = (CELL.foot - CELL.h / 2) * this.k * qy;
    const dy = pivot - FRUIT_CENTERS[n * 2 + 1] * this.k * qy - level * 20 * this.k;
    const x = this.onWall ? this.x - this.wallDir * pivot : this.x;
    const y = this.onWall ? this.y : this.y - pivot;
    out.x = x + c * dx - s * dy; out.y = y + s * dx + c * dy;
    return out;
  }
  headPos(out = {}) {
    if (this.onWall) return this.fruitPos(this.cell(), 0, this.angle(), 1, 1, 0, out);
    const [h, dx] = SEATS[this.act] ?? SEATS.sitting;
    out.x = this.x + this.face * dx * this.k; out.y = this.y - h * this.k;
    return out;
  }
  shakeOffHat() {
    if (!paperPlaneOnline || now >= this.paperHatUntil) return;
    this.paperHatUntil = 0;
    sendPlane({ t: 'hat_shakeoff', name: this.name, x: Math.round(this.x), y: Math.round(this.headPos().y),
      vx: Math.round(this.vx || this.face * 220), vy: -280 });
  }
  blowOrange(dir) {
    if (!this.extraOranges) return false;
    const pos = this.fruitPos(this.cell(), this.extraOranges);
    if (!spawnOrange(pos.x, pos.y, dir * rand(240, 380), -rand(200, 300))) return false;
    this.extraOranges--;
    return true;
  }
  popHeadOrange(vxHint = 0) {
    const count = Number(this.hasOrange) + this.extraOranges;
    if (!count) return;
    this.hasOrange = false; this.extraOranges = 0;
    this.orangeRegrowAt = now + rand(18, 26);
    if (!playfulPhysics()) return;
    const n = this.cell(), dir = Math.sign(vxHint) || this.face;
    for (let i = 0; i < Math.min(count, maxToys()); i++) {
      const pos = this.fruitPos(n, i);
      const vx = (i % 2 ? -dir : dir) * (rand(210, 320) + i * 55 + Math.min(200, Math.abs(vxHint) * 0.15));
      const spawned = spawnOrange(pos.x, pos.y, vx, -rand(310, 510) - 48 * i);
      if (spawned) spawned.poppedBy = this;
      if (!i) spawnFx('crown_pop', pos.x, pos.y);
    }
    assignOranges(false);
  }
  restoreOrange() {
    this.hasOrange = true; this.orangeRegrowAt = 0; this.next = 0;
  }

  // ----- 挤压拉伸辅助（随物理档位自动缩放幅度，避免夸张形变与抖动） -----
  squash(sx, sy, raw = false) {
    const k = raw ? 1 : phys().sq;
    if (k <= 0) return;
    this.sx = 1 + (sx - 1) * k;
    this.sy = 1 + (sy - 1) * k;
  }
  relaxSquash(dt) {
    if (this.sx === 1 && this.sy === 1) return;
    const f = Math.exp(-9.5 * dt);
    this.sx = 1 + (this.sx - 1) * f;
    this.sy = 1 + (this.sy - 1) * f;
    if (Math.abs(this.sx - 1) < 0.012 && Math.abs(this.sy - 1) < 0.012) { this.sx = 1; this.sy = 1; }
  }

  // ----- 叠罗汉解绑 -----
  detachHost() {
    this.manualStack = false; this.stackStayUntil = 0;
    if (this.stackHost) {
      if (this.stackHost.stackRider === this) {
        this.stackHost.stackRider = null;
        this.stackHost.next = 0;
        this.stackHost.nextSweat = 0;
      }
      this.stackHost = null;
      this.tilt = 0; this.waveAt = 0;
    }
  }
  scatterRiders(vx = 0, level = 1) {
    const r = this.stackRider;
    if (!r || level > 4) return;
    this.shakeOffHat();
    this.stackRider = null;
    r.stackHost = null;
    r.scatterRiders(vx, level + 1);
    const dir = (level % 2 ? 1 : -1) * (Math.sign(vx) || this.face);
    r.tumble(playfulPhysics() ? vx + dir * (130 + level * 58) : dir * 65, playfulPhysics() ? -180 - level * 65 : 0);
    if (playfulPhysics()) r.spinV = dir * (320 + 65 * level);
    r.say(any([L('塌啦！', 'Timber!'), L('散架啦', 'Tumble!')]), 1.4);
  }

  // ----- 动作排队 -----
  play(...plan) {
    this.detachHost();
    this.mode = 'rest'; this.trip = this.followTarget = null;
    this.goal = undefined; this.tilt = 0; this.plan = plan;
    this.pop();
  }
  pop() {
    const [name, secs, back, flip] = this.plan.shift();
    if (flip) this.face = -this.face;
    Object.assign(this, { act: name, since: now, back: !!back, until: now + (secs ?? ACTS[name][1] / ACTS[name][2]) });
    if (name === 'sleep') {
      this.nextZzz = now + 2.2;
      const buddy = on('creative') && this.mates(this).find(p => p.act === 'sleep' && p.mode === 'rest'
        && p.id === this.id && Math.abs(p.x - this.x) < 1.65 * (this.half + p.half));
      if (buddy) {
        this.until = buddy.until = Math.min(this.until, buddy.until);
        this.nextZzz = buddy.nextZzz + 1.85;
        this.pairedNap = buddy.pairedNap = true;
      } else this.pairedNap = false;
    }
  }
  idle(a = 1, b = 3) { this.play(['idle', rand(a, b) / lively()]); }
  turn(...then) { this.play(['turn', 0.2], ['turn', 0.2, true, true], ...then); }
  hello(secs = 2) { this.play(['turn'], ['front', secs], ['turn', undefined, true], ['idle', 1]); }
  nap(secs) { this.play(['lie'], ['sleep', secs], ['lie', undefined, true], ['shake'], ['idle', 1.5]); }
  sit(secs) { this.play(['sitting'], ['sit', secs], ['sitting', undefined, true], ['idle', 0.6]); }

  land(p, x) {
    this.disbanding = false;
    const hard = this.maxImpactV > phys().hardV;
    this.tilt = this.spinV = 0;
    const win = p.at === 'win' && space.windows.find(w => w.id === p.id);
    this.winAnchor = win ? { id: win.id, x: win.x, y: win.y } : null;
    this.ledge = null;
    Object.assign(this, { at: p.at, id: p.id, x: clamp(x, p.l, p.r), y: p.y, k: p.k, vx: 0, v: 0, barBroken: false, bounces: 0, maxImpactV: 0 });
    this.winBroken.clear();
    this.onUserSettled(p.at, hard);
  }
  /** 鼠标手动拖拽/抛掷落地后拥有最高优先级：固定开关开启时自动改固定到新落点并同步三端状态 */
  onUserSettled(zone, silent = false) {
    if (!this.userMoved) return;
    this.userMoved = false;
    if (!PIN_ZONES.includes(zone) || zone === 'free') return;
    rememberPin(zone);
    if (pinZone() !== 'free' && pinZone() !== zone) {
      setOpt('pin', zone);
      if (!silent) this.say(L(`已改固定在${NAMES[zone]}`, `Pinned to ${NAMES[zone]}`), 1.6);
      settlePets(zone, this);
      refreshMenu();
      panel();
    }
    this.places = spots(space, this.fullK);
  }
  away(p) { return Math.hypot(clamp(this.x, p.l, p.r) - this.x, p.y - this.y); }
  nearest(excludeBar = false) {
    const pool = excludeBar ? this.places.filter(p => p.at !== 'bar') : this.places;
    const list = pool.length ? pool : this.places;
    return this.free(list).slice().sort((a, b) => this.away(a) - this.away(b))[0];
  }
  free(v) {
    const f = v.filter(p => { const m = this.mates(p).map(o => o.goal ?? o.x).filter(x => inside(p, x, 20)).length, w = CELL.bw * p.k; return !m || p.r - p.l > m * w * 1.6; });
    return f.length ? f : v;
  }
  room(p, want) {
    let best = null;
    for (let i = 0; i < 10; i++) {
      const x = i || want == null ? rand(p.l, p.r) : clamp(want, p.l, p.r);
      const gap = Math.min(999, ...this.mates(p).map(o => Math.abs((o.goal ?? o.x) - x) - o.half - (CELL.bw * p.k) / 2));
      if (gap >= 0) return x;
      if (!best || gap > best[1]) best = [x, gap];
    }
    return best[0];
  }
  go(p, x, fast = false, keepChase = false, direct = false) {
    this.then = null;
    this.followTarget = null;
    x = clamp(x ?? this.room(p), p.l, p.r);
    if (!keepChase) this.chaseToy = null;
    // 仅刚启动或从全屏恢复（mode === 'gone'）时原地柔和浮现，可见状态下绝不原地消失瞬移
    if (this.mode === 'gone') {
      this.detachHost();
      this.scatterRiders();
      const to = { x, y: p.y };
      this.trip = { from: to, to, h: 0, p, k: 0.03, t: now, dur: 0.36 };
      Object.assign(this, { mode: 'warp', act: 'idle', since: now, back: false, plan: [], goal: x });
      return;
    }
    const fromWall = this.onWall;
    const from = fromWall
      ? { x: this.wallDir < 0 ? this.half : space.w - this.half, y: this.y + this.headH * 0.5 }
      : { x: this.x, y: this.y };
    // 紧贴顶栏落入（天空落下/爬墙翻上/鼠标轻放）走短距快速缩入动画
    if (fast) {
      this.detachHost();
      this.scatterRiders();
      if (fromWall) { this.x = from.x; this.y = from.y; }
      const to = { x, y: p.y }, dist = Math.hypot(to.x - from.x, to.y - from.y);
      this.trip = { from, to, h: 12, p, k: this.k, t: now, dur: clamp(0.18 + dist / 1400, 0.18, 0.42) };
      Object.assign(this, { mode: 'hop', act: 'hop', since: now, back: false, plan: [], goal: x });
      return;
    }
    // 长距离移动：如果当前脚下可跑，先跑到离目标最近的边缘再起跳，避免瞬移或夸张跨屏大跳
    const cur = !direct && !fromWall ? this.here : null;
    if (cur && cur.at !== 'bar' && Math.abs(x - this.x) > 460) {
      const edgeX = clamp(x, cur.l, cur.r);
      if (Math.abs(edgeX - this.x) > 65) {
        const targetAt = p.at, targetId = p.id, finalX = x;
        this.walk(edgeX, true, () => {
          this.places = spots(space, this.fullK);
          const toy = keepChase && this.chaseToy && toys.includes(this.chaseToy) ? this.chaseToy : null;
          const nextP = toy ? this.toySpot(toy) : (this.places.find(q => q.at === targetAt && q.id === targetId && inside(q, finalX, 20)) ?? this.places.find(q => q.at === targetAt) ?? this.nearest());
          if (!nextP) return this.settle();
          const tx = toy ? clamp(toy.x, nextP.l, nextP.r) : clamp(finalX, nextP.l, nextP.r);
          this.go(nextP, tx, false, !!toy, true);
        });
        return;
      }
    }
    this.detachHost();
    this.scatterRiders();
    if (fromWall) { this.x = from.x; this.y = from.y; }
    // 如果目标平面本身很宽且目标点在远处，先跳到离自己更近的落点，落地后再跑过去
    const hopX = (p.at !== 'bar' && Math.abs(x - from.x) > 620) ? clamp(from.x, p.l, p.r) : x;
    const runAfter = Math.abs(x - hopX) > 45 ? x : null;
    const to = { x: hopX, y: p.y }, far = Math.abs(to.x - from.x), dy = Math.abs(to.y - from.y);
    const lift = clamp(24 + far * 0.08, 24, 90);
    const h = jumpH(from.y, to.y, lift);
    const dur = clamp(0.38 + Math.hypot(far, dy) / 1150, 0.40, 0.96);
    if (far > 4) this.face = to.x < from.x ? -1 : 1;
    this.trip = { from, to, h, p, k: this.k, t: now + 0.12, dur, runAfter };
    Object.assign(this, { mode: 'hop', act: 'crouch', since: now, back: false, plan: [], goal: hopX });
  }
  tumble(vx = 0, vy = 0, manual = false) {
    this.disbanding = false;
    this.ledge = this.winAnchor = null;
    this.shakeOffHat();
    this.detachHost();
    this.scatterRiders(vx * 0.5);
    this.followTarget = null; this.next = 0; this.waveAt = 0;
    this.tilt = this.spinV = 0;
    this.bowlingChain = this.chainUntil = 0;
    if (playfulPhysics() && Math.hypot(vx, vy) > 1450) {
      this.spinV = (Math.sign(vx) || this.face) * 900;
      this.nextWind = 0;
    }
    this.userMoved = manual;
    Object.assign(this, {
      mode: 'fall', act: 'held', at: null, id: undefined, trip: null, then: null, meet: null, chaseToy: null,
      plan: [], goal: undefined, k: this.fullK, vx, v: vy, since: now, back: false, bounces: 0, maxImpactV: 0, barBroken: false,
    });
    this.winBroken.clear();
    if (Math.abs(vx) > 80 || Math.abs(vy) > 120) this.say(any([L('哇啊——', 'Whoa!'), L('欸欸欸', 'Eep!')]), 1.1);
  }
  walk(x, run, after = null, carry = false) {
    this.detachHost();
    if (!carry || run || this.stackRider?.stackRider) this.scatterRiders();
    const to = x < this.x ? -1 : 1;
    if (Math.abs(x - this.x) < 6) return after ? after() : this.idle();
    const start = () => {
      Object.assign(this, { mode: 'walk', goal: x, act: run ? 'run' : 'walk', far: 0, back: false, trip: null, plan: [], since: now });
      this.then = after;
    };
    if (to === this.face) return start();
    this.turn(['idle', 0]);
    this.then = () => {
      const p = this.here;
      if (!p) return this.settle();
      x = clamp(x, p.l, p.r);
      if (Math.abs(x - this.x) < 6) return after ? after() : this.idle();
      if ((x < this.x ? -1 : 1) !== this.face) return after ? after() : this.idle();
      start();
    };
  }

  /** 顶栏主动跳水到底部 */
  diveFromBar() {
    if (this.at !== 'bar' || !(on('floor_top') || pinZone() === 'floor') || !space) return this.idle();
    this.userMoved = false;
    this.say(any([L('下去逛逛', 'Heading down'), L('起跳！', 'Geronimo!')]), 1.3);
    Object.assign(this, {
      mode: 'fall', act: 'hop', at: null, id: undefined, trip: null, then: null, meet: null,
      plan: [], goal: undefined, vx: this.face * rand(90, 220), v: 180, since: now, back: false,
      bounces: 0, maxImpactV: 0, barBroken: true,
    });
    this.winBroken.clear();
  }

  /** 由排队逻辑逐只发起，落地重新验证，绝不在空中虚构支撑面。 */
  tryStack(host, manual = false) {
    if (this.grab || this.userMoved || !['rest', 'walk'].includes(this.mode) || !this.fitsStack(host)) return false;
    const from = { x: this.x, y: this.y };
    this.face = host.x < from.x ? -1 : 1;
    const to = stackSeat(host, this);
    const far = Math.abs(to.x - from.x);
    this.then = null; this.next = 0;
    const room = Math.min(from.y, to.y) - this.headH - barBottom(space) - 4;
    const h = jumpH(from.y, to.y, clamp(26 + far * 0.07, 0, Math.max(0, Math.min(68, room))));
    this.trip = { from, to, h, stackTarget: host, manual, k: this.k, p: { at: host.at, id: host.id, k: this.fullK },
      t: now + 0.1, dur: clamp(0.36 + Math.hypot(far, to.y - from.y) / 1100, 0.38, 0.85) };
    Object.assign(this, { mode: 'hop', act: 'crouch', since: now, back: false, plan: [], goal: host.x, chaseToy: null });
    return true;
  }

  /** 侧壁贴边 X 坐标（90° 侧身踩墙模式下代表四只脚踩在左右屏边的位置） */
  wallX(dir) { return dir < 0 ? 0 : space.w; }
  /** 是否处于 90° 侧身踩墙状态 */
  get onWall() { return this.mode === 'wallcling' || this.mode === 'wallclimb' || this.mode === 'wallslide'; }

  /** 抱住/站稳左右侧屏壁（左墙 +90° / 右墙 270°，四脚平贴屏壁、头朝上） */
  clingWall(dir, say = true) {
    this.detachHost();
    this.scatterRiders();
    const minY = barBottom(space) + this.half + 14, maxY = floorY(space) - this.half - 14;
    Object.assign(this, {
      mode: 'wallcling', act: any(['sit', 'idle']), at: 'wall', id: dir < 0 ? 'L' : 'R',
      x: this.wallX(dir), y: clamp(this.y, minY, maxY), k: this.fullK,
      vx: 0, v: 0, wallDir: dir, face: dir < 0 ? -1 : 1, trip: null, then: null, meet: null, plan: [],
      since: now, until: now + rand(2.4, 5.4), back: false,
    });
    this.squash(1.08, 0.92);
    if (say && !(this.userMoved && pinZone() !== 'free' && pinZone() !== 'wall')) this.say(any([L('贴住了', 'Stuck on'), L('抓稳啦', 'Got a grip'), L('壁虎巴拉', 'Gecko mode')]), 1.4);
    this.onUserSettled('wall');
  }

  /** 沿左右屏壁顺重力头朝上向下滑动（绝不倒立头朝下） */
  slideDownWall(dir, targetY, say = false) {
    if (!space) return;
    this.detachHost();
    this.scatterRiders();
    const pinnedWall = pinZone() === 'wall';
    const minY = barBottom(space) + this.half + 10, maxY = floorY(space) - (pinnedWall ? this.half + 16 : this.half * 0.5);
    const stopY = clamp(targetY ?? maxY, minY, maxY);
    const toFloor = !pinnedWall && stopY >= maxY - 14;
    Object.assign(this, {
      mode: 'wallslide', act: 'crouch', at: 'wall', id: dir < 0 ? 'L' : 'R',
      x: this.wallX(dir), y: clamp(this.y, minY, maxY), k: this.fullK,
      vx: 0, v: 135, wallDir: dir, wallDecel: 0, wallStopY: toFloor ? 0 : stopY,
      wallEnd: now + 3.2, wallCatch: !toFloor, face: dir < 0 ? -1 : 1,
      trip: null, then: null, meet: null, plan: [], since: now, back: false,
    });
    if (say) this.say(any([L('滑下去咯～', 'Sliding down~'), L('呲——下去啦', 'Wee~')]), 1.3);
  }

  /** 沿左右屏壁往上爬（始终头朝上；目标在下方时自动转重力下滑） */
  climbWall(dir, targetY) {
    if (!space) return;
    const minY = barBottom(space) + this.half + 10, maxY = floorY(space) - this.half * 0.7;
    const goalY = clamp(targetY ?? rand(minY + 30, maxY - 120), minY, maxY);
    if (goalY > this.y + 18) return this.slideDownWall(dir, goalY, false);
    this.detachHost();
    this.scatterRiders();
    // 始终头朝上：左墙(+90°) face=-1，右墙(270°) face=+1
    const face = dir < 0 ? -1 : 1;
    Object.assign(this, {
      mode: 'wallclimb', act: 'walk', at: 'wall', id: dir < 0 ? 'L' : 'R',
      x: this.wallX(dir), k: this.fullK, vx: 0, v: 0, far: 0,
      wallDir: dir, wallGoalY: goalY, face, trip: null, then: null, meet: null, plan: [],
      since: now, back: false,
    });
  }

  /** 跳向左右侧屏壁再开爬（杜绝跨屏瞬移到墙边） */
  hopToWall(dir, goalY, direct = false) {
    if (!space || this.mode === 'gone') return;
    if (this.onWall && this.wallDir === dir) return this.climbWall(dir, goalY);
    this.places = spots(space, this.fullK);
    const edgeTargetX = dir < 0 ? this.half : space.w - this.half;
    const cur = !direct && !this.onWall ? this.here : null;
    if (cur && cur.at === 'floor' && ((dir < 0 && cur.l <= this.half + 32) || (dir > 0 && cur.r >= space.w - this.half - 32))) {
      this.walk(dir < 0 ? cur.l : cur.r, true, () => {
        const edge = dir < 0 ? this.half : space.w - this.half;
        if (Math.abs(edge - this.x) < 38) this.climbWall(dir, goalY);
        else this.hopToWall(dir, goalY, true);
      });
      return;
    }
    if (cur && cur.at !== 'bar' && Math.abs(edgeTargetX - this.x) > 460) {
      const edgeX = clamp(edgeTargetX, cur.l, cur.r);
      if (Math.abs(edgeX - this.x) > 65) {
        this.walk(edgeX, true, () => this.hopToWall(dir, goalY, true));
        return;
      }
    }
    this.detachHost();
    this.scatterRiders();
    const fromWall = this.onWall;
    const from = fromWall
      ? { x: this.wallDir < 0 ? this.half : space.w - this.half, y: this.y + this.headH * 0.5 }
      : { x: this.x, y: this.y };
    if (fromWall) { this.x = from.x; this.y = from.y; }
    const startY = clamp(from.y, barBottom(space) + this.headH + 16, floorY(space) - 10);
    const to = { x: edgeTargetX, y: startY };
    const far = Math.abs(to.x - from.x), dy = Math.abs(to.y - from.y);
    const h = jumpH(from.y, to.y, clamp(28 + far * 0.08, 28, 90));
    const dur = clamp(0.38 + Math.hypot(far, dy) / 1150, 0.40, 0.92);
    if (far > 4) this.face = to.x < from.x ? -1 : 1;
    this.trip = { from, to, h, p: { at: 'wall', id: dir < 0 ? 'L' : 'R', y: startY, l: edgeTargetX, r: edgeTargetX, k: this.fullK }, k: this.k, t: now + 0.12, dur, wallTarget: { dir, goalY } };
    Object.assign(this, { mode: 'hop', act: 'crouch', since: now, back: false, plan: [], goal: edgeTargetX, chaseToy: null });
  }

  /** 找到最适合追橘子的地面/Dock 区段 */
  toySpot(toy) {
    const dock = space.dock;
    const overDock = toy.grab && dock?.pos === 0 && toy.x >= dock.x && toy.x <= dock.x + dock.w && toy.y <= dock.y;
    let best = null, distance = Infinity;
    for (const q of this.places) {
      if (q.at !== 'floor' && q.at !== 'dock') continue;
      if (toy.grab && q.at === (overDock ? 'dock' : 'floor') && inside(q, toy.x, this.half)) return q;
      const d = Math.abs(clamp(toy.x, q.l, q.r) - toy.x) + Math.abs(q.y - (toy.y + toy.r)) * 0.5;
      if (d < distance) { best = q; distance = d; }
    }
    return best;
  }

  /** 找一颗离自己最近且优先未被同伴占满的物理橘子 */
  nearestToy() {
    if (!toys.length) return null;
    return toys.filter(t => !t.grab && (!t.receiver || t.receiver === this)).sort((a, b) => {
      const ca = pets.filter(o => o !== this && o.chaseToy === a && o.mode !== 'gone').length;
      const cb = pets.filter(o => o !== this && o.chaseToy === b && o.mode !== 'gone').length;
      const da = Math.hypot(a.x - this.x, a.y - this.y), db = Math.hypot(b.x - this.x, b.y - this.y);
      return (ca - cb) * 480 + (da - db);
    })[0];
  }

  /** 追赶屏幕里的物理橘子（支持跨 Dock 跳跃与从顶栏跳下追，不打断正在吃橘子或半空跳跃） */
  chase(toy, allowBar = false) {
    if (this.catchTarget || this.trip?.backflip) return false;
    if (toy?.grab || this.grab || this.stackHost || this.stackRider || inFormation(this) || this.lureToy || this.trip?.stackTarget) return false;
    if (!toy || !toys.includes(toy) || this.userMoved || this.mode === 'held' || this.mode === 'fall' || this.mode === 'ledge' || this.mode === 'slide' || this.mode === 'wallslide') return false;
    if (this.mode === 'rest' && this.act === 'eat') return false;
    if (this.at === 'bar' && !allowBar) return false;
    this.places = spots(space, this.fullK);
    const target = this.toySpot(toy);
    if (!target) return false;
    this.chaseToy = toy;
    this.followTarget = null;
    this.next = 0;
    // 正在半空跳跃时不强行切回 walk（避免滞空悬走），保留 chaseToy 待落地后立即续追
    if (this.mode === 'hop' && this.trip) return true;
    // 真正接管移动时清空旧回调，防止吃完或追上后误触发先前的爬墙/排队动作
    this.then = null;
    const p = this.here;
    if (!p || p.at !== target.at || p.l !== target.l || p.r !== target.r) {
      // 不在同一段地面（例如刚跳上 Dock、在顶栏或墙上）：保留 chaseToy 跨段跳过去继续追！
      this.go(target, clamp(toy.x, target.l, target.r), false, true);
      return true;
    }
    this.detachHost();
    this.scatterRiders();
    const x = clamp(toy.x, p.l, p.r);
    this.face = x < this.x ? -1 : 1;
    Object.assign(this, { mode: 'walk', goal: x, act: 'run', far: 0, back: false, trip: null, plan: [], since: now });
    return true;
  }

  /** 礼貌让开停留鼠标（步距加大，干净让出按钮与输入区；开启区域固定时优先在固定区内躲避） */
  dodgeCursor(mx) {
    const p = this.here;
    if (!p) return;
    this.lastDodge = now;
    this.hoverStart = 0;
    const leftRoom = this.x - p.l, rightRoom = p.r - this.x;
    const step = clamp(this.half * 3.8, 165, 290);
    let dir = mx > this.x ? -1 : 1;
    if (dir < 0 && leftRoom < step * 0.65 && rightRoom > leftRoom) dir = 1;
    if (dir > 0 && rightRoom < step * 0.65 && leftRoom > rightRoom) dir = -1;
    const tx = clamp(this.x + dir * step, p.l, p.r);
    if (Math.abs(tx - this.x) > 50) {
      this.say(any([L('借过借过', 'Excuse me'), L('我挪开点', 'Scooting over'), L('不挡你', "Outta your way")]), 1.4);
      this.detachHost();
      this.scatterRiders();
      this.face = tx < this.x ? -1 : 1;
      Object.assign(this, { mode: 'walk', goal: tx, act: 'run', far: 0, back: false, trip: null, then: null, plan: [], since: now });
    } else {
      const pinned = pinZone();
      const alt = pinned !== 'free'
        ? this.places.find(q => q !== p && q.at === pinned)
        : this.places.find(q => q.at === 'bar');
      if (alt) {
        this.say(alt.at === 'bar' ? L('我去顶栏躲一下', 'Up to the bar') : L('换个边躲一下', 'Hopping over'), 1.5);
        this.go(alt);
      }
    }
  }

  settle() {
    this.places = spots(space, this.fullK, this.userMoved);
    if (this.mode === 'held' || (this.stackHost && this.stackRoot().grab?.carryTower)) return;
    if (!space || space.full) {
      this.detachHost();
      this.scatterRiders();
      Object.assign(this, { mode: 'gone', at: null, trip: null, grab: null, userMoved: false, then: null, stackPreview: false });
      return;
    }
    if (this.mode === 'fall' || this.mode === 'slide' || this.mode === 'wallslide') return;
    if (this.mode === 'ledge') {
      const ledge = this.ledge;
      if (!ledge || !space.windows.some(w => w.id === ledge.id)) return this.tumble();
      // 窗顶可能被其它窗口分成几段，仍抓住最靠近原来爪子的那一段。
      let target, distance = Infinity;
      for (const q of this.places) if (q.at === 'win' && q.id === ledge.id) {
        const d = Math.abs((ledge.side < 0 ? q.l : q.r) - this.x);
        if (d < distance) { target = q; distance = d; }
      }
      if (!target) return this.tumble();
      ledge.spot = target;
      this.x = ledge.side < 0 ? target.l - this.half * 0.25 : target.r + this.half * 0.25;
      this.y = target.y + this.headH * 0.38;
      this.next = 0;
      return;
    }
    if (this.mode === 'wallcling' || this.mode === 'wallclimb') {
      this.k = this.fullK;
      this.x = this.wallX(this.wallDir);
      this.y = clamp(this.y, barBottom(space) + this.half + 10, floorY(space) - this.half - 10);
      return;
    }
    if (this.at === 'win' && !this.trip && this.mode !== 'stack') {
      const win = space.windows.find(w => w.id === this.id);
      if (!win) return this.tumble();
      const anchor = this.winAnchor?.id === win.id ? this.winAnchor : win;
      const dx = win.x - anchor.x, dy = win.y - anchor.y, dist = Math.hypot(dx, dy);
      this.winAnchor = { id: win.id, x: win.x, y: win.y };
      const nx = this.x + dx;
      const q = dist <= 180 && this.places.find(q => q.at === 'win' && q.id === win.id
        && Math.abs(q.y - win.y) < 3 && inside(q, nx, 6));
      if (!q) return this.tumble(clamp(dx * 2.5, -460, 460), 0);
      this.x = clamp(nx, q.l, q.r); this.y = q.y; this.k = q.k;
      if (this.mode === 'walk') this.goal = clamp(this.goal + dx, q.l, q.r);
      if (this.stackRider) this.syncStackPos();
      if (dist > 0.5 && on('creative') && now - this.lastWinRideSay > 10) {
        this.lastWinRideSay = now;
        this.say(any([L('搭顺风窗咯～', 'Window ride~'), L('免费观光电梯！', 'Free elevator ride!')]));
      }
      this.next = 0;
      return;
    }
    if (!this.places.length) {
      if (pinZone() === 'wall') {
        if (this.trip?.wallTarget) return;
        if (this.mode !== 'gone') return this.send('wall', true);
        this.k = this.fullK;
        this.y = rand(space.h * 0.25, space.h * 0.75);
        return this.clingWall(any([-1, 1]), false);
      }
      this.detachHost(); this.scatterRiders();
      Object.assign(this, { mode: 'gone', at: null, trip: null, grab: null, userMoved: false, then: null });
      return;
    }
    if (this.mode === 'stack') {
      if (!this.stackHost || !this.stackHost.canHost(this)) { this.detachHost(); this.tumble(); return; }
      this.k = this.fullK;
      this.syncStackPos();
      return;
    }
    if (this.mode === 'gone') {
      const pinned = pinZone();
      const v = this.free(this.places);
      const pinPool = pinned !== 'free' && pinned !== 'wall' ? v.filter(q => q.at === pinned) : [];
      const p = (pinPool.length ? any(pinPool) : null) ?? v.find(q => q.at === 'floor' || q.at === 'dock') ?? any(v);
      const tx = this.room(p);
      Object.assign(this, { x: tx, y: p.y, k: 0.03 });
      this.go(p, tx);
      this.trip.t = now - this.trip.dur * 0.45;
      this.then = pinned === 'wall' ? () => {
        if (pinZone() === 'wall') this.send('wall', true);
      } : null;
      return;
    }
    const keep = !!(this.chaseToy && toys.includes(this.chaseToy));
    if (this.trip) {
      const t = this.trip;
      if (t.stackTarget) {
        if (!this.fitsStack(t.stackTarget)) {
          return this.tumble(((t.to.x - t.from.x) / t.dur) * 0.5);
        }
        return;
      }
      if (t.wallTarget) return;
      const target = this.places.find(p => p.at === t.p.at && p.id === t.p.id && Math.abs(p.y - t.p.y) < 1 && inside(p, t.to.x));
      if (target) { t.p = target; return; }
      if (this.mode === 'hop' && (this.userMoved || now > t.t)) return this.tumble(((t.to.x - t.from.x) / t.dur) * 0.6, 0, this.userMoved);
      return this.go(this.nearest(), this.x, false, keep);
    }
    const p = this.here;
    if (p) {
      if (Math.abs(p.y - this.y) > 14) return this.go(p, this.x, true, keep);
      this.land(p, this.x);
      if (this.mode === 'walk') this.goal = clamp(this.goal, p.l, p.r);
      return;
    }
    const n = this.nearest(), x = clamp(this.x, n.l, n.r);
    if (n.at === this.at && n.id === this.id && Math.abs(n.y - this.y) < 1 && Math.abs(x - this.x) < 90) {
      if (Math.abs(x - this.x) < 6) { this.goal = clamp(this.goal ?? x, n.l, n.r); return this.land(n, x); }
      if (this.mode !== 'walk' || !inside(n, this.goal)) { this.then = null; this.face = x < this.x ? -1 : 1; this.walk(x, true); }
      return;
    }
    // 例如 Dock 突然升起：保留正在追的橘子，跳上 Dock 后会立刻跨段去追橘子！
    this.go(n, x, false, keep);
  }

  decide() {
    if (this.stackHost && this.stackRoot().grab?.carryTower) { this.until = now + 0.3; return; }
    if (this.manualStack && now < this.until) return;
    if (this.mode === 'stack' && this.stackHost?.canHost(this)) {
      // 临时吃东西、抖毛等动作会改写 until，坐稳时间单独保留。
      const stay = Math.max(this.stackStayUntil, this.paperHatUntil, this.stackRoot().paperHatUntil);
      if (now < stay) { this.act = 'sit'; this.since = now; this.until = stay; return; }
    }
    if (this.grab || this.lureToy || inFormation(this) || this.stackPreview
        || toys.some(t => t.grab?.base === this.stackRoot())) { this.until = now + 0.3; return; }
    if (this.then) { const f = this.then; this.then = null; return f(); }
    const pinned = pinZone();
    if (this.mode === 'stack') {
      if (!this.stackHost || !this.stackHost.canHost(this) || (!this.stackRider && Math.random() < 0.25)) {
        this.detachHost();
        if (pinned === 'wall') return this.send('wall', true);
        const pinSpots = pinned !== 'free' ? this.places.filter(q => q.at === pinned) : [];
        const fl = (pinSpots.length ? any(this.free(pinSpots)) : null) ?? this.nearest(true);
        if (fl) return this.go(fl, clamp(this.x + rand(-140, 140), fl.l, fl.r));
        return this.tumble(rand(-120, 120), -180);
      }
      this.act = 'sit';
      this.since = now;
      this.until = now + rand(3, 7);
      return;
    }
    if (now < this.paperHatUntil && (this.mode === 'rest' || this.mode === 'wallcling')) {
      this.act = 'sit'; this.since = now; this.until = this.paperHatUntil;
      return;
    }
    // 抱在侧壁上时的自主决策：往上爬、顺重力往下滑、或蹬墙跳回地面/追橘子
    if (this.mode === 'wallcling') {
      if (space.idle || space.saver) { this.until = now + 15; return; }
      if (toys.length && (pinned === 'free' || pinned === 'floor' || pinned === 'dock')) {
        const toy = this.nearestToy(), fl = toy && this.toySpot(toy);
        if (fl && (pinned === 'free' || fl.at === pinned)) {
          this.chaseToy = toy;
          this.then = null;
          return this.go(fl, clamp(toy.x, fl.l, fl.r), false, true);
        }
      }
      // 固定到非屏边区域且该区域可用时，安静跳回固定区
      if (pinned !== 'free' && pinned !== 'wall') {
        const pinSpots = this.places.filter(q => q.at === pinned);
        if (pinSpots.length) {
          const target = any(this.free(pinSpots));
          if (target) return this.go(target);
        }
      }
      const r = Math.random();
      const bBot = barBottom(space), flY = floorY(space);
      if (pinned === 'free' && playfulPhysics() && r < 0.12) {
        this.kickAt = now + 0.26;
        this.until = this.kickAt;
        this.act = 'crouch'; this.squash(1.16, 0.82);
        return;
      }
      const upLo = pinned === 'wall' ? bBot + this.half + 28 : bBot + this.headH + 20, upHi = this.y - 80;
      if (r < (pinned === 'wall' ? 0.36 : 0.42) && upHi > upLo) {
        this.say(any([L('往上爬～', 'Climbing up~'), L('爬高高', 'Going up!')]), 1.3);
        const goalY = pinned === 'wall' ? rand(upLo, upHi) : (r < 0.2 ? bBot + this.headH * 0.85 : rand(upLo, upHi));
        return this.climbWall(this.wallDir, goalY);
      }
      const dnLo = this.y + 90, dnHi = flY - this.half - 24;
      if (r < (pinned === 'wall' ? 0.72 : 0.74) && (pinned === 'wall' ? dnHi > dnLo : this.y < flY - 90)) {
        // 向下移动始终走重力下滑（头朝上），不再倒立往下爬
        const stopY = pinned === 'wall'
          ? rand(dnLo, dnHi)
          : (r < 0.56 || dnHi <= dnLo ? flY : rand(dnLo, dnHi));
        return this.slideDownWall(this.wallDir, stopY, true);
      }
      if (pinned === 'wall') {
        this.act = any(['sit', 'idle']);
        this.since = now;
        this.until = now + rand(3, 6.5);
        return;
      }
      // 蹬墙小跳回屏幕里
      this.x = this.wallDir < 0 ? this.half + 8 : space.w - this.half - 8;
      this.y += this.headH * 0.5;
      this.tumble(-this.wallDir * rand(180, 320), -rand(160, 280));
      return;
    }
    const p = this.here;
    if (!p) return this.settle();
    if (space.idle) return this.nap(20);
    if (space.saver) return Math.random() < 0.5 ? this.sit(20) : this.nap(20);
    if (this.stackRider) {
      const up = this.stackRider;
      if (on('creative') && !toys.length && now >= this.nextCarryAt && now >= this.paperHatUntil && now >= up.paperHatUntil
          && !up.stackRider && !up.grab && this.k >= up.k * 1.1 && Math.random() < 0.12) {
        const x = clamp(this.x + (this.x < (p.l + p.r) / 2 ? 1 : -1) * rand(70, 145), p.l, p.r);
        if (Math.abs(x - this.x) > 30) {
          this.nextCarryAt = now + 20;
          up.say(any([L('驾～', 'Giddy up!'), L('视野真好', 'Nice view!')]));
          return this.walk(x, false, () => this.play(['sit', 5]), true);
        }
      }
      return this.play(['sit', rand(4, 8)]);
    }
    if (paperPlaneOnline && !this.hasOrange && !toys.length && on('creative') && Math.random() < 0.3
        && requestPlaneAirdrop()) return;
    // 有滚动中的物理橘子：优先挑离自己最近且未被抢占的一颗去追（固定区域时仅追当前固定区内的橘子）
    if (toys.length && this.at !== 'bar' && (pinned === 'free' || pinned === 'floor' || pinned === 'dock') && Math.random() < 0.95) {
      const pick = this.nearestToy();
      const fl = pick && this.toySpot(pick);
      if (pick && fl && (pinned === 'free' || fl.at === pinned) && this.chase(pick)) return;
    }
    // 开启固定区域且当前不在固定区：待该区域可用时自动平滑回到固定区域
    if (pinned !== 'free' && this.at !== pinned) {
      if (pinned === 'wall') return this.send('wall', true);
      const pinSpots = this.places.filter(q => q.at === pinned);
      if (pinSpots.length) {
        const free = this.free(pinSpots);
        const target = pinned === 'bar'
          ? free.slice().sort((a, b) => this.away(a) - this.away(b))[0]
          : any(free);
        if (target) return this.go(target, pinned === 'bar' ? this.room(target, this.x) : undefined);
      }
    }
    const creative = on('creative');
    if (planeFan && creative && (p.at === 'floor' || p.at === 'dock') && inside(p, planeFan.x, 80) && Math.random() < 0.1) {
      return this.walk(clamp(planeFan.x + rand(-55, 55), p.l, p.r), false, () => {
        this.sit(rand(5, 9));
        if (planeFan) this.say(L('小电扇吹着真舒服～', 'Cool breeze from the fan~'));
      });
    }
    const r = Math.random() / lively();
    const others = this.free(this.places.filter(o => o !== p && (pinned === 'free' || o.at === pinned)));
    const pals = pets.filter(o => o !== this && o.canHost() && (pinned === 'free' || o.at === pinned));
    if (creative && this.at === 'bar' && space.island?.open && r < 0.32) {
      const island = spaceBoxes.islandBox, left = this.x < island.l;
      const edge = left ? island.l - this.half - 3 : island.r + this.half + 3;
      if (inside(p, edge, 6)) return this.walk(clamp(edge, p.l, p.r), false, () => {
        this.face = left ? 1 : -1;
        this.play(['look', 2.4], ['idle', 1]);
        this.say(any([L('岛上有啥？', "What's on the island?"), L('在放歌吗♪', 'Music? ♪')]));
      });
    }
    if (creative && r >= 0.11 && r < 0.18 && startTrain(this, p)) return;
    if (this.mates(p).some(o => o.mode === 'rest' && Math.abs(o.x - this.x) < (o.half + this.half) * 0.8)) {
      const x = this.room(p);
      if (Math.abs(x - this.x) > this.half) return this.walk(x);
      if (others.length) return this.go(any(others));
    }
    // 顶栏无聊时纵身跳水（固定顶栏时不跳走）
    if (creative && pinned === 'free' && this.at === 'bar' && on('floor_top') && r < 0.14) return this.diveFromBar();
    if (creative && this.at !== 'bar' && pals.length && r < 0.11 && !toys.some(t => t.grab)) {
      const crew = pets.filter(o => readyForStack(o) && o.at === this.at && o.id === this.id
        && !o.stackHost && !o.stackRider && !o.then && !o.followTarget && !o.chaseToy && o.act !== 'sleep');
      if (crew.includes(this) && startFormation(crew)) return;
    }
    // 走到左右侧屏幕边缘并顺着侧壁往上爬（仅自由活动模式自主离地爬墙）
    if (creative && pinned === 'free' && phys().wallCling > 0 && p.at === 'floor' && r < 0.18) {
      const dir = this.x < space.w / 2 ? -1 : 1;
      const edgeX = dir < 0 ? p.l : p.r;
      if ((dir < 0 && p.l <= this.half + 24) || (dir > 0 && p.r >= space.w - this.half - 24)) {
        const startClimb = () => {
          this.say(any([L('去爬墙', 'Wall time'), L('走壁去咯', 'Climbing up')]), 1.4);
          this.hopToWall(dir, rand(barBottom(space) + this.headH + 40, floorY(space) - 180));
        };
        if (Math.abs(this.x - edgeX) < 30) { startClimb(); return; }
        this.walk(edgeX, false, startClimb);
        return;
      }
    }
    // 边缘探头偷看（侧脸朝内蹲坐张望，避免正脸）
    if (creative && p.at === 'floor' && p.r - p.l > 240 && r < 0.22) {
      const leftEdge = Math.random() < 0.5;
      const edgeX = leftEdge ? p.l + 4 : p.r - 4;
      this.walk(edgeX, false, () => {
        this.face = leftEdge ? 1 : -1;
        this.say(any([L('偷偷看一眼', 'Peeking...'), L('在忙啥呢', 'Whatcha doing?'), L('我在角落', 'Corner watch')]), 2.0);
        this.sit(rand(2.4, 4.2));
      });
      return;
    }
    // 冲刺急刹滑铲
    if (playfulPhysics() && p.at === 'floor' && p.r - p.l > 360 && r < 0.27) {
      const dir = this.x < (p.l + p.r) / 2 ? 1 : -1;
      const targetX = clamp(this.x + dir * rand(280, 560), p.l + 40, p.r - 40);
      this.walk(targetX, true, () => {
        Object.assign(this, { mode: 'slide', act: 'crouch', vx: dir * rand(380, 520), v: 0, since: now, back: false });
        if (this.extraOranges) this.popHeadOrange(this.vx);
        this.squash(1.18, 0.84);
        this.say(any([L('急刹漂移！', 'Drift!'), L('呲——稳住', 'Skrrt!')]), 1.2);
      });
      return;
    }
    if (r < 0.42 && p.r - p.l > 40) {
      const run = Math.random() < 0.34;
      let x = this.room(p, this.x + rand(80, run ? 720 : 380) * any([-1, 1]));
      if (Math.abs(x - this.x) < 40) x = this.x > (p.l + p.r) / 2 ? p.l : p.r;
      return this.walk(x, run);
    }
    if (r < 0.52 && others.length) {
      const kind = any([...new Set(others.map(o => o.at))]);
      return this.go(any(others.filter(o => o.at === kind)));
    }
    if (r < 0.62 && pals.length) return this.visit(any(pals));
    if (r < 0.72) return this.play(['shake'], ['idle', 1]);
    if (r < 0.86) return this.sit(rand(4, 10));
    if (r < 0.93) return this.nap(rand(12, 28));
    if (r < 0.97) this.say(timeLine());
    this.idle(2, 5);
  }

  visit(o) {
    const w = (o.half + this.half) * 1.05, side = this.x < o.x ? -1 : 1, p = this.places.find(p => p.at === o.at && p.id === o.id && inside(p, o.x + side * w));
    if (!p) return this.idle();
    this.meet = o;
    if (p === this.here) this.walk(o.x + side * w, true); else this.go(p, o.x + side * w);
  }
  arrive(...plan) {
    // 若正在追橘子且刚跳完跨段，落地立即接着追！
    if (this.chaseToy && toys.includes(this.chaseToy)) {
      const toy = this.chaseToy;
      if (this.chase(toy)) return;
    }
    const o = this.meet;
    this.meet = null;
    if (o && o.mode === 'rest' && !o.grab && !inFormation(o) && !o.stackRider && o.act !== 'sleep' && Math.abs(o.y - this.y) < 2 && Math.abs(o.x - this.x) < (o.half + this.half) * 1.5) {
      this.face = o.x < this.x ? -1 : 1; o.face = -this.face; o.then = null;
      if (on('creative') && !this.stackRider && !toys.length && Math.random() < 0.18) {
        const duration = rand(12, 24);
        this.nap(duration); o.nap(duration); o.next = 0;
        return;
      }
      this.play(...plan, ['glad', 1.6], ['idle', 1]); o.play(['glad', 1.6], ['idle', 1]);
      return this.say(any([L('你好呀', 'Hi there'), L('一起玩', "Let's play"), L('贴贴', 'Hug')]), 1.6);
    }
    this.play(...plan, ['idle', rand(1, 3) / lively()]);
  }

  // 先按脚底扫过的高度接人。被预判选中的同伴优先，其余按实际接触的塔尖补位。
  catchImpact(wasY, P) {
    let c = null, top = null, seatX = 0, seatY = Infinity;
    for (let i = 0; i < pets.length; i++) {
      const base = pets[i];
      if (base === this || !catchBase(base)) continue;
      const tip = towerTop(base);
      if (tip.grab) continue;
      const seat = stackSeat(tip, this, this.seat);
      if (wasY > seat.y + 26 || this.y < seat.y - 12 || Math.abs(this.x - seat.x) > (tip.half + this.half) * 0.86) continue;
      if (base.catchTarget === this || seat.y < seatY) {
        c = base; top = tip; seatX = seat.x; seatY = seat.y;
        if (base.catchTarget === this) break;
      }
    }
    if (!c) return false;
    for (const p of pets) if (p !== c && p.catchTarget === this) stopCatching(p);
    c.catchTarget = c.chaseToy = c.then = c.meet = c.followTarget = null;
    c.goal = undefined; c.rollUntil = c.tilt = 0; c.dreaming = false;
    const impactV = Math.hypot(this.vx * 0.35, this.v);
    if (impactV < 980 && !this.barBroken) {
      // 先坐稳再按真实坐姿验证净空，刚冲到位的底座也能接人。
      c.mode = 'rest'; c.act = 'sit'; c.since = now; c.until = now + 5;
      c.back = false; c.plan.length = 0; c.next = 0;
      c.syncStackPos();
      if (this.fitsStack(top) && this.attachToStack(top, false)) {
        top.squash(1.22, 0.80); c.squash(1.16, 0.85);
        spawnFx('crown_pop', seatX, seatY);
        spawnFx('love', seatX, seatY - this.headH * 0.5, { combo: 4 });
        top.say(any([L('稳稳接住！', 'Clean catch!'), L('接住啦，坐稳咯！', 'Caught you, sit tight!')]), 1.6);
        this.say(any([L('好险，谢啦 ♥', 'Phew, thanks ♥'), L('完美空中叠罗汉！', 'Mid-air stack!')]), 1.7);
        return true;
      }
    }
    if (impactV < 1520 && !this.barBroken) {
      this.maxImpactV = this.spinV = this.tilt = 0;
      c.lastHitBy = now; // 卸力弹起后短暂分离，避免原地反复触发接人。
      top.popHeadOrange(this.vx);
      if (c.stackRider) c.scatterRiders(this.vx * 0.45);
      c.chaseToy = null; c.next = 0;
      const side = this.x >= c.x ? 1 : -1;
      this.bounces = 1;
      if (c.k >= this.k * 0.92) {
        c.squash(1.30, 0.72);
        c.play(['land'], ['shake'], ['idle', 1.2]);
        spawnFx('slam', c.x, c.y, { hard: false });
        spawnFx('sweat', c.x + c.face * c.half * 0.7, c.y - c.headH * 0.7, { dir: c.face });
        this.y = seatY - 4; this.v = -clamp(this.v * 0.32, 230, 390); this.vx = side * rand(140, 230);
        this.squash(1.18, 0.84);
        c.say(any([L('好沉！当肉垫缓冲了…', 'Oof heavy! Cushioned you...'), L('冲力太大没叠稳！', 'Too fast to stack, cushioned!')]), 1.6);
        this.say(L('肉垫好软，得救啦！', 'Soft cushion, saved!'), 1.5);
      } else {
        c.squash(1.36, 0.65);
        c.play(['lie', 1.5], ['lie', undefined, true], ['shake'], ['idle', 1]);
        spawnFx('dizzy', c.x, c.y - c.headH - 6);
        spawnFx('slam', c.x, c.y, { hard: false });
        this.y = seatY; this.v = -210; this.vx = side * rand(115, 190);
        this.squash(1.15, 0.86);
        c.say(L('太重啦压成饼了 @_@', 'Squished into a pancake @_@'), 1.8);
        this.say(L('抱歉压扁你啦…', 'Oops squished you...'), 1.5);
      }
      return true;
    }
    if (P.freeze > 0) this.freezeUntil = c.freezeUntil = now + P.freeze;
    this.popHeadOrange(this.vx); top.popHeadOrange(-this.vx); c.popHeadOrange(-this.vx);
    if (c.stackRider) c.scatterRiders(this.vx * 0.7);
    const dir = this.x <= c.x ? 1 : -1;
    spawnFx('hit', (this.x + c.x) / 2, seatY);
    spawnFx('slam', c.x, c.y, { hard: true });
    c.tumble(dir * clamp(impactV * 0.42, 460, 820), -rand(240, 380));
    c.squash(1.34, 0.68); c.lastHitBy = now;
    spawnFx('dizzy', c.x, c.y - c.headH);
    c.say(any([L('太快啦根本接不住！！', 'Way too fast to catch!!'), L('陨石砸下来啦——！', 'Incoming meteor!!')]), 1.7);
    this.y = seatY - 4; this.v = -clamp(this.v * 0.36, 280, 520); this.vx = -dir * rand(220, 380);
    if (playfulPhysics()) this.spinV = -dir * 540;
    this.lastHitBy = now; this.squash(0.84, 1.18);
    return true;
  }

  missedCatch(spot) {
    for (const c of pets) {
      if (c.catchTarget !== this) continue;
      stopCatching(c);
      const dx = Math.abs(c.x - this.x);
      if (c.stackRider || c.grab || c.at !== spot.at || dx < 35 || dx > 160) continue;
      Object.assign(c, { mode: 'slide', act: 'crouch', vx: (this.x >= c.x ? 1 : -1) * 210, v: 0, since: now, back: false });
      c.squash(1.14, 0.88);
      spawnFx('sweat', c.x, c.y - c.headH * 0.7, { dir: c.face });
      c.say(L('哎呀！差一点就接住了！', 'Aww! Almost caught you!'), 1.5);
      c.next = 0;
    }
  }

  /** 同伴保龄球物理碰撞（力度随物理档位缩放，关闭档不触发） */
  checkPetHits() {
    const P = phys();
    if (P.bowling <= 0) return;
    const speed = Math.hypot(this.vx, this.v);
    const chain = on('creative') && now < this.chainUntil ? this.bowlingChain : 0;
    if (speed < (chain ? P.bowlingMin * 0.46 : P.bowlingMin)) return;
    for (const o of pets) {
      if (o === this || o.grab || o.userMoved || o.mode === 'gone' || o.mode === 'held' || now - o.lastHitBy < 0.45) continue;
      if (o.stackHost && o.stackRoot().grab) continue;
      const dx = o.x - this.x, dy = (o.y - o.headH * 0.5) - (this.y - this.headH * 0.5);
      if (Math.abs(dx) < (this.half + o.half) * 0.8 && Math.abs(dy) < (this.headH + o.headH) * 0.42) {
        // 大只的身体碰撞框可能比接人范围高。正上方对准塔尖时等脚底抵达，避免提前撞飞底座。
        if (this.v > 0 && needsCatch(this) && on('creative') && catchBase(o.stackRoot())) {
          const top = towerTop(o);
          const seat = stackSeat(top, this, this.seat);
          if (!top.grab && this.y < seat.y - 12 && Math.abs(this.x - seat.x) <= (top.half + this.half) * 0.86) continue;
        }
        o.lastHitBy = now;
        this.lastHitBy = now;
        const dir = dx === 0 ? (this.vx >= 0 ? 1 : -1) : Math.sign(dx);
        const kickVx = dir * clamp(Math.abs(this.vx) * 0.78 * P.bowling, on('creative') ? 420 : 180, 1200);
        const kickVy = -clamp((220 + speed * 0.16) * P.bowling, 160, 560);
        const root = o.stackRoot();
        if (playfulPhysics()) {
          o.popHeadOrange(kickVx);
          if (root.stackRider) {
            for (const member of root.tower()) {
              member.lastHitBy = now;
              if (member.extraOranges) member.popHeadOrange(kickVx);
            }
            root.scatterRiders(kickVx * 0.55);
            if (root !== o) root.tumble(kickVx * 0.45, kickVy * 0.7);
          }
        }
        o.tumble(kickVx, kickVy);
        o.bowlingChain = chain + 1;
        o.chainUntil = now + 0.95;
        o.squash(0.84, 1.16);
        o.say(chain >= 2 ? L('全倒!', 'Strike!') : chain ? L('二连撞!', 'Double!') : any([L('哎哟！', 'Oof!'), L('谁撞我', 'Hey!')]), 1.3);
        this.vx *= 0.42;
        this.v = Math.min(this.v, -120 * P.bowling);
        this.squash(0.86, 1.14);
        spawnFx('hit', (this.x + o.x) / 2, (this.y + o.y) / 2 - this.headH * 0.45);
        break;
      }
    }
  }

  passOrange(toy) {
    if (!playfulPhysics() || toys.length !== 1 || toy.rally >= 3 || Math.abs(toy.y + toy.r - this.y) > 3
        || Math.abs(toy.vy) > 150) return false;
    const mates = this.mates(this).filter(p => !p.grab && !p.stackRider && !inFormation(p)
      && p.id === this.id && p.here && inside(this.here, p.x) && Math.abs(p.x - this.x) >= 110 && Math.abs(p.x - this.x) <= 380
      && ((p.mode === 'rest' && p.act !== 'sleep' && p.act !== 'eat') || p.chaseToy === toy));
    if (!mates.length || Math.random() >= 0.55) return false;
    const mate = any(mates), dx = mate.x - toy.x, dir = Math.sign(dx);
    const dur = clamp(Math.abs(dx) / 550, 0.4, 0.65);
    const goal = mate.x - dir * Math.min(60, Math.abs(dx) * 0.24);
    toy.rally++; toy.lastPasser = this; toy.receiver = mate;
    toy.passAt = now + dur;
    toy.passUntil = toy.passAt + 0.6;
    toy.vx = (goal - toy.x) / dur;
    toy.vy = -2100 * dur / 2;
    for (const p of pets) if (p.chaseToy === toy) p.chaseToy = null;
    this.play(['glad', 0.7], ['idle', 1]);
    this.say(L('接球！', 'Catch!'), 1.2);
    spawnFx('crown_pop', toy.x, toy.y);
    mate.chase(toy); mate.next = 0;
    return true;
  }

  stepFollow(dt) {
    const leader = this.followTarget, q = this.here;
    if (!on('creative') || !q || now > this.trainUntil || leader.removed || leader.grab || leader.at !== this.at
        || !['walk', 'rest'].includes(leader.mode) || leader.stackRider || this.chaseToy || this.grab) {
      this.followTarget = null;
      return;
    }
    const dir = this.trainDir, gap = (this.half + leader.half) * 1.08;
    const target = clamp(leader.x - dir * gap, q.l, q.r);
    const dx = target - this.x, step = Math.min(Math.abs(dx), (55 + Math.min(200, Math.abs(dx) * 1.4)) * dt);
    if (Math.abs(dx) > 2) {
      this.goal = target; this.face = Math.sign(dx); this.far += step;
      this.x += this.face * step;
    } else if (leader.mode === 'rest') {
      this.followTarget = null;
      this.play(['sit', 4]);
      if (playfulPhysics() && Math.random() < 0.35) {
        this.squash(0.86, 1.13); leader.squash(1.09, 0.93);
        this.x = clamp(this.x - dir * 6, q.l, q.r);
        this.say(L('刹不住啦～', "Can't stop~"), 1.4);
      }
    }
  }

  /** 走一步，返回多少毫秒后再来 */
  step(dt) {
    const ms = motionMs();
    this.relaxSquash(dt);
    if (!playfulPhysics()) {
      this.spinV = this.tilt = 0;
      if (phys() === PHYS.off) this.sx = this.sy = 1;
    }
    if (this.waveAt && now >= this.waveAt) {
      if (playfulPhysics()) this.squash(1 + this.waveStrength, 1 - this.waveStrength);
      this.waveAt = 0;
    }
    if (this.cheerAt && now >= this.cheerAt) {
      if (on('creative')) {
        spawnFx('love', this.x, this.y - this.headH, { combo: 5 });
        if (this.stackRider) this.say(L('够到啦！', 'We did it!'), 1.4);
      }
      this.cheerAt = 0;
    }
    if (this.grab && this.mode !== 'held' && ['rest', 'walk', 'stack', 'wallcling'].includes(this.mode)) {
      this.rub();
      if (!this.dreaming) return this.grab.rubbing ? 85 : 48;
    }
    if (this.mode === 'stack' && !this.stackHost?.canHost(this)) { this.tumble(); return ms; }
    if (this.followTarget && this.mode === 'walk') { this.stepFollow(dt); return ms; }
    if (toys.length && !this.catchTarget && this.mode === 'rest' && this.act !== 'eat' && this.act !== 'sleep'
        && ['floor', 'dock', 'win'].includes(this.at)) {
      const snack = toys.find(o => !o.grab && o.groundedAt != null && now - o.groundedAt >= 0.9
        && Math.hypot(o.vx, o.vy) < 95 && Math.abs(o.x - this.x) <= this.half + o.r + 14
        && Math.abs(o.y + o.r - this.y) <= this.headH * 0.55);
      if (snack) {
        if (this.stackRider) eatOrangeInPlace(this, snack, L('送到嘴边啦～', 'Snack delivery~'));
        else eatOrange(this, snack);
        return ms;
      }
    }
    if (this.stackRider && playfulPhysics() && this.riderLoad() > this.k * 1.08) {
      if (!this.nextSweat) this.nextSweat = now + rand(2.2, 3.6);
      if (now >= this.nextSweat) {
        this.nextSweat = now + rand(2.2, 3.6);
        spawnFx('sweat', this.x + this.face * this.half * 0.79, this.y - this.headH * 0.63, { dir: this.face });
        if (Math.random() < 0.38) this.say(any([L('好重啊…', 'So heavy...'), L('要压扁啦', 'Getting squished!')]), 1.5);
      }
    } else this.nextSweat = 0;
    if (!this.hasOrange && !this.stackRider && now >= this.orangeRegrowAt && !inFormation(this)
        && (this.mode === 'rest' || this.mode === 'stack' || this.mode === 'wallcling')
        && ['idle', 'sit'].includes(this.act) && !this.then && !this.lureToy) {
      this.restoreOrange();
      if (on('creative')) {
        if (this.mode === 'rest') this.play(['shake'], ['idle', 1]);
        else { this.act = 'shake'; this.since = now; this.until = now + 0.7; }
      }
    }
    if (this.rollUntil) {
      if (this.act === 'lie' && now < this.rollUntil && on('creative')) {
        this.tilt = playfulPhysics() ? 6 * Math.sin((now - this.since) * 3.5) : 0;
        if (now >= this.nextHeart) {
          spawnFx('love', this.x + rand(-1, 1) * this.half, this.y - this.headH * 0.7, { combo: 5 });
          this.nextHeart = now + 0.32;
        }
        return 32;
      }
      this.rollUntil = this.tilt = 0;
      if (this.dreaming) {
        this.dreaming = false;
        if (this.act === 'lie') { this.act = 'sleep'; this.since = now; this.nextZzz = now + 2.2; }
      }
      if (this.act === 'lie' && (this.mode === 'stack' || this.mode === 'wallcling')) {
        this.act = 'sit'; this.since = now; this.until = now + 2;
      }
    }
    // 撞击顿帧（Hit-Stop）：短暂停住 30-50ms 让击穿更有力量感
    if (this.freezeUntil > now) return Math.min(ms, Math.max(4, (this.freezeUntil - now) * 1000));

    // 鼠标停留防遮挡检测（0.75s 响应，范围完整覆盖可点击图层 + 22px 边距，微动不轻易打断计时）
    if (on('dodge') && this.mouse && !this.catchTarget && !inFormation(this) && !this.stackPreview && !toys.some(grabbed) && !pets.some(grabbed)
        && (this.mode === 'rest' || this.mode === 'wallcling' || this.mode === 'stack') && this.at !== 'bar'
        && now - this.lastDodge > 2.5 && !this.stackProtected()) {
      const hitHalfX = (CELL.w * this.k) * 0.5 + 22, hitH = CELL.h * this.k + 18;
      const onBody = this.mode === 'wallcling'
        ? (this.wallDir < 0 ? this.mouse.x <= hitH + 10 : this.mouse.x >= space.w - hitH - 10) && Math.abs(this.mouse.y - this.y) < hitHalfX
        : Math.abs(this.mouse.x - this.x) < hitHalfX && this.mouse.y >= this.y - hitH && this.mouse.y <= this.y + 18;
      if (onBody) {
        if (!this.hoverStart) { this.hoverStart = now; this.hoverPos = { ...this.mouse }; }
        else if (Math.hypot(this.mouse.x - this.hoverPos.x, this.mouse.y - this.hoverPos.y) > 48) { this.hoverStart = now; this.hoverPos = { ...this.mouse }; }
        else if (now - this.hoverStart >= 0.75) {
          if (this.mode === 'wallcling') {
            this.lastDodge = now; this.hoverStart = 0;
            if (this.y > floorY(space) * 0.45) {
              this.say(L('我往上挪点', 'Moving up a bit'), 1.3);
              this.climbWall(this.wallDir, this.y - 210);
            } else {
              this.say(L('我往下滑点', 'Sliding aside'), 1.3);
              this.slideDownWall(this.wallDir, this.y + 240, false);
            }
          } else if (this.mode === 'stack') {
            this.lastDodge = now; this.hoverStart = 0;
            const host = this.stackHost;
            this.detachHost();
            const fl = this.nearest(true);
            if (fl) { this.say(L('我下来让让', 'Hopping down'), 1.3); this.go(fl, clamp(this.x + (this.mouse.x > this.x ? -180 : 180), fl.l, fl.r)); }
            if (host) host.dodgeCursor(this.mouse.x);
          } else {
            this.dodgeCursor(this.mouse.x);
          }
          return ms;
        }
      } else { this.hoverStart = 0; }
    } else if (!this.mouse) { this.hoverStart = 0; }

    const t = this.trip && clamp((now - this.trip.t) / this.trip.dur, 0, 1);

    switch (this.mode) {
      case 'walk': {
        // 追逐物理橘子实时纠偏（若橘子滚到了另一段地面或 Dock 下方，且未在跑向起跳边缘，立刻跨段跳过去追）
        if (this.chaseToy) {
          if (this.chaseToy.grab || !toys.includes(this.chaseToy)) {
            const nextToy = this.nearestToy();
            if (nextToy) { this.chase(nextToy); return ms; }
            this.chaseToy = null; this.idle(0.5, 1.2); return ms;
          }
          const toy = this.chaseToy, p = this.here, target = this.toySpot(toy);
          if (!this.then) {
            if (target && (!p || p.at !== target.at || p.l !== target.l || p.r !== target.r)) {
              this.go(target, clamp(toy.x, target.l, target.r), false, true);
              return ms;
            }
            if (p) this.goal = clamp(toy.x, p.l, p.r);
          }
          // 刚顶起时橘子仍在旧的进食半径内，等它落地再吃，接力球沿用原接球时刻。
          if (p && (toy.receiver ? now >= toy.passAt : !toy.juggles || toy.groundedAt != null) && Math.abs(toy.x - this.x) < this.half * 0.95
              && Math.abs((toy.y + toy.r) - this.y) < (toy.rally ? 3 : this.headH * 0.85)) {
            if (this.passOrange(toy)) return ms;
            if (toys.length === 1 && !toy.rally && toy.kicks < 1 && playfulPhysics() && pets.length === 1 && Math.random() < 0.5) {
              // 只有单颗橘子时偶尔先顶一脚玩一下，多颗橘子直接开炫不拖沓
              toy.kicks++;
              toy.vx = this.face * rand(320, 520);
              toy.vy = -rand(220, 360);
              this.squash(1.08, 0.92);
              spawnFx('dust', toy.x, toy.y, { dir: this.face });
              this.say(any([L('顶一下！', 'Boop!'), L('滚呀滚～', 'Roll roll~')]), 1.1);
              return ms;
            }
            if (on('creative') && this.hasOrange && !this.stackRider) {
              const buddy = pets.find(o => o !== this && !o.grab && !o.hasOrange && !o.stackRider && o.mode === 'rest'
                && o.act !== 'sleep' && o.act !== 'eat' && !o.then && !inFormation(o)
                && o.at === this.at && o.id === this.id && inside(p, o.x) && Math.abs(o.x - this.x) <= 420);
              if (buddy && Math.random() < 0.4) {
                giftOrangeToBuddy(this, buddy, toy);
                return ms;
              }
            }
            eatOrange(this, toy);
            return ms;
          }
        }
        const d = this.goal - this.x, run = this.act === 'run', dir = Math.sign(d) || 1;
        const guided = this.catchTarget || this.lureToy || inFormation(this);
        let v;
        if (this.catchTarget) v = 320 * this.k * clamp(Math.abs(d) / 48, 0.42, 1);
        else if (this.lureToy) v = (run ? 185 : 54) * this.k * clamp(Math.abs(d) / 75, 0.30, 1);
        else if (guided) v = (run ? 245 : 54) * this.k * clamp(Math.abs(d) / 60, 0.45, 1);
        else v = (run ? 255 : 54) * this.k * (lively() > 2 ? 1.25 : 1) * (run ? clamp(Math.abs(d) / 60, 0.45, 1) : 1);
        const n = v * dt;
        const o = !guided && !this.chaseToy && !this.then && this.mates(this).find(o => (o.x - this.x) * dir > 0 && Math.abs(o.x - this.x) < (o.half + this.half) * 0.95);
        if (o && this.here) {
          const p = this.here, x = o.x + dir * (o.half + this.half) * 1.1, h = 26 + CELL.bh * o.k * 1.1;
          if (this.at !== 'bar' && inside(p, x, 0) && Math.random() < 0.7 && clear(space, this, { x, y: p.y }, h, this.k)) { this.go(p, x); this.trip.h = h; return ms; }
          this.x = clamp(this.x, p.l, p.r);
          this.meet = o;
          this.arrive();
          return ms;
        }
        if (Math.abs(d) <= n) {
          this.far += Math.abs(d); this.x = this.goal;
          if (this.then) { const f = this.then; this.then = null; f(); }
          else if (this.chaseToy) {
            // 橘子仍在空中时留在接球点。布局阻挡的静止目标不能让宠物原地空跑。
            if (this.chaseToy.vx || this.chaseToy.vy || this.chaseToy.receiver) return 32;
            this.chaseToy = null;
            this.idle(0.5, 1.2);
          }
          else { this.arrive(); }
        } else {
          this.x += dir * n; this.far += n;
          if (!this.lureToy) this.face = dir;
        }
        return ms; // 走路也同步高刷帧率（原版硬锁 33ms）
      }
      case 'hop': {
        if (!this.trip) { this.settle(); return ms; }
        if (now < this.trip.t) return ms;
        this.act = 'hop';
        const { from, to, h, stackTarget } = this.trip;
        if (stackTarget && this.fitsStack(stackTarget)) Object.assign(to, stackSeat(stackTarget, this));
        if (this.trip.backflip) this.tilt = (this.trip.backflip * t * 360) % 360;
        else if (playfulPhysics()) {
          const dy = to.y - from.y - 4 * h * (1 - 2 * t);
          this.tilt = this.face * clamp(Math.atan2(dy, Math.max(50, Math.abs(to.x - from.x))) * 12, -14, 14);
        }
        Object.assign(this, arc(this.trip.from, this.trip.to, this.trip.h, t));
        this.k = this.trip.k + (this.trip.p.k - this.trip.k) * t;
        if (t >= 1) {
          this.tilt = 0;
          if (this.trip.stackTarget) {
            const host = this.trip.stackTarget;
            if (!this.attachToStack(host, this.trip.manual)) {
              // 底座中途被拎走、移除或已被占用时不可落到虚拟空中平台，直接自然下落
              const vx = ((this.trip.to.x - this.trip.from.x) / Math.max(0.1, this.trip.dur)) * 0.4;
              this.tumble(vx, -80);
            }
            return ms;
          }
          if (this.trip.wallTarget) {
            const { dir, goalY } = this.trip.wallTarget;
            this.trip = null;
            this.y = clamp(this.y - this.headH * 0.5, barBottom(space) + this.half + 12, floorY(space) - this.half - 12);
            this.climbWall(dir, goalY);
            return ms;
          }
          const landed = this.trip.p, runAfter = this.trip.runAfter, melt = this.trip.melt;
          this.trip = null;
          this.mode = 'rest';
          this.land(landed, landed ? clamp(this.x, landed.l, landed.r) : this.x);
          this.squash(1.16, 0.86);
          if (melt && on('creative')) this.melt();
          else if (this.chaseToy && toys.includes(this.chaseToy)) {
            this.arrive(['land']);
          } else if (runAfter != null && this.here && Math.abs(runAfter - this.x) > 30) {
            this.walk(clamp(runAfter, this.here.l, this.here.r), true);
          } else {
            this.arrive(['land']);
          }
        }
        return ms;
      }
      case 'warp': {
        if (t < 0.45) this.k = this.trip.k * (1 - ease(t / 0.45));
        else { this.x = this.trip.to.x; this.y = this.trip.to.y; this.k = this.trip.p.k * ease((t - 0.45) / 0.55); }
        if (t >= 1) { this.land(this.trip.p, this.trip.to.x); this.arrive(['land']); }
        return ms;
      }
      case 'wallclimb': {
        if (this.wallGoalY > this.y + 18) { this.slideDownWall(this.wallDir, this.wallGoalY, false); return ms; }
        const dy = this.wallGoalY - this.y;
        const stepY = 64 * this.k * (lively() > 2 ? 1.25 : 1) * dt;
        this.x = this.wallX(this.wallDir);
        this.face = this.wallDir < 0 ? -1 : 1; // 始终头朝上爬
        if (Math.abs(dy) <= stepY || dy >= 0) {
          this.y = this.wallGoalY;
          const bBot = barBottom(space);
          // 爬到最顶了且有顶栏（非固定屏边模式）：顺势翻上顶栏！
          if (pinZone() !== 'wall' && bBot > 0 && this.y <= bBot + this.half + 20) {
            const barSpots = this.places.filter(q => q.at === 'bar');
            if (barSpots.length) {
              const target = barSpots.slice().sort((a, b) => Math.abs(clamp(this.x, a.l, a.r) - this.x) - Math.abs(clamp(this.x, b.l, b.r) - this.x))[0];
              this.say(L('爬上来啦！', 'Made it up!'), 1.3);
              this.go(target, clamp(this.x, target.l, target.r), true);
              return ms;
            }
          }
          this.clingWall(this.wallDir, false);
          return ms;
        }
        this.y -= stepY;
        this.far += stepY;
        return ms;
      }
      case 'wallcling': {
        this.x = this.wallX(this.wallDir);
        if (this.kickAt && now >= this.kickAt) {
          this.kickAt = 0;
          if (pinZone() === 'free' && playfulPhysics() && !inFormation(this)) {
            this.x -= this.wallDir * (this.half + 6);
            this.y += this.headH * 0.5;
            this.tumble(-this.wallDir * rand(600, 920), -rand(465, 760));
            return ms;
          }
        }
        if (now >= this.until) { this.decide(); return ms; }
        const fps = ACTS[this.act][2];
        const baseWait = Math.min(fps ? 1000 / fps : 180, Math.max(16, (this.until - now) * 1000));
        return this.sx !== 1 || this.sy !== 1 ? Math.min(ms, baseWait) : baseWait;
      }
      case 'wallslide': {
        this.face = this.wallDir < 0 ? -1 : 1; // 始终头朝上，四脚抵墙顺重力滑落
        if (this.wallStopY > 0) {
          // 自主顺重力滑到目标高度：先轻加速，临近目标 80px 内柔和刹停
          const rem = this.wallStopY - this.y;
          if (rem <= 6) {
            this.y = this.wallStopY;
            this.wallStopY = 0;
            this.clingWall(this.wallDir, false);
            return ms;
          }
          const targetV = rem < 85 ? clamp(rem * 3.1, 42, 260) : 290;
          this.v = this.v < targetV ? Math.min(targetV, this.v + 240 * dt) : Math.max(targetV, this.v - 320 * dt);
        } else if (this.wallCatch) {
          this.v = Math.max(0, this.v - (this.wallDecel || 140) * dt);
        } else {
          this.v = clamp(this.v + 150 * dt, 140, 560);
        }
        this.y += this.v * dt;
        this.x = this.wallX(this.wallDir);
        if (this.v > 80 && Math.random() < 7 * dt) spawnFx(playfulPhysics() ? 'spark' : 'dust', this.wallDir < 0 ? 8 : space.w - 8, this.y, { dir: -this.wallDir });
        const floor = floorY(space);
        if (this.y >= floor - this.half * 0.5) {
          this.wallStopY = 0;
          if (pinZone() === 'wall' && !this.userMoved) {
            this.y = floor - this.half - 14;
            this.clingWall(this.wallDir, false);
            return ms;
          }
          const edge = this.wallDir < 0 ? this.half : space.w - this.half;
          const fl = this.places.find(q => q.at === 'floor' && inside(q, edge, 8));
          if (fl) {
            this.land(fl, edge);
            this.squash(1.14, 0.86);
            spawnFx('dust', this.x, floor - 4, { dir: -this.wallDir });
            this.play(['land'], ['idle', 1.2]);
            return ms;
          }
          this.x = edge;
          this.y = floor; this.mode = 'fall'; this.at = null; this.v = 160; this.vx = -this.wallDir * 100;
          return this.drop(dt);
        }
        if ((this.wallCatch && !this.wallStopY && this.v <= 38) || now >= this.wallEnd) {
          this.wallStopY = 0;
          if (this.wallCatch) {
            // 中轻速长距离滑行后靠爪子摩擦刹停并重新抓稳抱住！
            const hadPinChange = this.userMoved && pinZone() !== 'free' && pinZone() !== 'wall';
            this.clingWall(this.wallDir, false);
            if (!hadPinChange) this.say(any([L('刹住了', 'Stopped!'), L('稳住了…', 'Safe...')]), 1.4);
            return ms;
          }
          this.x = this.wallDir < 0 ? this.half : space.w - this.half;
          this.mode = 'fall';
          this.at = null;
          this.act = 'held';
          this.vx = -this.wallDir * 150;
          this.v = 160;
          this.squash(0.94, 1.06);
        }
        return ms;
      }
      case 'slide': {
        this.tilt = playfulPhysics() ? -Math.sign(this.vx) * 9 : 0;
        const p = this.places.find(q => q.at === this.at && Math.abs(q.y - this.y) < 4 && inside(q, this.x, 8));
        if (!p) {
          // Dock 收起或布局改变时从当前位置继续下落，不能直接落到远处的最近平台。
          Object.assign(this, { mode: 'fall', act: 'held', at: null, id: undefined, v: 0 });
          return this.drop(dt);
        }
        this.x += this.vx * dt;
        this.vx *= Math.exp(-4.8 * dt);
        if (this.x < this.half || this.x > space.w - this.half) {
          this.x = clamp(this.x, this.half, space.w - this.half);
          this.vx *= -0.5;
          spawnFx('wall', this.x <= this.half + 2 ? 8 : space.w - 8, this.y - this.headH * 0.4, { dir: this.x <= this.half + 2 ? 1 : -1 });
        }
        this.x = clamp(this.x, p.l, p.r);
        if (Math.abs(this.vx) > 160 && Math.random() < 12 * dt) spawnFx(playfulPhysics() ? 'spark' : 'dust', this.x - Math.sign(this.vx) * this.half * 0.6, this.y - 4, { dir: -Math.sign(this.vx) });
        this.checkPetHits();
        if (Math.abs(this.vx) < 48) {
          const hard = this.maxImpactV > phys().hardV;
          this.land(p, this.x);
          if (hard) {
            spawnFx('dizzy', this.x, this.y - this.headH - 12);
            this.say(any([L('眼冒金星…', 'Seeing stars...'), L('还好肉厚', "Good thing I'm chubby")]), 1.8);
            this.play(['land'], ['shake'], ['idle', 1.4]);
          } else {
            this.play(['land'], ['idle', 1.2]);
          }
        }
        return ms;
      }
      case 'ledge': {
        const ledge = this.ledge;
        if (!ledge || !this.places.includes(ledge.spot)) { this.tumble(); return ms; }
        if (now < ledge.until) return Math.min(60, (ledge.until - now) * 1000);
        const { side, spot } = ledge;
        this.ledge = null;
        this.go(spot, clamp(side < 0 ? spot.l + this.half * 0.6 : spot.r - this.half * 0.6, spot.l, spot.r), true);
        return ms;
      }
      case 'fall': return this.drop(dt);
      case 'held': return ms;
      case 'gone': return 1000;
    }

    // 主程序只在鼠标移动时发 near。转身中途或冷却期间的最后一次移动也要在待机后生效。
    if (this.barGaze && this.mouse && !this.then && (this.act === 'idle' || this.act === 'sit')
        && (this.mouse.x - this.x) * this.face < -56 && now - this.lastBarTurn >= 0.35) {
      this.lastBarTurn = now;
      if (this.act === 'idle') this.turn(['idle', 3.5]);
      else this.face = -this.face;
    }

    // 午睡微气泡
    if (this.act === 'sleep' && on('creative') && now >= this.nextZzz && !space.saver && !space.idle) {
      this.nextZzz = now + (this.pairedNap ? 3.7 : rand(3.2, 4.8));
      spawnFx('zzz', this.x + this.face * this.half * 0.5, this.y - this.headH * 0.85);
    }
    if (now >= this.until) { if (this.plan.length) this.pop(); else this.decide(); return ms; }
    const fps = ACTS[this.act][2];
    let baseWait = Math.min(fps ? 1000 / fps : 200, Math.max(16, (this.until - now) * 1000));
    if (this.stackRider && !this.stackHost && (now < windGustUntil || (this.stackRider.stackRider && playfulPhysics()))) baseWait = Math.min(baseWait, 32);
    else if (this.extraOranges && now < this.crownSettleAt) baseWait = Math.min(baseWait, 50);
    return this.sx !== 1 || this.sy !== 1 ? Math.min(ms, baseWait) : baseWait;
  }

  /** 松手/抛掷后的完整物理模拟：上方开放天空、顶栏单向承接/超速击穿、侧壁反弹/贴墙滑落、窗顶分级、底部弹跳滑行 */
  drop(dt) {
    const ms = motionMs(), P = phys();
    const wasY = this.y, floor = floorY(space), bBot = barBottom(space);
    // 顶栏跳水时在空中顺滑长回原体型
    const full = this.fullK;
    if (this.k < full) this.k = Math.min(full, this.k + (full - this.k) * Math.min(1, 9 * dt) + 0.02);

    // 屏幕上方外侧使用更紧凑的回拉重力（约 3.4x），既保持出/回屏速度守恒，又把滞空时间控制在 0.25–0.7s
    const gEff = this.y < 0 ? P.g * 3.4 : P.g;
    this.v += gEff * dt;
    if (playfulPhysics()) {
      this.tilt = this.spinV ? (this.tilt + this.spinV * dt) % 360 : clamp(this.vx / 110 + this.face * this.v / 240, -14, 14);
      if ((this.spinV || Math.hypot(this.vx, this.v) > 1450) && now >= this.nextWind) {
        spawnFx('wind', this.x, this.y - this.headH * 0.5, { vx: this.vx, vy: this.v });
        this.nextWind = now + 0.105;
      }
    }
    this.x += this.vx * dt;
    this.y += this.v * dt;

    // 1. 左右屏幕壁：按速度分级互动（轻扔直接抱住 / 中速长距离贴墙下滑 / 大力猛砸或陡峭斜上冲天高弹力反弹）
    if (this.x < this.half || this.x > space.w - this.half) {
      const dir = this.x < this.half ? -1 : 1; // -1 撞左墙，1 撞右墙
      this.x = clamp(this.x, this.half, space.w - this.half);
      const hitVx = Math.abs(this.vx);
      if (playfulPhysics() && hitVx >= P.wallCling) this.popHeadOrange(-this.vx);
      const visible = this.y > bBot + 24 && this.y < floor - 14;
      // 只有撞墙时仍高速陡峭朝上飞才跳过抱壁继续冲天；常规向左右抛掷一律走三档侧壁互动
      const steepSky = this.v < -1150 && -this.v > hitVx * 0.95;
      if (visible && P.wallCling > 0 && !this.barBroken && !steepSky) {
        if (hitVx < P.wallCling) {
          this.spinV = this.tilt = 0;
          // 轻扔：直接抱住/踩稳侧屏壁！
          this.y = this.y - this.headH * 0.5;
          this.clingWall(dir);
          return ms;
        }
        if (hitVx < P.wallBounce) {
          this.spinV = this.tilt = 0;
          // 中速：四脚抵墙长距离慢慢下滑（中轻速靠爪子摩擦逐渐刹停抓稳，中重速一路长滑向底部）
          const ratio = clamp((hitVx - P.wallCling) / Math.max(1, P.wallBounce - P.wallCling), 0, 1);
          const canCatch = ratio < 0.58;
          const slideV = 270 + ratio * 230 + clamp(this.v * 0.15, 0, 120);
          const decel = canCatch ? (155 - ratio * 45) : -85;
          Object.assign(this, {
            mode: 'wallslide', act: 'crouch', x: this.wallX(dir),
            y: clamp(this.y - this.headH * 0.5, bBot + this.half + 10, floor - this.half - 10),
            vx: 0, v: slideV, wallDir: dir, wallDecel: decel, wallStopY: 0,
            wallEnd: now + (canCatch ? 2.8 : (1.55 + ratio * 0.65)),
            wallCatch: canCatch, face: dir < 0 ? -1 : 1,
          });
          this.squash(1.12, 0.88);
          spawnFx('wall', dir < 0 ? 10 : space.w - 10, this.y, { dir: -dir });
          this.say(any([L('手滑了…', 'Slipping...'), L('慢点滑…', 'Slow slide...'), L('爪子冒烟了', 'Warm paws...')]), 1.4);
          return ms;
        }
      }
      // 大力猛砸侧壁或陡峭向左上/右上冲天：高弹性撞墙反弹
      this.vx = -this.vx * P.wallR;
      if (hitVx > 550 && this.y > 0 && P.sq > 0) {
        this.squash(0.82, 1.16);
        spawnFx('wall', dir < 0 ? 10 : space.w - 10, clamp(this.y - this.headH * 0.45, 16, floor - 16), { dir: -dir });
      }
    }
    if (Math.abs(this.vx) > 60) this.face = this.vx < 0 ? -1 : 1;

    // 2. 开放天空 + 顶栏单向平台：向上飞（v <= 0）畅通穿过顶栏与屏幕上沿、无撞击阻拦；
    // 仅从上方下落（v > 0）经过顶栏底沿时：速度适中稳稳落进顶栏空位，下坠过猛则砸穿顶栏继续坠落到底部
    if (this.v > 0 && bBot > 0 && !this.barBroken && wasY <= bBot + 8 && this.y >= bBot) {
      let targetBar, distance = Infinity;
      for (const q of this.places) if (q.at === 'bar') {
        const d = Math.abs(clamp(this.x, q.l, q.r) - this.x);
        if (d < distance) { distance = d; targetBar = q; }
      }
      if (targetBar) {
        if (this.v >= P.barBreak) {
          this.barBroken = true;
          this.maxImpactV = Math.max(this.maxImpactV, this.v);
          this.squash(0.82, 1.22);
          if (P.freeze > 0) this.freezeUntil = now + P.freeze;
          spawnFx('break', this.x, bBot + 6);
          this.say(any([L('哎呀穿了…', 'Broke right through...'), L('顶栏碎啦', 'Oops, broke it'), L('太猛了啦', 'Too fast!')]), 1.5);
          return ms;
        }
        this.y = bBot;
        this.spinV = this.tilt = 0;
        this.squash(1.12, 0.88);
        const hadPinChange = this.userMoved && pinZone() !== 'free' && pinZone() !== 'bar';
        if (!hadPinChange) this.say(any([L('稳稳停住', 'Soft landing'), L('刚好落稳', 'Just right')]), 1.2);
        this.go(targetBar, clamp(this.x, targetBar.l, targetBar.r), true);
        return ms;
      }
    }

    // 3. 正上方落下优先接人，侧面飞来的仍走保龄球碰撞。
    if (this.v > 0 && pets.length >= 2 && needsCatch(this) && on('creative') && this.catchImpact(wasY, P)) return ms;
    this.checkPetHits();

    // 4. 经过普通窗口顶部：慢落停稳，高速击穿继续坠落
    if (this.v > 0) {
      let winSpot, corner;
      const canGrab = !this.barBroken && this.v < P.winBreak * 0.72 && on('creative') && (on('onwin') || pinZone() === 'win');
      for (const q of this.places) {
        if (q.at !== 'win' || this.winBroken.has(q.id)) continue;
        if (inside(q, this.x)) {
          if (q.y >= wasY - 8 && q.y <= this.y && (!winSpot || q.y < winSpot.y)) winSpot = q;
        } else if (canGrab && wasY <= q.y + 22 && this.y >= q.y - 6 && (!corner || q.y < corner.y)
            && (Math.abs(this.x - q.l) <= this.half * 0.85 || Math.abs(this.x - q.r) <= this.half * 0.85)) corner = q;
      }
      if (winSpot) {
        if (this.v >= P.winBreak) {
          this.winBroken.add(winSpot.id);
          this.v *= 0.86;
          if (P.freeze > 0) this.freezeUntil = now + P.freeze * 0.7;
          this.squash(0.86, 1.16);
          spawnFx('break', this.x, winSpot.y + 4);
        } else {
          this.y = winSpot.y;
          this.spinV = this.tilt = 0;
          this.maxImpactV = Math.max(this.maxImpactV, this.v);
          if (P.maxBounce > 0 && this.v > P.bounceMin && this.bounces < 1) {
            this.v = -this.v * P.floorR; this.vx *= 0.78; this.bounces++;
            this.squash(1.18, 0.84);
            spawnFx('slam', this.x, winSpot.y, { hard: false });
          } else {
            const wasHard = this.maxImpactV > P.hardV;
            this.missedCatch(winSpot);
            this.land(winSpot, this.x);
            this.squash(1.14, 0.86);
            this.play(['land'], ...(wasHard ? [['shake']] : []), ['idle', 1.4]);
          }
          return ms;
        }
      } else if (corner) {
        const nearLeft = this.x < corner.l;
        this.mode = 'ledge'; this.act = 'cling'; this.since = now;
        this.ledge = { id: corner.id, side: nearLeft ? -1 : 1, spot: corner, until: now + 0.26 };
        this.face = nearLeft ? 1 : -1;
        this.x = nearLeft ? corner.l - this.half * 0.25 : corner.r + this.half * 0.25;
        this.y = corner.y + this.headH * 0.38;
        this.vx = this.v = this.spinV = this.tilt = 0;
        spawnFx('sweat', this.x, this.y - this.headH, { dir: this.face });
        this.say(L('扒住窗沿啦！', 'Caught the ledge!'), 1.3);
        return ms;
      }
    }

    // 5. 底部 Dock 或屏幕底边：弹性回弹 + 水平滑行刹车
    const dockSpot = this.v > 0 && this.places.find(p => p.at === 'dock' && p.y >= wasY - 8 && p.y <= this.y && inside(p, this.x));
    const groundY = dockSpot ? dockSpot.y : floor;
    if (this.v > 0 && this.y >= groundY) {
      const impact = this.v;
      this.spinV = this.tilt = 0;
      if (playfulPhysics() && (impact > P.hardV || (Math.abs(this.vx) > P.slideMin && this.extraOranges))) this.popHeadOrange(this.vx);
      this.maxImpactV = Math.max(this.maxImpactV, impact);
      this.y = groundY;
      const groundSpot = dockSpot ?? this.places.find(p => p.at === 'floor' && inside(p, this.x, 8));
      if (!groundSpot) {
        const next = this.nearest(true);
        if (next) this.go(next, this.x);
        else if (pinZone() === 'wall' && !this.userMoved) this.send('wall', true);
        else { this.userMoved = false; this.mode = 'gone'; }
        return ms;
      }
      const hard = impact > P.hardV;
      if (P.maxBounce > 0 && impact > P.bounceMin && this.bounces < P.maxBounce) {
        const restit = this.bounces === 0 ? P.floorR : P.floorR * 0.65;
        this.v = -impact * restit;
        this.vx *= 0.76;
        this.bounces++;
        this.squash(clamp(1.12 + impact / 5200, 1.12, 1.28), clamp(0.88 - impact / 6400, 0.74, 0.88));
        spawnFx('slam', this.x, groundY, { hard });
        if (hard && this.bounces === 1) this.say(any([L('嘭！', 'Thud!'), L('咚！', 'Bump!')]), 1.2);
        return ms;
      }
      this.missedCatch(groundSpot);
      // 垂直弹跳结束：如果有剩余横速，切入底部滑行刹车
      if (Math.abs(this.vx) > P.slideMin) {
        Object.assign(this, { mode: 'slide', act: 'crouch', v: 0, at: groundSpot.at, id: groundSpot.id, since: now, back: false });
        this.squash(1.14, 0.86);
        return ms;
      }
      const wasHard = this.maxImpactV > P.hardV;
      this.land(groundSpot, this.x);
      this.squash(1.14, 0.86);
      if (wasHard) {
        if (P.sq > 0) spawnFx('dizzy', this.x, this.y - this.headH - 12);
        this.say(any([L('眼冒金星…', 'Seeing stars...'), L('转圈圈了…', 'So dizzy...'), L('还好肉厚', "Good thing I'm chubby")]), 1.6);
        this.play(['land'], ['shake'], ['idle', 1.4]);
      } else {
        this.play(['land'], ['idle', 1.4]);
      }
    }
    return ms;
  }

  // ----- 绘制 -----
  get barGaze() {
    return this.at === 'bar' && this.mode === 'rest'
      && (this.act === 'idle' || this.act === 'sit' || this.act === 'turn')
      && !space?.full && !space?.saver && !space?.idle;
  }
  cell() {
    if (this.act === 'look') return ACTS.look[0] + 4;
    if (this.lureToy?.grab && this.mode === 'rest' && this.act === 'idle') return ACTS.look[0] + 1;
    if (this.act === 'hop') return 109 + Math.min(2, Math.floor(clamp(this.trip ? (now - this.trip.t) / this.trip.dur : 0.5, 0, 1) * 3));
    const [from, n, fps, once] = ACTS[this.act];
    if (this.mode === 'walk' || this.mode === 'wallclimb') return from + (Math.floor((this.far / this.k / STRIDE[this.act]) * n) % n);
    if (this.act === 'idle' && this.mode === 'rest' && this.mouse && (this.at !== 'bar' || this.barGaze)) {
      const dx = (this.mouse.x - this.x) * this.face, dy = this.mouse.y - (this.y - CELL.bh * this.k * 0.6);
      if (this.at === 'bar') {
        // 顶栏全屏视角跟随：按屏幕夹角在平视/低头与大侧脸/微侧脸间平滑切换，始终避开正脸列 (+2)
        const adx = Math.max(0, dx);
        const row = dy < -30 ? 0 : (dy < 45 || dy < adx * 0.28 ? 3 : 6);
        const col = adx > 220 ? 0 : 1;
        return ACTS.look[0] + row + col;
      }
      // 仅使用侧脸两列（跳过正脸列 +2），保持左右侧脸观感
      return ACTS.look[0] + (dy < -this.half * 0.8 ? 0 : dy > this.half * 0.7 ? 6 : 3) + (dx > this.half * 1.2 ? 0 : 1);
    }
    const i = Math.floor((now - this.since) * fps), j = once ? Math.min(i, n - 1) : i % n;
    return from + (this.back ? n - 1 - j : j);
  }
  angle() {
    if (this.onWall) return this.wallDir < 0 ? 90 : 270;
    const deg = playfulPhysics() ? this.tilt : 0;
    if (this.mode === 'held') return Math.abs(deg) < 1.8 ? 0 : Math.round(deg / 3) * 3;
    return (Math.round(deg / 2) * 2 % 360 + 360) % 360;
  }
  draw() {
    if (pinZone() === 'free' && (this === picked || this === pets[0]) && menuZone !== (petZone(picked) ?? petZone(pets[0]))) refreshMenu();
    if (this.mode === 'gone' || this.k < 0.02 || (!this.onWall && this.y < -14)) {
      if (this.shown !== 'no') setLayer(this.name, { w: 0, h: 0, near: 0 });
      this.mouse = null; this.hoverStart = 0; this.lastBarTurn = 0;
      this.shown = 'no'; this.lastNear = 0; return;
    }
    const wantNear = this.barGaze ? 4000 : 110;
    if (this.lastNear === 4000 && wantNear !== 4000) {
      this.mouse = null; this.hoverStart = 0; this.lastBarTurn = 0;
    }
    // 量化挤压比例到 0.03 档，减少非必要 Direct2D 重绘
    const heavy = this.stackRider && playfulPhysics() && this.riderLoad() > this.k * 1.08;
    const qx = Math.round((this.sx + (heavy ? 0.035 : 0)) * 33) / 33;
    const qy = Math.round((this.sy - (heavy ? 0.035 : 0)) * 33) / 33;
    const sw = CELL.w * this.k * qx, sh = CELL.h * this.k * qy;
    const bare = !this.hasOrange || this.stackRider != null;
    const count = bare ? 0 : this.extraOranges;
    const hatKind = !this.stackRider && now >= this.paperHatUntil ? petHat(this.i) : 'none';
    const n = this.cell(), qDeg = this.angle();
    const preview = this.stackPreview && on('creative') && fxMode() !== 'off';
    // 皇冠静止后不用时间作为缓存键。运动时按画布精度量化到 0.1 像素。
    let wobble = 0;
    if (count && playfulPhysics()) {
      const moving = this.mode === 'walk' || this.mode === 'hop' || this.mode === 'slide';
      const gain = moving ? 1 : clamp((this.crownSettleAt - now) / 0.3, 0, 1);
      if (gain) wobble = Math.round(15 * gain * Math.sin(now * 2.4 + this.i)) / 10;
    }
    // 静止和纯平移直接比较数值，只有外观变化才拼 sprite 签名。
    const paint = this.paint;
    let look = this.shown;
    if (!look || look === 'no' || paint.n !== n || paint.face !== this.face || paint.sw !== sw || paint.sh !== sh
        || paint.deg !== qDeg || paint.bare !== bare || paint.count !== count || paint.wobble !== wobble
        || paint.preview !== preview || paint.hatKind !== hatKind) {
      look = `${n},${this.face},${sw.toFixed(2)},${sh.toFixed(2)},${qDeg},${bare},${count},${wobble},${preview},${hatKind}`;
      paint.n = n; paint.face = this.face; paint.sw = sw; paint.sh = sh; paint.deg = qDeg;
      paint.bare = bare; paint.count = count; paint.wobble = wobble; paint.preview = preview; paint.hatKind = hatKind;
    }
    const hatH = hatKind !== 'none' && hatKind !== 'towel' ? 16 * this.k : 0;
    paint.hatH = hatH;
    const crownH = count * 20 * this.k + hatH;
    let lw, lh, ox, oy, vx, vy;
    if (this.onWall) {
      // 左墙 +90° / 右墙 270°：四只脚严丝合缝贴在左右屏幕边沿，头朝上/下、小橘子朝屏幕内侧
      const box = Math.ceil(Math.max(sw, sh) + 2 + crownH * 2);
      lw = box; lh = box;
      ox = (lw - sw) / 2; oy = (lh - sh) / 2;
      const footOff = (CELL.foot - CELL.h / 2) * this.k * qy;
      vx = this.wallDir < 0 ? (footOff - lw / 2) : (space.w - lw / 2 - footOff);
      vy = this.y - lh / 2;
    } else {
      const pad = qDeg ? Math.ceil(Math.max(0, Math.hypot(sw, sh) / 2 - Math.min(sw, sh) / 2) + crownH) : 0;
      lw = Math.ceil(Math.max(CELL.w * this.k, sw, preview ? 48 : 0)) + pad * 2;
      lh = Math.ceil(Math.max(CELL.h * this.k, sh) + crownH + (preview ? 10 : 0)) + pad * 2;
      ox = (lw - sw) / 2; oy = lh - sh - pad;
      const footRatio = CELL.foot / CELL.h;
      vx = this.x - lw / 2;
      vy = this.y - (oy + sh * footRatio);
    }
    if (look === this.shown && paint.vx === vx && paint.vy === vy && wantNear === this.lastNear) return;
    paint.vx = vx; paint.vy = vy;
    const x = +vx.toFixed(1), y = +vy.toFixed(1);
    if (look === this.shown && this.move.x === x && this.move.y === y && wantNear === this.lastNear) return;
    this.move.x = x; this.move.y = y;
    const v = look === this.shown && wantNear === this.lastNear ? this.move : { x, y };
    if (look !== this.shown) {
      const draw = [frame(ox, oy, sw * this.face, sh, n, qDeg, bare)];
      for (let i = 1; i <= count; i++) {
        const pos = this.fruitPos(n, i, qDeg, qx, qy, wobble * i / count);
        draw.push(...orangeArt(pos.x - vx, pos.y - vy, 12.5 * this.k, wobble / 15));
      }
      if (hatKind !== 'none') {
        const level = hatKind === 'towel' ? 0 : count;
        const pos = this.fruitPos(n, level, qDeg, qx, qy, level ? wobble : 0);
        draw.push(...hatArt(hatKind, pos.x - vx, pos.y - vy, this.k, qDeg, !bare));
      }
      if (preview) {
        const head = this.headPos(), x = head.x - vx, y = head.y - vy - (bare ? 7 : 34) * this.k - crownH;
        const r = Math.max(12, this.half * 0.6);
        draw.push(`poly 2.2 #FFCB58 ${arcPts(x, y, r, r * 0.22, Math.PI, 2 * Math.PI)}`);
        drawSparkle4(draw, x - r, y, 4, '#FFF1B0');
        drawSparkle4(draw, x + r, y, 4, '#FFD769');
      }
      Object.assign(v, { w: lw, h: lh, draw, near: wantNear });
    }
    else if (wantNear !== this.lastNear) v.near = wantNear;
    this.shown = look; this.lastNear = wantNear;
    setLayer(this.name, v);
  }
  say(text, secs = 2.4) {
    if (!on('talk') || this.mode === 'gone' || !space) return;
    const clean = safeText(text);
    const w = Math.ceil([...clean].reduce((n, c) => n + (c.charCodeAt(0) > 255 ? 13 : 7.5), 28));
    this.talk = { until: now + secs, w, clean, move: {} };
    this.drawTalk(true);
  }
  drawTalk(force = false) {
    const t = this.talk, { w, clean } = t, pos = this.above(force ? {} : t.move);
    t.px = this.x; t.py = this.y; t.face = this.face; t.k = this.k; t.extra = this.extraOranges;
    t.wall = this.onWall; t.rider = !!this.stackRider; t.seq = spaceSeq; t.hatH = this.paint.hatH;
    if (!force && pos.x === t.x && pos.y === t.y) return;
    t.x = pos.x; t.y = pos.y;
    if (force) Object.assign(pos, { w, h: 28, hit: false, draw: [`rect 0 0 ${w} 28 14 #FFFFFF`, `text 0 3 ${w} 22 12.5 c #4A3426 ${clean}`] });
    setLayer(`say${this.i}`, pos);
  }
  updateTalk() {
    const t = this.talk;
    if (t.px !== this.x || t.py !== this.y || t.face !== this.face || t.k !== this.k
        || t.extra !== this.extraOranges || t.wall !== this.onWall || t.rider !== !!this.stackRider
        || t.seq !== spaceSeq || t.hatH !== this.paint.hatH) this.drawTalk();
  }
  above(pos = {}) {
    const minTop = Math.max(4, barBottom(space) + 4);
    const maxX = space.w - this.talk.w - 4;
    let x = this.x + this.face * 20 * this.k - this.talk.w / 2;
    const height = this.headH + 20 * this.k * this.extraOranges + (this.paint.hatH || 0);
    let y = this.y - height - 32;
    if (this.onWall) {
      x = this.wallDir < 0 ? height + 8 : space.w - height - this.talk.w - 8;
      y = this.y - this.half - 10;
    } else if (y < minTop + 28 || this.stackRider) {
      const right = this.x + this.half + 8, left = this.x - this.half - 8 - this.talk.w;
      const side = right <= maxX && (left < 4 || this.face > 0) ? right : left;
      const sideY = side < 4 || side > maxX || this.at === 'bar' ? this.y + 8 : this.y - this.headH * 0.45 - 14;
      const shift = this.stackRider ? 1 : ease(clamp((minTop + 28 - y) / 28, 0, 1));
      x += (side - x) * shift;
      y += (sideY - y) * shift;
    }
    pos.x = +clamp(x, 4, maxX).toFixed(1);
    pos.y = +Math.max(minTop, Math.min(space.h - 32, y)).toFixed(1);
    return pos;
  }
  drawRiders(carry = false) {
    const carrySway = carry ? clamp(-(this.grab.vxSmooth || 0) * 0.008, -7, 7) : 0;
    this.syncStackPos(0, carrySway);
    for (let up = this.stackRider; up && up.mode === 'stack'; up = up.stackRider) {
      // 拖动中允许暂时越过顶栏，松手时再校验整座塔的高度。
      if (!carry && up.y - up.headH - 20 * up.k * up.extraOranges < barBottom(space) + 8) { up.tumble(); break; }
      up.draw();
      if (up.talk && up.talk.until > now) up.updateTalk();
    }
  }
  tick() {
    if (now >= this.next) {
      const dt = Math.min(0.05, Math.max(0.001, now - (this.last ?? now)));
      this.next = now + this.step(dt) / 1000;
      if (this.waveAt) this.next = Math.min(this.next, this.waveAt);
      if (this.cheerAt) this.next = Math.min(this.next, this.cheerAt);
      this.last = now;
      if (this.mode === 'held') this.followGrab();
      else if (this.stackRider && !this.stackHost) this.drawRiders();
      this.draw();
    }
    if (!this.talk) return;
    if (now >= this.talk.until || this.mode === 'gone' || !on('talk')) { this.talk = null; setLayer(`say${this.i}`, null); }
    else {
      this.updateTalk();
      this.next = Math.min(this.next, Math.max(now + 0.016, this.talk.until));
    }
  }
  gone() {
    this.removed = true; this.userMoved = false; this.mode = 'gone';
    this.detachHost(); this.scatterRiders();
    setLayer(this.name, null); setLayer(`say${this.i}`, null);
  }

  // ----- 鼠标交互（拎甩、摇晃眩晕、滚轮缩放、连点摸头） -----
  cancelDrag() {
    stackPreview(null);
    this.grab = null;
    this.userMoved = false;
    if (this.mode === 'held') {
      if (this.stackRider) this.scatterRiders();
      this.tumble();
    }
    this.settle();
  }
  rub() {
    const g = this.grab;
    if (!g || !on('creative') || !['rest', 'walk', 'stack', 'wallcling'].includes(this.mode)
        || (!g.rubbing && (g.maxRadius > 14 || g.travel < 28 || now - g.start < 0.42))) return;
    if (!g.rubbing) {
      g.rubbing = true;
      this.then = this.meet = this.chaseToy = this.followTarget = null;
      if (this.act === 'sleep') {
        this.dreaming = true; this.act = 'lie'; this.since = now; this.rollUntil = now + 1.8; this.nextHeart = now;
        this.say(any([L('呼噜…橘子山…', 'Zzz... mountain of oranges...'), L('再睡五分钟…', 'Five more minutes...')]));
      } else {
        if (this.mode === 'walk' || this.mode === 'rest') this.play(['glad', 1.2], ['idle', 1]);
        else { this.act = 'sit'; this.since = now; }
        this.say(L('呼噜呼噜…', 'Purrr...'));
      }
    }
    if (!g.nextLove || now >= g.nextLove) {
      spawnFx('love', this.x, this.y - this.headH, { combo: 2 });
      g.nextLove = now + 0.76;
    }
  }
  followGrab() {
    const g = this.grab;
    if (!g || this.mode !== 'held') return;
    // move 和紧随它的 loop 可能同毫秒到来，只积分一次。
    if (g.followed && g.lastFollowAt === now && g.lastFollowX === g.curX && g.lastFollowY === g.curY) return;
    const dt = clamp(now - g.lastFollowAt, 0.001, 0.05);
    const vx = (g.curX - g.lastFollowX) / dt;
    g.lastFollowX = g.curX; g.lastFollowY = g.curY; g.lastFollowAt = now; g.followed = true;
    const playful = playfulPhysics();
    g.vxSmooth = playful ? vx + (g.vxSmooth - vx) * Math.exp(-16 * dt) : 0;
    if (Math.abs(g.vxSmooth) < 0.01) g.vxSmooth = 0;
    if (playful && !g.carryTower) {
      const targetDeg = clamp(-g.vxSmooth * 0.017, -22, 22);
      g.swingVel += (150 * (targetDeg - g.swingDeg) - 18 * g.swingVel) * dt;
      g.swingDeg += g.swingVel * dt;
      if (Math.abs(g.swingDeg) < 0.4 && Math.abs(g.swingVel) < 2) g.swingDeg = g.swingVel = 0;
    } else g.swingDeg = g.swingVel = 0;
    this.tilt = g.swingDeg;
    const t = ease(clamp((now - g.heldSince) / 0.12, 0, 1));
    this.x = g.curX + g.grabOffX * (1 - t);
    this.y = g.curY + g.grabOffY * (1 - t) + 88 * this.k * t;
    if (g.carryTower && this.stackRider) this.drawRiders(true);
    if (!g.carryTower && toys.length && on('creative')) {
      for (let i = 0; i < toys.length; i++) {
        const o = toys[i];
        if (o.grab || Math.hypot(o.x - this.x, o.y - (this.y - this.headH * 0.58)) > this.half * 0.85 + o.r) continue;
        this.squash(1.12, 0.88);
        if (!this.hasOrange) {
          removeOrange(o); this.restoreOrange();
          spawnFx('crown_pop', this.x, this.y - this.headH * 0.8);
          this.say(L('半空捡回橘子！', 'Mid-air orange pickup!'), 1.3);
        } else {
          consumeOrange(this, o);
          spawnFx('love', this.x, this.y - this.headH * 0.75, { combo: 3 });
          this.say(L('空中喂食真香 ♥', 'Mid-air snack ♥'), 1.3);
        }
        break;
      }
    }
  }
  cursorGesture(e) {
    const prev = this.nearSample;
    const dt = prev ? Math.round((now - prev.t) * 1000) / 1000 : Infinity;
    const dx = prev ? e.x - prev.x : 0, dy = prev ? e.y - prev.y : 0;
    const x = e.x - this.x, y = e.y - (this.y - this.headH * 0.5);
    const radius = Math.hypot(x, y), ang = Math.atan2(y, x);
    const lastAng = prev?.ang;
    const sample = this.nearSample ??= {};
    sample.x = e.x; sample.y = e.y; sample.t = now; sample.ang = radius < 12 ? undefined : ang;
    if (!on('creative') || this.grab || this.mode !== 'rest' || this.at === 'bar' || this.act === 'sleep'
        || this.catchTarget || this.lureToy || inFormation(this)) {
      this.orbitSum = 0; sample.ang = undefined; return;
    }
    if (now >= this.nextBreezeAt && dt >= 0.008 && dt <= 0.12 && radius <= this.half * 1.55) {
      const speed = Math.hypot(dx, dy) / dt;
      if (speed >= 1850) {
        const dir = Math.sign(dx) || this.face;
        this.nextBreezeAt = now + 3.2;
        this.squash(1.09, 0.92);
        spawnFx('wind', this.x, this.y - this.headH * 0.55, { vx: dir * 600, vy: 0 });
        if (speed >= 2900 && playfulPhysics() && this.blowOrange(dir)) assignOranges(false, this);
        if (!this.stackRider) { this.face = dir; this.play(['shake'], ['idle', 1]); }
        this.say(any([L('呼——好快的鼠标风！', 'Whoosh— fast cursor breeze!'), L('刚刚什么嗖一下飞过去了？', 'What just zipped by?')]), 1.4);
      }
    }
    if (this.stackHost || this.stackRider || !stackSurface(this.at) || now < this.nextOrbitAt
        || lastAng == null || dt > 0.35 || radius < 12 || now - this.orbitStart > 1.5) {
      this.orbitStart = now; this.orbitSum = 0; return;
    }
    let delta = ang - lastAng;
    if (delta > Math.PI) delta -= Math.PI * 2;
    else if (delta < -Math.PI) delta += Math.PI * 2;
    this.orbitSum += delta;
    if (Math.abs(this.orbitSum) >= 5.2) {
      this.orbitSum = 0; this.nextOrbitAt = now + 5;
      this.play(['turn', 0.16], ['turn', 0.16, true, true], ['sit', 2.4]);
      spawnFx('dizzy', this.x, this.y - this.headH - 8);
      this.say(any([L('别绕啦，眼睛转花啦 @_@', 'Stop circling, dizzy @_@'), L('鼠标在跳圆舞曲？', 'Cursor waltz?')]), 1.6);
    }
  }
  mouseEvent(e) {
    if (e.type === 'cancel') return this.cancelDrag();
    if (this.mode === 'gone') return;
    if (e.type === 'wheel') {
      if (!on('creative')) return;
      if (this.stackHost || this.stackRider) {
        const root = this.stackRoot(), tower = root.tower();
        if (now >= root.wheelResetAt) { root.wheelCount = 0; root.wheelResetAt = now + 0.65; }
        root.wheelCount++;
        const top = tower[tower.length - 1];
        if (e.delta > 0 && root.wheelCount === 1) spawnFx('love', top.x, top.y - top.headH);
        for (let i = 0; i < tower.length; i++) {
          const member = tower[i];
          const delay = e.delta > 0 ? i : tower.length - 1 - i;
          member.waveAt = now + delay * 0.055;
          member.waveStrength = 0.17; member.next = 0;
        }
        if (root.wheelCount >= 3 && now >= root.lastSwapAt + 1.2 && !tower.some(p => p.grab)) shuffleTower(root);
        return;
      }
      const step = e.delta > 0 ? 1.1 : 0.91;
      const next = clamp(this.scaleMul * step, 0.6, 1.65);
      if (Math.abs(next - this.scaleMul) < 0.01) return;
      this.scaleMul = next;
      this.settle();
      if (!this.trip && this.at !== 'bar') this.k = this.fullK;
      this.squash(e.delta > 0 ? 1.15 : 0.88, e.delta > 0 ? 1.15 : 0.88);
      this.say(e.delta > 0 ? L('变大啦', 'Bigger!') : L('变小啦', 'Smaller!'), 1.1);
      return;
    }
    if (e.type === 'near' || e.type === 'far') {
      if (e.type === 'far') {
        this.mouse = this.nearSample = null; this.orbitSum = 0;
        return;
      }
      this.cursorGesture(e);
      this.mouse = this.at !== 'bar' || this.barGaze ? this.nearSample : null;
      if (this.at === 'bar' || this.lureToy || this.grab || this.catchTarget) return;
      const closeY = this.mouse && Math.abs(e.y - (this.y - this.headH * 0.5)) < this.headH * 1.6;
      if (closeY && this.act === 'idle' && this.mode === 'rest' && !this.then && (e.x - this.x) * this.face < -this.half * 1.3) this.turn(['idle', 2.5]);
      return;
    }
    if (e.type === 'enter' || e.type === 'down') {
      const prevPicked = picked;
      picked = this;
      if (e.type === 'enter') this.mouse = { x: e.x, y: e.y };
      if (pinZone() === 'free' && prevPicked !== this) refreshMenu();
    }
    if (e.button !== 0 && e.type !== 'move') return;
    if (e.type === 'down') {
      this.grab = { x: e.x, y: e.y, start: now, travel: 0, curX: e.x, curY: e.y, shakeX: e.x,
        vxSmooth: 0, swingDeg: 0, swingVel: 0, lastFollowAt: now, lastFollowX: e.x, velocity: {}, carryTower: false,
        grabOffX: this.x - e.x, grabOffY: this.y - e.y, maxRadius: 0,
        path: [{ x: e.x, y: e.y, t: now }], dizzy: false };
      if (inFormation(this)) formation = null;
      this.shakeLog.length = 0;
    }
    if (e.type === 'move' && this.grab) {
      const g = this.grab, radius = Math.hypot(e.x - g.x, e.y - g.y);
      g.maxRadius = Math.max(g.maxRadius, radius);
      if (g.maxRadius <= 14) g.travel += Math.hypot(e.x - g.curX, e.y - g.curY);
      g.curX = e.x; g.curY = e.y;
      if (this.mode !== 'held') {
        if (radius <= (g.rubbing ? 28 : 10)) { recordMove(g.path, e); return; }
        g.heldSince = now;
        this.shakeOffHat();
        // 固定区只有一个。先抛出的同伴即便晚落地，也不能覆盖这次拖动。
        for (const other of pets) {
          if (other !== this && other.userMoved) other.cancelDrag();
        }
        if (this.stackRider && on('creative')) {
          const P = phys(), tv = throwVel(g.path, e.x, e.y, P.gain, P.maxV, g.velocity);
          const initSpd = Math.hypot(tv.vx, tv.vy) || radius / Math.max(0.016, now - g.start);
          g.carryTower = initSpd < 780;
        }
        this.detachHost();
        if (g.carryTower) {
          for (let up = this.stackRider; up; up = up.stackRider) {
            up.userMoved = false; up.hoverStart = 0; up.lastDodge = now;
          }
        } else if (this.stackRider) this.scatterRiders();
        this.followTarget = this.lureToy = this.ledge = null;
        this.dreaming = false;
        this.spinV = this.tilt = this.rollUntil = this.kickAt = 0;
        this.userMoved = true;
        Object.assign(this, { mode: 'held', at: null, id: undefined, trip: null, then: null, meet: null, chaseToy: null, goal: undefined, plan: [], k: this.fullK, act: 'held', since: now, back: false, barBroken: false, bounces: 0, maxImpactV: 0 });
        this.winBroken.clear();
        this.say(g.carryTower ? any([L('端稳咯～', 'Steady now~'), L('整座搬家！', 'Moving the whole tower!')])
          : any([L('欸？', 'Eh?'), L('飞起来了', 'I can fly')]), 1.4);
      }
      const prevX = g.shakeX;
      this.followGrab();
      recordMove(g.path, e);
      // 快速左右摇晃触发头晕吐槽
      while (this.shakeLog.length && now - this.shakeLog[0].t >= 0.65) this.shakeLog.shift();
      if ((g.carryTower || playfulPhysics()) && Math.abs(e.x - prevX) > 10) {
        g.shakeX = e.x;
        const dir = Math.sign(e.x - prevX);
        const last = this.shakeLog[this.shakeLog.length - 1];
        if (!last || last.dir !== dir) {
          this.shakeLog.push({ dir, t: now });
          if (this.shakeLog.length >= 5 && !g.dizzy && playfulPhysics()) {
            g.dizzy = true;
            this.popHeadOrange(e.x - prevX);
            spawnFx('dizzy', this.x, this.y - this.headH - 10);
            this.say(any([L('别晃啦头晕…', 'Stop shaking...'), L('橘子要掉啦！', 'My orange!'), L('天旋地转…', 'Spinning...')]), 1.6);
          }
        }
      }
      if (g.carryTower && this.stackRider) {
        const P = phys(), tv = throwVel(g.path, e.x, e.y, P.gain, P.maxV, g.velocity);
        if (Math.hypot(tv.vx, tv.vy) >= 1150 || this.shakeLog.length >= 4) {
          g.carryTower = false;
          this.scatterRiders(tv.vx * 0.55);
          this.say(L('端不稳塌啦！', 'Whoa, tower tip-over!'));
        }
      }
    }
    if (e.type === 'up' && this.grab) {
      if (this.mode !== 'held') this.rub();
      // 最后一次 move 可能被宿主节流，松手仍沿用起拖插值。
      this.grab.curX = e.x; this.grab.curY = e.y;
      this.followGrab();
      const g = this.grab;
      if (this.mode !== 'held') {
        this.grab = null;
        return g.rubbing ? undefined : this.pat();
      }
      this.places = spots(space, this.fullK, this.userMoved);
      const P = phys();
      const { vx, vy } = throwVel(g.path, e.x, e.y, P.gain, P.maxV, g.velocity);
      const speed = Math.hypot(vx, vy);
      if (g.carryTower && this.stackRider) {
        const subTower = this.tower();
        const host = speed < 720 && stackPreview(this, e.x, e.y);
        stackPreview(null);
        if (host && host.stackDepth() + 1 + subTower.length <= 5 && this.attachToStack(host, true)) return;
        this.grab = null;
        if (speed < 620 && this.landTower(subTower)) return;
        this.scatterRiders(vx * 0.5);
        return this.tumble(vx, vy, true);
      }
      this.grab = null;
      this.tilt = 0;
      const host = stackPreview(this, e.x, e.y);
      stackPreview(null);
      if (host && speed < 980 && this.attachToStack(host, true)) return;
      // 轻放在顶栏区域里且几乎没有甩动速度时，直接乖乖落进顶栏；若正往上甩（vy < -380）则放行飞向开放天空
      const top = barBottom(space);
      const barSpot = this.places.find(p => p.at === 'bar' && inside(p, this.x, 70));
      if (barSpot && top > 0 && e.y >= space.bar.y && e.y < top + 12 && vy >= -380 && speed < 820) {
        return this.go(barSpot, clamp(this.x, barSpot.l, barSpot.r), true);
      }
      // 轻拖贴近左右屏边松手时直接抱住侧屏壁，固定开关开着则顺便把固定区切到屏边
      const edgeMargin = this.half + 24;
      if (P.wallCling > 0 && (this.x <= edgeMargin || this.x >= space.w - edgeMargin)
          && this.y > top + 24 && this.y < floorY(space) - 24 && speed < 420) {
        const dir = this.x <= edgeMargin ? -1 : 1;
        this.y = this.y - this.headH * 0.5;
        this.clingWall(dir);
        return;
      }
      this.tumble(vx, vy, true);
      if (g.dizzy) this.maxImpactV = P.hardV + 200;
    }
  }
  melt() {
    this.patCount = 0;
    this.rollUntil = now + 1.9; this.nextHeart = now;
    if (this.mode === 'stack' || this.mode === 'wallcling') { this.act = 'lie'; this.since = now; this.until = this.rollUntil; }
    else this.play(['lie', 1.9], ['lie', undefined, true], ['idle', 1]);
    this.say(L('舒服化了 ♥', 'Melting ♥'));
  }
  pat() {
    const flipping = this.mode === 'hop' && this.trip?.backflip;
    if (!flipping && this.mode !== 'rest' && this.mode !== 'walk' && this.mode !== 'stack' && this.mode !== 'wallcling') return;
    const dtPat = Math.round((now - this.lastPat) * 1000) / 1000;
    if (dtPat < 1.5) this.patCount++; else this.patCount = 1;
    this.lastPat = now;
    // 空中仍累计连点，第五下在落稳后接躺平，避免半空截断翻转。
    if (flipping) {
      if (this.patCount >= 5 && on('creative')) this.trip.melt = true;
      return;
    }
    const ps = phys().patSq;
    this.followTarget = this.chaseToy = null;
    // 连点时给 0.22s 节流和轻微幅度，避免夸张挤压和高频抽搐
    if (ps > 0 && dtPat > 0.22) this.squash(1 + ps, 1 - ps, true);
    this.then = null;
    const attached = this.mode === 'stack' || this.mode === 'wallcling';
    if (this.act === 'sleep' && !attached) {
      this.play(['shake'], ['idle', 1.2]);
      this.say(L('唔…刚梦到大橘子…', 'Mmm... dreamed of big oranges...'));
      return;
    }
    if (this.patCount === 2 && dtPat > 0.03 && dtPat < 0.34 && playfulPhysics() && this.mode === 'rest'
        && !this.stackRider && !this.stackHost && stackSurface(this.at) && this.here && this.y - this.headH - 56 >= barBottom(space) + 8) {
      const from = { x: this.x, y: this.y };
      this.trip = { from, to: from, h: Math.min(48, this.headH * 0.55), p: this.here, k: this.k, t: now, dur: 0.44, backflip: -this.face };
      this.mode = 'hop'; this.act = 'hop'; this.since = now; this.back = false; this.plan = []; this.next = 0;
      spawnFx('crown_pop', this.x, this.y - this.headH * 0.5);
      this.say(any([L('看我原地后空翻！', 'Watch my backflip!'), L('嘿咻——满分落地！', 'Ta-da! 10/10 landing!')]));
      return;
    }
    if (this.patCount >= 5 && on('creative')) return this.melt();
    if (this.stackHost || this.stackRider) {
      const tower = this.stackRoot().tower();
      for (const m of tower) {
        if (m === this) continue;
        const dist = Math.abs(m.stackDepth() - this.stackDepth());
        m.waveAt = now + dist * 0.055;
        m.waveStrength = 0.09 * Math.pow(0.78, dist);
        m.next = 0;
      }
    }
    if (attached) {
      if (this.patCount >= 3 && on('creative')) spawnFx('love', this.x, this.y - this.headH, { combo: this.patCount });
      this.say(this.mode === 'wallcling' ? L('挂着也能摸～', 'Wall pets~') : (this.patCount >= 3 ? L('高处摸摸 ♥', 'Up-high pets ♥') : L('嘿嘿', 'Hehe')));
      return;
    }
    // 已经在播开心动作时只顺延收尾时间，不打断重播第 0 帧
    if (this.mode === 'rest' && this.act === 'glad') {
      this.until = Math.max(this.until, now + 0.9);
    } else {
      this.play(['glad', 1.05], ['idle', 1.2]);
    }
    if (this.patCount >= 3 && on('creative')) {
      if (this.patCount === 3 || this.patCount % 3 === 0) spawnFx('love', this.x, this.y - this.headH, { combo: this.patCount });
      this.say(any([L('呼噜呼噜 ♪', 'Purr purr ♪'), L('好舒服呀 ♥', 'So comfy ♥'), L('再多摸会儿～', 'More pets~')]));
    } else {
      this.say(any([L('嘿嘿', 'Hehe'), L('舒服～', 'Nice~'), L('嗯嗯', 'Mhm~'), L('眯会儿眼', 'Cozy~')]));
    }
  }
  eat() {
    if (this.mode === 'rest' || this.mode === 'walk' || this.mode === 'stack') {
      this.then = null;
      if (this.mode === 'stack') {
        Object.assign(this, { act: 'eat', since: now, back: false, until: now + 2.6 });
        this.squash(1.06, 0.95);
        this.next = 0;
      } else {
        this.play(['eat', 2.8], ['glad', 1.2], ['idle', 1]);
      }
      this.say(any([L('开饭啦！', 'Orange time!'), L('真香～', 'Yum~')]));
    }
  }
  send(at, quiet = false) {
    if (this.grab || this.mode === 'held') return;
    if (inFormation(this)) formation = null;
    this.userMoved = false;
    if (at === 'wall') {
      if (!space || this.mode === 'gone') return;
      this.then = null;
      this.chaseToy = null;
      const dir = this.x < space.w / 2 ? -1 : 1;
      const topY = barBottom(space) + this.half + 40, botY = floorY(space) - this.half - 60, midY = (topY + botY) / 2;
      if (!quiet) this.say(any([L('去爬屏边！', 'To the wall!'), L('走壁去咯', 'Climbing!')]), 1.3);
      const goalY = this.y > midY ? rand(topY, midY - 40) : rand(midY + 40, botY);
      this.hopToWall(dir, goalY);
      return;
    }
    this.places = spots(space, this.fullK);
    const v = this.places.filter(p => p.at === at);
    if (!v.length) return quiet ? undefined : this.say(L('那里没地方站', 'No room there'));
    if (this.mode !== 'gone') {
      const free = this.free(v);
      const target = at === 'bar'
        ? free.slice().sort((a, b) => this.away(a) - this.away(b))[0]
        : any(free);
      if (!target) return;
      this.then = null;
      this.go(target, at === 'bar' ? this.room(target, this.x) : undefined, false);
    }
  }
}

// ---------- 主循环：静止自适应休眠，运动按所选帧率平滑步进 ----------
let timer = 0;
function loop() {
  clearTimeout(timer);
  now = time();
  const paused = !space || space.full || space.saver || space.idle;
  if (paused) {
    if (fxBursts.length) clearAllFx();
    if (toys.length) clearAllToys();
    formation = null;
  }
  let heldToy = null, heldPet = null, next = Infinity;
  if (!paused) for (let i = 0; i < toys.length; i++) {
    if (toys[i].grab) { heldToy = toys[i]; break; }
  }
  if (heldToy) stepLure(heldToy);
  stepFormation();
  updateCatchers();
  for (let i = 0; i < pets.length; i++) {
    const p = pets[i];
    if (!heldPet && p.mode === 'held') {
      heldPet = p;
      heldPet.followGrab();
      stackPreview(heldPet);
    }
    p.tick();
    if (p.next < next) next = p.next;
  }
  if (heldToy && on('creative')) {
    catchLure(heldToy);
    if (!heldToy.grab) next = 0;
  }
  const fxWait = stepFx();
  const toyWait = paused ? 1000 : stepToys();
  const petWait = pets.length ? (next - time()) * 1000 : 1000;
  const minWait = fpsSetting() === '30' ? 33 : fpsSetting() === '60' ? 16 : 4;
  timer = setTimeout(loop, clamp(Math.min(petWait, fxWait, toyWait, formation ? 32 : 1000), minWait, 1000));
}

function herd() {
  // 缩减数量时若会删掉捕获鼠标的图层，等 up/cancel 再完成这次缩减。
  let n = count();
  for (const p of pets) if (p.grab || capturedLayers.has(p.name) || p.mode === 'held' || p.stackRoot().grab?.carryTower) n = Math.max(n, p.i + 1);
  if (formation && n !== pets.length) formation = null;
  while (pets.length > n) pets.pop().gone();
  // 扩容前先按新宠物数裁剪多余橘子，确保新增宠物渲染前就严守 15/16 图层上限
  trimOranges(maxToys(n));
  while (pets.length < n) pets.push(new Pet(pets.length));
  if (!pets.includes(picked)) picked = pets[0];
}
const wake = () => { for (const p of pets) p.next = 0; loop(); };

// 固定区是全局设置。先刷新每只的可用落点，再让同伴跟随，不能打断正在拖放的那只。
function settlePets(zone = 'free', except = null) {
  for (const p of pets) {
    if (p === except || p.grab || p.stackRoot().grab?.carryTower) continue;
    p.settle();
    if (zone === 'free' || p.userMoved || p.mode === 'gone') continue;
    if (p.mode === 'walk' || p.mode === 'rest') p.then = null;
    if ((p.trip?.p.at ?? petZone(p)) !== zone) p.send(zone, true);
    p.next = 0;
  }
}

// 一键、自主和逗引共用一个队列。由主循环推进，上一层落稳后下一层才起跳。
let formation = null;
const bySize = (a, b) => b.fullK - a.fullK || a.i - b.i;
const inFormation = p => formation?.crew.includes(p);
const readyForStack = p => !p.grab && !p.userMoved && !p.removed
  && (p.mode === 'stack' || p.mode === 'wallcling' || (p.here && (p.mode === 'rest' || p.mode === 'walk')));

function startTrain(pet, q) {
  if (formation || !['floor', 'dock'].includes(q.at) || q.r - q.l <= 420 || toys.length) return false;
  const crew = pets.filter(p => p.mode === 'rest' && p.at === pet.at && p.here && inside(q, p.x)
    && !p.grab && !p.stackRider && !p.then && !p.followTarget && ['idle', 'sit'].includes(p.act)).sort(bySize);
  if (crew.length < 2 || !crew.includes(pet)) return false;
  const leader = crew[0], rail = leader.here;
  const dir = leader.x < (rail.l + rail.r) / 2 ? 1 : -1;
  const dest = dir > 0 ? rail.r : rail.l;
  const until = now + Math.abs(leader.x - dest) / (54 * leader.k) + 10;
  leader.face = dir; leader.next = 0;
  leader.walk(dest, false, () => leader.play(['sit', 6]));
  for (let i = 1; i < crew.length; i++) {
    const p = crew[i];
    Object.assign(p, { followTarget: crew[i - 1], trainDir: dir, trainUntil: until, mode: 'walk',
      act: 'walk', goal: p.x, far: 0, face: dir, next: 0, plan: [], back: false });
  }
  return true;
}

function stackPreview(rider, cursorX = rider?.grab?.curX, cursorY = rider?.grab?.curY) {
  let best = null, dist = Infinity;
  if (rider && on('creative')) for (const root of pets) {
    if (root.stackHost || root === rider || root.mode !== 'rest') continue;
    const top = towerTop(root);
    if (!rider.fitsStack(top)) continue;
    const seat = stackSeat(top, rider, rider.seat), dx = rider.x - seat.x, dy = rider.y - seat.y;
    const feet = Math.abs(dx) <= Math.max(top.half + rider.half * 0.85, 58) && dy >= -72 && dy <= 52;
    let score = feet ? Math.hypot(dx, dy) : Infinity;
    // 指向任一层的身体，都只把落点标在塔尖。
    if (Number.isFinite(cursorX) && Number.isFinite(cursorY)) for (let p = root; p; p = p.stackRider) {
      const headY = p === top ? seat.y : p.y - (SEATS[p.act] ?? SEATS.sitting)[0] * p.k;
      if (Math.abs(cursorX - p.x) <= Math.max(p.half * 1.45, 54)
          && cursorY >= headY - (p === top ? 84 : 0) && cursorY <= p.y - p.headH * 0.1) {
        score = Math.min(score, Math.hypot(cursorX - p.x, cursorY - headY));
      }
    }
    if (score < dist) { best = top; dist = score; }
  }
  for (const p of pets) if (p.stackPreview !== (p === best)) {
    p.stackPreview = p === best; p.next = 0;
  }
  return best;
}

function shuffleTower(root) {
  const tower = root.tower();
  if (tower.length < 2 || !root.here || tower.some(p => p.grab || capturedLayers.has(p.name))) return;
  const order = [...tower.slice(1), root], newBase = order[0];
  if (!fitsTowerAt(order, root.y)) return;
  if (inFormation(root)) formation = null;
  // 先换完整条链，再弹出橘子。分派追逐时不能把任何一层当成空闲同伴。
  Object.assign(newBase, { at: root.at, id: root.id, x: root.x, y: root.y, places: root.places, winAnchor: root.winAnchor });
  root.winAnchor = null;
  for (let i = 0; i < order.length; i++) {
    const p = order[i];
    p.stackHost = order[i - 1] ?? null;
    p.stackRider = order[i + 1] ?? null;
    p.mode = i ? 'stack' : 'rest'; p.act = 'sit'; p.since = now; p.back = false;
    p.then = p.meet = p.chaseToy = p.followTarget = p.trip = null;
    p.plan = []; p.goal = undefined; p.rollUntil = p.tilt = p.spinV = p.v = p.vx = 0;
    p.lastSwapAt = now; p.wheelCount = p.wheelResetAt = 0;
    p.waveAt = now + i * 0.055; p.waveStrength = 0.16; p.next = 0;
    p.squash(1.1, 0.9);
    if (i) {
      p.keepStackSeat();
      p.until = p.stackStayUntil;
    } else {
      p.manualStack = false; p.stackStayUntil = 0;
      p.until = now + rand(8, 14);
    }
  }
  newBase.syncStackPos();
  for (const p of order) {
    if (p.stackRider && p.extraOranges > 0) p.popHeadOrange();
    p.draw();
    if (p.talk) p.updateTalk();
  }
  ensureStackZ(newBase);
  if (newBase.riderLoad() > newBase.k * 1.08) {
    spawnFx('sweat', newBase.x + newBase.face * newBase.half, newBase.y - newBase.headH * 0.7);
    newBase.say(L('换我托底？！好重！', 'My turn at the bottom?! Heavy!'));
  } else root.say(L('杂技换位！', 'Acrobatic swap!'));
}

function startFormation(crew, toy = null, target = null, manual = false) {
  if (formation || crew.length < 2 || pets.some(p => p.trip?.stackTarget)) return false;
  crew.sort(bySize);
  const base = crew[0], here = base.here;
  const support = target ?? (here && here.at !== 'bar' ? here : base.places.find(q => q.at === 'floor' || q.at === 'dock'));
  if (!support) return false;
  const x = clamp(toy?.x ?? base.x, support.l, support.r);
  // 已有塔只保留顺序正确且不用移动的前缀，其余从当前位置自然跳下再排队。
  let keep = 0;
  if (!base.stackHost && here === support && Math.abs(x - base.x) < 6) {
    keep = 1;
    while (keep < crew.length && crew[keep].stackHost === crew[keep - 1]) keep++;
  }
  for (const p of crew) if ((p.stackHost && !crew.includes(p.stackHost)) || (p.stackRider && !crew.includes(p.stackRider))) return false;
  // 小只按体型限速后，宽屏集结预留最远一只跑到塔旁的时间。
  const approachTime = Math.max(...crew.map(p => Math.abs(p.x - x) / (245 * p.fullK)));
  formation = { crew, toy, manual, x, at: support.at, id: support.id, deadline: now + Math.max(24, approachTime + 10) };
  for (const p of crew.slice(keep)) p.detachHost();
  for (const p of crew) {
    p.then = p.meet = p.chaseToy = p.followTarget = p.lureToy = null;
    p.trainUntil = p.rollUntil = 0; p.next = 0;
    if (p.mode === 'stack' && !p.stackHost) {
      const q = p.places.find(q => q.at === support.at && q.id === support.id) ?? p.nearest(true);
      if (q) p.go(q, x + p.face * p.half * 2, false, false, true);
      else p.tumble();
    } else if (p.mode === 'rest' || p.mode === 'walk') p.play(['sit', 5]);
  }
  if (toy) toy.grab.anchorX = toy.x;
  base.say(any([L('我当底座！', "I'll be the base!"), L('快叠上来！', 'Climb aboard!')]), 1.8);
  return true;
}

function stackAll() {
  if (!space || space.full) return;
  if (pets.length < 2) return pets[0]?.say(L('至少养两只才能叠哦', 'Need 2+ capys to stack'));
  if (pets.some(p => p.grab || p.trip?.stackTarget)) return;
  const base = pets.find(p => !p.stackHost && p.stackRider);
  if (base && base.tower().length === pets.length) {
    formation = null;
    base.scatterRiders();
    // 一键解散时同伴在主动下塔，别让先落地的成员马上把队友接回头顶。
    for (const p of pets) if (p !== base) p.disbanding = true;
    base.say(L('解散啦！', 'Break time!'));
    return;
  }
  startFormation(pets.filter(readyForStack), null, null, true);
}

// 走向同一段支撑面上的目标。需要跨段先跳，下一次由实际落点继续判断。
function approach(p, q, x) {
  if (p.mode === 'hop') return false;
  x = clamp(x, q.l, q.r);
  if (p.here !== q) {
    p.go(q, x, false, false, true);
  } else if (Math.abs(x - p.x) <= 5) {
    if (p.mode === 'walk') p.play(['idle', 1]);
    return true;
  } else if (p.mode === 'walk' && p.act === 'run') {
    p.goal = x;
  } else {
    p.face = Math.sign(x - p.x);
    p.walk(x, true);
    p.next = 0;
  }
  return false;
}

function stepFormation() {
  if (!formation) return;
  const { crew, at, id, toy, deadline } = formation, base = crew[0];
  if (now > deadline || space.full || space.saver || space.idle || (toy && !toy.grab)
      || crew.some(p => p.removed || p.grab || p.userMoved || (!readyForStack(p) && p.mode !== 'hop'))) {
    formation = null;
    return;
  }
  const q = base.places.find(p => p.at === at && p.id === id && inside(p, formation.x, 3));
  if (!q) { formation = null; return; }
  if (toy && !base.stackRider && !crew.some(p => p.trip?.stackTarget)) formation.x = clamp(toy.x, q.l, q.r);
  const x = formation.x;
  const settled = base.stackRider || approach(base, q, x);
  if (settled && base.act !== 'sit' && base.act !== 'eat') base.play(['sit', 6]);
  const tower = base.tower(), top = tower[tower.length - 1];
  if (tower.some((p, i) => p !== crew[i]) || tower.length >= crew.length) {
    formation = null;
    return;
  }
  // 等候的同伴同时靠近，避免远处的最后一只独自跑过整片屏幕。
  for (let i = tower.length; i < crew.length; i++) {
    const p = crew[i];
    if (p.mode === 'hop') continue;
    const platform = p.places.find(s => s.at === at && s.id === id && inside(s, x, p.half));
    if (!platform) continue;
    const dx = p.x - x;
    if (p.here !== platform || Math.abs(dx) > 240) {
      approach(p, platform, x + (Math.sign(dx) || 1) * (80 + i * 22));
    }
  }
  const next = crew[tower.length];
  if (!settled || next.mode === 'hop' || Math.abs(next.x - x) > 280) return;
  if (!next.tryStack(top, formation.manual)) {
    top.say(L('再高就顶到啦', 'No more headroom!'), 1.4);
    formation = null;
  }
}

function endLure(toy) {
  if (formation?.toy === toy) formation = null;
  if (toy.grab) toy.grab.anchorX = toy.grab.base = toy.grab.highSince = null;
  for (const p of pets) if (p.lureToy === toy) {
    p.lureToy = null; p.lureSettled = false; p.next = 0;
    if (p.mode === 'rest' && p.act === 'idle') p.until = now;
  }
}

function wearOrange(toy) {
  let best = null, distance = Infinity;
  for (const p of pets) {
    if (p.grab || p.mode === 'gone' || p.mode === 'held') continue;
    const h = p.headPos(), head = Math.hypot(toy.x - h.x, toy.y - h.y);
    const d = p.stackRider ? Math.min(head, mouthDistance(p, toy)) : head;
    if (d < (p.stackRider ? 48 : 46) * p.k + toy.r && d < distance) { best = p; distance = d; }
  }
  if (!best || toy.grab || !toys.includes(toy)) return false;
  if (best.stackRider) return eatOrangeInPlace(best, toy, L('谢谢投喂底座 ♥', 'Thanks for feeding the base ♥'));
  if (best.hasOrange && best.extraOranges >= 2) return false;
  removeOrange(toy);
  const extra = best.hasOrange;
  if (extra) { best.extraOranges++; best.crownSettleAt = now + 0.85; }
  else best.restoreOrange();
  // 结束逗引后不要在松手同一帧随机跑开，给连续叠橘子留出时间。
  if (best.mode === 'rest' && best.act === 'idle') best.until = Math.max(best.until, now + 1.2);
  best.next = 0;
  spawnFx('crown_pop', toy.x, toy.y);
  best.say(extra ? L('叠橘子皇冠！', 'Orange crown!') : L('谢谢帮我捡回来 ♥', 'Thanks for my orange ♥'));
  return true;
}

function mouthDistance(p, toy) {
  return Math.hypot(toy.x - p.x - p.face * p.half * 0.75, toy.y - p.y + p.headH * 0.44);
}

function giftOrangeToBuddy(giver, buddy, toy) {
  removeOrange(toy);
  buddy.restoreOrange();
  giver.face = buddy.x >= giver.x ? 1 : -1;
  buddy.face = -giver.face;
  for (const p of [giver, buddy]) {
    p.then = p.meet = null;
    p.play(['glad', 1.4], ['idle', 1]);
    p.next = 0;
  }
  const head = buddy.headPos();
  spawnFx('love', giver.x, giver.y - giver.headH);
  spawnFx('crown_pop', head.x, head.y);
  giver.say(L('喏，帮你捡回来啦！', 'Here, got your orange back!'));
  buddy.say(L('哇谢谢好兄弟 ♥', 'Aww thanks buddy ♥'));
}

function consumeOrange(p, toy) {
  if (!toys.includes(toy) || toy.grab) return false;
  for (const other of pets) if (other !== p && other.chaseToy === toy && on('creative')) {
    spawnFx('question', other.x, other.y - other.headH - 12);
  }
  removeOrange(toy);
  fed += 1;
  desk.storage.set('fed', fed);
  panel();
  return true;
}

function eatOrangeInPlace(p, toy, text) {
  if (!consumeOrange(p, toy)) return false;
  // 中层不能调用 play，它会解除 stackHost。底座若正在巡游则就地停下。
  Object.assign(p, { mode: p.stackHost ? 'stack' : 'rest', act: 'eat', since: now, until: now + 2,
    back: false, plan: [], then: null, goal: undefined, rollUntil: 0 });
  const root = p.stackRoot(), depth = p.stackDepth();
  root.syncStackPos();
  root.tower().forEach((m, i) => {
    const d = Math.abs(i - depth);
    m.waveAt = now + d * 0.055; m.waveStrength = 0.09 * Math.pow(0.78, d);
    m.next = 0;
  });
  spawnFx('love', p.x + p.face * p.half * 0.65, p.y - p.headH * 0.6);
  p.say(text);
  return true;
}

function eatOrange(p, toy, held = false) {
  if (held) toy.grab = null;
  if (!consumeOrange(p, toy)) return;
  const bare = !p.hasOrange && !p.stackRider;
  if (bare) p.restoreOrange();
  if (held) {
    const host = p.trip?.stackTarget;
    const tower = host && p.fitsStack(host) ? [p, ...host.stackRoot().tower().reverse()] : p.stackRoot().tower().reverse();
    p.victoryUntil = now + 2.4;
    tower.forEach((member, i) => {
      member.cheerAt = now + i * 0.18;
      member.next = 0;
      member.until = Math.max(member.until, now + 3);
    });
    if (p.mode === 'rest' || p.mode === 'walk') p.play(['glad', 1.4], ['idle', 1]);
    p.say(tower.length > 1 ? L('团队胜利 ♥', 'Team victory ♥') : L('够到啦！', 'Got it!'));
  } else {
    spawnFx('love', p.x, p.y - p.headH, { combo: 3 });
    const more = toys.length > 0;
    p.play(['eat', more ? 1.4 : 2.3], ...(more ? [] : [['glad', 1.0], ['idle', 1]]));
    p.say(bare ? L('橘子回来啦！', 'My orange is back!') : any([L('抓到橘子啦！', 'Got the orange!'), L('真甜～', 'So sweet~')]), 1.6);
  }
}

function catchLure(toy) {
  if (!toy.grab || now - toy.grab.holdStart <= 0.25) return;
  const lureRoot = formation?.toy === toy ? formation.crew[0] : toy.grab.base;
  for (const p of pets) {
    if (p.grab || p.mode === 'gone' || p.mode === 'held' || p.mode === 'warp') continue;
    // 仅允许主动蹦跳够橘子或逗引搭起罗汉塔的宠物在空中叼走；地面站立宠物留给松手戴橘子皇冠。
    const leaping = p.mode === 'hop' && (p.lureToy === toy || p.trip?.stackTarget);
    const stackedForLure = lureRoot && p.stackRoot() === lureRoot && (p.mode === 'stack' || p.stackRider);
    if (!leaping && !stackedForLure) continue;
    const h = p.headPos(orangeHead), mouth = mouthDistance(p, toy);
    if (Math.min(mouth, Math.hypot(toy.x - h.x, toy.y - h.y)) < 34 * p.k + toy.r) {
      eatOrange(p, toy, true);
      return;
    }
  }
}

function stepLure(toy) {
  const g = toy.grab;
  if (!on('creative') || !g || now - g.holdStart < 0.1) return;
  if (g.anchorX != null && Math.abs(toy.x - g.anchorX) > 110) {
    const base = formation?.toy === toy ? formation.crew[0] : g.base;
    if (base && !base.removed && !base.grab) {
      base.scatterRiders();
      base.say(L('别挪呀！', "Don't move it!"), 1.4);
    }
    endLure(toy);
    g.anchorX = g.base = g.highSince = null;
    g.stillSince = now;
  }
  if (formation || g.anchorX != null) return;
  // 已搭好的手动塔留给玩家投喂，避免在塔尖慢慢对准时又被召集拆塔。
  const crew = g.crew;
  crew.length = 0;
  let jumping = false;
  for (const p of pets) {
    if (!(readyForStack(p) || (p.lureToy === toy && p.mode === 'hop' && !p.grab)) || p.stackProtected()
        || p.at === 'bar' || p.onWall || p.act === 'sleep' || p.act === 'eat'
        || (p.at === 'win' && Math.abs(p.x - toy.x) >= 460)) continue;
    crew.push(p);
    if (p.mode === 'hop') jumping = true;
  }
  crew.sort(bySize);
  const base = crew[0], q = base?.toySpot(toy);
  if (!q || (pinZone() !== 'free' && q.at !== pinZone())) return;
  const height = q.y - toy.y;
  const high = height >= 1.22 * base.headH && height <= 4.8 * base.headH;
  if (!high) g.highSince = null;
  else if (g.highSince == null) g.highSince = now;
  if (high && crew.length >= 2 && (now - g.stillSince > 0.75 || now - g.highSince > 1.1)
      && !jumping) {
    if (startFormation(crew, toy, q)) { g.base = base; return; }
  }
  for (let i = 0; i < crew.length; i++) {
    const p = crew[i];
    const here = p.here;
    if (!here || here.at !== q.at || !inside(here, toy.x, p.half) || p.stackRider) continue;
    if (p.lureToy !== toy) {
      p.lureSettled = false;
      p.nextBounce = Math.max(p.nextBounce, now + rand(0.65, 1.15));
    }
    p.lureToy = toy;
    p.then = p.chaseToy = p.meet = p.followTarget = null;
    if (p.act === 'turn') continue; // 两段转身要完整播完，不能被下一帧的围观覆盖
    // 离橘子最近的留在正下方，围观的同伴在两侧交错排开。
    const offset = i ? (i % 2 ? 1 : -1) * (base.half + p.half) * Math.ceil(i / 2) : -p.half * 0.25;
    const target = clamp(toy.x + offset, here.l, here.r), d = target - p.x;
    p.lureSettled = Math.abs(d) <= (p.lureSettled ? 44 : 28);
    const lookDx = p.lureSettled ? toy.x - p.x : d;
    if (lookDx * p.face < (p.lureSettled ? -34 : 0)) {
      if (p.mode === 'walk') p.play(['idle', 1]);
      if (now - p.lastLureTurn >= 0.55) {
        p.lastLureTurn = now;
        p.turn(['idle', 1.2]);
        p.next = 0;
      }
      continue;
    }
    if (!p.lureSettled) {
      if (p.mode === 'walk' && p.act === 'run') p.goal = target;
      else { p.walk(target, true); p.next = 0; }
      continue;
    }
    if (p.mode === 'walk' || p.act !== 'idle') { p.play(['idle', 1]); p.next = 0; }
    if (p.nextBounce <= now && !high) {
      p.nextBounce = now + rand(1.9, 3.0);
      const from = { x: p.x, y: p.y };
      p.trip = { from, to: from, h: Math.min(20, p.headH * 0.26), p: here, k: p.k, t: now, dur: 0.46 };
      p.mode = 'hop'; p.act = 'hop'; p.next = 0;
    }
  }
}

// ---------- 折纸飞机联动：只在对方发来消息后显示入口，不轮询、不创建图层 ----------
function requestPlaneAirdrop(manual = false) {
  if (!paperPlaneOnline || !space || space.full || (!manual && now - lastAirdropCallAt <= 25)) return false;
  const active = pets.filter(p => !p.grab && !p.removed && p.mode !== 'gone' && p.mode !== 'held');
  const bare = active.find(p => !p.hasOrange && !p.stackRider);
  const p = bare ?? (active.includes(picked) ? picked : active[0]);
  if (!p || !sendPlane({ t: 'call_airdrop', name: p.name, x: Math.round(p.x), y: Math.round(p.headPos().y) })) return false;
  lastAirdropCallAt = now;
  if (p.mode === 'rest' && !p.stackRider && !p.then && !inFormation(p) && ['idle', 'sit'].includes(p.act)) {
    p.play(['look', 1.2], ['idle', 1]);
    p.next = 0;
  }
  p.say(L('小飞机～求空投颗橘子！', 'Hey plane~ drop an orange!'));
  return true;
}

function planeTarget(name, x, y) {
  let best = null, distance = Infinity;
  for (const p of pets) {
    if (p.removed || p.mode === 'gone') continue;
    if (p.name === name) return p;
    const h = p.headPos(), d = Math.hypot(x - h.x, y - h.y);
    if (d < distance) { best = p; distance = d; }
  }
  return best;
}

function planeBonk(p, data) {
  // 不对骑手或承重的底座调用 play，避免脱离宿主或中断巡游。
  const free = !p.grab && !p.stackRider && (p.mode === 'rest' || p.mode === 'walk');
  const h = p.headPos();
  let text;
  if (free) p.then = p.meet = p.chaseToy = null;
  if (data.fire) {
    p.squash(1.1, 0.9);
    spawnFx('spark', h.x, h.y, { dir: p.face });
    spawnFx('sweat', h.x + p.face * p.half * 0.65, h.y, { dir: p.face });
    if (free) p.play(['shake', 0.6], ['idle', 1]);
    text = L('哇烫烫烫！火飞机！', 'Whoa hot fire plane!');
  } else if (data.ball) {
    p.squash(1.12, 0.88);
    spawnFx('crown_pop', h.x, h.y);
    if (free) {
      const dx = Number(data.x) - p.x;
      p.face = Math.abs(dx) > 2 ? Math.sign(dx) : -Math.sign(Number(data.vx)) || p.face;
      p.play(['glad', 0.8], ['idle', 1]);
    }
    sendPlane({ t: 'kick_ball', name: p.name, x: Math.round(p.x), y: Math.round(p.y - p.headH * 0.6),
      vx: Math.round((p.face || 1) * rand(380, 520)), vy: -Math.round(rand(320, 440)) });
    text = any([L('谁扔的弹力纸团？', 'Who tossed a paper ball?'), L('看我一鼻子顶回去！', 'Booped it right back!')]);
  } else {
    p.squash(1.06, 0.94);
    if (free) p.play(['shake', 0.55], ['glad', 0.9], ['idle', 1]);
    text = L('呼——贴着头皮飞过去了！', 'Whoa, low flyby!');
  }
  if (on('talk') && now >= planeBonkTipAt) {
    planeBonkTipAt = now + 2.5;
    p.say(text);
  }
}

function planeGust(dir) {
  if (now < planeGustTipAt || (dir !== 1 && dir !== -1)) return;
  planeGustTipAt = now + 3;
  windGustDir = dir < 0 ? -1 : 1;
  windGustStart = now; windGustUntil = now + 2.5;
  let speaker = null, dropped = false;
  for (const p of pets) {
    if (p.removed || p.mode === 'gone' || p.mode === 'held' || p.grab || p.k < 0.02 || p.y < -14) continue;
    if (!speaker || ((speaker.stackHost || !speaker.stackRider) && p.stackRider && !p.stackHost)) speaker = p;
    p.squash(1.08, 0.93); p.next = 0;
    if (p.blowOrange(windGustDir)) dropped = true;
  }
  if (dropped) assignOranges(false);
  if (speaker) {
    spawnFx('wind', speaker.x, speaker.y - speaker.headH * 0.6, { vx: windGustDir });
    speaker.say(L('好大的穿堂风！抓稳橘子！', 'Big gust! Hold your oranges!'));
    loop();
  }
}

function planeAudience(p) {
  return p.mode === 'rest' && stackSurface(p.at) && !p.grab && !p.removed && !p.then && !p.lureToy
    && !inFormation(p) && p.act !== 'sleep' && p.act !== 'eat' && !p.rollUntil;
}

function planeCheer(x, y, combo) {
  if (now < planeRingTipAt) return;
  const audience = pets.filter(planeAudience).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y));
  if (!audience.length) return;
  planeRingTipAt = now + 3;
  for (const p of audience.slice(0, 2)) {
    p.face = x >= p.x ? 1 : -1;
    if (!p.stackRider && !p.stackHost) p.play(['glad', 1.4], ['idle', 1]);
    spawnFx('crown_pop', p.x, p.y - p.headH);
    p.next = 0;
  }
  audience[0].say(Number.isFinite(combo) && combo >= 2
    ? L(`好准！穿环 x${combo} 连击！`, `Bullseye! x${combo} combo!`)
    : L('好球！穿过去啦！', 'Nice shot through the hoop!'));
  loop();
}

function returnPlaneBall(x, y) {
  if (now < planeBallReturnAt) return;
  let p, nearest = Infinity;
  for (const candidate of pets) {
    const dx = candidate.x - x, dy = candidate.y - y;
    if (!planeAudience(candidate) || Math.abs(dx) > 190 || Math.abs(dy) > 95) continue;
    const dist = Math.hypot(dx, dy);
    if (dist < nearest) { p = candidate; nearest = dist; }
  }
  if (!p) return;
  planeBallReturnAt = now + 1.1;
  p.face = x >= p.x ? 1 : -1;
  if (!p.stackHost && !p.stackRider) {
    p.play(['glad', 0.85], ['idle', 1]);
    p.squash(1.12, 0.88);
  }
  sendPlane({ t: 'kick_ball', name: p.name, x: Math.round(p.x), y: Math.round(p.y - p.headH * 0.6),
    vx: Math.round(p.face * rand(400, 540)), vy: -Math.round(rand(360, 480)) });
  p.say(any([L('看我扑球回击！', 'Diving header!'), L('排球接力！', 'Volley rally!')]));
  p.next = 0;
  loop();
}

function receivePlane({ from, data }) {
  if (!canPeer || from !== 'paper-plane' || !data || typeof data !== 'object') return;
  now = time();
  if (!paperPlaneOnline) {
    paperPlaneOnline = true;
    refreshMenu(); panel();
  }
  if (data.t === 'hello') { sendPlane({ t: 'capy_ack' }); return; }
  const x = Number(data.x), y = Number(data.y);
  if (data.t === 'fan_state') {
    planeFan = data.on && Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
    return;
  }
  if (!space || space.full) return;
  if (data.t === 'wind_gust' || data.t === 'ring_bullseye' || data.t === 'ball_bounce') {
    if (space.saver || space.idle) return;
    if (data.t === 'wind_gust') return planeGust(Number(data.dir));
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (data.t === 'ring_bullseye') return planeCheer(x, y, Number(data.combo));
    return returnPlaneBall(x, y);
  }
  if (data.t === 'drop_orange') {
    const vx = Number(data.vx) || 0, vy = Number(data.vy) || 80;
    if (space.saver || space.idle || ![x, y, vx, vy].every(Number.isFinite)) return;
    const toy = spawnOrange(x, y, vx, vy);
    if (!toy) return;
    sendPlane({ t: 'orange_accepted' });
    assignOranges(false);
    spawnFx('crown_pop', toy.x, toy.y);
    if (on('talk') && now >= planeDropTipAt) {
      const p = planeTarget(null, toy.x, toy.y);
      if (p) {
        planeDropTipAt = now + 4;
        p.say(L('天上掉橘子啦！谢谢小飞机～', 'Air-dropped orange! Thanks plane~'));
      }
    }
    wake();
    return;
  }
  if (data.t !== 'plane_land' && data.t !== 'bonk') return;
  const p = planeTarget(data.name, x, y);
  if (!p) return;
  if (data.t === 'plane_land') {
    p.paperHatUntil = now + 15;
    p.until = Math.max(p.until, now + 8);
    p.squash(1.06, 0.95);
    if (data.note) {
      const h = p.headPos();
      spawnFx('love', h.x, h.y);
    }
    if (on('talk') && now >= planeLandTipAt) {
      planeLandTipAt = now + 5;
      if (data.note) {
        const note = typeof data.noteText === 'string' ? safeText(data.noteText).trim() : '';
        if (note) {
          let snippet = '', length = 0;
          for (const c of note) {
            if (length++ === 24) { snippet += '…'; break; }
            snippet += c;
          }
          p.say(L(`纸条：「${snippet}」`, `Note: "${snippet}"`));
        } else p.say(L('小飞机送来纸条啦！', 'Plane delivered a note!'));
      } else if (p.stackHost) p.say(L('塔尖停机坪接住小飞机！', 'Tower helipad ready!'));
      else p.say(any([L('头顶停了架纸飞机～', 'A paper plane perched on my head~'), L('新折的纸帽子！', 'Nice paper hat!')]));
    }
  } else planeBonk(p, data);
  p.next = 0;
  loop();
}

const NAMES = { dock: 'Dock', bar: L('顶栏', 'Bar'), floor: L('底部', 'Floor'), win: L('窗顶', 'Win'), wall: L('屏边', 'Wall') };

const mouseCoords = ['near', 'enter', 'down', 'move', 'up'];
desk.on('layer', e => {
  now = time();
  if (mouseCoords.includes(e.type) && (!Number.isFinite(e.x) || !Number.isFinite(e.y))) {
    if (e.type !== 'up' || e.button !== 0) return;
    e = { name: e.name, type: 'cancel' };
  }
  const released = (e.type === 'up' && e.button === 0) || e.type === 'cancel';
  if (released) {
    capturedLayers.delete(e.name);
    if (caughtSlots.delete(e.name)) { setLayer(e.name, null); loop(); return; }
  }
  for (const toy of toys) if (toy.slot === e.name) {
    if (e.type === 'down' && e.button === 0) capturedLayers.add(e.name);
    toyMouseEvent(toy, e); loop(); return;
  }
  for (const p of pets) if (p.name === e.name) {
    if (e.type === 'down' && e.button === 0) capturedLayers.add(e.name);
    p.mouseEvent(e);
    if (released && pets.length !== count()) herd();
    p.next = 0;
    loop();
    return;
  }
});

const PHYS_LABELS = [
  ['bouncy', L('Q弹', 'Bouncy')],
  ['normal', L('标准', 'Balanced')],
  ['soft', L('柔和', 'Soft')],
  ['off', L('基础', 'Basic')],
];
const FX_LABELS = [
  ['glass', L('玻璃', 'Glass'), '破玻璃'],
  ['comic', L('动漫', 'Anime')],
  ['pastel', L('星糖', 'Candy')],
  ['pixel', L('像素', 'Pixel')],
  ['minimal', L('极简', 'Clean'), 'Minimal'],
  ['off', L('关闭', 'Off')],
];
const HAT_LABELS = [
  ['none', L('原味', 'None'), 'Classic'],
  ['sprout', L('草芽', 'Leaf'), 'Sprout'],
  ['flower', L('樱花', 'Rose'), 'Sakura'],
  ['towel', L('毛巾', 'Towel')],
  ['crown', L('王冠', 'King'), 'Crown'],
  ['mix', L('混搭', 'Mix')],
];

desk.on('act', ({ act: a, text }) => {
  now = time();
  if (a === 'hat_cycle') {
    a = 'q:hat';
    text = HAT_MODES[(HAT_MODES.indexOf(hatMode()) + 1) % HAT_MODES.length];
  }
  if (a.startsWith('q:')) {
    const k = a.slice(2);
    let zone = 'free';
    if (k === 'floor_top' || k === 'dodge') setOpt(k, text === '1' ? '1' : '0');
    else if (k === 'pin_toggle') {
      if (text === '1') {
        const cur = petZone(picked) ?? petZone(pets[0]);
        zone = PIN_ZONES.includes(lastPinChoice) && lastPinChoice !== 'free'
          ? lastPinChoice
          : (cur ?? 'bar');
        setOpt('pin', zone);
        rememberPin(zone);
      } else {
        setOpt('pin', 'free');
      }
    }
    else {
      const autoLbl = space?.hz ? `${space.hz}Hz` : L('跟随屏幕', 'Auto');
      if (k === 'fps') {
        const v = text === '60' || text === '60 FPS' ? '60' : text === '30' || text === '30 FPS' ? '30' : (text === autoLbl || text === 'auto' || text === L('跟随屏幕', 'Auto') ? 'auto' : null);
        if (!v) return;
        setOpt(k, v);
      } else {
        const labels = k === 'physics' ? PHYS_LABELS : k === 'fx' ? FX_LABELS : k === 'hat' ? HAT_LABELS : null;
        const choice = labels?.find(option => option.includes(text));
        if (!choice) return;
        setOpt(k, choice[0]);
      }
    }
    if (fxMode() === 'off') clearAllFx();
    if (k !== 'hat') settlePets(zone);
    wake();
    refreshMenu();
    panel();
    return;
  }
  if (a === 'pin_here') {
    const who = picked ?? pets[0];
    if (pinZone() !== 'free') {
      setOpt('pin', 'free');
      settlePets();
      who?.say(L('已取消固定，自由活动啦', 'Unpinned! Free roam'), 1.5);
    } else {
      const cur = petZone(who) ?? petZone(pets[0]);
      const fallback = PIN_ZONES.includes(lastPinChoice) && lastPinChoice !== 'free' ? lastPinChoice : 'bar';
      const zone = cur ?? fallback;
      setOpt('pin', zone);
      rememberPin(zone);
      settlePets(zone);
      who?.say(L(`已固定在${NAMES[zone]}`, `Pinned to ${NAMES[zone]}`), 1.5);
    }
    wake();
    refreshMenu();
    panel();
    return;
  }
  if (a.startsWith('go:')) {
    const dest = a.slice(3);
    if (PIN_ZONES.includes(dest) && dest !== 'free') {
      rememberPin(dest);
      if (pinZone() !== 'free') {
        setOpt('pin', dest);
        settlePets(dest, picked);
        refreshMenu();
      }
    }
    picked?.send(dest);
  }
  if (a.startsWith('all:')) {
    const dest = a.slice(4);
    if (PIN_ZONES.includes(dest) && dest !== 'free') {
      rememberPin(dest);
      if (pinZone() !== 'free') {
        setOpt('pin', dest);
        settlePets();
        refreshMenu();
      }
    }
    for (const p of pets) p.send(dest);
  }
  if (a === 'feed') {
    fed += pets.length;
    desk.storage.set('fed', fed);
    for (const p of pets) p.eat();
  }
  if (a === 'throw') {
    const o = spawnOrange();
    if (o) {
      const chased = assignOranges(true);
      if (!chased) pets[0]?.say(L('橘子掉下来啦', 'Orange incoming!'));
    }
  }
  if (a === 'stack') stackAll();
  if (a === 'call_plane' && !requestPlaneAirdrop(true)) return;
  if (a === 'settings') { desk.open(space?.hz ? ':settings:capybara' : ':settings'); return; }
  if (a === 'nap' && picked && (picked.mode === 'rest' || picked.mode === 'walk')) { picked.then = null; picked.nap(60); }
  wake();
  panel();
});

// 主程序没有单独的 Reset 事件，只在保存的设置有变化时发送整份值。
// 旧版忽略 def=，恢复默认时会选 lively、physics 的首项。
function isDefaultSnapshot(values) {
  const defaults = { count: '2', size: '112', pin: 'free', floor_top: '1', onbar: '1', onwin: '1',
    dodge: '1', fx: 'glass', fps: 'auto', talk: '1', creative: '1' };
  return (values.hat === undefined || values.hat === 'none')
    && Object.entries(defaults).every(([k, v]) => String(values[k]) === v)
    && ((String(values.lively) === '1' && values.physics === 'soft')
      || (typeof desk.set !== 'function' && String(values.lively) === '2.5' && values.physics === 'bouncy'));
}

desk.on('set', (changed = {}) => {
  now = time();
  spotsCache.clear();
  const prevRaw = String(quick.pin ?? lastSettings.pin ?? 'free');
  const prevPinned = PIN_ZONES.includes(prevRaw) ? prevRaw : 'free';
  const entries = Object.entries(changed);
  const echo = entries.some(([k, v]) => pendingSets.get(k)?.sent.has(String(v)));
  const reset = isDefaultSnapshot(changed) && !(echo && entries.every(([k, v]) => String(v) === String(lastSettings[k])));
  let dirty = false;
  for (const [k, v] of entries) {
    const pending = pendingSets.get(k);
    if (pending) {
      // jshost 在调用本回调之前已把回显写进 desk.settings。
      if (!reset && echo && String(v) !== lastSettings[k] && (pending.sent.has(String(v)) || String(v) === pending.before)) {
        desk.settings[k] = lastSettings[k];
        continue;
      }
      pendingSets.delete(k);
    }
    if (quick[k] !== undefined && (reset || String(v) !== String(lastSettings[k]))) { delete quick[k]; dirty = true; }
  }
  if (reset) {
    rememberPin(null);
    if (changed.hat === undefined && quick.hat !== undefined) { delete quick.hat; dirty = true; }
  }
  if (!dirty && entries.every(([k]) => String(desk.settings[k]) === String(lastSettings[k]))) return;
  lastSettings = { ...desk.settings };
  if (dirty) desk.storage.set('quick', quick);
  const pinned = pinZone();
  if (pinned !== 'free' && pinned !== prevPinned) rememberPin(pinned);
  if (fxMode() === 'off') clearAllFx();
  if (!on('creative')) {
    if (formation && !formation.manual) formation = null;
    for (const toy of toys) if (toy.grab) endLure(toy);
    stackPreview(null);
  }
  herd();
  const radius = orangeRadius();
  for (const o of toys) if (o.r !== radius) {
    if (o.groundedAt != null) o.y += o.r - radius;
    o.r = radius;
    drawOrange(o, true);
  }
  settlePets(pinned !== prevPinned ? pinned : 'free');
  wake();
  refreshMenu();
  panel();
});
desk.on('show', () => panel());

function panel() {
  const autoLbl = space?.hz ? `${space.hz}Hz` : L('跟随屏幕', 'Auto');
  const fpsVal = fpsSetting() === '60' ? '60' : fpsSetting() === '30' ? '30' : autoLbl;
  const hzNote = space?.saver ? '30 FPS' : fpsSetting() === 'auto' ? (space?.hz ? `${space.hz} Hz` : '60 FPS') : `${fpsSetting()} FPS`;
  const physVal = PHYS_LABELS.find(([k]) => k === String(opt('physics', 'soft')))?.[1] ?? L('柔和', 'Soft');
  const fxVal = FX_LABELS.find(([k]) => k === fxMode())?.[1] ?? FX_LABELS[0][1];
  const hatVal = HAT_LABELS.find(([k]) => k === hatMode())[1];
  const front = ACTS.front[0], k = 140 / CELL.w;
  const preview = [frame(68, 0, 140, 122, front)];
  preview.push(...hatArt(petHat(0), 138 + FRUIT_CENTERS[front * 2] * k,
    (CELL.foot - FRUIT_CENTERS[front * 2 + 1]) * 122 / CELL.h, k, 0, true));
  const pinned = pinZone();
  const actions = [
    { tag: 'button', text: L('扔橘子', 'Toss'), act: 'throw', check: true },
    { tag: 'button', text: L('开饭', 'Feed'), act: 'feed' },
    { tag: 'button', text: L('回顶栏', 'To bar'), act: 'all:bar' },
  ];
  if (pets.length >= 2) actions.splice(2, 0, { tag: 'button', text: L('叠罗汉', 'Stack'), act: 'stack' });
  if (paperPlaneOnline) actions.push({ tag: 'button', text: L('呼叫空投', 'Call airdrop'), act: 'call_plane' });
  desk.panel([
    { tag: 'canvas', size: 122, w: 276, act: 'hat_cycle', draw: preview },
    { tag: 'row', text: L('吃过的橘子', 'Oranges eaten'), right: `${fed}`, sub: L(`当前动画：${hzNote}`, `Animation: ${hzNote}`), icon: 'E734' },
    ...actions,
    { tag: 'title', text: L('叫它们去', 'Send them to') },
    ...Object.entries(NAMES).map(([k, text]) => ({ tag: 'cell', text, act: `all:${k}`, check: pinned === k })),
    {
      tag: 'switch',
      text: L('固定活动区域', 'Pin to zone'),
      sub: pinned === 'free'
        ? L('自由漫游，开启后留在所选区域', 'Free roam; turn on to stay in one zone')
        : L(`已固定：${NAMES[pinned]}（点上方或拖动可切换）`, `Pinned: ${NAMES[pinned]} (tap above or drag)`),
      check: pinned !== 'free',
      act: 'q:pin_toggle',
    },
    { tag: 'title', text: L('快捷设置', 'Quick settings') },
    { tag: 'switch', text: L('有窗口时留在底部', 'Stay over apps'), check: on('floor_top'), act: 'q:floor_top' },
    { tag: 'switch', text: L('鼠标停留自动让开', 'Dodge idle cursor'), check: on('dodge'), act: 'q:dodge' },
    { tag: 'select', text: L('物理手感', 'Physics'), options: PHYS_LABELS.map(([, t]) => t), value: physVal, act: 'q:physics' },
    { tag: 'select', text: L('特效风格', 'Effects'), options: FX_LABELS.map(([, t]) => t), value: fxVal, act: 'q:fx' },
    { tag: 'select', text: L('头顶装扮', 'Headwear'), options: HAT_LABELS.map(([, t]) => t), value: hatVal, act: 'q:hat' },
    { tag: 'select', text: L('动画帧率', 'Frame rate'), options: [autoLbl, '60', '30'], value: fpsVal, act: 'q:fps' },
    { tag: 'line' },
    { tag: 'row', text: L('完整插件设置', 'All settings'), right: L('数量、大小、全部开关', 'Count, size & more'), icon: 'E713', open: space?.hz ? ':settings:capybara' : ':settings' },
  ]);
}

let menuZone = null;
function refreshMenu() {
  const pinned = pinZone();
  const curZone = petZone(picked) ?? petZone(pets[0]);
  menuZone = curZone;
  desk.menu([
    { text: L('扔一颗橘子', 'Toss an orange'), act: 'throw' },
    ...(paperPlaneOnline ? [{ text: L('呼叫纸飞机空投', 'Request a paper plane airdrop'), act: 'call_plane' }] : []),
    { text: L('直接开饭', 'Feed oranges'), act: 'feed' },
    { text: L('叠罗汉', 'Stack up'), act: 'stack' },
    { text: L('全部回顶栏', 'All to top bar'), act: 'all:bar' },
    { text: L('去睡觉', 'Take a nap'), act: 'nap' },
    { sep: true },
    {
      text: pinned === 'free'
        ? (curZone ? L(`固定在当前区域（${NAMES[curZone]}）`, `Pin here (${NAMES[curZone]})`) : L('固定在当前区域', 'Pin to current zone'))
        : L(`取消固定（当前：${NAMES[pinned]}）`, `Unpin (${NAMES[pinned]})`),
      act: 'pin_here',
    },
    ...Object.entries(NAMES).map(([k, t]) => ({
      text: pinned === k ? L(`✓ ${t}（已固定）`, `✓ ${t} (Pinned)`) : L(t === 'Dock' ? '去 Dock' : `去${t}`, `Go: ${t}`),
      act: `go:${k}`,
    })),
  ]);
}

desk.bar({ icon: 'E99A', text: '' });
refreshMenu();
herd();
panel();
if (canPeer) {
  desk.on('peer', receivePlane);
  sendPlane({ t: 'capy_ack' });
}

desk.on('space', s => {
  if (!s || !Number.isFinite(s.w) || !Number.isFinite(s.h) || s.w <= 0 || s.h <= 0) return;
  // 在布局入口排除无效坐标，避免污染运动状态及由它派生的气泡、橘子和特效。
  s = {
    ...s,
    hz: Number.isFinite(s.hz) && s.hz > 0 ? s.hz : undefined,
    bar: validRect(s.bar) ? { ...s.bar, items: (s.bar.items ?? []).filter(i => Number.isFinite(i?.x) && Number.isFinite(i.w)) } : null,
    dock: validRect(s.dock) ? s.dock : null,
    island: validRect(s.island) ? s.island : null,
    windows: (s.windows ?? []).filter(validRect),
  };
  const first = !space;
  const powerChanged = space?.saver !== s.saver || space?.idle !== s.idle || space?.full !== s.full;
  const hzChanged = space?.hz !== s.hz;
  space = s;
  spaceSeq++;
  spaceBoxes = layoutBoxes(s);
  spotsCache.clear();
  now = time();
  for (const p of pets) {
    const m = p.mode, t = p.trip;
    p.settle();
    if (p.mode !== m || p.trip !== t || first || powerChanged) p.next = 0;
  }
  if (first) pets[0]?.say(L('来了', "I'm here"));
  if (first || hzChanged || powerChanged) panel();
  loop();
});
