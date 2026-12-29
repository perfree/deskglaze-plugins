// 校验 plugins/ 下的所有插件，并生成清单 index.txt。有大文件的写进 index-more.txt，只有新商店读
//   node tools/index.mjs            只校验
//   node tools/index.mjs <提交号>    校验并写出 index.txt，文件地址固定到这个提交
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { LIMIT, PERMS, extensions, icons, ini as linesOf, proseErrors } from './lib/plugin.mjs';
import { kind as renamed } from './lib/util.mjs';

const root = path.resolve(import.meta.dirname, '..'), dir = path.join(root, 'plugins');
const NAME = /^(?!\.)[A-Za-z0-9_.-]{1,64}(?<!\.)$/, ID = /^[a-z0-9][a-z0-9-]{1,31}$/;
const EXT = ['.jpg', '.ini', '.ps1', '.py', '.js', '.lua', '.txt', '.json', '.md', '.svg', '.png', '.html', '.css', '.ico', '.zip'];
// index.txt 里不能有更大的：DeskGlaze 0.2.2 及更早的版本遇到了，整个商店都打不开。这样的插件写进 index-more.txt
const MAX_FILE = 1024 * 1024, MAX_FILES = 20;

// 商店图片：图标正方形，预览图 2:1
const PICS = { 'icon.png': ['icon', 64 * 1024, (w, h) => w === h && w >= 128 && w <= 512, '正方形，边长 128–512'], 'preview.png': ['preview', 400 * 1024, (w, h) => w === h * 2 && w >= 480 && w <= 1440, '宽高比 2:1，宽 480–1440'] };
PICS['preview.jpg'] = PICS['preview.png'];
// 从文件头读宽高，同时确认内容确实是图片
function dims(b) {
  if (b.length > 24 && b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return ['.png', b.readUInt32BE(16), b.readUInt32BE(20)];
  if (b[0] === 0xFF && b[1] === 0xD8) for (let i = 2; i + 9 < b.length && b[i] === 0xFF;) { const m = b[i + 1]; if (m >= 0xC0 && m <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(m)) return ['.jpg', b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]; i += 2 + b.readUInt16BE(i + 2); }
  return null;
}

// 商店里的分类，写在 tags.txt 里：[中文名, 英文名]
const tags = fs.readFileSync(path.join(root, 'tags.txt'), 'utf8').split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#')).map(l => l.split('=').map(s => s.trim()));
const TAGS = tags.map(t => t[0]);
// 维护者另外指定的分类，写在 kinds.txt 里
const kindFile = path.join(root, 'kinds.txt');
const kinds = new Map((fs.existsSync(kindFile) ? fs.readFileSync(kindFile, 'utf8') : '').split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#')).map(l => l.split('=').map(s => s.trim())));

// JS 插件能声明的权限

const errs = [], out = [], more = [];
// 程序最多显示 12 个字，名字不能以冒号开头
for (const [zh, en] of tags) if (!zh || !en || [...zh].length > 12 || zh.startsWith(':') || [...en].length > 24) errs.push(`tags.txt: 「${zh}」要写成 中文名 = 英文名，中文最多 12 个字，英文最多 24 个字符`);
if (new Set(TAGS).size !== TAGS.length) errs.push('tags.txt: 有重复的分类');
for (const [id, k] of kinds) if (!fs.existsSync(path.join(dir, id)) || !TAGS.includes(k)) errs.push(`kinds.txt: 「${id} = ${k}」要写成 plugins/ 里的文件夹名 = tags.txt 里的分类`);
if (!TAGS.includes('其他')) errs.push('tags.txt: 要留着「其他」，没写分类的插件归到它');
for (const id of fs.readdirSync(dir).sort()) {
  const bad = m => errs.push(`plugins/${id}: ${m}`), d = path.join(dir, id);
  if (!fs.lstatSync(d).isDirectory()) { bad('plugins/ 里只能放文件夹'); continue; }
  if (!ID.test(id)) bad('文件夹名只能用小写字母、数字和连字符，2–32 个字符');
  const names = fs.readdirSync(d).sort();
  if (!names.includes('plugin.ini')) { bad('缺少 plugin.ini'); continue; }
  if (names.length > MAX_FILES) bad(`最多 ${MAX_FILES} 个文件`);

  const files = [], pics = [], all = [];
  let big = false;
  if (names.includes('preview.png') && names.includes('preview.jpg')) bad('preview.png 和 preview.jpg 只留一个');
  for (const f of names) {
    const p = path.join(d, f), st = fs.lstatSync(p);
    if (!st.isFile()) { bad(`${f}：只能是普通文件，不支持子文件夹和链接`); continue; }
    if (!NAME.test(f)) bad(`${f}：文件名只能用字母、数字、-、_ 和 .`);
    if (!EXT.includes(path.extname(f).toLowerCase())) bad(`${f}：不支持这种文件，可用 ${EXT.join(' ')}`);
    if (st.size > MAX_FILE && !PICS[f]) big = true;
    const b = fs.readFileSync(p); all.push({ name: f, data: b });
    const line = `${f}|${createHash('sha256').update(b).digest('hex')}|${b.length}`;
    const pic = PICS[f];
    if (!pic) { files.push('file=' + line); continue; }
    const [kind, max, fit, want] = pic, d2 = dims(b);
    if (!d2 || d2[0] !== path.extname(f)) bad(`${f}：不是有效的 ${path.extname(f).slice(1)} 图片`);
    else if (!fit(d2[1], d2[2])) bad(`${f}：尺寸应为${want}，现在是 ${d2[1]}×${d2[2]}`);
    if (b.length > max) bad(`${f}：超过 ${max / 1024} KB`);
    pics.push(`${kind}=${line}`);
  }

  if (all.reduce((n, f) => n + (PICS[f.name] ? 0 : f.data.length), 0) > LIMIT.total) bad(`所有文件加起来超过 ${LIMIT.total >> 20} MB`);

  const raw = fs.readFileSync(path.join(d, 'plugin.ini'));
  let ini = '';
  try { ini = new TextDecoder('utf-8', { fatal: true }).decode(raw); } catch { bad('plugin.ini 必须是 UTF-8 编码'); continue; }
  const get = k => ini.split(/\r?\n/).find(l => l.startsWith(k + '='))?.slice(k.length + 1).trim() ?? '';
  for (const k of ['name', 'desc', 'author']) if (!get(k)) bad(`plugin.ini 缺少 ${k}=`);
  if ([...get('name')].length > 24) bad('name 最多 24 个字');
  if ([...get('desc')].length > 40) bad('desc 最多 40 个字');
  // 英文名称和说明可以不写
  if ([...get('name.en')].length > 24) bad('name.en 最多 24 个字符');
  if ([...get('desc.en')].length > 80) bad('desc.en 最多 80 个字符');
  if (get('tag') && !TAGS.includes(renamed(get('tag')))) bad(`tag 只能是 ${TAGS.join('、')} 中的一个`);
  if (get('provides') !== 'island-host' && !['text', 'run', 'js', 'icon', 'cover', 'value', 'ui'].some(get)) bad('plugin.ini 至少要有 text、run、js、icon、cover、value 中的一项');
  if (get('js') && (!get('js').endsWith('.js') || !names.includes(get('js')))) bad(`js=${get('js')}：插件文件夹里没有这个 .js 文件`);
  const api = get('api');
  if (api && !/^[1-9]\d{0,3}$/.test(api)) bad('api 要写整数，如 api=4');
  const fresh = ini.split(/\r?\n/).find(l => /^(js|replaces|control|search|look_\w+)=/.test(l));
  if (fresh && Number(api || 0) < 4) bad(`用了 ${fresh.split('=')[0]}=，要写 api=4`);
  if (/^permissions=.*\b(layer|layout)\b/m.test(ini) && Number(api || 0) < 5) bad('用了 layer 或 layout 权限，要写 api=5');
  if (get('version') && !/^\d+(\.\d+){0,3}$/.test(get('version'))) bad('version 要写成 1.0.0 这样');
  const parsedLines = linesOf(raw);
  proseErrors(parsedLines, bad);
  for (const e of icons(parsedLines, all)) bad(e);
  const perms = get('permissions').split(',').map(p => p.trim()).filter(Boolean), odd = perms.find(p => !PERMS.includes(p));
  if (odd) bad(`permissions 里没有 ${odd}，可用 ${PERMS.join('、')}`);
  if (perms.includes('ipc') && Number(api || 0) < 7) bad('用了 ipc 权限，要写 api=7');
  const legacyIsland = id === 'island' && get('place') === 'island' && !['api','provides','js','run','permissions'].some(get);
  extensions(parsedLines, bad, { legacyIsland });
  if (big && [...get('author')].length > 24) bad('author 最多 24 个字');
  (big ? more : out).push(`[${id}]`, `name=${get('name')}`, `desc=${get('desc')}`, ...['name.en', 'desc.en'].filter(get).map(k => `${k}=${get(k)}`), `author=${get('author')}`, `tag=${kinds.get(id) ?? (renamed(get('tag')) || '其他')}`, ...(get('run') && !get('js') ? ['run=1'] : []), ...['version', 'api'].filter(get).map(k => `${k}=${get(k)}`), ...(perms.length ? [`permissions=${perms.join(',')}`] : []), ...pics, ...files, '');
}
// 商店最上面推荐的插件，由维护者写在 top.txt 里；插件自己不能指定
const topFile = path.join(root, 'top.txt');
const top = fs.existsSync(topFile) ? fs.readFileSync(topFile, 'utf8').split(/\r?\n/).map(l => l.trim()).find(l => l && !l.startsWith('#')) ?? '' : '';
if (top && !out.includes(`[${top}]`)) errs.push(`top.txt: 没有叫 ${top} 的插件`);
if (errs.length) { console.error(errs.map(e => '✗ ' + e).join('\n')); process.exit(1); }
const count = v => v.filter(l => l.startsWith('[')).length;
console.log(`✓ ${count(out) + count(more)} 个插件全部通过${more.length ? `，其中 ${count(more)} 个有大文件，只在新商店里` : ''}`);
const ref = process.argv[2];
if (ref) {
  if (!NAME.test(ref)) throw new Error('提交号格式不对');
  const head = ['# 自动生成，不要手改', `ref=${ref}`, `time=${Math.floor(Date.now() / 1000)}`], big = path.join(root, 'index-more.txt');
  if (more.length) fs.writeFileSync(big, [...head, '', ...more].join('\n')); else fs.rmSync(big, { force: true });
  fs.writeFileSync(path.join(root, 'index.txt'), [...head, ...(top ? [`top=${top}`] : []), ...tags.flatMap(([zh, en]) => [`tag=${zh}`, `tag.en=${en}`]), '', ...out].join('\n'));
  console.log('已写出 index.txt');
}
