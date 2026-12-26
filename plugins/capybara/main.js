// 卡皮巴拉。主程序只提供三样东西：屏幕上的透明图层、周围的布局、鼠标；其余都在这里。
// capy0.png、capy1.png 是用 3D 模型渲染出来的动作图，每张 96 格，格子连着编号。位置一律指脚底正中间；坐标是逻辑像素，屏幕左上角是 0,0
const L = (zh, en) => (desk.lang === 'zh' ? zh : en);
const any = v => v[Math.floor(Math.random() * v.length)];
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = t => t * t * (3 - 2 * t);
const time = () => Date.now() / 1000;

// ---------- 动作图：每格 168x146，脚底在 140，身子连橘子宽 122、高 118 ----------
const CELL = { w: 168, h: 146, foot: 140, bw: 122, bh: 118 };
/** 第 n 格画在 x,y，宽 w 高 h；宽是负数就左右翻过来 */
const frame = (x, y, w, h, n) => `sprite ${x} ${y} ${w} ${h} 12 8 ${n % 96} capy${Math.floor(n / 96)}.png`;
/** 动作：[从第几格起, 几格, 一秒几格, 只放一遍] */
const ACTS = {
  idle: [0, 24, 9], walk: [24, 16, 0], run: [40, 10, 0], turn: [50, 8, 26, 1], front: [58, 12, 8], sit: [70, 16, 6], sleep: [86, 16, 6],
  lie: [102, 6, 12, 1], crouch: [108, 1, 1, 1], land: [112, 2, 11, 1], sitting: [114, 5, 16, 1], glad: [119, 14, 18], held: [133, 12, 14], eat: [145, 12, 9], look: [157, 9, 0], shake: [166, 9, 14, 1],
};
/** 走一轮、跑一轮迈出多远（动作图上的像素）：步子跟着路程走，脚不打滑 */
const STRIDE = { walk: 27, run: 72 };

const opt = (k, d) => desk.settings[k] ?? d;
const on = k => String(opt(k, '1')) !== '0';
const lively = () => Number(opt('lively', 1)) || 1;
const count = () => Math.round(clamp(Number(opt('count', 2)) || 2, 1, 5));
/** 几只大小不一样，像一家子 */
const BUILD = [1, 0.72, 0.88, 0.62, 0.8];
const size = i => (clamp(Number(opt('size', 112)) || 112, 40, 220) / CELL.w) * BUILD[i];

// ---------- 能站的地方 ----------
/** 从 [l, r] 里挖掉几段，剩下的 */
function cut(l, r, holes) {
  let v = [[l, r]];
  for (const [a, b] of holes) v = v.flatMap(([x, y]) => (b <= x || a >= y ? [[x, y]] : [[x, a], [b, y]].filter(([p, q]) => q > p)));
  return v.filter(([a, b]) => b - a >= 4);
}
const box = o => ({ l: o.x, r: o.x + o.w, t: o.y, b: o.y + o.h, id: o.id });
/** 每一处：{ at 哪种地方, id 窗口, y 脚踩的高度, l..r 脚能站的范围, k 在那里的大小 }。站在哪都不挡窗口，也不挡顶栏上的图标 */
function spots(s, k) {
  if (!s || s.full) return [];
  const out = [], wins = (s.windows ?? []).map(box), dock = s.dock && box(s.dock), isle = s.island ? [box(s.island)] : [], open = s.island?.open ? isle : [];
  const add = (at, l, r, y, k, solid, id) => {
    const w = (CELL.bw * k) / 2, h = CELL.bh * k;
    const holes = solid.filter(b => b.t < y && b.b > y - h).map(b => [b.l - w, b.r + w]);
    for (const [a, b] of cut(l + w, r - w, holes)) out.push({ at, id, y, l: a, r: b, k });
  };
  const top = s.bar && !s.bar.low ? s.bar.y + s.bar.h : 0, floor = s.bar?.low ? s.bar.y : s.h;
  // 顶栏总在窗口上面，窗口最大化时也能待在里面；有图标、文字的几段让出来，两边再留一点
  if (s.bar && on('onbar')) {
    const items = (s.bar.items ?? []).map(i => box({ x: s.bar.x + i.x - 6, w: i.w + 12, y: s.bar.y, h: s.bar.h }));
    add('bar', s.bar.x, s.bar.x + s.bar.w, s.bar.y + s.bar.h, Math.min(k, (s.bar.h - 2) / CELL.bh), [...isle, ...items]);
  }
  const things = [...wins, ...open];
  if (dock && s.dock.pos === 0) add('dock', dock.l, dock.r, dock.t, k, things);
  add('floor', 0, s.w, floor, k, dock ? [...things, dock] : things);
  if (on('onwin')) for (const w of wins) {
    if (w.t - CELL.bh * k < top || w.t > floor - 4) continue;
    add('win', Math.max(0, w.l), Math.min(s.w, w.r), w.t, k, [...things.filter(o => o !== w), ...(dock ? [dock] : [])], w.id);
  }
  return out;
}
const arc = (a, b, h, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t - h * 4 * t * (1 - t) });
/** 从 a 跳到 b，路上会不会从窗口前面经过 */
function clear(s, a, b, h, k) {
  const w = (CELL.bw * k) / 2 - 3, tall = CELL.bh * k;
  for (let i = 1; i < 16; i++) {
    const p = arc(a, b, h, i / 16);
    if (p.y - tall < 0) return false;
    if ((s.windows ?? []).map(box).some(o => o.l < p.x + w && o.r > p.x - w && o.t < p.y - 3 && o.b > p.y - tall)) return false;
  }
  return true;
}
const inside = (p, x, slack = 2) => x >= p.l - slack && x <= p.r + slack;

let space = null, now = time(), pets = [], picked = null, fed = desk.storage.get('fed', 0);

class Pet {
  constructor(i) {
    this.i = i; this.name = `pet${i}`;
    Object.assign(this, { x: 0, y: 0, k: size(i), face: any([-1, 1]), at: null, id: undefined, mode: 'gone', act: 'idle', since: now, until: 0, plan: [], far: 0, places: [], shown: '', spot: '', next: 0, talk: null, mouse: null });
  }
  get half() { return (CELL.bw * this.k) / 2; }
  get here() { return this.places.find(p => p.at === this.at && p.id === this.id && inside(p, this.x)); }
  mates(p) { return pets.filter(o => o !== this && o.mode !== 'gone' && o.mode !== 'held' && o.at === p.at && Math.abs(o.y - p.y) < 2); }

  // ----- 动作排队：[[动作, 几秒, 倒着放, 先掉个头], …]，放完了再想下一件事 -----
  play(...plan) { this.mode = 'rest'; this.trip = null; this.goal = undefined; this.plan = plan; this.pop(); }
  pop() {
    const [name, secs, back, flip] = this.plan.shift();
    if (flip) this.face = -this.face;
    Object.assign(this, { act: name, since: now, back: !!back, until: now + (secs ?? ACTS[name][1] / ACTS[name][2]) });
  }
  idle(a = 1, b = 3) { this.play(['idle', rand(a, b) / lively()]); }
  /** 转过身去再做别的 */
  turn(...then) { this.play(['turn', 0.2], ['turn', 0.2, true, true], ...then); }
  hello(secs = 2) { this.play(['turn'], ['front', secs], ['turn', undefined, true], ['idle', 1]); }
  nap(secs) { this.play(['lie'], ['sleep', secs], ['lie', undefined, true], ['shake'], ['idle', 1.5]); }
  sit(secs) { this.play(['sitting'], ['sit', secs], ['sitting', undefined, true], ['idle', 0.6]); }

  land(p, x) { Object.assign(this, { at: p.at, id: p.id, x: clamp(x, p.l, p.r), y: p.y, k: p.k }); }
  away(p) { return Math.hypot(clamp(this.x, p.l, p.r) - this.x, p.y - this.y); }
  nearest() { return this.free(this.places).slice().sort((a, b) => this.away(a) - this.away(b))[0]; }
  /** 还塞得下自己的地方；都满了就随便 */
  free(v) {
    const f = v.filter(p => { const m = this.mates(p).map(o => o.goal ?? o.x).filter(x => inside(p, x, 20)).length, w = CELL.bw * p.k; return !m || p.r - p.l > m * w * 1.6; });
    return f.length ? f : v;
  }
  /** 在 p 上挑个不挤着别的卡皮巴拉的位置 */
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
  /** 换个地方：能跳就跳，会挡到窗口就原地变没，再从那边冒出来 */
  go(p, x) {
    x = clamp(x ?? this.room(p), p.l, p.r);
    const to = { x, y: p.y }, from = { x: this.x, y: this.y }, far = Math.abs(to.x - from.x), up = from.y - to.y, h = 26 + far * 0.12 + Math.max(0, -up) * 0.05;
    const jump = this.mode !== 'gone' && this.at !== 'bar' && p.at !== 'bar' && far < 520 && up < 420 && clear(space, from, to, h, Math.max(this.k, p.k));
    if (far > 4) this.face = to.x < from.x ? -1 : 1;
    this.trip = { from, to, h, p, k: this.k, t: now + (jump ? 0.16 : 0), dur: jump ? clamp(0.38 + Math.hypot(far, up) / 1000, 0.42, 1) : 0.5 };
    Object.assign(this, { mode: jump ? 'hop' : 'warp', act: jump ? 'crouch' : 'idle', since: now, back: false, plan: [], goal: x });
  }
  /** 没东西踩了，手脚乱蹬地往下掉 */
  tumble(vx = 0) {
    Object.assign(this, { mode: 'fall', act: 'held', at: null, id: undefined, trip: null, then: null, meet: null, plan: [], goal: undefined, k: size(this.i), vx, v: 0, since: now, back: false });
    this.say(any([L('哇啊——', 'Whoa!'), L('欸欸欸', 'Eep!')]), 1.2);
  }
  walk(x, run) {
    const to = x < this.x ? -1 : 1;
    if (Math.abs(x - this.x) < 6) return this.idle();
    const start = () => Object.assign(this, { mode: 'walk', goal: x, act: run ? 'run' : 'walk', far: 0, back: false, trip: null, plan: [], since: now });
    if (to === this.face) return start();
    this.turn(['idle', 0]);
    // 转身的工夫布局可能变了，走之前再对一下
    this.then = () => { const p = this.here; if (!p) return this.settle(); x = clamp(x, p.l, p.r); if ((x < this.x ? -1 : 1) !== this.face) return this.idle(); start(); };
  }

  /** 布局变了：窗口挪走、压过来，图标多了，或者脚下的地方没了 */
  settle() {
    this.places = spots(space, size(this.i));
    if (this.mode === 'held' || this.mode === 'fall') return;
    if (!this.places.length) { this.mode = 'gone'; this.trip = null; return; }
    if (this.mode === 'gone') { const v = this.free(this.places); return this.go(v.find(p => p.at === 'dock') ?? any(v)); }
    // 脚下的窗口关了、挪开了、或者一下子往下跑了：掉下去
    const win = this.at === 'win' && !this.trip && (space.windows ?? []).find(w => w.id === this.id);
    if (this.at === 'win' && !this.trip && (!win || this.x < win.x || this.x > win.x + win.w || win.y > this.y + 14)) return this.tumble();
    if (this.trip) {
      const t = this.trip;
      if (this.places.some(p => p.at === t.p.at && p.id === t.p.id && Math.abs(p.y - t.p.y) < 1 && inside(p, t.to.x))) return;
      // 跳到一半，要落脚的地方没了
      if (this.mode === 'hop' && now > t.t) return this.tumble(((t.to.x - t.from.x) / t.dur) * 0.6);
      return this.go(this.nearest(), this.x);
    }
    const p = this.here;
    if (p) {
      // 脚下的窗口挪了一点：跟着走
      this.land(p, this.x);
      if (this.mode === 'walk') this.goal = clamp(this.goal, p.l, p.r);
      return;
    }
    const n = this.nearest(), x = clamp(this.x, n.l, n.r);
    // 旁边就有空地，挪一下或者小跑过去；不然跳走
    if (n.at === this.at && n.id === this.id && Math.abs(n.y - this.y) < 1 && Math.abs(x - this.x) < 90) {
      if (Math.abs(x - this.x) < 6) { this.goal = clamp(this.goal ?? x, n.l, n.r); return this.land(n, x); }
      if (this.mode !== 'walk' || !inside(n, this.goal)) { this.then = null; this.face = x < this.x ? -1 : 1; this.walk(x, true); }
      return;
    }
    this.go(n, x);
  }

  decide() {
    if (this.then) { const f = this.then; this.then = null; return f(); }
    const p = this.here;
    if (!p) return this.settle();
    if (space.idle) return this.nap(20);
    if (space.saver) return Math.random() < 0.5 ? this.sit(20) : this.nap(20);
    const r = Math.random() / lively(), others = this.free(this.places.filter(o => o !== p)), pals = pets.filter(o => o !== this && o.mode === 'rest');
    // 挤到别的卡皮巴拉了，先让开
    if (this.mates(p).some(o => o.mode === 'rest' && Math.abs(o.x - this.x) < (o.half + this.half) * 0.8)) {
      const x = this.room(p);
      if (Math.abs(x - this.x) > this.half) return this.walk(x);
      if (others.length) return this.go(any(others));
    }
    if (r < 0.36 && p.r - p.l > 40) {
      const run = Math.random() < 0.3;
      let x = this.room(p, this.x + rand(80, run ? 700 : 380) * any([-1, 1]));
      if (Math.abs(x - this.x) < 40) x = this.x > (p.l + p.r) / 2 ? p.l : p.r;
      return this.walk(x, run);
    }
    if (r < 0.48 && others.length) {
      // 先挑一种地方，再挑具体的：窗口再多，也不会总往窗口上跑
      const kind = any([...new Set(others.map(o => o.at))]);
      return this.go(any(others.filter(o => o.at === kind)));
    }
    if (r < 0.58 && pals.length) return this.visit(any(pals));
    if (r < 0.66) return this.hello(rand(1.5, 3.5));
    if (r < 0.72) return this.play(['shake'], ['idle', 1]);
    if (r < 0.84) return this.sit(rand(4, 10));
    if (r < 0.91) return this.nap(rand(12, 30));
    if (r < 0.95) this.say(any([L('…', '…'), L('不急', 'No rush'), L('橘子还在', 'Orange: still there'), L('今天也很稳', 'All calm')]));
    this.idle(2, 5);
  }
  /** 去找另一只：跑到它旁边，两只一起高兴一下 */
  visit(o) {
    const w = (o.half + this.half) * 1.05, side = this.x < o.x ? -1 : 1, p = this.places.find(p => p.at === o.at && p.id === o.id && inside(p, o.x + side * w));
    if (!p) return this.idle();
    this.meet = o;
    if (p === this.here) this.walk(o.x + side * w, true); else this.go(p, o.x + side * w);
  }
  arrive(...plan) {
    const o = this.meet;
    this.meet = null;
    if (o && o.mode === 'rest' && o.act !== 'sleep' && Math.abs(o.y - this.y) < 2 && Math.abs(o.x - this.x) < (o.half + this.half) * 1.5) {
      this.face = o.x < this.x ? -1 : 1; o.face = -this.face; o.then = null;
      this.play(...plan, ['glad', 1.6], ['idle', 1]); o.play(['glad', 1.6], ['idle', 1]);
      return this.say(any([L('你好呀', 'Hi there'), L('一起玩', "Let's play"), L('贴贴', 'Hug')]), 1.6);
    }
    this.play(...plan, ['idle', rand(1, 3) / lively()]);
  }

  /** 走一步，返回多少毫秒后再来 */
  step(dt) {
    const t = this.trip && clamp((now - this.trip.t) / this.trip.dur, 0, 1);
    switch (this.mode) {
      case 'walk': {
        const d = this.goal - this.x, run = this.act === 'run', dir = Math.sign(d) || 1;
        // 快到了就慢下来
        const v = (run ? 240 : 50) * this.k * (lively() > 2 ? 1.25 : 1) * (run ? clamp(Math.abs(d) / 60, 0.45, 1) : 1), n = v * dt;
        const o = this.mates(this).find(o => (o.x - this.x) * dir > 0 && Math.abs(o.x - this.x) < (o.half + this.half) * 0.95);
        if (o && this.here) {
          // 前面有同伴：过得去就从头顶跳过去，不然停下来打个招呼
          const p = this.here, x = o.x + dir * (o.half + this.half) * 1.1, h = 26 + CELL.bh * o.k * 1.1;
          if (this.at !== 'bar' && inside(p, x, 0) && Math.random() < 0.7 && clear(space, this, { x, y: p.y }, h, this.k)) { this.go(p, x); this.trip.h = h; return 16; }
          this.x = clamp(this.x, p.l, p.r);
          this.meet = o;
          this.arrive();
          return 16;
        }
        if (Math.abs(d) <= n) { this.far += Math.abs(d); this.x = this.goal; this.arrive(); } else { this.x += dir * n; this.face = dir; this.far += n; }
        return run ? 16 : 33;
      }
      case 'hop': {
        if (now < this.trip.t) return 16;
        this.act = 'hop';
        Object.assign(this, arc(this.trip.from, this.trip.to, this.trip.h, t));
        this.k = this.trip.k + (this.trip.p.k - this.trip.k) * t;
        if (t >= 1) { this.land(this.trip.p, this.trip.to.x); this.arrive(['land']); }
        return 16;
      }
      case 'warp': {
        if (t < 0.45) this.k = this.trip.k * (1 - ease(t / 0.45));
        else { this.x = this.trip.to.x; this.y = this.trip.to.y; this.k = this.trip.p.k * ease((t - 0.45) / 0.55); }
        if (t >= 1) { this.land(this.trip.p, this.trip.to.x); this.arrive(['land']); }
        return 16;
      }
      case 'fall': return this.drop(dt);
      case 'held': return 50;
      case 'gone': return 1000;
    }
    if (now >= this.until) { if (this.plan.length) this.pop(); else this.decide(); return 16; }
    const fps = ACTS[this.act][2];
    return Math.min(fps ? 1000 / fps : 200, Math.max(16, (this.until - now) * 1000));
  }
  /** 松手之后：带着甩出去的速度往下掉，碰到屏幕边会弹回来，落在第一个能站的地方 */
  drop(dt) {
    const was = this.y, floor = space.bar?.low ? space.bar.y : space.h;
    this.v += 2600 * dt;
    this.x += this.vx * dt;
    this.y += this.v * dt;
    if (this.x < this.half || this.x > space.w - this.half) { this.x = clamp(this.x, this.half, space.w - this.half); this.vx *= -0.55; }
    if (Math.abs(this.vx) > 60) this.face = this.vx < 0 ? -1 : 1;
    const p = this.v > 0 && this.places.filter(p => p.at !== 'bar' && p.y >= was - 6 && p.y <= this.y && inside(p, this.x)).sort((a, b) => a.y - b.y)[0];
    if (p) {
      const hard = this.v > 1100;
      this.land(p, this.x);
      if (hard) this.say(L('嘭', 'Thud'), 1.4);
      this.play(['land'], ...(hard ? [['shake']] : []), ['idle', 1.5]);
    } else if (this.y >= floor) {
      // 下面全被窗口占着：从别处冒出来
      this.y = floor;
      if (this.places.length) this.go(this.nearest()); else this.mode = 'gone';
    }
    return 16;
  }

  // ----- 画 -----
  cell() {
    if (this.act === 'hop') return 109 + Math.min(2, Math.floor(clamp((now - this.trip.t) / this.trip.dur, 0, 1) * 3));
    const [from, n, fps, once] = ACTS[this.act];
    if (this.mode === 'walk') return from + (Math.floor((this.far / this.k / STRIDE[this.act]) * n) % n);
    // 鼠标在旁边就看着它
    if (this.act === 'idle' && this.mode === 'rest' && this.mouse) {
      const dx = (this.mouse.x - this.x) * this.face, dy = this.mouse.y - (this.y - CELL.bh * this.k * 0.6);
      return ACTS.look[0] + (dy < -this.half * 0.8 ? 0 : dy > this.half * 0.7 ? 6 : 3) + (dx > this.half * 1.6 ? 0 : dx > this.half * 0.4 ? 1 : 2);
    }
    const i = Math.floor((now - this.since) * fps), j = once ? Math.min(i, n - 1) : i % n;
    return from + (this.back ? n - 1 - j : j);
  }
  draw() {
    if (this.mode === 'gone' || this.k < 0.02) { if (this.shown !== 'no') desk.layer(this.name, { w: 0, h: 0, near: 0 }); this.shown = 'no'; this.spot = ''; return; }
    const w = CELL.w * this.k, h = CELL.h * this.k, v = { x: +(this.x - w / 2).toFixed(1), y: +(this.y - CELL.foot * this.k).toFixed(1) };
    const look = frame(0, 0, (w * this.face).toFixed(2), h.toFixed(2), this.cell()), spot = `${v.x},${v.y}`;
    // 什么都没变就不打扰主程序；样子没变就只挪位置，省得重画
    if (look === this.shown && spot === this.spot) return;
    if (look !== this.shown) Object.assign(v, { w, h, draw: [look], near: 150 });
    this.shown = look; this.spot = spot;
    desk.layer(this.name, v);
  }
  say(text, secs = 2.6) {
    if (!on('talk') || this.mode === 'gone') return;
    const w = [...text].reduce((n, c) => n + (c.charCodeAt(0) > 255 ? 13 : 7.5), 26);
    this.talk = { until: now + secs, w };
    desk.layer(`say${this.i}`, { ...this.above(), w, h: 28, hit: false, draw: [`rect 0 0 ${w} 28 14 #FFFFFF`, `text 0 3 ${w} 22 12.5 c #4A3426 ${text.replace(/;/g, '；')}`] });
  }
  /** 气泡在头顶；头顶没地方就放脚下 */
  above() {
    const y = this.y - CELL.bh * this.k - 32;
    return { x: +clamp(this.x + this.face * 20 * this.k - this.talk.w / 2, 4, space.w - this.talk.w - 4).toFixed(1), y: +(y < 2 ? this.y + 8 : y).toFixed(1) };
  }
  tick() {
    if (now >= this.next) { this.next = now + this.step(Math.min(0.05, now - (this.last ?? now))) / 1000; this.last = now; this.draw(); }
    if (!this.talk) return;
    if (now > this.talk.until || this.mode === 'gone') { this.talk = null; desk.layer(`say${this.i}`, null); }
    else if (this.mode !== 'rest') desk.layer(`say${this.i}`, this.above());
    else this.next = Math.min(this.next, Math.max(now + 0.016, this.talk.until));
  }
  gone() { desk.layer(this.name, null); desk.layer(`say${this.i}`, null); }

  // ----- 和主人玩 -----
  mouseEvent(e) {
    if (e.type === 'near' || e.type === 'far') {
      this.mouse = e.type === 'near' ? { x: e.x, y: e.y } : null;
      // 绕到身后去了：转过来看
      if (this.mouse && this.act === 'idle' && this.mode === 'rest' && !this.then && (e.x - this.x) * this.face < -this.half * 1.3) this.turn(['idle', 2.5]);
      return;
    }
    if (e.type === 'enter' || e.type === 'down') picked = this;
    if (e.button !== 0) return;
    if (e.type === 'down') this.grab = { x: e.x, y: e.y, path: [] };
    if (e.type === 'move' && this.grab) {
      if (this.mode !== 'held') {
        if (Math.hypot(e.x - this.grab.x, e.y - this.grab.y) < 5) return;
        Object.assign(this, { mode: 'held', trip: null, then: null, meet: null, plan: [], k: size(this.i), act: 'held', since: now, back: false });
        this.say(any([L('欸？', 'Eh?'), L('飞起来了', 'I can fly')]), 1.5);
      }
      // 拎着后颈
      Object.assign(this, { x: e.x, y: e.y + 88 * this.k });
      this.grab.path = [...this.grab.path.filter(p => now - p.t < 0.12), { x: e.x, y: e.y, t: now }];
    }
    if (e.type === 'up' && this.grab) {
      const path = this.grab.path.filter(p => now - p.t < 0.15), a = path[0], b = path[path.length - 1], secs = path.length > 1 ? b.t - a.t : 0;
      this.grab = null;
      if (this.mode !== 'held') return this.pat();
      this.places = spots(space, size(this.i));
      const top = space.bar && !space.bar.low ? space.bar.y + space.bar.h : -1, p = this.places.find(p => p.at === 'bar' && inside(p, this.x, 60));
      if (p && this.y - CELL.bh * this.k * 0.6 < top) return this.go(p, this.x);
      const speed = (m, n) => (secs > 0.01 ? clamp((n - m) / secs, -1600, 1600) : 0);
      Object.assign(this, { mode: 'fall', at: null, vx: a ? speed(a.x, b.x) : 0, v: a ? speed(a.y, b.y) : 0 });
    }
  }
  pat() {
    if (this.mode !== 'rest' && this.mode !== 'walk') return;
    this.then = null;
    this.play(['glad', 1.7], ['idle', 1.2]);
    this.say(any([L('嘿嘿', 'Hehe'), L('舒服～', 'Nice~'), L('再摸一下', 'Again'), L('噗噜', 'Purr')]));
  }
  eat() { if (this.mode === 'rest' || this.mode === 'walk') { this.then = null; this.play(['eat', 3], ['glad', 1.2], ['idle', 1]); this.say(L('橘子！！', 'Orange!!')); } }
  send(at) {
    const v = this.places.filter(p => p.at === at);
    if (!v.length) return this.say(L('那里没地方站', 'No room there'));
    if (this.mode === 'rest' || this.mode === 'walk') { this.then = null; this.go(any(this.free(v))); }
  }
}

let timer = 0;
function loop() {
  clearTimeout(timer);
  now = time();
  for (const p of pets) p.tick();
  timer = setTimeout(loop, clamp((Math.min(...pets.map(p => p.next)) - time()) * 1000, 4, 1000));
}
/** 数量跟着设置走 */
function herd() {
  while (pets.length > count()) pets.pop().gone();
  while (pets.length < count()) pets.push(new Pet(pets.length));
  if (!pets.includes(picked)) picked = pets[0];
}
const wake = () => { for (const p of pets) p.next = 0; loop(); };

const NAMES = { dock: 'Dock', bar: L('顶栏', 'Top bar'), floor: L('桌面', 'Desktop'), win: L('窗口顶上', 'On a window') };
desk.on('layer', e => {
  const p = pets.find(p => p.name === e.name);
  if (!p) return;
  now = time();
  p.mouseEvent(e);
  p.next = 0;
  loop();
});
desk.on('act', ({ act: a }) => {
  now = time();
  if (a.startsWith('go:')) picked.send(a.slice(3));
  if (a.startsWith('all:')) for (const p of pets) p.send(a.slice(4));
  if (a === 'feed') { fed += pets.length; desk.storage.set('fed', fed); for (const p of pets) p.eat(); }
  if (a === 'nap' && picked.mode === 'rest') { picked.then = null; picked.nap(60); }
  wake();
  panel();
});
desk.on('set', () => {
  now = time();
  herd();
  for (const p of pets) { p.settle(); if (p.mode === 'rest' || p.mode === 'walk') { const h = p.here; if (h) p.k = h.k; } }
  wake();
});
desk.on('show', () => panel());

function panel() {
  desk.panel([
    { tag: 'canvas', size: 146, w: 276, draw: [frame(54, 0, 168, 146, ACTS.front[0])] },
    { tag: 'row', text: L('吃过的橘子', 'Oranges eaten'), right: `${fed}`, icon: 'E734' },
    { tag: 'button', text: L('开饭', 'Feed them'), act: 'feed' },
    { tag: 'title', text: L('叫它们去', 'Send them to') },
    ...Object.entries(NAMES).map(([k, text]) => ({ tag: 'cell', text, act: `all:${k}` })),
  ]);
}
desk.bar({ icon: 'E99A', text: '' });
desk.menu([
  { text: L('喂橘子', 'Feed oranges'), act: 'feed' }, { text: L('去睡觉', 'Take a nap'), act: 'nap' }, { sep: true },
  ...Object.entries(NAMES).map(([k, t]) => ({ text: L(`去${t}`, `Go: ${t}`), act: `go:${k}` })),
]);
herd();
panel();

desk.on('space', s => {
  const first = !space;
  space = s;
  now = time();
  for (const p of pets) { const m = p.mode, t = p.trip; p.settle(); if (p.mode !== m || p.trip !== t || first) p.next = 0; }
  if (first) pets[0].say(L('来了', "I'm here"));
  loop();
});
