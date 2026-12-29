// 静态检查一个插件：读清单、推导它能做什么。只读文字，从不运行插件里的任何东西。
// 两个商店共用权限和扩展声明校验。独立作者安装包还检查文件、版本和执行入口。
import path from 'node:path';
import { NAME, ver } from './util.mjs';
import { unpack } from './zip.mjs';

const NEW_PERMS = ['bus', 'audio', 'clipboard', 'apps', 'files', 'wallpaper', 'island', 'notifications', 'manage', 'devices'];
export const PERMS = ['net', 'run', 'window', 'media', 'layer', 'layout', 'ipc', ...NEW_PERMS];
/** 能力，按这个先后写进清单 */
export const CAPS = ['js', 'run', 'external-open', 'control', 'replaces', 'search', 'theme', 'slot', 'icons'];
/** 与主程序的 catalog.rs 相同。单个文件不另外限制，只看总共多少 */
export const LIMIT = { zip: 24 << 20, total: 20 << 20, most: 20 };
/** 图标压缩包解开后的上限，与主程序的 iconset.rs 相同 */
const ICONS = { total: 128 << 20, most: 8192 }, IMAGE = /\.(png|jpe?g|webp|bmp|ico)$/i;
const EXT = ['.jpg', '.ini', '.ps1', '.py', '.js', '.lua', '.txt', '.json', '.md', '.svg', '.png', '.html', '.css', '.ico'];
/** Windows 把这些当设备，不管后面跟什么扩展名 */
const DEVICE = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;
/** 决定插件能做什么的键：写两遍或按语言分开写，不同版本的程序可能读出不同的结果 */
const ONCE = ['version', 'api', 'js', 'run', 'permissions', 'slot', 'place', 'panel', 'control', 'replaces', 'search', 'timeout', 'memory', 'icons'];

/** 图片的 [扩展名, 宽, 高] */
export function dims(b) {
  if (b.length > 24 && b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return ['.png', b.readUInt32BE(16), b.readUInt32BE(20)];
  if (b[0] === 0xFF && b[1] === 0xD8) for (let i = 2; i + 9 < b.length && b[i] === 0xFF;) { const m = b[i + 1]; if (m >= 0xC0 && m <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(m)) return ['.jpg', b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]; i += 2 + b.readUInt16BE(i + 2); }
  return null;
}
/** 商店图片有什么问题；没有返回空 */
export function picture(kind, name, b) {
  const d = dims(b);
  if (!d || d[0] !== path.extname(name)) return `${name} 不是有效的图片`;
  const [, w, h] = d;
  if (kind === 'icon' ? !(w === h && w >= 128 && w <= 512) : !(w === h * 2 && w >= 480 && w <= 1440)) return `${name} 尺寸不对：${w}×${h}`;
  return b.length > (kind === 'icon' ? 64 : 400) * 1024 ? `${name} 太大` : '';
}

/** 图标包有什么问题。files：[{ name, data }]。压缩包只能是 icons= 写的那个，里面只能有图片 */
export function icons(lines, files) {
  const errs = [], of = k => lines.filter(l => l.k === k && l.v), zips = of('icons').map(l => l.v), pairs = [...of('icon_app'), ...of('icon_sys')];
  // 写了 {@设置} 的，用哪个由用户选
  const free = zips.some(z => z.includes('{@')), inside = new Set(files.map(f => f.name.toLowerCase()));
  for (const z of zips) if (!z.includes('{@') && !(z.toLowerCase().endsWith('.zip') && files.some(f => f.name === z))) errs.push(`icons=${z}：没有这个 .zip 文件`);
  for (const f of files.filter(f => f.name.toLowerCase().endsWith('.zip'))) {
    if (!free && !zips.includes(f.name)) { errs.push(`${f.name}：不收压缩包，只有 icons= 写的图标包可以`); continue; }
    try {
      for (const { name } of unpack(f.data, ICONS)) { if (IMAGE.test(name)) inside.add(name.split('/').at(-1).toLowerCase()); else errs.push(`${f.name} 里只能放图片：${name}`); }
    } catch (e) { errs.push(`${f.name}：${e.message}`); }
  }
  for (const l of pairs) {
    const i = l.v.lastIndexOf('|'), n = l.v.slice(i + 1).trim();
    if (i < 1 || !IMAGE.test(n)) errs.push(`${l.k}=${l.v}：要写成 名字 | 图片`); else if (!n.includes('{@') && !inside.has(n.toLowerCase())) errs.push(`${l.k} 用到的 ${n} 不存在`);
  }
  if ((zips.length || pairs.length) && !(Number(lines.find(l => l.k === 'api')?.v) >= 6)) errs.push('用了 icons=、icon_app= 或 icon_sys=，要写 api=6');
  return errs.slice(0, 8);
}

/** 清单的每一行：{ k 键, lang 语言, v 值, raw 原始值, dot 键中是否有点号 }，规则与 plugin.rs 的 parse_in 相同 */
export function ini(b) {
  const s = new TextDecoder('utf-8', { fatal: true }).decode(b);
  return s.replace(/^\ufeff/, '').split(/\r?\n/).filter(l => !l.startsWith('#') && l.includes('=')).map(l => {
    const i = l.indexOf('='), [k, ...c] = l.slice(0, i).trim().split('.'), raw = l.slice(i + 1);
    return { k, lang: c.join('.'), v: raw.trim(), raw, dot: c.length > 0 };
  });
}
const perms = s => PERMS.filter(p => s.split(',').map(x => x.trim()).includes(p));
const PROSE = [
  ['about', 8, 200, 360],
  ['note', 6, 160, 280],
  ['news', 6, 160, 280],
];
const BAD_PROSE = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/;
const BAD_PROSE_G = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/g;
const cleanProse = s => s.replace(BAD_PROSE_G, '').trim();

/** 校验简介、备注与更新说明。返回按原顺序分组的行，供 describe 提取。 */
export function proseErrors(lines, bad) {
  const groups = {};
  for (const [k, maxLines, maxZh, maxEn] of PROSE) {
    const zh = [], en = [];
    for (const line of lines) {
      if (line.k !== k) continue;
      if ((!line.dot && line.lang === '') || line.lang === 'zh') zh.push(line);
      else if (line.lang === 'en') en.push(line);
      else bad(`${k}.${line.lang}= 不支持该语言后缀，只能省略后缀或使用 .zh、.en`);
    }
    groups[k] = { zh, en };
    if (zh.some(l => BAD_PROSE.test(l.raw ?? l.v))) bad(`${k}= 不能包含控制字符或双向文本控制符`);
    if (en.some(l => BAD_PROSE.test(l.raw ?? l.v))) bad(`${k}.en= 不能包含控制字符或双向文本控制符`);
    if (zh.some(l => !cleanProse(l.v))) bad(`${k}= 不能为空`);
    if (en.some(l => !cleanProse(l.v))) bad(`${k}.en= 不能为空`);
    if (en.length && !zh.length) bad(`写了 ${k}.en= 也要写中文的 ${k}= 或 ${k}.zh=`);
    if (zh.length > maxLines) bad(`${k}= 最多写 ${maxLines} 行`);
    if (en.length > maxLines) bad(`${k}.en= 最多写 ${maxLines} 行`);
    if (zh.some(l => [...cleanProse(l.v)].length > maxZh)) bad(`${k}= 每行最多 ${maxZh} 个字`);
    if (en.some(l => [...cleanProse(l.v)].length > maxEn)) bad(`${k}.en= 每行最多 ${maxEn} 个字符`);
  }
  return groups;
}

/** 名称、说明、简介、备注、更新内容、作者、版本、能力版本、权限、能力 */
export function describe(lines, bad = m => { throw new Error(m); }) {
  const get = (k, lang = '') => lines.find(l => l.k === k && l.lang === lang)?.v ?? '';
  const has = k => lines.some(l => l.k === k && l.v && l.v !== '0');
  const groups = proseErrors(lines, bad);
  const list = rows => rows.map(l => cleanProse(l.v)).filter(Boolean);
  const prose = k => {
    const zh = list(groups[k].zh), en = list(groups[k].en);
    return zh.length ? { zh, ...(en.length ? { en } : {}) } : null;
  };
  // 网址、系统设置页和内置命令之外的都算打开程序；里面有变量的说不准，也算
  const opens = lines.filter(l => ['menu', 'ui', 'island'].includes(l.k)).flatMap(l => [...l.v.matchAll(/(?:^|[\s|])open=("[^"]*"|\S+)/g)].map(m => m[1].replace(/"/g, '')));
  const risky = opens.filter(o => o && !/^(https?:\/\/|ms-settings:|:)/i.test(o));
  const on = { js: has('js'), run: has('run'), 'external-open': risky.length > 0, control: has('control') || lines.some(l => l.k === 'contribute' && l.v.startsWith('control:')), replaces: has('replaces'), search: has('search'), theme: lines.some(l => l.k.startsWith('look_')), slot: has('slot'), icons: ['icons', 'icon_app', 'icon_sys'].some(has) };
  const t = k => ({ zh: get(k), ...(get(k, 'en') ? { en: get(k, 'en') } : {}) });
  return { name: t('name'), desc: t('desc'), about: prose('about'), notes: prose('note'), news: prose('news'), author: get('author'), tag: get('tag'), version: get('version'), api: /^\d{1,4}$/.test(get('api')) ? Number(get('api')) : 0, permissions: perms(get('permissions')), capabilities: CAPS.filter(c => on[c]), entry: { js: get('js'), run: get('run') }, risky };
}

/** 目录插件、独立作者安装包共用 API 10 规则。 */
export function extensions(lines, bad, { legacyIsland = false } = {}) {
  const get = key => lines.find(l => l.k === key && !l.lang)?.v || '';
  const perms = get('permissions').split(',').map(p => p.trim());
  const provider = get('provides') === 'island-host';
  const single = ['provides', 'background', 'isolate'];
  const keys = [...single, 'instance', 'command', 'contribute'];
  if (Number(get('api') || 0) < 10 && (perms.some(p => NEW_PERMS.includes(p)) || lines.some(l => keys.includes(l.k)))) bad('新权限或扩展点需要 api=10');
  if (get('provides') && !provider) bad('provides 仅支持 island-host');
  if (provider && (get('slot') || get('js') && !perms.includes('island'))) bad('灵动岛不支持插槽，JS 提供者需声明 island 权限');
  if (!provider && !legacyIsland && lines.some(l => /^(flash|opt)_/.test(l.k))) bad('灵动岛选项需要 provides=island-host');
  if (get('instance') && (provider || get('slot'))) bad('灵动岛和插槽不支持多实例');
  for (const k of single) {
    if (lines.filter(l => l.k === k).length > 1) bad(k + '= 只能写一次');
    if (k !== 'provides' && get(k) && !/^[01]$/.test(get(k))) bad(k + ' 只能写 0 或 1');
  }
  const key = /^[A-Za-z0-9_.-]{1,48}$/;
  const seen = new Set();
  for (const { k, v, lang } of lines.filter(l => keys.includes(l.k))) {
    if (lang && k !== 'command') bad(k + ' 不能按语言分开写');
    if (single.includes(k)) continue;
    let id = v;
    if (k === 'command') {
      id = v.split('|')[0].trim();
      if (!v.includes('|') || !v.slice(v.indexOf('|') + 1).trim()) bad('command 需要标题');
    }
    if (k === 'contribute') {
      const [kind, name, extra] = v.split(':');
      if (!['dock','control','island','bar','layer'].includes(kind) || !name || !key.test(name) || extra !== undefined) bad('contribute 要写成 位置:名称');
      id = kind;
    }
    const token = [k,lang,id].join(':');
    if (!key.test(id) || seen.has(token)) bad(k + ' 无效或重复 ' + id);
    seen.add(token);
  }
  if (lines.filter(l => l.k === 'instance').length > 16) bad('最多 16 个额外实例');
  const counts = new Map();
  for (const {lang} of lines.filter(l => l.k === 'command')) {
    counts.set(lang, (counts.get(lang) || 0) + 1);
    if (counts.get(lang) === 33) bad('每种语言最多 32 个命令');
  }
}

/** 检查作者发布的安装包。返回 { errs 不合规的, files, meta } */
export function inspect(id, version, zip) {
  const errs = [], bad = m => { errs.push(m); };
  if (zip.length > LIMIT.zip) return { errs: ['安装包超过 24 MB'] };
  let files; try { files = unpack(zip, LIMIT); } catch (e) { return { errs: [e.message] }; }
  for (const { name } of files) {
    if (!NAME.test(name) || DEVICE.test(name)) bad(`${name}：文件名不行。只能放在最外层，用字母、数字、-、_ 和 .`);
    else if (![...EXT, '.zip'].includes(path.extname(name).toLowerCase())) bad(`${name}：不支持这种文件`);
  }
  const m = files.find(f => f.name === 'plugin.ini');
  if (!m) return { errs: [...errs, '最外层没有 plugin.ini'] };
  let lines; try { lines = ini(m.data); } catch { return { errs: [...errs, 'plugin.ini 必须是 UTF-8 编码'] }; }
  for (const k of ONCE) { const v = lines.filter(l => l.k === k); if (v.length > 1 || v.some(l => l.lang)) bad(`${k}= 只能写一次，也不能分语言写`); }
  const d = describe(lines, bad), raw = k => lines.find(l => l.k === k)?.v ?? '';
  for (const k of ['name', 'desc', 'author']) if (!raw(k)) bad(`缺少 ${k}=`);
  for (const [k, n, t] of [['name', 24, d.name.zh], ['name.en', 24, d.name.en], ['desc', 40, d.desc.zh], ['desc.en', 80, d.desc.en], ['author', 24, d.author]]) if ([...(t ?? '')].length > n) bad(`${k} 最多 ${n} 个字`);
  if (!ver(d.version) || d.version.length > 16) bad('version 要写成 1.2.0 这样的三段');
  else if (d.version !== version) bad(`version=${d.version} 与标签 v${version} 不一致`);
  if (!/^[1-9]\d{0,3}$/.test(raw('api'))) bad('要写 api=，如 api=4');
  const odd = raw('permissions').split(',').map(s => s.trim()).filter(p => p && !PERMS.includes(p));
  if (odd.length) bad(`没有 ${odd.join('、')} 这种权限`);
  if (raw('provides') !== 'island-host' && !['text', 'run', 'js', 'icon', 'cover', 'value', 'ui'].some(raw)) bad('至少要有 text、run、js、icon、cover、value 中的一项');
  const js = d.entry.js;
  if (js && (!js.endsWith('.js') || !files.some(f => f.name === js))) bad(`js=${js}：安装包里没有这个 .js 文件`);
  if (d.capabilities.some(c => ['js', 'control', 'replaces', 'search', 'theme'].includes(c)) && d.api < 4) bad('用了 js=、control=、replaces=、search= 或 look_，要写 api=4');
  if (d.permissions.some(p => ['layer', 'layout'].includes(p)) && d.api < 5) bad('用了 layer、layout 权限，要写 api=5');
  if (d.permissions.includes('ipc') && d.api < 7) bad('用了 ipc 权限，要写 api=7');
  for (const e of icons(lines, files)) bad(e);
  extensions(lines, bad);
  return { errs, files, meta: d };
}
