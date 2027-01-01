// DeskGlaze 应用面板开发者搜索扩展（无顶栏占用，通过快捷键打开应用面板搜索即用，不联网）
const EN = desk.lang === 'en';
const PS = 'powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "{dir}\\dev.ps1"';

function t(zh, en) {
  return EN ? en : zh;
}

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64U_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

let pendingKill = null; // { token, pid, port, name, fullName, addr, startTicks, expiresAt }
let lastKillNotice = '';
let cachedIps = []; // 供面板展开查看已返回的网卡 IP
let cachedIpsTotal = 0;
let killSeq = 0;
const inFlight = Object.create(null);
const armedCandidates = Object.create(null);
const subscriptions = [];
let panelVisible = false;
let unloaded = false;
let ipSeq = 0;
let searchSeq = 0;
let watchSeq = 0;
let watched = [];
let watchError = t('打开面板时查询', 'Checked on panel open');
let watchLoading = false;
let copyStatus = null;
let recent = [];
let recentId = 0;

function isKillAllowed() {
  return desk.settings.allow_kill === '1';
}

function getDefaultPwdLen() {
  const n = Math.round(Number(desk.settings.pwd_len) || 16);
  return Math.max(8, Math.min(64, n));
}

function clearKillState() {
  pendingKill = null;
  for (const k of Object.keys(armedCandidates)) {
    delete armedCandidates[k];
  }
}

function utf8Bytes(str) {
  const out = [];
  for (let i = 0; i < str.length; i++) {
    let cp = str.charCodeAt(i);
    if (cp >= 0xD800 && cp <= 0xDBFF) {
      if (i + 1 < str.length) {
        const lo = str.charCodeAt(i + 1);
        if (lo >= 0xDC00 && lo <= 0xDFFF) {
          cp = ((cp - 0xD800) << 10) + (lo - 0xDC00) + 0x10000;
          i++;
        } else {
          cp = 0xFFFD;
        }
      } else {
        cp = 0xFFFD;
      }
    } else if (cp >= 0xDC00 && cp <= 0xDFFF) {
      cp = 0xFFFD;
    }

    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xC0 | (cp >> 6), 0x80 | (cp & 0x3F));
    else if (cp < 0x10000) out.push(0xE0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3F), 0x80 | (cp & 0x3F));
    else out.push(0xF0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3F), 0x80 | ((cp >> 6) & 0x3F), 0x80 | (cp & 0x3F));
  }
  return out;
}

function encodeArg(str) {
  const bytes = utf8Bytes(String(str || ''));
  let out = 'b64:';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const has1 = i + 1 < bytes.length;
    const has2 = i + 2 < bytes.length;
    const b1 = has1 ? bytes[i + 1] : 0;
    const b2 = has2 ? bytes[i + 2] : 0;
    out += B64U_CHARS[b0 >> 2];
    out += B64U_CHARS[((b0 & 3) << 4) | (b1 >> 4)];
    if (has1) out += B64U_CHARS[((b1 & 15) << 2) | (b2 >> 6)];
    if (has2) out += B64U_CHARS[b2 & 63];
  }
  return out;
}

// ---------- 面板只在打开或手动刷新时查询一次 TCP 表 ----------
function watchPorts() {
  const ports = new Set();
  for (const raw of (desk.settings.watch_ports ?? '3000, 5173, 8080').split(/[,，]/)) {
    const port = Number(raw);
    if (/^\d+$/.test(raw.trim()) && port >= 1 && port <= 65535) ports.add(port);
    if (ports.size === 8) break;
  }
  return [...ports];
}

async function refreshWatch() {
  if (!panelVisible || unloaded) return;
  const ports = watchPorts();
  const seq = ++watchSeq;
  watched = [];
  copyStatus = null;
  watchError = '';
  watchLoading = ports.length > 0;
  drawPanel();
  if (!ports.length) return;
  const arg = `watch ${ports.join(',')}`;
  const res = await runDev(arg, 8, arg).catch(() => ({ ok: false }));
  if (unloaded || !panelVisible || seq !== watchSeq) return;
  watchLoading = false;
  if (res.ok && Array.isArray(res.ports)) {
    watched = res.ports.filter(p => p.proto === 'TCP' && ports.includes(p.port) && Number.isInteger(p.pid) && p.pid > 0);
  } else watchError = localizeHelperError(res.error);
  drawPanel();
}

function copyHint(act, hint) {
  return copyStatus?.act === act ? copyStatus.text : hint;
}

function appendToolbox(els) {
  const ports = watchPorts();
  if (ports.length) {
    els.push({ tag: 'title', text: t('常驻 TCP 端口', 'Watched TCP ports'), icon: 'E968' });
    if (watchError) els.push({ tag: 'row', text: watchError, icon: 'E7BA' });
    else if (watchLoading) els.push({ tag: 'text', text: t('正在查询…', 'Checking…'), dim: true });
    else for (const port of ports) {
      const owners = watched.filter(p => p.port === port);
      const portAct = `copyport:${port}`;
      const left = { tag: 'row', text: `:${port}`, sub: copyHint(portAct, t('复制端口', 'Copy port')), act: portAct };
      if (!owners.length) {
        els.push({ ...left, right: t('未监听', 'Not listening'), dim: true });
        continue;
      }
      for (const owner of owners.slice(0, 3)) {
        const act = `copypid:${owner.pid}`;
        const sub = copyHint(act, t('复制 PID', 'Copy PID'));
        const right = { tag: 'row', text: owner.name, sub: `${sub} ${owner.pid}`, act };
        els.push({ tag: 'columns', items: [[left], [right]] });
      }
      if (owners.length > 3) els.push({ tag: 'text', text: t(`更多进程请搜 port ${port}`, `More owners in port ${port}`), dim: true });
    }
    els.push({ tag: 'button', text: t('刷新端口', 'Refresh ports'), icon: 'E72C', act: 'refreshports' });
  }

  els.push({ tag: 'title', text: t('最近结果', 'Recent results'), right: t('仅内存', 'In memory'), icon: 'E81C' });
  if (!recent.length) els.push({ tag: 'text', text: t('暂无可复制的结果', 'No recent results to copy'), dim: true });
  for (const item of recent) {
    const act = `recent:${item.id}`;
    const sub = `${item.label} · ${copyHint(act, t('点击复制', 'Click to copy'))}`;
    els.push({ tag: 'row', text: item.text, sub, icon: item.icon, act });
  }
  if (recent.length) els.push({ tag: 'button', text: t('清空历史', 'Clear history'), act: 'clearhistory', icon: 'E74D' });
  els.push({ tag: 'gap' });
}

function cheatSheet() {
  return [
    { text: 'jwt · json · cron */5 * * * *', sub: t('解码载荷、格式化 JSON、预览接下来 3 次执行', 'Decode payloads, format JSON, preview 3 runs'), icon: 'E943' },
    { text: 'hash · sha256 · md5 · http 429', sub: t('计算文本摘要、按状态码或关键词查 HTTP', 'Hash text or look up HTTP codes and keywords'), icon: 'E71B' },
    { text: 'size 1.5GB · byte 100Mbps · ts', sub: t('存储、带宽和时间戳换算', 'Storage, bandwidth and timestamps'), icon: 'E823' },
    { text: 'port 8080 · portu 53 · kill 3000', sub: isKillAllowed()
      ? t('查 TCP / UDP，精确匹配 TCP 后二次确认', 'TCP / UDP lookup, confirm exact TCP targets')
      : t('查 TCP / UDP，结束进程默认关闭', 'TCP / UDP lookup, termination disabled'), icon: 'E968' },
    { text: 'uuid · pwd 20 · ip / ip4 / ip6', sub: t('加密随机数、本机地址和实时网速', 'Secure random values, addresses and live speeds'), icon: 'E8D7' },
    { text: '= 2^8 · 0xff · #0A84FF · rgb(10,132,255)', sub: t('算式、进制、颜色 · b64 / b64d / url / urld', 'Math, radix, color · b64 / b64d / url / urld'), icon: 'E8EF' },
  ];
}

function drawPanel() {
  if (unloaded) return;
  desk.bar(null);
  const els = [];

  if (pendingKill && (!isKillAllowed() || pendingKill.expiresAt <= Date.now())) {
    pendingKill = null;
  }

  if (pendingKill) {
    els.push({
      tag: 'title',
      text: t('确认结束进程', 'Confirm Termination'),
      icon: 'E7BA',
    });
    // 进程名、PID、端口各自独立成行，避免长进程名或长 IPv6 地址遮挡 PID/端口
    els.push({
      tag: 'row',
      text: pendingKill.name,
      sub: t('目标进程名（确认时将复检完整镜像名与创建时间）', 'Target process (full name & creation time re-checked)'),
      icon: 'E711',
      bold: true,
    });
    els.push({
      tag: 'row',
      text: `PID ${pendingKill.pid}`,
      sub: t('将复检当前用户、桌面会话与系统关键进程标记', 'Re-validates owner, session & critical process flag'),
      icon: 'E8D7',
    });
    els.push({
      tag: 'row',
      text: t(`端口 :${pendingKill.port}`, `Port :${pendingKill.port}`),
      sub: `${pendingKill.addr} · ${t('TCP 监听地址（确认时复检端口归属）', 'TCP listener (port ownership re-checked)')}`,
      icon: 'E968',
    });
    els.push({
      tag: 'columns',
      items: [
        [{ tag: 'button', text: t('确认结束', 'Terminate'), icon: 'E711', check: true, act: `confirmkill:${pendingKill.token}` }],
        [{ tag: 'button', text: t('取消', 'Cancel'), icon: 'E72B', act: 'cancelkill' }],
      ],
    });
    els.push({ tag: 'gap' });
  }

  if (lastKillNotice) {
    els.push({
      tag: 'row',
      text: lastKillNotice,
      icon: 'E946',
      bold: true,
    });
  }

  appendToolbox(els);

  if (cachedIps.length > 0) {
    els.push({
      tag: 'title',
      text: t('本机网络地址', 'Local Network Addresses'),
      icon: 'E968',
    });
    for (const x of cachedIps) {
      els.push({
        tag: 'row',
        text: x.ip,
        sub: `${x.iface} · IPv${x.v || 4}`,
        icon: 'E968',
      });
    }
    if (cachedIpsTotal > cachedIps.length) {
      els.push({
        tag: 'text',
        text: t(
          `仅显示前 ${cachedIps.length} 个（共检测到 ${cachedIpsTotal} 个，上限 24 个，可用 ip4 / ip6 筛选）`,
          `Showing first ${cachedIps.length} of ${cachedIpsTotal} (capped at 24; use ip4 / ip6 to filter)`
        ),
        dim: true,
      });
    }
    els.push({ tag: 'gap' });
  }

  els.push({ tag: 'title', text: t('开发搜索用法速查', 'Dev Search Cheat Sheet'), icon: 'E943' });
  for (const row of cheatSheet()) els.push({ tag: 'row', ...row });

  desk.panel(els);
}

// ---------- 安全数学表达式解析器（遵循标准优先级：-2^2 = -4，2^-3 = 0.125） ----------
function parseExactRadixLiteral(raw) {
  const s = raw.trim();
  const m = s.match(/^([+-])?(0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+)$/);
  if (!m) return null;
  const neg = m[1] === '-';
  const lit = m[2].replace(/_/g, '');
  if (lit.length <= 2 || lit.length > 130) return null;
  try {
    if (typeof BigInt === 'function') {
      let bi = BigInt(lit);
      if (neg) bi = -bi;
      const dec = bi.toString(10);
      const absBi = bi < 0n ? -bi : bi;
      const sign = bi < 0n ? '-' : '';
      const hex = `${sign}0x${absBi.toString(16).toUpperCase()}`;
      const bin = absBi <= 0xFFFFn ? `${sign}0b${absBi.toString(2)}` : null;
      return { dec, hex, bin };
    }
  } catch {
    return null;
  }
  const base = lit[1].toLowerCase() === 'x' ? 16 : lit[1].toLowerCase() === 'b' ? 2 : 8;
  const num = parseInt(lit.slice(2), base);
  if (!Number.isSafeInteger(num)) return null;
  const signed = neg ? -num : num;
  return {
    dec: String(signed),
    hex: (signed < 0 ? '-0x' : '0x') + Math.abs(signed).toString(16).toUpperCase(),
    bin: Math.abs(signed) <= 0xFFFF ? (signed < 0 ? '-0b' : '0b') + Math.abs(signed).toString(2) : null,
  };
}

function evalMath(raw) {
  const s = raw.trim().replace(/\^/g, '**').replace(/×/g, '*').replace(/÷/g, '/');
  if (!s || s.length > 120) return null;

  const tokens = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === '0' && i + 1 < s.length && (s[i + 1] === 'x' || s[i + 1] === 'X')) {
      let j = i + 2;
      while (j < s.length && /[0-9a-fA-F_]/.test(s[j])) j++;
      const hex = s.slice(i + 2, j).replace(/_/g, '');
      if (!hex) return null;
      const v = parseInt(hex, 16);
      if (!Number.isSafeInteger(v)) return null;
      tokens.push({ t: 'num', v });
      i = j;
      continue;
    }
    if (ch === '0' && i + 1 < s.length && (s[i + 1] === 'b' || s[i + 1] === 'B')) {
      let j = i + 2;
      while (j < s.length && /[01_]/.test(s[j])) j++;
      const bin = s.slice(i + 2, j).replace(/_/g, '');
      if (!bin) return null;
      const v = parseInt(bin, 2);
      if (!Number.isSafeInteger(v)) return null;
      tokens.push({ t: 'num', v });
      i = j;
      continue;
    }
    if (ch === '0' && i + 1 < s.length && (s[i + 1] === 'o' || s[i + 1] === 'O')) {
      let j = i + 2;
      while (j < s.length && /[0-7_]/.test(s[j])) j++;
      const oct = s.slice(i + 2, j).replace(/_/g, '');
      if (!oct) return null;
      const v = parseInt(oct, 8);
      if (!Number.isSafeInteger(v)) return null;
      tokens.push({ t: 'num', v });
      i = j;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let j = i;
      while (j < s.length && /[0-9._eE]/.test(s[j])) {
        if ((s[j] === 'e' || s[j] === 'E') && j + 1 < s.length && (s[j + 1] === '+' || s[j + 1] === '-')) j += 2;
        else j++;
      }
      const num = Number(s.slice(i, j).replace(/_/g, ''));
      if (!Number.isFinite(num)) return null;
      tokens.push({ t: 'num', v: num });
      i = j;
      continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      let j = i;
      while (j < s.length && /[a-zA-Z0-9]/.test(s[j])) j++;
      tokens.push({ t: 'id', v: s.slice(i, j).toLowerCase() });
      i = j;
      continue;
    }
    if (ch === '*' && s[i + 1] === '*') {
      tokens.push({ t: 'op', v: '**' });
      i += 2;
      continue;
    }
    if ('+-*/%(),'.includes(ch)) {
      tokens.push({ t: 'op', v: ch });
      i++;
      continue;
    }
    return null;
  }

  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];

  const FUNCS = {
    sqrt: Math.sqrt, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil,
    sin: Math.sin, cos: Math.cos, tan: Math.tan, log: Math.log, log2: Math.log2, log10: Math.log10,
    min: Math.min, max: Math.max, pow: Math.pow,
  };
  const CONSTS = { pi: Math.PI, e: Math.E };

  function parseExpr() {
    let left = parseTerm();
    while (peek() && peek().t === 'op' && (peek().v === '+' || peek().v === '-')) {
      const op = next().v;
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }
  function parseTerm() {
    let left = parseUnary();
    while (peek() && peek().t === 'op' && (peek().v === '*' || peek().v === '/' || peek().v === '%')) {
      const op = next().v;
      const right = parseUnary();
      if (op === '*') left *= right;
      else if (op === '/') left /= right;
      else left %= right;
    }
    return left;
  }
  function parseUnary() {
    if (peek() && peek().t === 'op' && (peek().v === '+' || peek().v === '-')) {
      const op = next().v;
      const v = parseUnary();
      return op === '-' ? -v : v;
    }
    return parsePower();
  }
  function parsePower() {
    let base = parsePrimary();
    if (peek() && peek().t === 'op' && peek().v === '**') {
      next();
      base = Math.pow(base, parseUnary());
    }
    return base;
  }
  function parsePrimary() {
    const tk = peek();
    if (!tk) throw new Error('eof');
    if (tk.t === 'num') { next(); return tk.v; }
    if (tk.t === 'id') {
      next();
      if (tk.v in CONSTS) return CONSTS[tk.v];
      if (tk.v in FUNCS && peek() && peek().t === 'op' && peek().v === '(') {
        next();
        const args = [];
        if (!(peek() && peek().t === 'op' && peek().v === ')')) {
          args.push(parseExpr());
          while (peek() && peek().t === 'op' && peek().v === ',') {
            next();
            args.push(parseExpr());
          }
        }
        if (!peek() || peek().v !== ')') throw new Error('paren');
        next();
        return FUNCS[tk.v](...args);
      }
      throw new Error('id');
    }
    if (tk.t === 'op' && tk.v === '(') {
      next();
      const v = parseExpr();
      if (!peek() || peek().v !== ')') throw new Error('paren');
      next();
      return v;
    }
    throw new Error('tok');
  }

  try {
    const val = parseExpr();
    if (pos !== tokens.length || !Number.isFinite(val)) return null;
    return val;
  } catch {
    return null;
  }
}

function fmtNum(v) {
  if (Number.isInteger(v)) return String(v);
  return String(Number(v.toPrecision(12)));
}

// ---------- 严格 UTF-8 Base64（拒绝畸形填充、尾随脏比特与 UTF-16 代理码点） ----------
function bytesToUtf8(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const b0 = bytes[i++];
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
    } else if ((b0 & 0xE0) === 0xC0) {
      if (i >= bytes.length || (bytes[i] & 0xC0) !== 0x80) throw new Error('utf8');
      const cp = ((b0 & 0x1F) << 6) | (bytes[i++] & 0x3F);
      if (cp < 0x80) throw new Error('utf8');
      out += String.fromCharCode(cp);
    } else if ((b0 & 0xF0) === 0xE0) {
      if (i + 1 >= bytes.length || (bytes[i] & 0xC0) !== 0x80 || (bytes[i + 1] & 0xC0) !== 0x80) throw new Error('utf8');
      const cp = ((b0 & 0x0F) << 12) | ((bytes[i++] & 0x3F) << 6) | (bytes[i++] & 0x3F);
      if (cp < 0x800 || (cp >= 0xD800 && cp <= 0xDFFF)) throw new Error('utf8');
      out += String.fromCharCode(cp);
    } else if ((b0 & 0xF8) === 0xF0) {
      if (i + 2 >= bytes.length || (bytes[i] & 0xC0) !== 0x80 || (bytes[i + 1] & 0xC0) !== 0x80 || (bytes[i + 2] & 0xC0) !== 0x80) throw new Error('utf8');
      const cp = ((b0 & 0x07) << 18) | ((bytes[i++] & 0x3F) << 12) | ((bytes[i++] & 0x3F) << 6) | (bytes[i++] & 0x3F);
      if (cp < 0x10000 || cp > 0x10FFFF) throw new Error('utf8');
      out += String.fromCodePoint(cp);
    } else {
      throw new Error('utf8');
    }
  }
  return out;
}

function b64Encode(str) {
  const bytes = utf8Bytes(str);
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = i + 1 < bytes.length ? bytes[i + 1] : 0, c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const n = (a << 16) | (b << 8) | c;
    out += B64_CHARS[(n >> 18) & 63] + B64_CHARS[(n >> 12) & 63]
      + (i + 1 < bytes.length ? B64_CHARS[(n >> 6) & 63] : '=')
      + (i + 2 < bytes.length ? B64_CHARS[n & 63] : '=');
  }
  return out;
}

function b64Decode(b64, binary = false) {
  const trimmed = String(b64 || '').replace(/\s+/g, '');
  if (!trimmed) return null;
  const isStd = /^[A-Za-z0-9+/]+={0,2}$/.test(trimmed);
  const isUrl = /^[A-Za-z0-9_-]+={0,2}$/.test(trimmed);
  if (!isStd && !isUrl) return null;
  const hasPad = trimmed.includes('=');
  if (hasPad && trimmed.length % 4 !== 0) return null;
  if (!hasPad && trimmed.length % 4 === 1) return null;

  const norm = isUrl ? trimmed.replace(/-/g, '+').replace(/_/g, '/') : trimmed;
  const padded = hasPad ? norm : norm + '='.repeat((4 - (norm.length % 4)) % 4);
  const bytes = [];
  for (let i = 0; i < padded.length; i += 4) {
    const c1 = B64_CHARS.indexOf(padded[i]);
    const c2 = B64_CHARS.indexOf(padded[i + 1]);
    const isPad3 = padded[i + 2] === '=';
    const isPad4 = padded[i + 3] === '=';
    if (isPad3 && !isPad4) return null;
    if ((isPad3 || isPad4) && i + 4 !== padded.length) return null;
    const c3 = isPad3 ? -2 : B64_CHARS.indexOf(padded[i + 2]);
    const c4 = isPad4 ? -2 : B64_CHARS.indexOf(padded[i + 3]);
    if (c1 < 0 || c2 < 0 || c3 === -1 || c4 === -1) return null;
    if (isPad3 && (c2 & 0x0F) !== 0) return null;
    if (!isPad3 && isPad4 && (c3 & 0x03) !== 0) return null;
    bytes.push((c1 << 2) | (c2 >> 4));
    if (c3 >= 0) bytes.push(((c2 & 15) << 4) | (c3 >> 2));
    if (c4 >= 0) bytes.push(((c3 & 3) << 6) | c4);
  }
  if (binary) return bytes;
  try { return bytesToUtf8(bytes); } catch { return null; }
}

// ---------- 严格日历日期与时间戳格式化 ----------
function fmtLocalDate(d) {
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function parseStrictDate(arg) {
  const m = arg.match(
    /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s](\d{1,2}):(\d{1,2})(?::(\d{1,2})(?:\.(\d{1,9}))?)?)?(Z|[+-]\d{2}:?\d{2})?$/i
  );
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const day = Number(m[3]);
  const hr = m[4] !== undefined ? Number(m[4]) : 0;
  const mi = m[5] !== undefined ? Number(m[5]) : 0;
  const se = m[6] !== undefined ? Number(m[6]) : 0;
  const ms = m[7] !== undefined ? Number(m[7].slice(0, 3).padEnd(3, '0')) : 0;
  const tz = m[8] || '';

  if (mo < 1 || mo > 12 || day < 1 || day > 31 || hr > 23 || mi > 59 || se > 59) return null;

  // 先以 UTC 校验实际日历年月日（防止 2026-02-31 自动进位）
  const checkUtc = new Date(Date.UTC(y, mo - 1, day, hr, mi, se, ms));
  if (
    checkUtc.getUTCFullYear() !== y ||
    checkUtc.getUTCMonth() !== mo - 1 ||
    checkUtc.getUTCDate() !== day
  ) {
    return null;
  }

  if (!tz) {
    const local = new Date(y, mo - 1, day, hr, mi, se, ms);
    return Number.isNaN(local.getTime()) ? null : local;
  }
  if (tz.toUpperCase() === 'Z') {
    return checkUtc;
  }
  const tzSign = tz[0] === '+' ? 1 : -1;
  const tzDigits = tz.slice(1).replace(':', '');
  const tzH = Number(tzDigits.slice(0, 2));
  const tzM = Number(tzDigits.slice(2, 4));
  if (tzH > 23 || tzM > 59) return null;
  const offsetMs = tzSign * (tzH * 60 + tzM) * 60 * 1000;
  return new Date(checkUtc.getTime() - offsetMs);
}

// ---------- 颜色转换 ----------
function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  return `hsl(${Math.round(h * 360)}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)`;
}

function parseColor(q) {
  let m = q.match(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/);
  if (m) {
    let h = m[1];
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    const hex = `#${h.toUpperCase()}`;
    return [
      { text: `rgb(${r}, ${g}, ${b})`, sub: `${hex} · ${t('回车复制 RGB', 'Copy RGB')}`, icon: 'E790', copy: `rgb(${r}, ${g}, ${b})` },
      { text: rgbToHsl(r, g, b), sub: `${hex} · ${t('回车复制 HSL', 'Copy HSL')}`, icon: 'E790', copy: rgbToHsl(r, g, b) },
    ];
  }
  m = q.match(/^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i);
  if (m) {
    const r = Number(m[1]), g = Number(m[2]), b = Number(m[3]);
    if (r <= 255 && g <= 255 && b <= 255) {
      const hex = '#' + [r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
      return [
        { text: hex, sub: `rgb(${r}, ${g}, ${b}) · ${t('回车复制 HEX', 'Copy HEX')}`, icon: 'E790', copy: hex },
        { text: rgbToHsl(r, g, b), sub: `${hex} · ${t('回车复制 HSL', 'Copy HSL')}`, icon: 'E790', copy: rgbToHsl(r, g, b) },
      ];
    }
  }
  return null;
}

// ---------- 离线搜索结果与 JSON ----------
function copyRow(value, label, text = value, icon = 'E943') {
  return { text, sub: `${label} · ${t('回车复制', 'Enter to copy')}`, copy: value, icon };
}

function errorRow(text, sub = '') {
  return [{ text, sub, icon: 'E783' }];
}

// 先由 JSON.parse 校验，再只改引号外的空白，保留大整数、键顺序和字符串转义。
function formatJson(input) {
  const tokens = input.match(/"(?:\\[\s\S]|[^"\\])*"|[{}\[\],:]|[^\s"{}\[\],:]+/g);
  let pretty = '', depth = 0, prev = '';
  for (const token of tokens) {
    const closing = token === ']' || token === '}';
    const afterOpen = prev === '[' || prev === '{';
    if (closing) depth--;
    if (prev === ',' || closing !== afterOpen) pretty += '\n' + '  '.repeat(Math.min(depth, 64));
    if (prev === ':') pretty += ' ';
    pretty += token;
    if (token === '[' || token === '{') depth++;
    prev = token;
  }
  return { compact: tokens.join(''), pretty };
}

function jsonRows(input) {
  try {
    JSON.parse(input);
    const { compact, pretty } = formatJson(input);
    const escaped = JSON.stringify(compact);
    return [
      copyRow(compact, t('JSON 有效 · 压缩', 'Valid JSON · Minified'), compact.slice(0, 100)),
      copyRow(pretty, 'JSON', t('格式化 JSON（缩进 2 空格）', 'Pretty JSON (2 spaces)')),
      copyRow(escaped, t('JSON 转义字符串', 'Escaped JSON string'), escaped.slice(0, 100)),
    ];
  } catch {
    return errorRow(t('无效的 JSON', 'Invalid JSON'), t('检查引号、逗号和括号', 'Check quotes, commas and brackets'));
  }
}

// ---------- JWT：仅解码，不验证签名，不记录结果 ----------
function relativeTime(ms) {
  const seconds = Math.ceil(Math.abs(ms) / 1000);
  const units = [[86400, t('天', 'd')], [3600, t('小时', 'h')], [60, t('分钟', 'm')], [1, t('秒', 's')]];
  for (const [scale, suffix] of units) {
    if (seconds >= scale || scale === 1) return Math.floor(seconds / scale) + suffix;
  }
}

function jwtRows(token) {
  try {
    const parts = token.split('.');
    if (parts.length !== 3 || parts.some(p => /[^A-Za-z0-9_-]/.test(p))) throw new Error();
    const [head, body, sig] = parts;
    const header = JSON.parse(b64Decode(head));
    const raw = b64Decode(body);
    const payload = JSON.parse(raw);
    if (!header || typeof header.alg !== 'string' || !header.alg.trim() ||
        !payload || typeof payload !== 'object' || Array.isArray(payload) ||
        (header.alg === 'none' ? !!sig : !sig || !b64Decode(sig, true))) throw new Error();

    const dates = {};
    for (const key of ['iat', 'exp']) {
      if (key in payload) {
        const date = new Date(payload[key] * 1000);
        if (typeof payload[key] !== 'number' || !Number.isFinite(date.getTime())) throw new Error();
        dates[key] = date;
      }
    }
    let status = t('无 exp', 'No exp');
    if (dates.exp) {
      const remaining = dates.exp.getTime() - Date.now();
      const span = relativeTime(remaining);
      status = remaining > 0
        ? t(`未过期 · 剩余 ${span}`, `Valid exp · ${span} left`)
        : t(`已过期 ${span}`, `Expired ${span} ago`);
    }
    const pretty = formatJson(raw).pretty;
    const rows = [copyRow(pretty, t('未验证签名 · 载荷 JSON', 'Signature unverified · Payload JSON'),
      `JWT · ${status} · alg ${header.alg}`)];
    for (const key of ['sub', 'iss']) {
      if (key in payload) {
        if (typeof payload[key] !== 'string') throw new Error();
        rows.push(copyRow(payload[key], key, `${key} · ${payload[key]}`));
      }
    }
    for (const key of ['iat', 'exp']) {
      if (dates[key]) {
        const local = fmtLocalDate(dates[key]);
        rows.push(copyRow(local, key === 'exp' ? status : t('签发时间（本地）', 'Issued (local)'), `${key} · ${local}`, 'E823'));
      }
    }
    return rows;
  } catch {
    return errorRow(t('无效的 JWT', 'Invalid JWT'), t('需要三段 Base64URL，头部和载荷须为 UTF-8 JSON 对象', 'Expected three Base64URL parts with UTF-8 JSON header and payload'));
  }
}

// ---------- 五字段 Cron（本地时区） ----------
const MONTHS = 'JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ');
const WEEKDAYS = 'SUN MON TUE WED THU FRI SAT'.split(' ');

function cronField(field, min, max, names = []) {
  function number(value) {
    const index = names.indexOf(value);
    const n = index >= 0 ? index + min : /^\d+$/.test(value) ? Number(value) : NaN;
    if (!Number.isInteger(n) || n < min || n > max) throw new Error();
    return n;
  }
  const values = new Set();
  for (const piece of field.split(',')) {
    const match = /^(\*|[A-Z]+|\d+)(?:-([A-Z]+|\d+))?(?:\/(\d+))?$/.exec(piece);
    if (!match) throw new Error();
    const [, from, to, by] = match;
    const star = from === '*';
    const start = star ? min : number(from);
    // SUN 作为范围终点时也可表示 7，例如 SAT-SUN。
    const sundayEnd = names === WEEKDAYS && to === 'SUN' && start > 0;
    const end = star ? max : sundayEnd ? 7 : to ? number(to) : start;
    const step = by ? Number(by) : 1;
    if ((star && to) || (by && !star && !to) || end < start || !Number.isSafeInteger(step) || step < 1) throw new Error();
    for (let n = start; n <= end; n += step) values.add(names === WEEKDAYS && n === 7 ? 0 : n);
  }
  return values;
}

function cronDescription([minute, hour, dom, month, dow], eitherDay) {
  const clauses = [];
  if (/^\d+$/.test(hour) && /^\d+$/.test(minute)) {
    clauses.push(`${hour.padStart(2, '0')}:${minute.padStart(2, '0')}`);
  } else {
    const step = /^\*\/(\d+)$/.exec(minute);
    if (step) clauses.push(t(`每 ${step[1]} 分钟`, `Every ${step[1]} minutes`));
    else clauses.push(minute === '*' ? t('每分钟', 'Every minute') : t(`第 ${minute} 分钟`, `Minute ${minute}`));
    if (hour !== '*') clauses.push(t(`${hour} 时`, `Hour ${hour}`));
  }
  if (month !== '*') clauses.push(t(`月份 ${month}`, `Month ${month}`));
  const days = [];
  if (dom !== '*') days.push(t(`每月 ${dom} 日`, `Day ${dom}`));
  if (dow !== '*') {
    const labels = dow.replace(/[A-Z]+|\d+/g, (part, i) => {
      if (dow[i - 1] === '/') return part;
      const day = /^\d+$/.test(part) ? Number(part) % 7 : WEEKDAYS.indexOf(part);
      return t('周' + '日一二三四五六'[day], WEEKDAYS[day]);
    });
    days.push(labels);
  }
  clauses.push(days.length ? days.join(eitherDay ? t(' 或 ', ' or ') : t(' 且 ', ' and ')) : t('每天', 'Daily'));
  return clauses.join(' · ');
}

function cronRows(input) {
  const fields = input.toUpperCase().split(/\s+/);
  let minutes, hours, monthDays, months, weekDays;
  try {
    if (fields.length !== 5 || input.length > 512) throw new Error();
    minutes = cronField(fields[0], 0, 59);
    hours = cronField(fields[1], 0, 23);
    monthDays = cronField(fields[2], 1, 31);
    months = cronField(fields[3], 1, 12, MONTHS);
    weekDays = cronField(fields[4], 0, 7, WEEKDAYS);
  } catch {
    return errorRow(t('无效的五字段 Cron', 'Invalid five-field cron'), t('分 时 日 月 星期 · 例 0 9 * * MON-FRI', 'min hour dom month dow · e.g. 0 9 * * MON-FRI'));
  }

  // 先按日过滤。上限覆盖跨世纪跳过闰年的三个 2 月 29 日，非法日期也只查有限天。
  const eitherDay = !fields[2].startsWith('*') && !fields[4].startsWith('*');
  const now = new Date();
  const day = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const next = [];
  for (let i = 0; i < 17 * 366 && next.length < 3; i++, day.setUTCDate(day.getUTCDate() + 1)) {
    const y = day.getUTCFullYear(), m = day.getUTCMonth(), d = day.getUTCDate();
    if (!months.has(m + 1)) continue;
    const dom = monthDays.has(d), dow = weekDays.has(day.getUTCDay());
    if (!(eitherDay ? dom || dow : dom && dow)) continue;
    // 在命中日期内按实际经过的分钟推进，跳过夏令时空隙，保留回拨后的时刻。
    const start = new Date(y, m, d).getTime(), end = new Date(y, m, d + 1).getTime();
    const first = Math.max(start, (Math.floor(now.getTime() / 60000) + 1) * 60000);
    for (let ms = first; ms < end && next.length < 3; ms += 60000) {
      const when = new Date(ms);
      if (hours.has(when.getHours()) && minutes.has(when.getMinutes())) next.push(fmtLocalDate(when));
    }
  }
  const summary = cronDescription(fields, eitherDay);
  if (!next.length) return errorRow(t('未来 17 年内无匹配日期', 'No matching dates in the next 17 years'), summary);
  return [
    copyRow(input, t('本地时间 · Cron 表达式', 'Local time · Cron expression'), summary, 'E823'),
    ...next.map((date, i) => copyRow(date, t(`第 ${i + 1} 次执行（本地）`, `Run ${i + 1} (local)`), date, 'E823')),
  ];
}

// ---------- UTF-8 摘要（QuickJS 无需 TextEncoder、Web Crypto 或外部进程） ----------
function paddedMessage(bytes, littleEndian) {
  const data = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64);
  data.set(bytes);
  data[bytes.length] = 0x80;
  const view = new DataView(data.buffer);
  const bits = bytes.length * 8;
  view.setUint32(data.length - (littleEndian ? 8 : 4), bits, littleEndian);
  view.setUint32(data.length - (littleEndian ? 4 : 8), Math.floor(bits / 0x100000000), littleEndian);
  return view;
}

function hexBytes(bytes) {
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

const MD5_K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000));
const MD5_SHIFTS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];

function md5(bytes) {
  const data = paddedMessage(bytes, true);
  const state = new Uint32Array([0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476]);
  for (let pos = 0; pos < data.byteLength; pos += 64) {
    let [a, b, c, d] = state;
    for (let i = 0; i < 64; i++) {
      let f, g;
      if (i < 16) { f = (b & c) | (~b & d); g = i; }
      else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) % 16; }
      else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) % 16; }
      else { f = c ^ (b | ~d); g = (7 * i) % 16; }
      const x = (a + f + MD5_K[i] + data.getUint32(pos + 4 * g, true)) | 0;
      const shift = MD5_SHIFTS[(i >> 4) * 4 + (i & 3)];
      a = d; d = c; c = b;
      b = (b + ((x << shift) | (x >>> (32 - shift)))) | 0;
    }
    state[0] += a; state[1] += b; state[2] += c; state[3] += d;
  }
  const digest = new DataView(new ArrayBuffer(16));
  state.forEach((word, i) => digest.setUint32(4 * i, word, true));
  return hexBytes(new Uint8Array(digest.buffer));
}

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }

function sha256(bytes) {
  const data = paddedMessage(bytes, false);
  const state = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  for (let pos = 0; pos < data.byteLength; pos += 64) {
    let [a, b, c, d, e, f, g, h] = state;
    for (let i = 0; i < 64; i++) {
      if (i < 16) w[i] = data.getUint32(pos + i * 4);
      else {
        const x = w[i - 15], y = w[i - 2];
        const s0 = rotr(x, 7) ^ rotr(x, 18) ^ (x >>> 3);
        const s1 = rotr(y, 17) ^ rotr(y, 19) ^ (y >>> 10);
        w[i] = w[i - 16] + s0 + w[i - 7] + s1;
      }
      const sum1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const sum0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const t1 = h + sum1 + ((e & f) ^ (~e & g)) + SHA256_K[i] + w[i];
      const t2 = sum0 + ((a & b) ^ (a & c) ^ (b & c));
      h = g; g = f; f = e; e = (d + t1) | 0;
      d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    state[0] += a; state[1] += b; state[2] += c; state[3] += d;
    state[4] += e; state[5] += f; state[6] += g; state[7] += h;
  }
  return Array.from(state, word => word.toString(16).padStart(8, '0')).join('');
}

function hashRows(command, input) {
  const bytes = utf8Bytes(input);
  const rows = [];
  if (command !== 'md5') rows.push(copyRow(sha256(bytes), 'SHA-256'));
  if (command !== 'sha256') rows.push(copyRow(md5(bytes), 'MD5'));
  return rows;
}

// ---------- HTTP 状态码 ----------
const HTTP_GROUPS = ['', '信息 Informational', '成功 Success', '重定向 Redirection', '客户端错误 Client Error', '服务器错误 Server Error'];
const HTTP_CODES = [
  [100, 'Continue', '继续请求'], [101, 'Switching Protocols', '切换协议'],
  [102, 'Processing', '处理中'], [103, 'Early Hints', '早期提示'],
  [104, 'Upload Resumption Supported', '支持断点续传'],
  [200, 'OK', '请求成功'], [201, 'Created', '已创建'], [202, 'Accepted', '已接受'],
  [203, 'Non-Authoritative Information', '非权威信息'], [204, 'No Content', '无内容'],
  [205, 'Reset Content', '重置内容'], [206, 'Partial Content', '部分内容'],
  [207, 'Multi-Status', '多状态'], [208, 'Already Reported', '已报告'], [226, 'IM Used', '已使用实例操作'],
  [300, 'Multiple Choices', '多种选择'], [301, 'Moved Permanently', '永久移动'],
  [302, 'Found', '临时移动'], [303, 'See Other', '查看其他资源'], [304, 'Not Modified', '未修改'],
  [305, 'Use Proxy', '使用代理（已弃用）'], [307, 'Temporary Redirect', '临时重定向'],
  [308, 'Permanent Redirect', '永久重定向'],
  [400, 'Bad Request', '请求错误'], [401, 'Unauthorized', '需要身份验证'],
  [402, 'Payment Required', '需要付款'], [403, 'Forbidden', '禁止访问'], [404, 'Not Found', '未找到资源'],
  [405, 'Method Not Allowed', '方法不允许'], [406, 'Not Acceptable', '无可接受的响应'],
  [407, 'Proxy Authentication Required', '需要代理认证'], [408, 'Request Timeout', '请求超时'],
  [409, 'Conflict', '资源冲突'], [410, 'Gone', '资源已移除'], [411, 'Length Required', '需要内容长度'],
  [412, 'Precondition Failed', '前置条件失败'], [413, 'Content Too Large', '请求体过大'],
  [414, 'URI Too Long', 'URI 过长'], [415, 'Unsupported Media Type', '不支持的媒体类型'],
  [416, 'Range Not Satisfiable', '请求范围无法满足'], [417, 'Expectation Failed', '无法满足期望'],
  [418, "I'm a Teapot", '我是茶壶（保留）'], [421, 'Misdirected Request', '请求发往错误的服务器'],
  [422, 'Unprocessable Content', '无法处理内容'], [423, 'Locked', '资源已锁定'],
  [424, 'Failed Dependency', '依赖失败'], [425, 'Too Early', '请求过早'],
  [426, 'Upgrade Required', '需要升级协议'], [428, 'Precondition Required', '需要前置条件'],
  [429, 'Too Many Requests', '请求过多，已限流'], [431, 'Request Header Fields Too Large', '请求头过大'],
  [451, 'Unavailable For Legal Reasons', '因法律原因不可用'],
  [500, 'Internal Server Error', '服务器内部错误'], [501, 'Not Implemented', '未实现'],
  [502, 'Bad Gateway', '网关错误'], [503, 'Service Unavailable', '服务不可用'],
  [504, 'Gateway Timeout', '网关超时'], [505, 'HTTP Version Not Supported', '不支持的 HTTP 版本'],
  [506, 'Variant Also Negotiates', '内容协商循环'], [507, 'Insufficient Storage', '存储空间不足'],
  [508, 'Loop Detected', '检测到循环'], [510, 'Not Extended', '需要扩展'],
  [511, 'Network Authentication Required', '需要网络认证'],
];

function httpRows(input) {
  const key = input.toLowerCase();
  const rows = [];
  for (const [code, en, zh] of HTTP_CODES) {
    const group = HTTP_GROUPS[Math.floor(code / 100)];
    if (/^\d+$/.test(key) ? !String(code).startsWith(key) : !`${en} ${zh} ${group}`.toLowerCase().includes(key)) continue;
    const text = `${code} ${en}`;
    rows.push(copyRow(text, `${zh} · ${group}`, text, 'E71B'));
    if (rows.length === 6) break;
  }
  return rows.length ? rows : errorRow(t('未找到对应的 HTTP 状态码', 'No matching HTTP status'), 'http 429 · http gateway');
}

// ---------- 存储与带宽：大写 B 为字节，小写 b 为比特 ----------
function sizeRows(input) {
  const match = /^(\d+(?:\.\d+)?|\.\d+)\s*(?:([kmgtp]?)(i?)([bB])([p/]s)?|bytes?|bits?)?$/i.exec(input);
  if (!match || (match[3] && !match[2])) return errorRow(t('无法识别单位或数值', 'Invalid size or rate'), '1.5GB · 512KiB · 100Mbps · 12.5MB/s');
  const [, number, prefix, binary, unit, perSecond] = match;
  const power = prefix ? 'kmgtp'.indexOf(prefix.toLowerCase()) + 1 : 0;
  const bits = unit === 'b' || /bits?$/i.test(input);
  const bytes = Number(number) * Math.pow(binary ? 1024 : 1000, power) / (bits ? 8 : 1);
  if (!Number.isFinite(bytes)) return errorRow(t('数值超出范围', 'Value out of range'));
  const mb = fmtNum(bytes / 1e6), mbps = fmtNum(bytes / 125000);
  // 宿主只展示 6 行。MB 和 MB/s 共用一个数值，同时给出按一秒折算的结果。
  const sizes = [[fmtNum(bytes), 'Bytes'], [fmtNum(bytes / 1024), 'KiB'],
    [fmtNum(bytes / 1048576), 'MiB'], [fmtNum(bytes / 1073741824), 'GiB']];
  const rows = sizes.map(([value, label]) => copyRow(value, t('复制数值', 'Numeric value'), `${value} ${label}`, 'E8EF'));
  const decimal = copyRow(mb, `${mb} ${perSecond ? 'MB' : 'MB/s'} · ${t('按 1 秒换算', 'over 1 second')}`,
    `${mb} ${perSecond ? 'MB/s' : 'MB'}`, 'E8EF');
  const rate = copyRow(mbps, t('兆比特每秒', 'Megabits per second'), `${mbps} Mbps`, 'E8EF');
  return perSecond ? [decimal, rate, ...rows] : [...rows, decimal, rate];
}

function localizeHelperError(code) {
  switch (code) {
    case 'udp_table_failed':
      return t('读取系统 UDP 端点表失败', 'Failed to read system UDP endpoint table');
    case 'helper_unavailable':
      return t('PowerShell 环境受限，本地辅助脚本不可用', 'PowerShell environment restricted; helper unavailable');
    case 'tcp_table_failed':
      return t('读取系统 TCP 监听表失败', 'Failed to read system TCP listener table');
    default:
      return t('本地辅助脚本查询失败，请重试', 'Local helper query failed; please retry');
  }
}

function localizeKillError(code) {
  switch (code) {
    case 'helper_unavailable':
      return t('PowerShell 环境受限，无法执行进程操作', 'PowerShell environment restricted; helper unavailable');
    case 'invalid_pid':
    case 'invalid_port':
    case 'invalid_identity':
      return t('进程标识无效', 'Invalid process target');
    case 'identity_mismatch':
      return t('进程完整名称已变化，已中止操作', 'Process identity changed; aborted');
    case 'protected_process':
      return t('受保护的系统或核心进程，已拒绝结束', 'Protected system/core process; refused');
    case 'wrong_session':
      return t('目标不在当前桌面会话中，已拒绝结束', 'Target is outside current session; refused');
    case 'not_current_user':
      return t('目标不属于当前用户，已拒绝结束', 'Target is not owned by current user; refused');
    case 'critical_process':
      return t('系统关键进程，已拒绝结束', 'Windows critical process; refused');
    case 'process_not_found':
      return t('进程已退出或不存在', 'Process already exited');
    case 'pid_reused':
      return t('PID 已被其他进程复用，已中止操作', 'PID was reused by another process; aborted');
    case 'port_not_owned':
      return t('该进程已不再监听原端口，已中止操作', 'Process no longer owns the target port; aborted');
    case 'tcp_table_failed':
      return t('无法复检端口归属，已中止操作', 'Could not verify port ownership; aborted');
    case 'access_denied':
      return t('权限不足，无法结束该进程', 'Access denied');
    default:
      return t('结束进程失败', 'Failed to terminate process');
  }
}

function runDev(args, timeout = 8, dedupKey = '') {
  if (dedupKey && inFlight[dedupKey]) {
    return inFlight[dedupKey];
  }
  const p = (async () => {
    const out = await desk.run(`${PS} ${args}`, { timeout });
    const lines = String(out || '').trim().split(/\r?\n/).filter(Boolean);
    if (lines.length === 0) throw new Error('empty_output');
    const res = JSON.parse(lines[lines.length - 1]);
    if (!res || typeof res !== 'object') throw new Error('invalid_json');
    return res;
  })();
  if (dedupKey) {
    inFlight[dedupKey] = p;
    // 使用 then(cleanup, cleanup) 避免 finally 产生未处理 Promise 拒绝
    const cleanup = () => { delete inFlight[dedupKey]; };
    p.then(cleanup, cleanup);
  }
  return p;
}

function pruneArmedCandidates() {
  const now = Date.now();
  for (const k of Object.keys(armedCandidates)) {
    if (armedCandidates[k].expiresAt <= now) delete armedCandidates[k];
  }
}

function helperFailureRow(code) {
  return [{
    text: localizeHelperError(code),
    sub: t('请检查系统 PowerShell 策略或稍后重试', 'Check PowerShell environment or try again'),
    icon: 'E7BA',
  }];
}

// ---------- 优先用宿主 CSPRNG。拒绝取模偏差，生成逻辑与 Windows 辅助脚本一致 ----------
function nativeRandom(len) {
  const crypto = globalThis.crypto;
  if (typeof crypto?.getRandomValues !== 'function') return null;
  const pool = new Uint8Array(len ? 256 : 16);
  function refill() {
    if (crypto.getRandomValues(pool) !== pool || pool.every(b => b === pool[0])) throw new Error('rng_unavailable');
  }
  refill();
  if (!len) {
    pool[6] = (pool[6] & 15) | 0x40;
    pool[8] = (pool[8] & 63) | 0x80;
    const hex = hexBytes(pool);
    const uuid = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
    return { ok: true, uuid };
  }
  let cursor = 0;
  function pick(bound) {
    const limit = 256 - 256 % bound;
    for (let tries = 0; tries < 64; tries++) {
      if (cursor === pool.length) { refill(); cursor = 0; }
      const byte = pool[cursor++];
      if (byte < limit) return byte % bound;
    }
    throw new Error('rng_unavailable');
  }
  function password(symbols) {
    const groups = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789'];
    if (symbols) groups.push('!@#$%^&*-_+=');
    const all = groups.join('');
    const chars = groups.map(group => group[pick(group.length)]);
    while (chars.length < len) chars.push(all[pick(all.length)]);
    for (let i = len - 1; i > 0; i--) {
      const j = pick(i + 1);
      [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    return chars.join('');
  }
  return { ok: true, strong: password(true), alnum: password(false) };
}

function randomRows(len) {
  function rows(res) {
    if (res.ok !== true) return helperFailureRow(res.error);
    if (len) {
      if (typeof res.strong !== 'string' || typeof res.alnum !== 'string') return helperFailureRow(res.error);
      return [
        copyRow(res.strong, t(`${len} 位随机密码（含符号，CSPRNG）`, `${len}-char password (symbols, CSPRNG)`), res.strong, 'E8D7'),
        copyRow(res.alnum, t(`${len} 位随机密码（字母+数字，CSPRNG）`, `${len}-char alphanumeric (CSPRNG)`), res.alnum, 'E8D7'),
      ];
    }
    const u = res.uuid;
    if (typeof u !== 'string') return helperFailureRow(res.error);
    return [
      copyRow(u, t('UUID v4（小写）', 'UUID v4 (lowercase)'), u, 'E8D7'),
      copyRow(u.toUpperCase(), t('UUID v4（大写）', 'UUID v4 (uppercase)'), u.toUpperCase(), 'E8D7'),
      copyRow(u.replace(/-/g, ''), t('UUID v4（无连字符）', 'UUID v4 (compact)'), u.replace(/-/g, ''), 'E8D7'),
    ];
  }
  try {
    const result = nativeRandom(len);
    if (result) return rows(result);
  } catch { /* 缺少可用的 Web Crypto 时改用 Windows CSPRNG */ }
  return runDev(len ? `rand pwd ${len}` : 'rand uuid').then(rows, () => helperFailureRow('exec_failed'));
}

// ---------- 主搜索入口：纯 JS 指令直接返回数组 ----------
function search(q) {
  const s = q.trim();
  if (!s) return [];
  const lo = s.toLowerCase();
  if (lo === 'dev' || lo === 'dev?' || lo === 'dev help') {
    return cheatSheet().map(row => ({ ...row, open: ':plugin:dev-search' }));
  }

  // 只移除命令和一个分隔符，摘要保留原文首尾空格。空输入计算空串摘要。
  const hash = /^\s*(md5|sha256|hash)(?:\s([\s\S]*))?$/i.exec(q);
  if (hash) return hashRows(hash[1].toLowerCase(), hash[2] || '');
  const match = /^(jwt|cron|http|json|size|byte)(?:\s+([\s\S]*))?$/i.exec(s);
  if (match) {
    const arg = match[2] || '';
    switch (match[1].toLowerCase()) {
      case 'jwt': return jwtRows(arg);
      case 'cron': return cronRows(arg);
      case 'http': return httpRows(arg);
      case 'json': return jsonRows(arg);
      default: return sizeRows(arg);
    }
  }

  const col = parseColor(s);
  if (col) return col;
  if (lo === 'uuid') return randomRows(0);
  const pwdMatch = lo.match(/^pwd(?:\s+(\d{1,3}))?$/);
  if (pwdMatch) {
    const rawLen = pwdMatch[1] ? Number(pwdMatch[1]) : getDefaultPwdLen();
    return randomRows(Math.max(8, Math.min(64, rawLen)));
  }

  // 时间戳转换（支持 ts 0、秒/毫秒时间戳与严格日历日期校验）
  if (lo === 'ts' || lo.startsWith('ts ')) {
    const arg = s.slice(2).trim();
    if (!arg) {
      const now = new Date();
      const sec = String(Math.floor(now.getTime() / 1000));
      const ms = String(now.getTime());
      const loc = fmtLocalDate(now);
      return [
        { text: sec, sub: t(`当前 Unix 时间戳（秒）· ${loc}`, `Unix seconds · ${loc}`), icon: 'E823', copy: sec },
        { text: ms, sub: t('当前 Unix 时间戳（毫秒）· 回车复制', 'Unix milliseconds · Copy'), icon: 'E823', copy: ms },
        { text: loc, sub: t('当前本地时间 · 回车复制', 'Local time · Copy'), icon: 'E823', copy: loc },
        { text: now.toISOString(), sub: t('当前 ISO 8601 (UTC) · 回车复制', 'ISO 8601 UTC · Copy'), icon: 'E823', copy: now.toISOString() },
      ];
    }
    if (/^\d{1,13}$/.test(arg)) {
      const num = Number(arg);
      const ms = arg.length <= 10 ? num * 1000 : num;
      const d = new Date(ms);
      if (!Number.isNaN(d.getTime())) {
        const loc = fmtLocalDate(d);
        return [
          { text: loc, sub: t(`本地时间 (${arg}) · 回车复制`, `Local time (${arg}) · Copy`), icon: 'E823', copy: loc },
          { text: d.toISOString(), sub: t('UTC ISO 8601 · 回车复制', 'UTC ISO 8601 · Copy'), icon: 'E823', copy: d.toISOString() },
        ];
      }
    } else {
      const d = parseStrictDate(arg);
      if (d) {
        const sec = String(Math.floor(d.getTime() / 1000));
        const ms = String(d.getTime());
        return [
          { text: sec, sub: t(`${fmtLocalDate(d)} → 秒级时间戳 · 复制`, 'Unix seconds · Copy'), icon: 'E823', copy: sec },
          { text: ms, sub: t('毫秒级时间戳 · 回车复制', 'Unix milliseconds · Copy'), icon: 'E823', copy: ms },
        ];
      }
    }
    return [];
  }

  // Base64 & URL 编解码（安全处理孤立 UTF-16 代理码点）
  if (lo.startsWith('b64 ') && s.length > 4) {
    const enc = b64Encode(s.slice(4));
    return [{ text: enc, sub: t('Base64 编码结果 · 回车复制', 'Base64 encoded · Copy'), icon: 'E943', copy: enc }];
  }
  if (lo.startsWith('b64d ') && s.length > 5) {
    const rawB64 = s.slice(5).trim();
    const dec = b64Decode(rawB64);
    if (dec !== null) return [{ text: dec, sub: t('Base64 解码结果 · 回车复制', 'Base64 decoded · Copy'), icon: 'E943', copy: dec }];
    return [{ text: t('无效的 Base64 或 UTF-8 字符串', 'Invalid Base64 or UTF-8 string'), sub: t('请检查填充与字符格式', 'Check padding and characters'), icon: 'E783' }];
  }
  if (lo.startsWith('url ') && s.length > 4) {
    try {
      const enc = encodeURIComponent(s.slice(4));
      return [{ text: enc, sub: t('URL 编码结果 · 回车复制', 'URL encoded · Copy'), icon: 'E71B', copy: enc }];
    } catch {
      return [{ text: t('包含无法编码的非法字符序列', 'Input contains invalid Unicode sequence'), sub: t('请检查输入字符', 'Check input characters'), icon: 'E783' }];
    }
  }
  if (lo.startsWith('urld ') && s.length > 5) {
    try {
      const dec = decodeURIComponent(s.slice(5).trim());
      return [{ text: dec, sub: t('URL 解码结果 · 回车复制', 'URL decoded · Copy'), icon: 'E71B', copy: dec }];
    } catch {
      return [{ text: t('无效的 URL 编码', 'Invalid URL encoding'), sub: t('请检查 % 转义序列', 'Check percent-encoding'), icon: 'E783' }];
    }
  }

  if (/^ip[46]?$/.test(lo)) return ipRows(lo);
  const portMatch = /^(portu?)(?:[:：\s]+(.*))?$/i.exec(s);
  if (portMatch) return portRows(portMatch[1].toLowerCase() === 'portu', (portMatch[2] || '').trim());
  if (/^kill(?:[:：\s]|$)/.test(lo)) return killRows(s);

  // 算式计算 & 进制转换
  const isExplicitEq = s.startsWith('=');
  const expr = isExplicitEq ? s.slice(1).trim() : s;
  if (!expr) return [];

  // 独立进制字面量（支持 BigInt 精确转换，不丢失 64 位精度）
  const exactRadix = parseExactRadixLiteral(expr);
  if (exactRadix) {
    const out = [{
      text: `= ${exactRadix.dec}`,
      sub: `${expr} · ${t('十进制 · 回车复制', 'Decimal · Copy')}`,
      icon: 'E8EF',
      copy: exactRadix.dec,
    }, {
      text: exactRadix.hex,
      sub: t('十六进制 · 回车复制', 'Hexadecimal · Copy'),
      icon: 'E8EF',
      copy: exactRadix.hex,
    }];
    if (exactRadix.bin) {
      out.push({ text: exactRadix.bin, sub: t('二进制 · 回车复制', 'Binary · Copy'), icon: 'E8EF', copy: exactRadix.bin });
    }
    return out;
  }

  const looksIsoDate = /^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(expr);
  const looksUsDate = /^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(expr);
  const looksBareNumber = /^[+-]?\d+(?:\.\d+)?$/.test(expr);
  const allowBareMath = desk.settings.bare_math === '1';
  const looksBareMath = allowBareMath && !looksIsoDate && !looksUsDate && !looksBareNumber
    && /\d/.test(expr)
    && /[+\-*/%^()×÷]/.test(expr)
    && /^[0-9a-zA-Z_+\-*/%^().,\s×÷]+$/.test(expr);

  if (isExplicitEq || looksBareMath) {
    const val = evalMath(expr);
    if (val !== null) {
      const dec = fmtNum(val);
      const out = [{
        text: `= ${dec}`,
        sub: `${expr} · ${t('回车复制结果', 'Enter to copy')}`,
        icon: 'E8EF',
        copy: dec,
      }];
      if (Number.isSafeInteger(val)) {
        const hex = (val < 0 ? '-0x' : '0x') + Math.abs(val).toString(16).toUpperCase();
        out.push({ text: hex, sub: t('十六进制 · 回车复制', 'Hexadecimal · Copy'), icon: 'E8EF', copy: hex });
        if (Math.abs(val) <= 0xFFFF) {
          const bin = (val < 0 ? '-0b' : '0b') + Math.abs(val).toString(2);
          out.push({ text: bin, sub: t('二进制 · 回车复制', 'Binary · Copy'), icon: 'E8EF', copy: bin });
        }
      }
      return out;
    }
  }

  return [];
}

function speed(bytes) {
  let n = Math.max(0, Number(bytes) || 0);
  const units = ['B/s', 'KiB/s', 'MiB/s', 'GiB/s'];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${Number(n.toFixed(2))} ${units[i]}`;
}

async function networkStatus() {
  try {
    const { kind, down, up } = await desk.system.network();
    const type = { wifi: 'Wi-Fi', wired: t('有线', 'Wired'), offline: t('离线', 'Offline') }[kind];
    if (type) return [{ text: `${type} · ↓ ${speed(down)} · ↑ ${speed(up)}`, sub: t('实时网速 · 下载 / 上传', 'Live download / upload'), icon: 'E968' }];
  } catch { /* 原生采样不可用时仍显示网卡 */ }
  return [];
}

async function ipRows(command) {
  const fam = command === 'ip4' ? 'v4' : command === 'ip6' ? 'v6' : 'all';
  const seq = ++ipSeq;
  const [items, res] = await Promise.all([
    networkStatus(),
    runDev(`ip ${fam}`, 8, `ip:${fam}`).catch(() => ({ ok: false })),
  ]);
  if (unloaded) return [];
  if (res.ok !== true || !Array.isArray(res.ips)) return items.concat(helperFailureRow(res.error));
  const total = Number(res.total) || res.ips.length;
  if (seq === ipSeq) {
    cachedIps = res.ips.slice(0, 24);
    cachedIpsTotal = total;
    if (panelVisible) drawPanel();
  }
  if (!res.ips.length) {
    return items.concat({ text: command === 'ip6' ? t('未检测到可用的 IPv6 地址', 'No usable IPv6 address found')
      : t('未检测到可用的局域网 IP', 'No usable LAN IP found'), icon: 'E968' });
  }
  const more = Math.max(total, res.ips.length) > 6 - items.length;
  const limit = (more ? 5 : 6) - items.length;
  for (const x of res.ips.slice(0, limit)) {
    items.push(copyRow(x.ip, `${x.iface} · IPv${x.v || 4}`, x.ip, 'E968'));
  }
  if (more) {
    items.push({
      text: t(`查看网卡地址（${res.ips.length} / ${total}）`, `View addresses (${res.ips.length} of ${total})`),
      sub: t('可用 ip4 / ip6 筛选，或回车在面板展开', 'Filter with ip4 / ip6 or open panel'),
      icon: 'E968', open: ':plugin:dev-search',
    });
  }
  return items;
}

async function portRows(udp, filter) {
  const command = udp ? 'portu' : 'ports';
  const arg = filter ? `${command} ${encodeArg(filter)}` : command;
  try {
    const res = await runDev(arg, 8, arg);
    if (res.ok !== true || !Array.isArray(res.ports)) return helperFailureRow(res.error);
    const protocol = udp ? 'UDP' : 'TCP';
    const rows = res.ports.slice(0, res.partial ? 5 : 6).map(p => ({
      text: `:${p.port}  ${p.name}`, icon: 'E968', copy: String(p.pid),
      sub: `${protocol} · PID ${p.pid} · ${p.addr} · ${t('回车复制 PID', 'Enter to copy PID')}`,
    }));
    if (!rows.length) rows.push({ text: t('未找到匹配的端口或进程', 'No matching port or process'), sub: protocol, icon: 'E968' });
    if (res.partial) rows.push({ text: t(`无法读取 ${res.partial} 端点，结果不完整`, `${res.partial} endpoints unavailable · Partial results`), icon: 'E7BA' });
    return rows;
  } catch {
    return helperFailureRow('exec_failed');
  }
}

// 结束监听进程仅走 TCP 精确查询，二次确认后再由脚本锁定句柄复检。
async function killRows(s) {
  if (!isKillAllowed()) {
    return [{
      text: t('已关闭结束进程功能', 'Process termination is disabled'),
      sub: t('请在「设置 → 插件 → 开发搜索」中开启「允许结束监听进程」', 'Enable "Allow terminating listeners" in plugin settings'),
      icon: 'E72E',
    }];
  }
  const rawTarget = s.slice(4).replace(/^[:：\s]+/, '').trim();
  if (!rawTarget) {
    return [{
      text: t('请输入精确端口号或完整进程名，例如 kill 3000', 'Enter exact port or full process name, e.g. kill 3000'),
      sub: t('仅允许结束当前用户的非关键监听进程，且需二次确认', 'Current-user non-critical listeners only, with confirmation'),
      icon: 'E968',
    }];
  }
  const arg = `ports-exact ${encodeArg(rawTarget)}`;
  try {
    const res = await runDev(arg, 8, arg);
    // 异步返回后再次复检 allow_kill 开关，防止中途关闭后仍生成候选
    if (unloaded) return [];
    if (!isKillAllowed()) {
      return [{
        text: t('已关闭结束进程功能', 'Process termination is disabled'),
        sub: t('请在插件设置中开启「允许结束监听进程」', 'Enable "Allow terminating listeners" in settings'),
        icon: 'E72E',
      }];
    }
    if (res.ok !== true || !Array.isArray(res.ports)) return helperFailureRow(res.error);
    if (res.ports.length === 0) {
      return [{
        text: t('未找到精确匹配的监听端口或进程', 'No exact listening port or process match'),
        sub: t('kill 仅精确匹配端口号或完整进程名', 'kill requires an exact port number or full process name'),
        icon: 'E968',
      }];
    }
    pruneArmedCandidates();
    const items = [];
    for (const p of res.ports.slice(0, 6)) {
      const exact = /^\d+$/.test(rawTarget) ? p.port === Number(rawTarget)
        : typeof p.fullName === 'string' && p.fullName.toLowerCase() === rawTarget.toLowerCase();
      if (!exact || p.proto !== 'TCP' || p.killable !== true || !p.fullName ||
          !Number.isInteger(p.pid) || p.pid <= 4 || !Number.isInteger(p.port) || p.port < 1 || p.port > 65535 ||
          !/^[1-9]\d*$/.test(p.startTicks)) {
        items.push({
          text: `${p.name} (:${p.port})`,
          sub: `PID ${p.pid} · ${t('系统、非当前用户或无法确认身份的进程，禁止结束', 'Protected, other-user, or unverified process')}`,
          icon: 'E72E',
        });
        continue;
      }
      const token = String(++killSeq);
      armedCandidates[token] = {
        token,
        pid: p.pid,
        port: p.port,
        name: p.name,
        fullName: String(p.fullName),
        addr: p.addr,
        startTicks: String(p.startTicks || ''),
        expiresAt: Date.now() + 60000,
      };
      items.push({
        text: t(`结束 ${p.name} (:${p.port})`, `Terminate ${p.name} (:${p.port})`),
        sub: `PID ${p.pid} · ${p.addr}:${p.port} · ${t('回车打开二次确认面板', 'Enter to open confirmation panel')}`,
        icon: 'E711',
        act: `armkill:${token}`,
      });
    }
    return items;
  } catch {
    console.error('dev kill-lookup failed');
    return helperFailureRow('exec_failed');
  }
}

// 仅白名单指令的首个可复制结果进入内存，不存查询、自由文本、密码或解码内容。
function remember(q, rows) {
  const command = /^(ts|uuid|ip[46]?|portu?|cron|md5|sha256|hash|http|size|byte)(?=[:：\s]|$)/i.exec(q.trim());
  const row = rows.find(item => item.copy);
  if (!row || row.copy.length > 512) return;
  let label;
  if (command) label = command[1].toUpperCase();
  else if (row.icon === 'E8EF') label = t('算式', 'Math');
  else if (row.icon === 'E790') label = t('颜色', 'Color');
  else return;
  const value = row.copy;
  recent = recent.filter(item => item.value !== value || item.label !== label);
  recent.unshift({ id: ++recentId, text: row.text, icon: row.icon, label, value });
  if (recent.length > 8) recent.pop();
  if (panelVisible) drawPanel();
}

function listen(event, handler) {
  const off = desk.on(event, handler);
  if (typeof off === 'function') subscriptions.push(off);
}

listen('search', ({ q }) => {
  const seq = ++searchSeq;
  const result = search(q || '');
  function complete(rows) {
    if (!unloaded && seq === searchSeq) remember(q || '', rows);
    return rows;
  }
  return Array.isArray(result) ? complete(result) : result.then(complete);
});

// 面板没有搜索项的 copy 字段。仅在点击时复制现有结果，动作中不嵌入原文。
async function panelCopy(act) {
  const [kind, id] = act.split(':');
  let value;
  if (kind === 'recent') value = recent.find(item => String(item.id) === id)?.value;
  if (kind === 'copyport' && watchPorts().some(port => String(port) === id)) value = id;
  if (kind === 'copypid' && watched.some(p => String(p.pid) === id)) value = id;
  if (!value) return;
  const status = { act, text: t('正在复制…', 'Copying…') };
  copyStatus = status;
  drawPanel();
  const result = await runDev(`copy ${encodeArg(value)}`).catch(() => ({ ok: false }));
  if (unloaded || !panelVisible || copyStatus !== status) return;
  status.text = result.ok ? t('已复制', 'Copied') : result.error === 'helper_unavailable'
    ? t('PowerShell 受限', 'PowerShell restricted') : t('复制失败，请重试', 'Copy failed. Retry');
  drawPanel();
}

listen('act', async ({ act }) => {
  if (!act || unloaded) return;
  if (act === 'refreshports') return refreshWatch();
  if (act === 'clearhistory') {
    searchSeq++;
    recent = [];
    drawPanel();
    return;
  }
  if (/^(recent|copyport|copypid):\d+$/.test(act)) return panelCopy(act);

  if (act === 'cancelkill') {
    pendingKill = null;
    lastKillNotice = '';
    drawPanel();
    return;
  }

  if (act.startsWith('armkill:')) {
    if (!isKillAllowed()) {
      clearKillState();
      lastKillNotice = t('已关闭结束进程功能，操作已取消', 'Process termination disabled; cancelled');
      drawPanel();
      return;
    }
    pruneArmedCandidates();
    const token = act.slice(8);
    const cand = armedCandidates[token];
    if (!cand) {
      lastKillNotice = t('该进程条目已过期，请重新搜索 kill 目标', 'Target expired; search kill target again');
      pendingKill = null;
      drawPanel();
      desk.open(':plugin:dev-search');
      return;
    }
    delete armedCandidates[token];
    pendingKill = { ...cand, expiresAt: Date.now() + 30000 };
    lastKillNotice = '';
    drawPanel();
    desk.open(':plugin:dev-search');
    return;
  }

  if (act.startsWith('confirmkill:')) {
    if (!isKillAllowed()) {
      clearKillState();
      lastKillNotice = t('已关闭结束进程功能，操作已取消', 'Process termination disabled; cancelled');
      drawPanel();
      return;
    }
    const token = act.slice(12);
    if (!pendingKill || pendingKill.token !== token || pendingKill.expiresAt <= Date.now()) {
      pendingKill = null;
      lastKillNotice = t('确认已过期，请重新搜索 kill 目标', 'Confirmation expired; search kill target again');
      drawPanel();
      return;
    }
    const target = pendingKill;
    pendingKill = null;
    drawPanel();

    try {
      const res = await runDev(
        `kill ${target.pid} ${target.port} ${target.startTicks} ${encodeArg(target.fullName)}`,
        8
      );
      if (unloaded) return;
      if (res.ok === true) {
        lastKillNotice = t(`已结束进程 ${target.name} (PID ${target.pid} · :${target.port})`, `Terminated ${target.name} (PID ${target.pid} · :${target.port})`);
        drawPanel();
        desk.notify({
          title: t(`已结束进程 ${target.name}`, `Terminated ${target.name}`),
          sub: `PID ${target.pid} · :${target.port}`,
          icon: 'E73E',
        });
      } else {
        const msg = localizeKillError(res.error);
        lastKillNotice = `${target.name} (PID ${target.pid}): ${msg}`;
        drawPanel();
        desk.notify({
          title: t(`结束进程失败 (${target.name})`, `Failed to terminate ${target.name}`),
          sub: msg,
          icon: 'E783',
        });
      }
    } catch {
      if (unloaded) return;
      console.error('dev kill failed');
      lastKillNotice = t(`结束进程失败 (${target.name})`, `Failed to terminate ${target.name}`);
      drawPanel();
      desk.notify({
        title: t(`结束进程失败 (${target.name})`, `Failed to terminate ${target.name}`),
        sub: t('脚本执行异常', 'Helper execution error'),
        icon: 'E783',
      });
    }
  }
});

let portSetting = desk.settings.watch_ports;
listen('set', () => {
  if (!isKillAllowed()) clearKillState();
  if (desk.settings.watch_ports !== portSetting) {
    portSetting = desk.settings.watch_ports;
    watchSeq++;
    watched = [];
    watchLoading = false;
    watchError = t('端口已更改，请刷新', 'Ports changed. Refresh to check them.');
  }
  drawPanel();
});
listen('theme', drawPanel);
listen('show', () => {
  panelVisible = true;
  return refreshWatch();
});
listen('hide', () => {
  panelVisible = false;
  watchSeq++;
  copyStatus = null;
});
listen('unload', () => {
  unloaded = true;
  panelVisible = false;
  clearKillState();
  recent = [];
  copyStatus = null;
  lastKillNotice = '';
  cachedIpsTotal = 0;
  watched = [];
  cachedIps = [];
  for (const key of Object.keys(inFlight)) delete inFlight[key];
  for (const off of subscriptions.splice(0)) off();
});

drawPanel();
