// 旧商店的清单 index.txt：按所有已发布版本里最严格的规则读，以及导入成新目录的条目
import { execFileSync } from 'node:child_process';
import { NAME, HEX, COMMIT, sha, same } from './util.mjs';
import { LIMIT, describe, ini, picture, proseErrors } from './plugin.mjs';
import { pack } from './zip.mjs';

const MB = 1 << 20;
/** 有一处不合规就抛出。0.2.2 及更早的版本遇到超过 1 MB 的文件会整份不要，所以按 1 MB 卡。
 *  each：单个文件的上限，只有旧程序不读的 index-more.txt 才放宽 */
export function parse(text, each = MB) {
  const no = m => { throw new Error('旧清单不合规：' + m); };
  if (Buffer.byteLength(text) > MB) no('超过 1 MB');
  if (/\r|\ufeff/.test(text)) no('换行要用 LF，不带 BOM');
  const x = { ref: '', time: 0, top: '', kinds: [], list: [] };
  let e;
  for (const l of text.split('\n').map(s => s.trim()).filter(l => l && !l.startsWith('#'))) {
    const h = l.match(/^\[(.+)\]$/);
    if (h) { if (!NAME.test(h[1]) || x.list.some(p => p.id === h[1])) no(`插件名 ${h[1]} 不对或重复`); x.list.push(e = { id: h[1], files: [], icon: null, preview: null, v: {} }); continue; }
    const i = l.indexOf('='), k = l.slice(0, i), v = l.slice(i + 1);
    if (i < 1) no(`看不懂「${l.slice(0, 40)}」`);
    if (!e) { if (k === 'ref') x.ref = v; else if (k === 'time') x.time = Number(v); else if (k === 'top') x.top = v; else if (k === 'tag') x.kinds.push({ name: v }); else if (k === 'tag.en') x.kinds.at(-1).en = v; continue; }
    if (!['file', 'icon', 'preview'].includes(k)) { e.v[k] = v; continue; }
    const [name, sum, size, ...more] = v.split('|');
    if (more.length || !NAME.test(name) || !HEX.test(sum ?? '') || !/^\d+$/.test(size ?? '') || Number(size) > each) no(`${e.id} 的 ${k}=${name}`);
    const f = { name, size: Number(size), sha256: sum };
    if (k === 'file') e.files.push(f); else { if (!/\.(png|jpg)$/.test(name)) no(`${e.id} 的图片 ${name}`); e[k] = f; }
  }
  if (!COMMIT.test(x.ref) || !Number.isSafeInteger(x.time) || x.time < 1) no('ref 或 time');
  if (!x.list.length) no('没有插件');
  for (const e of x.list) if (e.files.length < 1 || e.files.length > 20 || !e.files.some(f => f.name === 'plugin.ini') || new Set(e.files.map(f => f.name)).size !== e.files.length) no(`${e.id} 的文件`);
  if (x.top && !x.list.some(e => e.id === x.top)) no(`推荐的 ${x.top} 不在清单里`);
  return x;
}

/** 从 Git 对象库取某个提交里的文件，不看工作区。一个提交的内容不会变，整批取一次就够 */
export function fromGit(dir) {
  const git = (args, input) => execFileSync('git', ['-C', dir, ...args], { input, maxBuffer: 256 << 20, stdio: ['pipe', 'pipe', 'ignore'] }), seen = new Map();
  const all = ref => {
    const m = new Map(), v = git(['ls-tree', '-r', '-z', ref, 'plugins/']).toString('utf8').split('\0').filter(Boolean).map(l => l.match(/^\d+ blob ([0-9a-f]+)\t(.+)$/s)).filter(Boolean), b = git(['cat-file', '--batch'], v.map(x => x[1] + '\n').join(''));
    let at = 0;
    for (const [, , path] of v) { const e = b.indexOf(10, at), n = Number(b.subarray(at, e).toString().split(' ')[2]); m.set(path, b.subarray(e + 1, e + 1 + n)); at = e + n + 2; }
    return m;
  };
  return (ref, path) => {
    if (!seen.has(ref)) try { seen.set(ref, all(ref)); } catch { seen.set(ref, new Map()); }
    const b = seen.get(ref).get(path);
    if (!b) throw new Error(`本地没有 ${ref.slice(0, 12)}:${path}。浅克隆缺少历史时先运行 git fetch --unshallow`);
    return b;
  };
}

/** 逐个核对清单里的文件。返回 { 数量, 不符的 }，以及取到的内容 */
export function verify(x, read) {
  const bad = [], blobs = new Map();
  let n = 0;
  for (const e of x.list) for (const f of [...e.files, e.icon, e.preview].filter(Boolean)) {
    n++;
    try { const b = read(x.ref, `plugins/${e.id}/${f.name}`); if (b.length !== f.size || sha(b) !== f.sha256) bad.push(`${e.id}/${f.name} 与清单不符`); else blobs.set(`${e.id}/${f.name}`, b); } catch (err) { bad.push(err.message); }
  }
  return { n, bad, blobs };
}

/** 旧清单 → 新目录的条目。old：上一轮的条目，内容没变的沿用原来的提交号和包，不会让用户看到假的更新
 *  返回 { plugins: { id: { meta, release } }, blobs: Map(CNB 上的 标签/文件名 → 内容) } */
export function load(text, read, old = {}, each = MB) {
  const x = parse(text, each), { n, bad, blobs: raw } = verify(x, read);
  if (bad.length) throw new Error('旧清单的文件对不上：\n' + bad.join('\n'));
  const plugins = {}, blobs = new Map();
  for (const e of x.list) {
    const lines = ini(raw.get(`${e.id}/plugin.ini`)), d = describe(lines), was = old[e.id];
    const proseBad = [];
    proseErrors(lines, m => proseBad.push(m));
    if (proseBad.length) throw new Error(`${e.id} 的 plugin.ini 不合规：${proseBad.join('；')}`);
    const keep = was && same([was.files, was.icon, was.preview], [e.files, e.icon, e.preview]), ref = keep ? was.source.ref : x.ref;
    const zip = pack(e.files.map(f => ({ name: f.name, data: raw.get(`${e.id}/${f.name}`) })));
    const tag = `legacy-${e.id}-${ref}`, name = `${e.id}-${ref}.zip`;
    for (const k of ['icon', 'preview']) if (e[k] && picture(k, e[k].name, raw.get(`${e.id}/${e[k].name}`))) throw new Error(`${e.id} 的 ${e[k].name} 不合规`);
    plugins[e.id] = {
      meta: { name: { zh: e.v.name, ...(e.v['name.en'] ? { en: e.v['name.en'] } : {}) }, desc: { zh: e.v.desc, ...(e.v['desc.en'] ? { en: e.v['desc.en'] } : {}) }, ...(d.about ? { about: d.about } : {}), ...(d.notes ? { notes: d.notes } : {}), author: e.v.author, category: e.v.tag },
      release: { version: e.v.version ?? null, source: { type: 'legacy', repo: 'perfree/deskglaze-plugins', ref }, api: Number(e.v.api ?? 0), minApp: null, permissions: d.permissions, capabilities: d.capabilities, ...(d.news ? { news: d.news } : {}), package: { name, size: zip.length, sha256: sha(zip) }, files: e.files, icon: e.icon, preview: e.preview },
    };
    blobs.set(`${tag}/${name}`, zip);
    for (const k of ['icon', 'preview']) if (e[k]) blobs.set(`${tag}/${e[k].name}`, raw.get(`${e.id}/${e[k].name}`));
  }
  return { index: x, count: n, plugins, blobs };
}
