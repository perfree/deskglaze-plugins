// 检查并打包插件。不用装任何依赖：node tools/package.mjs [v1.2.0]
// 只打包 FILES 里列出的文件；加了新文件记得写进来
import fs from 'node:fs';
import path from 'node:path';
import { crc32 } from 'node:zlib';
import { createHash } from 'node:crypto';

const ID = 'sample-weather';
const FILES = ['plugin.ini', 'main.js', 'LICENSE.txt'];
const PICS = ['icon.png', 'preview.jpg', 'preview.png'];

const root = path.resolve(import.meta.dirname, '..'), out = path.join(root, 'dist'), errs = [], bad = (c, m) => { if (c) errs.push(m); };
bad(!/^[a-z0-9][a-z0-9-]{1,31}$/.test(ID), 'ID 用小写字母、数字和连字符，2–32 个字符');
const files = FILES.flatMap(name => {
  const p = path.join(root, name === 'LICENSE.txt' ? 'LICENSE' : name);
  if (!fs.existsSync(p) || !fs.lstatSync(p).isFile()) { errs.push(`没有 ${name}`); return []; }
  bad(!/^(?!\.)[A-Za-z0-9_.-]{1,64}(?<!\.)$/.test(name), `${name}：文件名只能用字母、数字、-、_ 和 .`);
  bad(!/\.(ini|js|ps1|py|lua|txt|json|md|svg|png|jpg|ico|html|css|zip)$/i.test(name), `${name}：不支持这种文件`);
  const data = fs.readFileSync(p);
  return [{ name, data }];
}).sort((a, b) => a.name < b.name ? -1 : 1);
bad(files.length > 20, '最多 20 个文件');
bad(files.reduce((n, f) => n + f.data.length, 0) > 20 << 20, '所有文件加起来超过 20 MB');
const rawIni = files.find(f => f.name === 'plugin.ini')?.data;
let ini = '';
if (rawIni) {
  try { ini = new TextDecoder('utf-8', { fatal: true }).decode(rawIni); } catch { errs.push('plugin.ini 必须是 UTF-8 编码'); }
}
const get = k => ini.replace(/^\ufeff/, '').split(/\r?\n/).find(l => l.startsWith(k + '='))?.slice(k.length + 1).trim() ?? '';
for (const k of ['name', 'desc', 'author', 'version', 'api']) bad(!get(k), `plugin.ini 缺少 ${k}=`);
if (get('provides') || /^(command|instance|contribute|background|isolate)(\.\w+)?=/m.test(ini)) {
  bad(Number(get('api')) < 10, '公共扩展需 api=10');
}
if (get('provides')) {
  bad(get('provides') !== 'island-host', '未知的灵动岛提供者类型');
  bad(get('js') && !get('permissions').split(',').map(p => p.trim()).includes('island'), 'JS 提供者需要 island 权限');
}
const v = get('version');
bad(!/^(0|[1-9]\d{0,5})(\.(0|[1-9]\d{0,5})){2}$/.test(v), 'version 要写成 1.2.0 这样的三段');
bad(process.argv[2] && process.argv[2] !== `v${v}`, `标签 ${process.argv[2]} 与 version=${v} 不一致`);
bad(get('js') && !files.some(f => f.name === get('js')), `js=${get('js')} 不在 FILES 里`);
bad(get('icons') && !get('icons').includes('{@') && !files.some(f => f.name === get('icons')), `icons=${get('icons')} 不在 FILES 里`);
const BAD_PROSE = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/;
const iniLines = ini.replace(/^\ufeff/, '').split(/\r?\n/).filter(l => !l.startsWith('#') && l.includes('=')).map(l => {
  const i = l.indexOf('='), [k, ...c] = l.slice(0, i).trim().split('.'), raw = l.slice(i + 1);
  return { k, lang: c.join('.'), v: raw.trim(), raw, dot: c.length > 0 };
});
for (const [k, maxLines, maxZh, maxEn] of [['about', 8, 200, 360], ['note', 6, 160, 280], ['news', 6, 160, 280]]) {
  const zh = [], en = [];
  for (const line of iniLines) {
    if (line.k !== k) continue;
    if ((!line.dot && line.lang === '') || line.lang === 'zh') zh.push(line);
    else if (line.lang === 'en') en.push(line);
    else errs.push(`${k}.${line.lang}= 不支持该语言后缀，只能省略后缀或使用 .zh、.en`);
  }
  bad(zh.some(l => BAD_PROSE.test(l.raw)), `${k}= 不能包含控制字符或双向文本控制符`);
  bad(en.some(l => BAD_PROSE.test(l.raw)), `${k}.en= 不能包含控制字符或双向文本控制符`);
  bad(zh.some(l => !l.v), `${k}= 不能为空`);
  bad(en.some(l => !l.v), `${k}.en= 不能为空`);
  bad(en.length && !zh.length, `写了 ${k}.en= 也要写中文的 ${k}= 或 ${k}.zh=`);
  bad(zh.length > maxLines, `${k}= 最多写 ${maxLines} 行`);
  bad(en.length > maxLines, `${k}.en= 最多写 ${maxLines} 行`);
  bad(zh.some(l => [...l.v].length > maxZh), `${k}= 每行最多 ${maxZh} 个字`);
  bad(en.some(l => [...l.v].length > maxEn), `${k}.en= 每行最多 ${maxEn} 个字符`);
}
if (errs.length) { console.error(errs.map(e => '✗ ' + e).join('\n')); process.exit(1); }

// 不压缩、时间固定：同样的内容打出来一字不差
const body = [], dir = [];
let at = 0;
for (const { name, data } of files) {
  const n = Buffer.from(name), h = Buffer.alloc(26), t = Buffer.alloc(14);
  h.writeUInt16LE(20, 0); h.writeUInt16LE(0x800, 2); h.writeUInt16LE(0x21, 8); h.writeUInt32LE(crc32(data), 10); h.writeUInt32LE(data.length, 14); h.writeUInt32LE(data.length, 18); h.writeUInt16LE(n.length, 22);
  t.writeUInt32LE(at, 10);
  body.push(Buffer.from('PK\x03\x04', 'latin1'), h, n, data);
  dir.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), h, t, n);
  at += 30 + n.length + data.length;
}
const d = Buffer.concat(dir), e = Buffer.alloc(22);
e.write('PK\x05\x06', 'latin1'); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(d.length, 12); e.writeUInt32LE(at, 16);

fs.mkdirSync(out, { recursive: true });
const made = [[`${ID}-${v}.zip`, Buffer.concat([...body, d, e])], ...PICS.filter(p => fs.existsSync(path.join(root, p))).map(p => [p, fs.readFileSync(path.join(root, p))])];
const sums = made.map(([n, b]) => { fs.writeFileSync(path.join(out, n), b); return `${createHash('sha256').update(b).digest('hex')}  ${n}\n`; }).join('');
fs.writeFileSync(path.join(out, 'SHA256SUMS'), sums);
console.log(sums + `✓ 已放到 dist/`);
