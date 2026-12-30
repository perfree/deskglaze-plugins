/// <reference path="./deskglaze.d.ts" />
// DeskGlaze 翻译插件：聚合五家机器翻译接口（百度、有道、阿里云、谷歌、火山引擎）。
// 文本只会发送给当前选中的引擎；Key 由用户在插件设置里填写，只保存在本机 config.ini，插件不上传也不记录。
const zh = desk.lang !== 'en';
const T = (a, b) => (zh ? a : b);

/* ================= 字节、摘要与签名（QuickJS 里没有 crypto，全部用纯 JS 算） ================= */

function utf8(s) {
  const out = [];
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) { c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00); i++; }
    }
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}
function hex(bytes) {
  let s = '';
  for (const b of bytes) s += (b < 16 ? '0' : '') + b.toString(16);
  return s;
}
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function b64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i], b1 = i + 1 < bytes.length ? bytes[i + 1] : 0, b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    s += B64[b0 >> 2] + B64[((b0 & 3) << 4) | (b1 >> 4)];
    s += i + 1 < bytes.length ? B64[((b1 & 15) << 2) | (b2 >> 6)] : '=';
    s += i + 2 < bytes.length ? B64[b2 & 63] : '=';
  }
  return s;
}
function length64(b, n) {
  const hi = Math.floor(n / 0x20000000), lo = (n * 8) >>> 0;
  b.push((hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255);
  b.push((lo >>> 24) & 255, (lo >>> 16) & 255, (lo >>> 8) & 255, lo & 255);
}
function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }
function rotl(x, n) { return (x << n) | (x >>> (32 - n)); }

const MD5_S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
const MD5_K = [];
for (let i = 0; i < 64; i++) MD5_K.push(Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296));
function md5Bytes(bytes) {
  const n = bytes.length;
  const w = [];
  const total = (((n + 8) >> 6) + 1) << 6;
  for (let i = 0; i < (total >> 2); i++) w.push(0);
  for (let i = 0; i < n; i++) w[i >> 2] |= bytes[i] << ((i % 4) * 8);
  w[n >> 2] |= 0x80 << ((n % 4) * 8);
  w[w.length - 2] = (n * 8) >>> 0;
  w[w.length - 1] = Math.floor(n / 0x20000000);
  let a = 0x67452301, b = 0xefcdab89, c = 0x98badcfe, d = 0x10325476;
  for (let i = 0; i < total; i += 64) {
    let A = a, B = b, C = c, D = d;
    for (let j = 0; j < 64; j++) {
      let F, g;
      if (j < 16) { F = (B & C) | (~B & D); g = j; }
      else if (j < 32) { F = (D & B) | (~D & C); g = (5 * j + 1) % 16; }
      else if (j < 48) { F = B ^ C ^ D; g = (3 * j + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * j) % 16; }
      const tmp = D; D = C; C = B;
      const sum = (A + F + MD5_K[j] + w[(i >> 2) + g]) | 0;
      const s = MD5_S[j];
      B = (B + ((sum << s) | (sum >>> (32 - s)))) | 0;
      A = tmp;
    }
    a = (a + A) | 0; b = (b + B) | 0; c = (c + C) | 0; d = (d + D) | 0;
  }
  const out = [];
  for (const v of [a, b, c, d]) for (let i = 0; i < 4; i++) out.push((v >>> (i * 8)) & 255);
  return out;
}

function sha1Bytes(bytes) {
  const n = bytes.length;
  const b = bytes.slice(); b.push(0x80);
  while (b.length % 64 !== 56) b.push(0);
  length64(b, n);
  let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0;
  const w = new Array(80);
  for (let i = 0; i < b.length; i += 64) {
    for (let j = 0; j < 16; j++) w[j] = (b[i + j * 4] << 24) | (b[i + j * 4 + 1] << 16) | (b[i + j * 4 + 2] << 8) | b[i + j * 4 + 3];
    for (let j = 16; j < 80; j++) w[j] = rotl(w[j - 3] ^ w[j - 8] ^ w[j - 14] ^ w[j - 16], 1);
    let a = h0, bb = h1, c = h2, d = h3, e = h4;
    for (let j = 0; j < 80; j++) {
      let f, k;
      if (j < 20) { f = (bb & c) | (~bb & d); k = 0x5a827999; }
      else if (j < 40) { f = bb ^ c ^ d; k = 0x6ed9eba1; }
      else if (j < 60) { f = (bb & c) | (bb & d) | (c & d); k = 0x8f1bbcdc; }
      else { f = bb ^ c ^ d; k = 0xca62c1d6; }
      const t = (rotl(a, 5) + f + e + k + w[j]) | 0;
      e = d; d = c; c = rotl(bb, 30); bb = a; a = t;
    }
    h0 = (h0 + a) | 0; h1 = (h1 + bb) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0; h4 = (h4 + e) | 0;
  }
  const out = [];
  for (const v of [h0, h1, h2, h3, h4]) for (let i = 0; i < 4; i++) out.push((v >>> (24 - i * 8)) & 255);
  return out;
}

const K256 = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
function sha256Bytes(bytes) {
  const n = bytes.length;
  const b = bytes.slice(); b.push(0x80);
  while (b.length % 64 !== 56) b.push(0);
  length64(b, n);
  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const w = new Array(64);
  for (let i = 0; i < b.length; i += 64) {
    for (let j = 0; j < 16; j++) w[j] = (b[i + j * 4] << 24) | (b[i + j * 4 + 1] << 16) | (b[i + j * 4 + 2] << 8) | b[i + j * 4 + 3];
    for (let j = 16; j < 64; j++) {
      const x = w[j - 15], y = w[j - 2];
      const s0 = rotr(x, 7) ^ rotr(x, 18) ^ (x >>> 3);
      const s1 = rotr(y, 17) ^ rotr(y, 19) ^ (y >>> 10);
      w[j] = (w[j - 16] + s0 + w[j - 7] + s1) | 0;
    }
    let a = H[0], bb = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
    for (let j = 0; j < 64; j++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K256[j] + w[j]) | 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & bb) ^ (a & c) ^ (bb & c);
      const t2 = (S0 + maj) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = bb; bb = a; a = (t1 + t2) | 0;
    }
    H[0] = (H[0] + a) | 0; H[1] = (H[1] + bb) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
    H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
  }
  const out = [];
  for (const v of H) for (let i = 0; i < 4; i++) out.push((v >>> (24 - i * 8)) & 255);
  return out;
}

function md5hex(s) { return hex(md5Bytes(utf8(s))); }
function sha1hex(s) { return hex(sha1Bytes(utf8(s))); }
function sha256hex(s) { return hex(sha256Bytes(utf8(s))); }
// HMAC：hash 是 sha1Bytes / sha256Bytes，key、msg 可以是字符串或字节数组
function hmac(hash, key, msg) {
  let k = typeof key === 'string' ? utf8(key) : key.slice();
  const m = typeof msg === 'string' ? utf8(msg) : msg;
  if (k.length > 64) k = hash(k);
  while (k.length < 64) k.push(0);
  const ipad = [], opad = [];
  for (let i = 0; i < 64; i++) { ipad.push(k[i] ^ 0x36); opad.push(k[i] ^ 0x5c); }
  return hash(opad.concat(hash(ipad.concat(m))));
}

/* ================= 语言与引擎 ================= */

const LANGS = [
  ['zh', '中文', 'Chinese'],
  ['en', '英语', 'English'],
  ['ja', '日语', 'Japanese'],
  ['ko', '韩语', 'Korean'],
  ['fr', '法语', 'French'],
  ['de', '德语', 'German'],
  ['es', '西班牙语', 'Spanish'],
  ['ru', '俄语', 'Russian'],
  ['pt', '葡萄牙语', 'Portuguese'],
  ['it', '意大利语', 'Italian'],
];
const LANG_NAME = {};
for (const l of LANGS) LANG_NAME[l[0]] = l;
function langName(code) {
  if (!code || code === 'auto') return T('自动检测', 'Auto detect');
  const l = LANG_NAME[code];
  return l ? (zh ? l[1] : l[2]) : code;
}

// 各家接口的语言代码
const CODE = {
  baidu: { zh: 'zh', en: 'en', ja: 'jp', ko: 'kor', fr: 'fra', de: 'de', es: 'spa', ru: 'ru', pt: 'pt', it: 'it' },
  youdao: { zh: 'zh-CHS', en: 'en', ja: 'ja', ko: 'ko', fr: 'fr', de: 'de', es: 'es', ru: 'ru', pt: 'pt', it: 'it' },
  aliyun: { zh: 'zh', en: 'en', ja: 'ja', ko: 'ko', fr: 'fr', de: 'de', es: 'es', ru: 'ru', pt: 'pt', it: 'it' },
  google: { zh: 'zh-CN', en: 'en', ja: 'ja', ko: 'ko', fr: 'fr', de: 'de', es: 'es', ru: 'ru', pt: 'pt', it: 'it' },
  volc: { zh: 'zh', en: 'en', ja: 'ja', ko: 'ko', fr: 'fr', de: 'de', es: 'es', ru: 'ru', pt: 'pt', it: 'it' },
};

const NAME = {
  baidu: ['百度翻译', 'Baidu'],
  youdao: ['有道翻译', 'Youdao'],
  aliyun: ['阿里云机器翻译', 'Aliyun'],
  google: ['谷歌翻译', 'Google Cloud'],
  volc: ['火山引擎翻译', 'Volcano Engine'],
};
const ORDER = ['baidu', 'youdao', 'aliyun', 'google', 'volc'];
// 每家需要的凭据：[设置键, 中文名, 英文名]
const NEED = {
  baidu: [['baidu_id', 'AppID', 'AppID'], ['baidu_key', '密钥', 'Secret Key']],
  youdao: [['youdao_id', '应用 ID', 'App ID'], ['youdao_key', '应用密钥', 'App Secret']],
  aliyun: [['aliyun_id', 'AccessKey ID', 'AccessKey ID'], ['aliyun_key', 'AccessKey Secret', 'AccessKey Secret']],
  google: [['google_key', 'API Key', 'API Key']],
  volc: [['volc_id', 'AccessKey ID', 'AccessKey ID'], ['volc_key', 'Secret AccessKey', 'Secret AccessKey']],
};
// 单次请求的字数上限（留有余量，超出会自动分段）
const MAX = { baidu: 1500, youdao: 4000, aliyun: 4000, google: 4000, volc: 4000 };

const BAIDU_ERR = { '52001': '请求超时，请重试', '52002': '系统错误，请重试', '52003': 'AppID 未授权或不存在', '54000': '必填参数为空', '54001': '签名错误，请检查密钥', '54003': '访问频率受限', '54004': '账户余额不足', '54005': '长文本请求频繁，请稍后再试', '58000': '客户端 IP 非法', '58001': '译文语言方向不支持', '58002': '服务已关闭', '90107': '认证未通过或未生效' };
const YOUDAO_ERR = { '101': '缺少必填参数', '102': '不支持的语言类型', '103': '翻译文本过长', '108': '应用 ID 无效', '110': '无相关服务的有效应用', '111': '开发者账号无效', '112': '请求服务无效', '113': '文本不能为空', '114': '不支持的传输加密类型', '202': '签名检验失败，请检查应用密钥', '203': '访问 IP 不在白名单', '301': '辞典查询失败', '302': '翻译查询失败', '303': '服务端异常', '401': '账户已欠费', '411': '访问频率受限', '412': '长文本请求频繁' };

function cfg(k) {
  const v = desk.settings[k];
  return v == null ? '' : String(v).trim();
}
function form(o) {
  const parts = [];
  for (const k of Object.keys(o)) parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(o[k]));
  return parts.join('&');
}
function unesc(s) {
  return String(s).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}
async function req(url, opts) {
  const r = await fetch(url, opts || {});
  const txt = await r.text();
  let data = null;
  try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = null; }
  return { ok: r.ok, status: r.status, data: data, txt: txt };
}

/* ================= 各引擎的请求 ================= */

async function baidu(q, from, to) {
  const id = cfg('baidu_id'), key = cfg('baidu_key');
  const salt = String(Date.now());
  const sign = md5hex(id + q + salt + key);
  const body = form({ q: q, from: from === 'auto' ? 'auto' : CODE.baidu[from], to: CODE.baidu[to], appid: id, salt: salt, sign: sign });
  const r = await req('https://fanyi-api.baidu.com/api/trans/vip/translate', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body });
  const d = r.data || {};
  if (d.error_code) throw new Error('百度 ' + d.error_code + '：' + (zh && BAIDU_ERR[d.error_code] ? BAIDU_ERR[d.error_code] : (d.error_msg || '')));
  if (!d.trans_result || !d.trans_result.length) throw new Error(T('百度返回了意外的内容', 'Baidu returned an unexpected response'));
  return d.trans_result.map(x => x.dst).join('\n');
}

async function youdao(q, from, to) {
  const id = cfg('youdao_id'), key = cfg('youdao_key');
  const salt = String(Date.now());
  const curtime = String(Math.floor(Date.now() / 1000));
  const input = q.length <= 20 ? q : q.slice(0, 10) + q.length + q.slice(-10);
  const sign = sha256hex(id + input + salt + curtime + key);
  const body = form({ q: q, from: from === 'auto' ? 'auto' : CODE.youdao[from], to: CODE.youdao[to], appKey: id, salt: salt, sign: sign, signType: 'v3', curtime: curtime });
  const r = await req('https://openapi.youdao.com/api', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body });
  const d = r.data || {};
  if (String(d.errorCode) !== '0') throw new Error('有道 ' + d.errorCode + '：' + (zh && YOUDAO_ERR[d.errorCode] ? YOUDAO_ERR[d.errorCode] : ''));
  if (!d.translation || !d.translation.length) throw new Error(T('有道返回了意外的内容', 'Youdao returned an unexpected response'));
  return d.translation.join('\n');
}

async function aliyun(q, from, to) {
  const id = cfg('aliyun_id'), key = cfg('aliyun_key');
  const pe = v => encodeURIComponent(v).replace(/\+/g, '%20').replace(/\*/g, '%2A').replace(/%7E/g, '~');
  const params = {
    Action: 'TranslateGeneral',
    Version: '2018-10-12',
    Format: 'JSON',
    AccessKeyId: id,
    SignatureMethod: 'HMAC-SHA1',
    Timestamp: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
    SignatureVersion: '1.0',
    SignatureNonce: String(Date.now()) + String(Math.floor(Math.random() * 1e6)),
    SourceText: q,
    SourceLanguage: from === 'auto' ? 'auto' : CODE.aliyun[from],
    TargetLanguage: CODE.aliyun[to],
    Scene: 'general',
  };
  const canon = Object.keys(params).sort().map(k => pe(k) + '=' + pe(params[k])).join('&');
  const sts = 'POST&' + pe('/') + '&' + pe(canon);
  const sig = b64(hmac(sha1Bytes, key + '&', sts));
  const body = canon + '&Signature=' + pe(sig);
  const r = await req('https://mt.cn-hangzhou.aliyuncs.com/', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body });
  const d = r.data || {};
  if (d.Code !== '200') throw new Error('阿里云 ' + (d.Code || r.status) + '：' + (d.Message || ''));
  const out = d.Data && d.Data.Translated;
  if (typeof out !== 'string') throw new Error(T('阿里云没有返回译文', 'Aliyun returned no translation'));
  return out;
}

async function google(q, from, to) {
  const key = cfg('google_key');
  const body = { q: q, target: CODE.google[to], format: 'text' };
  if (from !== 'auto') body.source = CODE.google[from];
  const r = await req('https://translation.googleapis.com/language/translate/v2?key=' + encodeURIComponent(key), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const d = r.data;
  if (!r.ok || !d || d.error) throw new Error('谷歌：' + ((d && d.error && d.error.message) || ('HTTP ' + r.status)));
  const list = d.data && d.data.translations;
  if (!list || !list.length) throw new Error(T('谷歌返回了意外的内容', 'Google returned an unexpected response'));
  return unesc(list[0].translatedText);
}

async function volc(q, from, to) {
  const id = cfg('volc_id'), key = cfg('volc_key');
  const host = 'translate.volcengineapi.com';
  const query = 'Action=TranslateText&Version=2020-06-01';
  const body = { TargetLanguage: CODE.volc[to], TextList: [q] };
  if (from !== 'auto') body.SourceLanguage = CODE.volc[from];
  const payload = JSON.stringify(body);
  // 火山引擎 V4 签名（HMAC-SHA256）：规范请求 → 待签字符串 → 逐级派生签名密钥
  const ct = 'application/json';
  const xDate = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const shortDate = xDate.slice(0, 8);
  const payloadHash = sha256hex(payload);
  const signed = 'content-type;host;x-content-sha256;x-date';
  const canonical = 'POST\n/\n' + query + '\ncontent-type:' + ct + '\nhost:' + host + '\nx-content-sha256:' + payloadHash + '\nx-date:' + xDate + '\n\n' + signed + '\n' + payloadHash;
  const scope = shortDate + '/cn-north-1/translate/request';
  const sts = 'HMAC-SHA256\n' + xDate + '\n' + scope + '\n' + sha256hex(canonical);
  const kDate = hmac(sha256Bytes, key, shortDate);
  const kRegion = hmac(sha256Bytes, kDate, 'cn-north-1');
  const kService = hmac(sha256Bytes, kRegion, 'translate');
  const kSigning = hmac(sha256Bytes, kService, 'request');
  const sig = hex(hmac(sha256Bytes, kSigning, sts));
  const r = await req('https://' + host + '/?' + query, {
    method: 'POST',
    headers: {
      'Authorization': 'HMAC-SHA256 Credential=' + id + '/' + scope + ', SignedHeaders=' + signed + ', Signature=' + sig,
      'Content-Type': ct,
      'X-Date': xDate,
      'X-Content-Sha256': payloadHash,
    },
    body: payload,
  });
  const d = r.data || {};
  const meta = d.ResponseMetadata || {};
  if (meta.Error) throw new Error('火山引擎 ' + (meta.Error.Code || '') + '：' + (meta.Error.Message || ''));
  const list = d.TranslationList;
  if (!Array.isArray(list) || !list.length) throw new Error(T('火山引擎返回了意外的内容', 'Volcano Engine returned an unexpected response'));
  if (typeof list[0].Translation !== 'string') throw new Error(T('火山引擎没有返回译文', 'Volcano Engine returned no translation'));
  return list.map(x => x.Translation).join('\n');
}

const RUN = { baidu: baidu, youdao: youdao, aliyun: aliyun, google: google, volc: volc };

/* ================= 翻译入口 ================= */

function missing(p) {
  const list = [];
  for (const n of NEED[p]) if (!cfg(n[0])) list.push(zh ? n[1] : n[2]);
  return list;
}

// 把长文本按段落、句子切成不超过 max 的小段
function splitLong(text, max) {
  const parts = [];
  let buf = '';
  const push = () => { if (buf.trim()) parts.push(buf); buf = ''; };
  for (const para of String(text).split(/\r?\n/)) {
    if (para.length <= max) {
      if (buf && (buf + '\n' + para).length > max) push();
      buf = buf ? buf + '\n' + para : para;
      continue;
    }
    push();
    const sents = para.match(/[^。！？!?.;；\n]+[。！？!?.;；]*/g) || [para];
    let cur = '';
    for (let s of sents) {
      while (s.length > max) {
        if (cur) { parts.push(cur); cur = ''; }
        parts.push(s.slice(0, max));
        s = s.slice(max);
      }
      if (cur && (cur + s).length > max) { parts.push(cur); cur = s; }
      else cur += s;
    }
    if (cur) parts.push(cur);
  }
  push();
  return parts;
}

async function translateAll(q, p, from, to) {
  if (!RUN[p]) throw new Error(T('未知的翻译引擎', 'Unknown engine'));
  const lack = missing(p);
  if (lack.length) throw new Error(T('请先在插件设置里填写' + NAME[p][0] + '的' + lack.join('、'), 'Fill in ' + lack.join(', ') + ' for ' + NAME[p][1] + ' in the plugin settings'));
  if (from !== 'auto' && from === to) return q;
  const max = MAX[p] || 4000;
  const parts = q.length <= max ? [q] : splitLong(q, max);
  if (!parts.length) return '';
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    if (parts.length > 1) {
      try { desk.island({ text: T('翻译中 ', 'Translating ') + (i + 1) + '/' + parts.length, icon: 'E8C1', level: 'active' }); } catch (e) {}
    }
    out.push(await RUN[p](parts[i], from, to));
  }
  return out.join('\n');
}

/* ================= 状态与界面 ================= */

let hist = [];
try { hist = desk.storage.get('hist', []); } catch (e) { hist = []; }
if (!Array.isArray(hist)) hist = [];

const curProv = cfg('provider');
const state = {
  provider: NAME[curProv] ? curProv : (ORDER.find(p => !missing(p).length) || ORDER[0]),
  from: cfg('source') || 'auto',
  to: cfg('target') || 'zh',
  busy: false, q: '', r: '', err: '', ms: 0, tip: '', tipOk: true, hid: '',
  pUsed: '', fromUsed: '', toUsed: '',
};
let seq = 0;
let islTimer = 0;
let tipTimer = 0;

function short(s, n) {
  const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
}
function stamp() {
  const d = new Date(), p2 = n => (n < 10 ? '0' : '') + n;
  return p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes());
}
// 面板里的 text 元素按段落和长度切开，避免单个元素过长
function chunks(text, size) {
  const out = [];
  for (const line of String(text).split(/\r?\n/)) {
    let s = line;
    while (s.length > size) {
      let n = size;
      const c = s.charCodeAt(n - 1);
      if (c >= 0xd800 && c <= 0xdbff) n -= 1;
      const sp = s.lastIndexOf(' ', n);
      if (sp > n * 0.6) n = sp + 1;
      out.push(s.slice(0, n));
      s = s.slice(n);
    }
    if (s.trim()) out.push(s);
  }
  return out;
}

// 只用原生面板：面板带实时输入框，打字即翻译；快捷键打开/收起面板
const HAS_PANEL = true;

function draw() {
  const shown = state.r && state.pUsed ? state.pUsed : state.provider;
  const eng = NAME[shown] || NAME.baidu;
  const ui = [];
  // 顶栏：左边「翻译」，右上角一个 ✕（原生面板的行内辅助按钮，点一下就关面板）；
  // 引擎 / 源 / 目标三个选择器不再各占一整行，压成一行紧凑按钮放在最上面
  ui.push({
    tag: 'row', text: T('翻译', 'Translate'),
    right: eng[zh ? 0 : 1] + (state.r && state.ms && !state.busy ? ' · ' + state.ms + 's' : ''),
    aux_icon: 'E711', aux_act: 'close',
  });
  ui.push({ tag: 'input', text: T('输入或粘贴文字，按回车或点「翻译」', 'Type or paste text, then press Enter or click Translate'), act: 'go' });
  ui.push({ tag: 'button', text: T('翻译', 'Translate'), icon: 'E8C1', act: 'go' });
  ui.push({ tag: 'button', text: T('源 ', 'From ') + langName(state.from), act: 'pick:f' });
  ui.push({ tag: 'button', text: T('目标 ', 'To ') + langName(state.to), act: 'pick:t' });

  if (state.busy) {
    ui.push({ tag: 'text', text: T('翻译中…', 'Translating…'), dim: true });
  } else if (state.err) {
    ui.push({ tag: 'gap' });
    ui.push({ tag: 'text', text: state.err, color: '#FF9F0A', size: 12.5 });
    if (state.q) ui.push({ tag: 'button', text: T('重试', 'Retry'), icon: 'E72C', act: 'retry' });
    ui.push({ tag: 'button', text: T('剪贴板', 'Clipboard'), act: 'clip' });
    ui.push({ tag: 'button', text: T('清空', 'Clear'), icon: 'E74D', act: 'clear' });
  } else if (state.r) {
    ui.push({ tag: 'gap' });
    if (state.q) ui.push({ tag: 'text', text: short(state.q, 300), size: 14, dim: true });
    // 译文用大一号的字，配着加宽的输入框一起变大
    const all = chunks(state.r, 500);
    for (const part of all.slice(0, 80)) ui.push({ tag: 'text', text: part, size: 18 });
    if (all.length > 80) ui.push({ tag: 'text', text: T('内容较长，点「复制译文」取全文', 'Long text. Use Copy to get the whole translation'), dim: true });
    ui.push({ tag: 'button', text: T('复制译文', 'Copy'), icon: 'E8C8', act: 'copy' });
    ui.push({ tag: 'button', text: T('清空', 'Clear'), icon: 'E74D', act: 'clear' });
    if (state.tip) ui.push({ tag: 'text', text: state.tip, color: state.tipOk ? '#30D158' : '#FF9F0A', size: 12 });
  } else {
    ui.push({ tag: 'gap' });
    ui.push({ tag: 'text', text: T('输入或粘贴文字后，按回车或点「翻译」；Esc 先清空输入，再按一次或点右上角 ✕ 收起。也可以点「剪贴板」，或在应用面板输入「fy 文字」。', 'Press Enter or click Translate after typing or pasting. Esc clears the input; press it again or click ✕ at the top right to close. You can also use Clipboard or type "fy text" in app search.'), dim: true, size: 12 });
    ui.push({ tag: 'button', text: T('剪贴板', 'Clipboard'), act: 'clip' });
  }
  if (HAS_PANEL) desk.panel(ui);
}

function openPanel() {
  if (!HAS_PANEL) return;
  try { desk.open(':plugin:' + desk.id); } catch (e) {}
}
// 再开一次就是关：主程序 open_plugin → open_panel → toggle，同一个面板、同一个位置会直接 close_pop()
function closePanel() {
  if (!HAS_PANEL) return;
  try { desk.open(':plugin:' + desk.id); } catch (e) {}
}

async function pick(kind) {
  const items = [{ title: T('自动检测', 'Auto detect'), value: 'auto' }].concat(LANGS.map(l => ({ title: zh ? l[1] : l[2], value: l[0] })));
  const cur = kind === 'f' ? state.from : state.to;
  let v = null;
  try {
    v = await desk.ui.contextMenu(items.map(i => ({ title: (i.value === cur ? '● ' : '') + i.title, value: i.value })));
  } catch (e) { v = null; }
  if (v == null || v === '') return;
  if (kind === 'f') { state.from = v; try { desk.set('source', v); } catch (e) {} }
  else { state.to = v; try { desk.set('target', v); } catch (e) {} }
  draw();
}

function showIsland(text) {
  const s = short(text, 70);
  try { desk.island({ text: s, sub: T('翻译', 'Translate'), icon: 'E8C1', level: 'active' }); } catch (e) { return; }
  if (islTimer) clearTimeout(islTimer);
  islTimer = setTimeout(() => { islTimer = 0; try { desk.island(null); } catch (e) {} }, 7000);
}

// 小提示（复制成功之类）：借用灵动岛一闪而过，不去改按钮文字
function toast(text) {
  try { desk.island({ text: short(text, 40), icon: 'E73E', level: 'active' }); } catch (e) { return; }
  if (islTimer) clearTimeout(islTimer);
  islTimer = setTimeout(() => { islTimer = 0; try { desk.island(null); } catch (e) {} }, 1400);
}

async function copyResult() {
  if (!state.r) return;
  const ok = await writeClip(state.r);
  state.tipOk = ok;
  state.tip = ok ? T('已复制', 'Copied') : T('复制失败', 'Copy failed');
  toast(state.tip);
  draw();
  if (tipTimer) clearTimeout(tipTimer);
  tipTimer = setTimeout(() => { tipTimer = 0; state.tip = ''; draw(); }, 1800);
}

async function run(text, open) {
  text = String(text == null ? '' : text).trim();
  if (!text) return;
  const my = ++seq;
  const p = state.provider, from = state.from, to = state.to;
  state.busy = true; state.err = ''; state.tip = ''; state.q = text; state.hid = '';
  draw();
  if (open) openPanel();
  try { desk.island({ text: T('翻译中…', 'Translating…'), icon: 'E8C1', level: 'active' }); } catch (e) {}
  const t0 = Date.now();
  try {
    const r = await translateAll(text, p, from, to);
    if (my !== seq) return;
    state.r = r; state.busy = false; state.ms = Math.max(0.1, Math.round((Date.now() - t0) / 100) / 10);
    state.pUsed = p; state.fromUsed = from; state.toUsed = to;
    remember(text, r, p, from, to);
    if (cfg('auto_copy') === '1') {
      try { await writeClip(r); } catch (e) {}
    }
    showIsland(r);
  } catch (e) {
    if (my !== seq) return;
    state.busy = false; state.r = ''; state.err = String((e && e.message) || e);
    try { desk.island(null); } catch (e2) {}
  }
  draw();
}

async function fromClipboard(open) {
  let text = '', bad = false;
  try { text = String((await desk.clipboard.readText()) || '').trim(); } catch (e) { bad = true; }
  if (bad || !text) {
    state.busy = false; state.r = '';
    state.err = bad ? T('读取剪贴板失败，请检查剪贴板权限', 'Could not read the clipboard. Check the clipboard permission.') : T('剪贴板是空的', 'Clipboard is empty');
    if (open) openPanel();
    draw();
    return;
  }
  await run(text, open);
}

function remember(text, r, p, from, to) {
  const item = { id: String(Date.now()) + String(Math.floor(Math.random() * 1000)), q: text.slice(0, 4000), r: r.slice(0, 4000), from: from, to: to, p: p, t: stamp() };
  hist = [item].concat(hist.filter(h => !(h.q === item.q && h.p === p && h.to === to))).slice(0, 20);
  state.hid = item.id;
  try { desk.storage.set('hist', hist); } catch (e) {}
}

// PowerShell -EncodedCommand 要 UTF-16LE 的 base64
function utf16b64(s) {
  const bytes = [];
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); bytes.push(c & 255, c >> 8); }
  return b64(bytes);
}

// 写剪贴板：先用插件接口并读回校验，接口失败或没生效时退回 PowerShell Set-Clipboard。
// （有些机器上 desk.clipboard.writeText 会静默失败/不生效，点「复制」就完全没反应。）
async function writeClip(text) {
  text = String(text == null ? '' : text);
  if (!text) return true;
  let wrote = false;
  try { await desk.clipboard.writeText(text); wrote = true; } catch (e) {}
  if (wrote) {
    try {
      const back = String((await desk.clipboard.readText()) || '');
      if (back === text || back.replace(/\r\n/g, '\n') === text.replace(/\r\n/g, '\n')) return true;
    } catch (e) { return true; }
  }
  try {
    const ps = [
      "$ErrorActionPreference = 'SilentlyContinue'",
      "$t = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + b64(utf8(text)) + "'))",
      "Set-Clipboard -Value $t",
    ].join('\n');
    await desk.run('powershell.exe -NoProfile -ExecutionPolicy Bypass -EncodedCommand ' + utf16b64(ps), { timeout: 15 });
    return true;
  } catch (e) { return false; }
}

// 命令：打开/收起输入面板（只保留原生输入面板这一套）
function commandOpen() {
  if (panelOpen) { closePanel(); return; }
  seq++;
  state.q = ''; state.r = ''; state.err = ''; state.tip = ''; state.ms = 0; state.hid = ''; state.busy = false;
  openPanel();
  draw();
}
/* ================= 设置页按引擎精简：只显示当前引擎的凭据项 ================= */

// DeskGlaze 0.2.7 的设置页会把 plugin.ini 里的 set= 全部平铺出来。这里在切换「翻译引擎」后，
// 由同目录 plugin.tpl.txt 重新生成 plugin.ini，只留下选中引擎的凭据字段；主程序监听到 plugin.ini
// 变化会自动重新载入插件并重画设置页，所以设置页上只出现那一家引擎的 AppID / Key。
let pageProv = '';
let pageWant = '';
let pageBusy = false;

function pagePs(id, prov) {
  return [
    "$ErrorActionPreference = 'Stop'",
    "$ProgressPreference = 'SilentlyContinue'",
    "$id = '" + id + "'",
    "$prov = '" + prov + "'",
    "$dir = Join-Path $env:APPDATA ('DeskGlaze\\plugins\\' + $id)",
    "$tpl = Join-Path $dir 'plugin.tpl.txt'",
    "$dst = Join-Path $dir 'plugin.ini'",
    "if (-not (Test-Path -LiteralPath $tpl)) { Write-Output 'NOSRC'; exit 0 }",
    "$lines = [IO.File]::ReadAllLines($tpl, [Text.Encoding]::UTF8)",
    "$out = New-Object System.Collections.ArrayList",
    "$stack = New-Object System.Collections.ArrayList",
    "$all = $true",
    "foreach ($l in $lines) {",
    "  if ($l -match '^\\s*#@if\\s+([a-z0-9_]+)=([a-z0-9_,]+)\\s*$') {",
    "    [void]$stack.Add($all)",
    "    $k = $Matches[1]; $vals = $Matches[2].Split(',')",
    "    if ($k -eq 'provider') { $all = $all -and ($vals -contains $prov) } else { $all = $false }",
    "    continue",
    "  }",
    "  if ($l -match '^\\s*#@endif\\s*$') { if ($stack.Count -gt 0) { $all = $stack[$stack.Count - 1]; $stack.RemoveAt($stack.Count - 1) }; continue }",
    "  if ($all) { [void]$out.Add($l) }",
    "}",
    "$text = ($out -join \"`r`n\") + \"`r`n\"",
    "$old = ''",
    "if (Test-Path -LiteralPath $dst) { $old = [IO.File]::ReadAllText($dst, [Text.Encoding]::UTF8) }",
    "if ($old -ne $text) { [IO.File]::WriteAllText($dst, $text, (New-Object Text.UTF8Encoding($false))); Write-Output 'UPDATED' } else { Write-Output 'SAME' }",
  ].join('\n');
}

// 一次只跑一个 PowerShell，连续切换引擎时只保留最后一次
function pageSync(prov) {
  const p = ORDER.indexOf(prov) >= 0 ? prov : 'baidu';
  pageProv = p;
  pageWant = p;
  if (pageBusy) return;
  pageBusy = true;
  (async () => {
    while (pageWant) {
      const cur = pageWant; pageWant = '';
      try {
        await desk.run('powershell.exe -NoProfile -ExecutionPolicy Bypass -EncodedCommand ' + utf16b64(pagePs(desk.id || 'translate', cur)), { timeout: 20 });
      } catch (e) {}
    }
    pageBusy = false;
  })();
}

/* ================= 事件与命令 ================= */

// 面板输入框不实时翻译：按回车或点「翻译」按钮才发送
function submitTyped(text) {
  text = String(text == null ? '' : text).trim();
  if (!text) { draw(); return; }
  if (text === state.q && (state.busy || (state.r && !state.err))) { if (!state.busy) draw(); return; }
  run(text, false);
}

desk.on('act', async (e) => {
  const act = String((e && e.act) || '');
  const text = e && e.text;
  if (act === 'go') { submitTyped(text); return; }
  if (act === 'clip') { await fromClipboard(false); return; }
  if (act === 'copy') { await copyResult(); return; }
  if (act === 'clear') { seq++; state.q = ''; state.r = ''; state.err = ''; state.tip = ''; state.ms = 0; state.hid = ''; state.busy = false; draw(); return; }
  if (act === 'close') { closePanel(); return; }
  if (act === 'retry') { if (state.q) await run(state.q, false); return; }
  if (act.indexOf('view:') === 0) {
    const h = hist.find(x => x.id === act.slice(5));
    if (h) {
      seq++;
      state.q = h.q; state.r = h.r; state.err = ''; state.tip = ''; state.ms = 0; state.busy = false;
      state.pUsed = h.p; state.fromUsed = h.from; state.toUsed = h.to; state.hid = h.id;
      draw();
    }
    return;
  }
  if (act.indexOf('pick:') === 0) { await pick(act.slice(5)); return; }
});

desk.on('set', () => {
  const p = cfg('provider'), f = cfg('source'), t = cfg('target');
  if (NAME[p]) state.provider = p;
  // 换了引擎：重新生成 plugin.ini，让设置页只留当前引擎的凭据项
  const wantProv = ORDER.indexOf(p) >= 0 ? p : 'baidu';
  if (wantProv !== pageProv) pageSync(wantProv);
  if (f) state.from = f;
  if (t) state.to = t;
  draw();
});

// 面板是否开着（open 是 toggle：已经开着再调一次会把它关掉，所以开之前先看这个）
let panelOpen = false;
desk.on('show', () => { panelOpen = true; draw(); });

// 面板被关掉（右上角 ✕、Esc、失焦、切应用）时别让排队中的输入再去发请求
desk.on('hide', () => { panelOpen = false; if (tipTimer) { clearTimeout(tipTimer); tipTimer = 0; } state.tip = ''; });

desk.on('unload', () => { if (islTimer) clearTimeout(islTimer); if (tipTimer) clearTimeout(tipTimer); });

// 应用面板里输入「fy 文字」直接出译文，回车复制
const cache = new Map();
desk.on('search', async (e) => {
  const text = String((e && e.q) || '').trim();
  if (!text) return [];
  const p = state.provider, from = state.from, to = state.to;
  const key = [p, from, to, text].join('|');
  let r = cache.get(key);
  if (r == null) {
    try {
      r = await translateAll(text, p, from, to);
    } catch (err) {
      return [{ text: T('翻译失败：', 'Translation failed: ') + String((err && err.message) || err), sub: (NAME[p] || NAME.baidu)[zh ? 0 : 1] }];
    }
    if (cache.size > 80) cache.clear();
    cache.set(key, r);
  }
  return [{
    text: short(r, 120),
    sub: T('翻译', 'Translate') + ' · ' + (NAME[p] || NAME.baidu)[zh ? 0 : 1] + ' → ' + langName(to) + ' · ' + T('回车复制', 'Enter to copy'),
    copy: r,
  }];
});

if (desk.commands && desk.commands.register) {
  desk.commands.register('open', { title: T('打开翻译', 'Open translator') }, () => commandOpen());
}

draw();
pageSync(cfg('provider'));
