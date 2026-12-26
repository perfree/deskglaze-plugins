// 从顶栏下雪，落在窗口顶上、Dock 和屏幕底边，积上薄薄一层就不再加厚。
// 每一列只看最高的那条边（天际线）：雪落到那里就停，所以不会飘到窗口前面挡着看东西。坐标是逻辑像素
const opt = (k, d) => Number(desk.settings[k] ?? d);
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const BIN = 8;      // 积雪一格多宽
const STRIPS = 6;   // 天空分几块画：窗口占着的地方不用画
const PILES = 9;    // 最多几处积雪，加上天空一共不超过 16 块图层
const FPS = 20;

let space = null, sky = [], tops = [], flakes = [], strips = [], timer = 0, last = 0, wind = 0, born = 0, soft = 0;
/** 每个落脚处的积雪：id → { x, y, w, d: 每格多厚, drawn } */
const piles = new Map();
const used = new Set();

/** 天空最上面：顶栏的下沿 */
const roof = () => (space.bar && !space.bar.low ? space.bar.y + space.bar.h : 0);

/** 布局变了：重新算每一列落到哪 */
function survey() {
  const top = roof(), floor = space.bar?.low ? space.bar.y : space.h, n = Math.ceil(space.w / BIN);
  tops = [{ id: 'floor', x: 0, y: floor, w: space.w }];
  if (space.dock?.pos === 0) tops.push({ id: 'dock', ...space.dock });
  else if (space.dock) tops.push({ id: 'side', ...space.dock, bare: true });
  if (space.island?.open) tops.push({ id: 'island', ...space.island, y: top, bare: true });
  for (const w of space.windows ?? []) tops.push({ ...w, id: `w${w.id}`, y: Math.max(top, w.y) });
  sky = Array.from({ length: n }, (_, i) => {
    // 沾到一点边也算，雪花不会蹭到窗口侧面
    const x = i * BIN;
    return tops.reduce((a, t) => (x + BIN > t.x && x < t.x + t.w && t.y < a.y ? t : a), tops[0]);
  });
  // 积雪跟着窗口走，挪动时抖下来一些
  for (const [id, p] of piles) {
    const t = tops.find(t => t.id === id);
    if (!t) { shed(p, 1); piles.delete(id); continue; }
    if (Math.abs(t.x - p.x) + Math.abs(t.y - p.y) > 2) shed(p, 0.45);
    const n = Math.ceil(t.w / BIN);
    if (n !== p.d.length) p.d = Array.from({ length: n }, (_, i) => p.d[i] ?? 0);
    Object.assign(p, { x: t.x, y: t.y, w: t.w, stale: true });
  }
  const step = Math.ceil(n / STRIPS);
  strips = Array.from({ length: STRIPS }, (_, k) => {
    const low = Math.max(...sky.slice(k * step, (k + 1) * step).map(t => t.y), top);
    return { name: `sky${k}`, x: k * step * BIN, y: top, w: Math.min(step * BIN, space.w - k * step * BIN), h: low - top > 24 ? low - top : 0 };
  });
}
/** 从积雪上掉下来几片 */
function shed(p, part) {
  for (let i = 0; i < p.d.length; i++) {
    if (p.d[i] > 1 && flakes.length < 260 && Math.random() < 0.35) flakes.push(flake(p.x + (i + 0.5) * BIN, p.y + 4, rand(60, 130)));
    p.d[i] *= 1 - part;
  }
}
function flake(x, y, v) {
  const near = Math.random();
  return { x, y, r: 1.2 + near * near * 2.6, v: v ?? 40 + near * 75, sway: rand(6, 20), at: rand(0, 6.3), star: near > 0.78, on: null };
}
const under = x => sky[clamp(Math.floor(x / BIN), 0, sky.length - 1)];

/** 落在 t 上：那一格厚一点；比旁边高出太多就往低处滑，堆不成尖 */
function settle(t, x, r) {
  const deep = opt('deep', 3);
  if (t.bare || !deep || t.y - roof() < 16) return;
  let p = piles.get(t.id);
  if (!p) { if (piles.size >= PILES) return; p = { x: t.x, y: t.y, w: t.w, d: Array(Math.ceil(t.w / BIN)).fill(0), stale: true }; piles.set(t.id, p); }
  let i = clamp(Math.floor((x - t.x) / BIN), 0, p.d.length - 1);
  for (let k = 0; k < 6; k++) { const a = p.d[i - 1] ?? 99, b = p.d[i + 1] ?? 99, m = Math.min(a, b); if (p.d[i] - m < 1.2) break; i += a < b ? -1 : 1; }
  // 两头圆下去，越厚越难再积
  // 落下来摊开成一小片，积雪是连着的
  for (let k = -4; k <= 4; k++) {
    const j = i + k, edge = Math.min(j, p.d.length - 1 - j) * 3 + 2;
    if (p.d[j] != null) p.d[j] = Math.min(p.d[j] + r * 0.42 * (1 - Math.abs(k) / 5) * (1 - p.d[j] / (deep + 1)), deep, edge);
  }
  p.stale = true;
}

function move(dt) {
  wind = Math.sin(last / 7) * 10 + opt('wind', 0) * 22;
  // 天空露出来多少，就下多少
  const open = sky.filter(t => t.y - roof() > 24).length / sky.length, most = opt('many', 90) * open;
  born += (most / 8) * dt;
  while (born >= 1) {
    born--;
    const x = rand(-40, space.w + 40);
    if (flakes.length < most && under(x).y - roof() > 24) flakes.push(flake(x, roof() - 3));
  }
  flakes = flakes.filter(f => {
    f.y += f.v * dt;
    f.x += (wind * (0.5 + f.r / 3) + Math.cos(f.at + f.y / 28) * f.sway) * dt;
    if (f.x < -60 || f.x > space.w + 60) return false;
    const t = under(f.x);
    if (f.y < t.y - (piles.get(t.id)?.d[Math.floor((f.x - t.x) / BIN)] ?? 0)) return true;
    // 刚好碰到上沿才算落下；被风吹到窗口侧面的直接没了
    if (f.y - t.y < 14) settle(t, f.x, f.r);
    return false;
  });
}

function put(name, v) {
  if (v) used.add(name); else if (!used.delete(name)) return;
  desk.layer(name, v);
}
const n1 = v => v.toFixed(1);
function paint() {
  for (const s of strips) {
    const mine = s.h ? flakes.filter(f => f.x > s.x - 4 && f.x < s.x + s.w + 4 && f.y < s.y + s.h) : [];
    if (!mine.length) { put(s.name, null); continue; }
    const draw = [];
    for (const f of mine) {
      const x = f.x - s.x, y = f.y - s.y;
      if (!f.star) { draw.push(`circle ${n1(x)} ${n1(y)} ${n1(f.r)} ${f.r > 1.6 ? '#FFFFFF' : '#E3EDF8'}`); continue; }
      // 大片的画成六角
      const a0 = f.at + f.y / 60, r = f.r * 1.45;
      for (let k = 0; k < 3; k++) { const a = a0 + (k * Math.PI) / 3, c = Math.cos(a) * r, d = Math.sin(a) * r; draw.push(`line ${n1(x - c)} ${n1(y - d)} ${n1(x + c)} ${n1(y + d)} 1.3 #FFFFFF`); }
    }
    put(s.name, { x: s.x, y: s.y, w: s.w, h: s.h, hit: false, draw: draw.slice(0, 480) });
  }
}
/** 积雪变得慢，一秒画两次就够 */
function heap() {
  const live = new Set();
  for (const [id, p] of piles) {
    const name = `on ${id}`, H = 22, deep = opt('deep', 3);
    live.add(name);
    if (!deep) { piles.delete(id); live.delete(name); continue; }
    // 慢慢化一点，不会一直满着
    p.d = p.d.map(v => Math.max(0, v - 0.012));
    if (!p.stale && Math.random() < 0.9) continue;
    p.stale = false;
    const draw = [], shown = i => { const t = sky[Math.floor((p.x + (i + 0.5) * BIN) / BIN)]; return t && t.id === id; };
    for (let i = 0; i < p.d.length && draw.length < 480; i++) {
      // 被更高的窗口占着的那几格不画
      const d = ((p.d[i - 1] ?? 0) + p.d[i] * 2 + (p.d[i + 1] ?? 0)) / 4;
      if (d < 0.6 || !shown(i)) continue;
      draw.push(`rect ${n1(i * BIN - 2)} ${n1(H - d)} ${BIN + 4} ${n1(d + 1.5)} ${n1(Math.min(d, 5))} #FFFFFF`);
    }
    if (!draw.length) { live.delete(name); continue; }
    put(name, { x: p.x, y: p.y - H, w: p.w, h: H + 2, hit: false, near: 6, draw });
  }
  for (const name of [...used]) if (name.startsWith('on ') && !live.has(name)) put(name, null);
}

function loop() {
  clearTimeout(timer);
  if (!space) return;
  // 全屏、省电、没人在用的时候不下
  if (space.full || space.saver || space.idle) { flakes = []; last = 0; for (const s of strips) put(s.name, null); return; }
  const now = Date.now() / 1000, dt = last ? Math.min(0.12, now - last) : 0;
  last = now;
  move(dt);
  paint();
  if (now - soft > 0.5) { soft = now; heap(); }
  // 天空全被窗口盖着，没有雪花时歇着
  const busy = flakes.length || sky.some(t => t.y - roof() > 24);
  if (busy) timer = setTimeout(loop, 1000 / FPS);
}

desk.on('space', s => {
  space = s;
  const first = !sky.length;
  if (!s.full) { survey(); soft = 0; }
  // 刚打开就是下着的样子，不用等第一片落下来
  if (first) for (let i = 0; i < opt('many', 90) * 0.6 && sky.length; i++) { const x = rand(0, s.w), t = under(x); if (t.y - roof() > 24) flakes.push(flake(x, rand(roof(), t.y))); }
  loop();
});
// 鼠标扫过积雪，扫开一段
desk.on('layer', e => {
  if (e.type !== 'near') return;
  const p = piles.get(e.name.slice(3));
  if (!p) return;
  const at = (e.x - p.x) / BIN;
  p.d = p.d.map((v, i) => { const far = Math.abs(i + 0.5 - at); if (far > 4 || v < 0.6) return v; if (Math.random() < 0.3 && flakes.length < 260) flakes.push(flake(p.x + i * BIN, p.y - v - 3, rand(-50, -10))); return v * Math.min(1, far / 5); });
  p.stale = true;
  soft = 0;
});
desk.on('set', () => { soft = 0; for (const p of piles.values()) { p.stale = true; p.d = p.d.map(v => Math.min(v, opt('deep', 3))); } loop(); });
desk.on('act', ({ act }) => { if (act !== 'clear' || !space) return; for (const p of piles.values()) { shed(p, 1); p.stale = true; } soft = 0; loop(); });
desk.bar({ icon: 'E9C8', text: '', act: 'clear' });
desk.menu([{ text: desk.lang === 'zh' ? '抖掉积雪' : 'Shake off the snow', act: 'clear' }]);
