// 校验 plugins/ 下的所有插件，并生成清单 index.txt
//   node tools/index.mjs            只校验
//   node tools/index.mjs <提交号>    校验并写出 index.txt，文件地址固定到这个提交
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const root = path.resolve(import.meta.dirname, '..'), dir = path.join(root, 'plugins');
// 主程序自带的插件，不能重名
const BUNDLED = ['sysmon', 'netspeed', 'disk', 'links', 'music', 'lyrics', 'island', 'dock-clock', 'dock-cpu', 'dock-music'];
const NAME = /^(?!\.)[A-Za-z0-9_.-]{1,64}(?<!\.)$/, ID = /^[a-z0-9][a-z0-9-]{1,31}$/;
const EXT = ['.ini', '.ps1', '.py', '.js', '.lua', '.txt', '.json', '.md', '.svg', '.png', '.ico'];
const MAX_FILE = 256 * 1024, MAX_FILES = 20;

const errs = [], out = [];
for (const id of fs.readdirSync(dir).sort()) {
  const bad = m => errs.push(`plugins/${id}: ${m}`), d = path.join(dir, id);
  if (!fs.lstatSync(d).isDirectory()) { bad('plugins/ 里只能放文件夹'); continue; }
  if (!ID.test(id)) bad('文件夹名只能用小写字母、数字和连字符，2–32 个字符');
  if (BUNDLED.includes(id)) bad('与主程序自带的插件重名');
  const names = fs.readdirSync(d).sort();
  if (!names.includes('plugin.ini')) { bad('缺少 plugin.ini'); continue; }
  if (names.length > MAX_FILES) bad(`最多 ${MAX_FILES} 个文件`);

  const files = [];
  for (const f of names) {
    const p = path.join(d, f), st = fs.lstatSync(p);
    if (!st.isFile()) { bad(`${f}：只能是普通文件，不支持子文件夹和链接`); continue; }
    if (!NAME.test(f)) bad(`${f}：文件名只能用字母、数字、-、_ 和 .`);
    if (!EXT.includes(path.extname(f).toLowerCase())) bad(`${f}：不支持这种文件，可用 ${EXT.join(' ')}`);
    if (st.size > MAX_FILE) bad(`${f}：超过 256 KB`);
    const b = fs.readFileSync(p);
    files.push(`file=${f}|${createHash('sha256').update(b).digest('hex')}|${b.length}`);
  }

  const raw = fs.readFileSync(path.join(d, 'plugin.ini'));
  let ini = '';
  try { ini = new TextDecoder('utf-8', { fatal: true }).decode(raw); } catch { bad('plugin.ini 必须是 UTF-8 编码'); continue; }
  const get = k => ini.split(/\r?\n/).find(l => l.startsWith(k + '='))?.slice(k.length + 1).trim() ?? '';
  for (const k of ['name', 'desc', 'author']) if (!get(k)) bad(`plugin.ini 缺少 ${k}=`);
  if ([...get('name')].length > 24) bad('name 最多 24 个字');
  if ([...get('desc')].length > 40) bad('desc 最多 40 个字');
  if (!get('text') && !get('run')) bad('plugin.ini 至少要有 text= 或 run=');
  out.push(`[${id}]`, `name=${get('name')}`, `desc=${get('desc')}`, `author=${get('author')}`, ...(get('run') ? ['run=1'] : []), ...files, '');
}
if (errs.length) { console.error(errs.map(e => '✗ ' + e).join('\n')); process.exit(1); }
const n = out.filter(l => l.startsWith('[')).length;
console.log(`✓ ${n} 个插件全部通过`);
const ref = process.argv[2];
if (ref) {
  if (!NAME.test(ref)) throw new Error('提交号格式不对');
  fs.writeFileSync(path.join(root, 'index.txt'), ['# 自动生成，不要手改', `ref=${ref}`, '', ...out].join('\n'));
  console.log('已写出 index.txt');
}
