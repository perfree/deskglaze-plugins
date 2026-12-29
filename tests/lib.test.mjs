import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { deflateRawSync } from 'node:zlib';
import { sha, ver, cmp, validate, quiet, args } from '../tools/lib/util.mjs';
import { seal, open, next, newKey, loadKey } from '../tools/lib/seal.mjs';
import { pack, unpack } from '../tools/lib/zip.mjs';
import { describe, ini, inspect, picture } from '../tools/lib/plugin.mjs';
import { load as legacyLoad } from '../tools/lib/legacy.mjs';
import { pull } from '../tools/lib/net.mjs';
import { Cnb } from '../tools/lib/cnb.mjs';
import { author, png, World } from './mock.mjs';

const at = f => new URL(f, import.meta.url), V = JSON.parse(fs.readFileSync(at('vectors.json'), 'utf8')), NOW = V.now;
const keys = r => ({ [V[r].kid]: V[r].public_key_hex }), text = r => JSON.stringify({ kid: V[r].kid, payload: Buffer.from(JSON.stringify(V[r].payload)).toString('base64'), signature: V[r].signature });

test('文档里的签名样本：两种角色都能验过，改一处就不行', () => {
  for (const r of ['app', 'store']) {
    assert.equal(open(r, keys(r), text(r), NOW).sha, V[r].payload_sha256);
    const o = JSON.parse(text(r)), other = r === 'app' ? 'store' : 'app', b = Buffer.from(o.payload, 'base64');
    b[40] ^= 1;
    for (const bad of [{ ...o, payload: b.toString('base64') }, { ...o, kid: 'x' }, { ...o, kid: V[other].kid }, { ...o, more: '1' }, { ...o, signature: o.signature.replace(/=+$/, '') }]) assert.throws(() => open(r, keys(r), JSON.stringify(bad), NOW));
    assert.throws(() => open(other, keys(r), text(r), NOW), /签名|种类/);
    assert.throws(() => open(r, { [V[r].kid]: V[other].public_key_hex }, text(r), NOW), /签名/);
    assert.equal(open(r, keys(r), text(r), V[r].payload.expiresAt).late, true);
    assert.throws(() => open(r, keys(r), text(r), V[r].payload.issuedAt - 601), /未来/);
  }
});
test('样本符合 schema', () => {
  for (const [r, f] of [['app', 'app-v1'], ['store', 'index-v2']]) {
    const s = JSON.parse(fs.readFileSync(at(`../schemas/${f}.json`), 'utf8'));
    assert.deepEqual(validate(s, V[r].payload), []);
    assert.notDeepEqual(validate(s, { ...V[r].payload, serial: 1.5 }), []);
    assert.notDeepEqual(validate(s, { ...V[r].payload, x: 1 }), []);
  }
});
test('签发：内容没变就不签，快过期才续', () => {
  const k = newKey(), key = loadKey(k.b64), a = next('store', null, { plugins: [1] }, NOW, 1);
  assert.equal(open('store', { t: k.hex }, seal('store', 't', a, key), NOW).doc.serial, 1);
  assert.equal(next('store', a, { plugins: [1] }, NOW + 6 * 86400, 2), null);
  assert.equal(next('store', a, { plugins: [1] }, NOW + 7 * 86400, 2).serial, 2);
  assert.equal(next('store', a, { plugins: [2] }, NOW, 2).serial, 2);
  assert.throws(() => open('store', { t: k.hex }, seal('store', 't', { ...a, expiresAt: a.issuedAt + 15 * 86400 }, key), NOW), /有效期/);
  assert.throws(() => open('store', { t: k.hex }, seal('store', 't', { ...a, serial: 2 ** 53 }, key), NOW));
});
test('版本号按数值比', () => {
  assert.ok(cmp('0.10.0', '0.9.9') > 0 && cmp('1.0.0', '1.0.0') === 0);
  for (const s of ['01.0.0', '1.0', '1.0.0-rc', 'v1.0.0', '1.0.1234567', '', null]) assert.equal(ver(s), null);
});
test('外来文字不会变成 Markdown 或命令', () => {
  assert.doesNotMatch(quiet('<img> [x](y) `a` ${{ secrets.X }}\n# t'), /[<>`[\]#$\n]/);
  assert.throws(() => args(['--nope'], { a: 0 }), /不认识/);
});

const L = { total: 1000, each: 600, most: 3 }, f = (name, s = 'x') => ({ name, data: Buffer.from(s) });
test('压缩包：同样的内容一字不差，能读回', () => {
  const z = pack([f('b'), f('a', '你好')]);
  assert.equal(sha(z), sha(pack([f('a', '你好'), f('b')])));
  assert.deepEqual(unpack(z, L).map(x => [x.name, x.data.toString()]), [['a', '你好'], ['b', 'x']]);
});
test('压缩包：可疑的都拒绝', () => {
  const no = (z, m) => assert.throws(() => unpack(z, L), m);
  no(pack([f('a'), f('A')]), /重复/); no(pack([f('a', 'x'.repeat(700))]), /太大/); no(pack([f('a'), f('b'), f('c'), f('d')]), /最多/);
  no(pack([f('a', 'x'.repeat(600)), f('b', 'x'.repeat(600))]), /太大/); no(Buffer.from('<html>'), /目录/);
  const z = pack([f('a', 'hello')]), at = z.indexOf('PK\x01\x02', 0, 'latin1'), mod = g => { const b = Buffer.from(z); g(b); return b; };
  for (let i = 0; i < z.length; i++) no(z.subarray(0, i), /不可用/);
  no(Buffer.concat([z, Buffer.from('x')]), /目录/);
  no(mod(b => { b[at + 8] |= 1; }), /加密/); no(mod(b => { b[at + 5] = 3; b.writeUInt32LE(0xA1FF0000, at + 38); }), /普通文件/);
  no(mod(b => { b[31] ^= 1; }), /对不上/); no(mod(b => { b[30] = 98; }), /文件头/);
  // 谎报大小的压缩数据：解到上限就停
  const d = deflateRawSync(Buffer.alloc(1 << 20)), h = pack([{ name: 'a', data: d }]), c = h.indexOf('PK\x01\x02', 0, 'latin1');
  h.writeUInt16LE(8, c + 10); h.writeUInt32LE(10, c + 24);
  assert.throws(() => unpack(h, { total: 9e6, most: 3 }), /解压失败|对不上/);
});

const see = (more, files, v = '1.0.0') => inspect('sample', v, author('sample', '1.0.0', more, files)['sample-1.0.0.zip']);
test('插件：能力由清单推出来', () => {
  const m = see({ permissions: 'net, run', menu: '记事本 | open=notepad.exe', control: 'tile', look_dark: '000000,FFFFFF' });
  assert.deepEqual([m.errs, m.meta.permissions, m.meta.capabilities], [[], ['net', 'run'], ['js', 'external-open', 'control', 'theme']]);
  assert.deepEqual(see({ menu: '主页 | open=https://a.example', ui: 'row x | open=:next' }).meta.capabilities, ['js']);
  assert.deepEqual(see({ menu: 'x | open="{@p}"' }).meta.capabilities, ['js', 'external-open']);
});
test('插件：不合规的都说得出原因', () => {
  const has = (r, m) => assert.match(r.errs.join('\n'), m);
  has(see({}, {}, '1.0.1'), /不一致/); has(see({ version: '1.0' }), /三段/); has(see({ api: null }), /api=/); has(see({ permissions: 'net,root' }), /root/);
  has(see({ 'permissions.en': 'run' }), /permissions= 只能写一次/); has(see({ 'js ': 'other.js' }), /js= 只能写一次/);
  has(see({ permissions: 'layer' }), /api=5/); has(see({ permissions: 'ipc' }), /api=7/); has(see({ js: 'x.js' }), /没有这个/); has(see({ flash_net: '1' }), /灵动岛/); has(see({ name: '' }), /缺少 name/);
  for (const n of ['a/b.js', '..\\x.js', 'CON.txt', 'x.exe', 'x.zip', 'a.js.', 'a:b.js', '中.js']) assert.ok(see({}, { [n]: Buffer.from('1') }).errs.length, n);
  has(see({}, { 'plugin.ini': null }), /plugin\.ini/); has(see({}, { 'plugin.ini': Buffer.from([0xff, 0x3d]) }), /UTF-8/);
});
test('图标包：能力推得出来，压缩包里只能是图片', () => {
  const zip = pack([f('sub/Code.png'), f('微信.ico')]), go = (more, files) => see({ js: null, api: '6', ...more }, { 'main.js': null, ...files });
  const ok = go({ icons: 'a.zip', icon_app: 'Code.exe, VS Code | code.PNG', icon_sys: 'bell | b.png' }, { 'a.zip': zip, 'b.png': Buffer.from('1') });
  assert.deepEqual([ok.errs, ok.meta.capabilities], [[], ['icons']]);
  assert.deepEqual(go({ icons: '{@z}', set: 'z | 样式 | choice 甲:a.zip; 乙:b.zip' }, { 'a.zip': zip, 'b.zip': zip }).errs, []);
  const no = (r, m) => assert.match(r.errs.join('\n'), m);
  no(go({ icons: 'a.zip', api: '5' }, { 'a.zip': zip }), /api=6/); no(go({ icons: 'a.zip' }), /没有这个/); no(go({}, { 'a.zip': zip }), /不收压缩包/);
  no(go({ icons: 'a.zip' }, { 'a.zip': pack([f('x.exe')]) }), /只能放图片/); no(go({ icons: 'a.zip' }, { 'a.zip': Buffer.from('坏的') }), /不可用/);
  no(go({ icon_app: 'Code | 没有.png' }), /不存在/); no(go({ icon_app: 'Code' }), /名字 \| 图片/);
});
test('大文件不另外限制，只看总共多少', () => {
  assert.deepEqual(see({}, { 'a.png': Buffer.alloc(5 << 20) }).errs, []);
  assert.match(see({}, { 'a.png': Buffer.alloc(11 << 20), 'b.png': Buffer.alloc(11 << 20) }).errs.join(), /太大/);
});
test('商店图片', () => {
  assert.equal(picture('icon', 'icon.png', png(256, 256)), '');
  assert.ok(picture('icon', 'icon.png', png(256, 200)) && picture('preview', 'preview.png', png(300, 150)) && picture('icon', 'icon.png', Buffer.from('<html>')) && picture('icon', 'icon.png', png(256, 256, 70000)));
});

test('下载：只跟认可的主机走', async () => {
  const go = loc => pull(async () => new Response('', { status: 302, headers: { location: loc } }), 'https://cnb.cool/a', ['cnb.cool'], { pause: 1 });
  await assert.rejects(go('https://evil.example/x'), /不认可/);
  await assert.rejects(go('http://cnb.cool/x'), /https/);
  await assert.rejects(go('https://cnb.cool/a'), /跳转太多/);
});
const cnb = w => new Cnb({ repo: 'ORG/x', token: 'cnb-token', fetch: w.fetch, pause: 1 });
test('CNB：上传、跳过、不许换包、固定入口可以换', async () => {
  const w = new World(), c = cnb(w), a = Buffer.from('a'), b = Buffer.from('b');
  assert.equal(await c.put('v1', 'x.zip', a), true);
  const n = w.count('asset-upload-url');
  assert.equal(await c.put('v1', 'x.zip', a), false);
  assert.equal(w.count('asset-upload-url'), n);
  await assert.rejects(c.put('v1', 'x.zip', b), /不能换包/);
  assert.equal(await c.put('v1', 'x.zip', b, { over: true }), true);
  assert.equal(String(await c.read('v1', 'x.zip')), 'b');
  assert.equal(w.cnb['ORG/x'].v1.latest, 'false');
  // 下载和预签名上传都不带令牌
  assert.ok(w.calls.every(x => !x.auth || x.url.startsWith('https://api.cnb.cool/')));
});
test('CNB：临时故障会重试，没权限不会当成没有', async () => {
  const w = new World();
  w.fail('asset-upload-confirmation', 503, 2);
  assert.equal(await cnb(w).put('v1', 'a', Buffer.from('a')), true);
  w.fail('/tags/', 429, 1);
  assert.equal(await cnb(w).put('v1', 'b', Buffer.from('b')), true);
  await assert.rejects(new Cnb({ repo: 'ORG/x', token: 'bad', fetch: w.fetch, pause: 1 }).put('v1', 'c', Buffer.from('c')), /401/);
});
test('CNB：刚建好的发布暂时 404 会再试，一直 404 就报错', async () => {
  const w = new World();
  w.fail('asset-upload-url', 404, 2);
  assert.equal(await cnb(w).put('v1', 'a', Buffer.from('a')), true);
  w.fail('asset-upload-url', 404, 9);
  await assert.rejects(cnb(w).put('v1', 'b', Buffer.from('b')), /404/);
});
test('CNB：确认地址不对就停，令牌不会发出去', async () => {
  for (const v of ['https://evil.example/x', 'https://api.cnb.cool/ORG/x/-/releases/r1/asset-upload-confirmation/t', 'https://api.cnb.cool/ORG/x/-/releases/r1/asset-upload-confirmation/t/a%2f%2e%2e%2fx', 'https://api.cnb.cool/ORG/x/-/releases/r1/asset-upload-confirmation/t/%zz', '//evil.example/a']) {
    const w = new World(); w.verify = v;
    await assert.rejects(cnb(w).put('v1', 'a', Buffer.from('a')), /确认地址/);
    assert.equal(w.count('upload.example.com'), 0);
  }
  // 出错时不写出凭据
  assert.throws(() => cnb(new World()).confirm('https://api.cnb.cool/a/asset-upload-confirmation/SECRET123', 'r1'), e => !e.message.includes('SECRET123'));
});
test('CNB：确认时只用自己的地址，别的主机和仓库都不会收到令牌', () => {
  const c = cnb(new World()), want = 'https://api.cnb.cool/ORG/x/-/releases/r1/asset-upload-confirmation/tok/ORG/x/a%20b.zip?ttl=0';
  for (const v of ['https://evil.example/asset-upload-confirmation/tok/ORG/x/a%20b.zip?ttl=9', 'https://cnb.cool/ORG/other/-/releases/r9/asset-upload-confirmation/tok/ORG/x/a%20b.zip', '/x/asset-upload-confirmation/tok/ORG/x/a%20b.zip']) assert.equal(c.confirm(v, 'r1'), want);
});

test('API 10 provider, capabilities and declaration validation', () => {
  const provider = { api: '10', provides: 'island-host', opt_shape: '1', flash_idle: '1' };
  assert.deepEqual(see({ ...provider, js: null }, { 'main.js': null }).errs, []);
  assert.deepEqual(see({ ...provider, permissions: 'island' }).errs, []);
  assert.match(see(provider).errs.join(), /island/);
  assert.match(see({ ...provider, instance: 'two' }).errs.join(), /多实例/);
  assert.match(see({ api: '9', permissions: 'audio' }).errs.join(), /api=10/);
  assert.match(see({ api: '10', contribute: 'unknown:a' }).errs.join(), /contribute/);
  assert.match(see({ api: '10', command: 'missing-title' }).errs.join(), /command/);
  assert.ok(see({ api: '10', contribute: 'control:stats' }).meta.capabilities.includes('control'));
});

const baseIni = 'name=示例\ndesc=一句话说明\nauthor=sample\ntag=生活\nversion=1.0.0\napi=4\njs=main.js\n';
const raw = extra => see({}, { 'plugin.ini': Buffer.from(baseIni + extra) });
function legacyProse(extra) {
  const data = Buffer.from(baseIni + extra);
  const idx = `ref=${'a'.repeat(40)}\ntime=10\n[demo]\nname=示例\ndesc=一句话说明\nauthor=sample\ntag=生活\nversion=1.0.0\napi=4\nfile=plugin.ini|${sha(data)}|${data.length}\n`;
  return legacyLoad(idx, (_r, p) => p === 'plugins/demo/plugin.ini' ? data : null).plugins.demo;
}

test('插件：多段简介 about、作者备注 note 与更新描述 news 解析与边界校验', () => {
  const ok = raw('about=第一段完整介绍\nabout=第二段玩法说明\nabout.en=First paragraph\nabout.en=Second paragraph\nnote=默认关闭破坏模式\nnote.en=Destruction off by default\nnews=新增详情页展示\nnews=优化拖动性能\nnews.en=Added detail page\n');
  assert.deepEqual(ok.errs, []);
  assert.deepEqual(ok.meta.about, { zh: ['第一段完整介绍', '第二段玩法说明'], en: ['First paragraph', 'Second paragraph'] });
  assert.deepEqual(ok.meta.notes, { zh: ['默认关闭破坏模式'], en: ['Destruction off by default'] });
  assert.deepEqual(ok.meta.news, { zh: ['新增详情页展示', '优化拖动性能'], en: ['Added detail page'] });

  // schema 接受带 about / notes / news 的目录载荷，并拒绝空字符串和超限数组
  const s = JSON.parse(fs.readFileSync(at('../schemas/index-v2.json'), 'utf8'));
  const rich = structuredClone(V.store.payload);
  rich.plugins[0].about = ok.meta.about;
  rich.plugins[0].notes = ok.meta.notes;
  rich.plugins[0].releases[0].news = ok.meta.news;
  assert.deepEqual(validate(s, rich), []);
  const badSchema = structuredClone(rich);
  badSchema.plugins[0].releases[0].news = { zh: ['   '] };
  assert.notDeepEqual(validate(s, badSchema), []);
  const badSchemaCtrl = structuredClone(rich);
  badSchemaCtrl.plugins[0].notes = { zh: ['甲\u2028乙'] };
  assert.notDeepEqual(validate(s, badSchemaCtrl), []);
  for (const badStr of ['\u0000', '\u007f', '\u202e', '前\u0000后', '前\u007f后', '前\u202e后', '\t前导']) {
    const badCase = structuredClone(rich);
    badCase.plugins[0].about = { zh: [badStr] };
    assert.notDeepEqual(validate(s, badCase), [], `schema must reject ${JSON.stringify(badStr)}`);
  }
  const badSchemaOver = structuredClone(rich);
  badSchemaOver.plugins[0].about = { zh: Array.from({ length: 9 }, (_, i) => `第${i}段`) };
  assert.notDeepEqual(validate(s, badSchemaOver), []);

  // 各类不合规写法都能明确报错（含控制符、前导/尾随制表符与行分隔符、BiDi、emoji 边界与英文行数）
  const has = (r, m) => assert.match(r.errs.join('\n'), m);
  has(raw('about=\n'), /about= 不能为空/);
  has(raw('note.en=Only English\n'), /也要写中文的 note=/);
  has(raw('news.en=\nnews=有中文\n'), /news\.en= 不能为空/);
  has(raw('about=甲\u2028乙\n'), /控制字符/);
  has(raw('about=\t前导制表符\n'), /控制字符/);
  has(raw('note=尾随分隔符\u2028\n'), /控制字符/);
  has(raw('news=有效中文\nnews.en=\u2029leading\n'), /控制字符/);
  has(raw('note=甲\u202E乙\n'), /控制字符/);
  has(raw('news=甲\u0000乙\n'), /控制字符/);
  assert.deepEqual(raw(`about=${'🎉'.repeat(200)}\n`).errs, []);
  has(raw(`about=${'🎉'.repeat(201)}\n`), /about= 每行最多 200 个字/);
  has(raw(`about=好\n${Array.from({ length: 9 }, (_, i) => `about.en=line ${i}\n`).join('')}`), /about\.en= 最多写 8 行/);
  has(raw(Array.from({ length: 9 }, (_, i) => `about=第${i}段\n`).join('')), /about= 最多写 8 行/);
  has(raw(Array.from({ length: 7 }, (_, i) => `note=第${i}条\n`).join('')), /note= 最多写 6 行/);
  has(raw(Array.from({ length: 7 }, (_, i) => `news=第${i}条\n`).join('')), /news= 最多写 6 行/);
  has(raw(`about=${'字'.repeat(201)}\n`), /about= 每行最多 200 个字/);
  has(raw(`about=好\nabout.en=${'a'.repeat(361)}\n`), /about\.en= 每行最多 360 个字符/);
  has(raw(`note=${'字'.repeat(161)}\n`), /note= 每行最多 160 个字/);
  has(raw(`news=${'字'.repeat(161)}\n`), /news= 每行最多 160 个字/);

  // legacy.load 导入同样强制校验 about / note / news 并拒绝违规清单
  const loaded = legacyProse('about=旧仓简介\nnote=旧仓备注\nnews=旧仓更新\n');
  assert.deepEqual(loaded.meta.about, { zh: ['旧仓简介'] });
  assert.deepEqual(loaded.meta.notes, { zh: ['旧仓备注'] });
  assert.deepEqual(loaded.release.news, { zh: ['旧仓更新'] });
  assert.throws(() => legacyProse('note.en=Only EN\n'), /也要写中文的 note=/);
});

const zhOnly = 'about.zh=简介\nnote.zh=备注\nnews.zh=更新\n';
const bilingual = zhOnly + 'about.en=About\nnote.en=Note\nnews.en=News\n';
const unsupported = 'about.ja=\nnote.fr=texte\nnews.de=neu\nabout.zh.cn=多段后缀\n';
const trailingDot = ['about.=文本', 'about.=', 'note.=文本', 'news.=文本'];
const mixed = 'about=第一段\nabout.zh=第二段\nabout=第三段\n';
const overflow = 'about=一段\n'.repeat(8) + 'about.zh=多余\n'
  + 'note.zh=一条\n' + 'note=备注\n'.repeat(6)
  + 'news=更新\n' + 'news.zh=一条\n'.repeat(6);

test('插件与旧清单：.zh 单语、双语和混写按原顺序提取', () => {
  for (const extra of [zhOnly, bilingual]) {
    const { errs, meta } = raw(extra), old = legacyProse(extra);
    assert.deepEqual(errs, []);
    const expected = (zh, en) => ({ zh: [zh], ...(extra === bilingual ? { en: [en] } : {}) });
    assert.deepEqual(meta.about, expected('简介', 'About'));
    assert.deepEqual(old.meta.about, meta.about);
    assert.deepEqual(meta.notes, expected('备注', 'Note'));
    assert.deepEqual(meta.news, expected('更新', 'News'));
    assert.deepEqual(old.meta.notes, meta.notes);
    assert.deepEqual(old.release.news, meta.news);
  }
  const { errs, meta } = raw(mixed);
  assert.deepEqual(errs, []);
  assert.deepEqual(meta.about, { zh: ['第一段', '第二段', '第三段'] });
  assert.deepEqual(legacyProse(mixed).meta.about, meta.about);
  assert.deepEqual(describe([{ k: 'about', lang: '', v: '简介' }]).about, { zh: ['简介'] });
});

test('插件与旧清单：拒绝不支持的语言，混写共用中文上限', () => {
  assert.throws(() => describe(ini(Buffer.from(unsupported))), /about\.ja=.*不支持/);
  for (const extra of trailingDot) {
    const error = `${extra.split('=')[0]}= 不支持该语言后缀，只能省略后缀或使用 .zh、.en`;
    const { errs, meta } = raw(extra);
    assert.deepEqual(errs, [error]);
    assert.deepEqual([meta.about, meta.notes, meta.news], [null, null, null]);
    assert.throws(() => legacyProse(extra), e => e.message.includes(error));
  }
  for (const [extra, patterns] of [
    [unsupported, [/about\.ja=.*不支持/, /note\.fr=.*不支持/, /news\.de=.*不支持/, /about\.zh\.cn=.*不支持/]],
    [overflow, [/about= 最多写 8 行/, /note= 最多写 6 行/, /news= 最多写 6 行/]],
    [`about.zh=\nnote.zh=\t备注\nnews.zh=${'字'.repeat(161)}`, [/about= 不能为空/, /note= 不能包含控制字符/, /news= 每行最多 160 个字/]],
  ]) {
    const errors = raw(extra).errs.join('\n');
    for (const pattern of patterns) {
      assert.match(errors, pattern);
      assert.throws(() => legacyProse(extra), pattern);
    }
  }
});

test('独立打包模板与商店校验采用相同的语言和行数规则', t => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'dg-prose-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  fs.cpSync(at('../template'), cwd, { recursive: true, filter: f => path.basename(f) !== 'dist' });
  function run(extra) {
    fs.writeFileSync(path.join(cwd, 'plugin.ini'), baseIni + extra);
    return spawnSync(process.execPath, ['tools/package.mjs'], { cwd, encoding: 'utf8' });
  }
  for (const extra of [zhOnly, bilingual, mixed]) {
    const { status, stderr } = run(extra);
    assert.equal(status, 0, stderr);
    const zip = fs.readFileSync(path.join(cwd, 'dist/sample-weather-1.0.0.zip'));
    const { errs, meta } = inspect('sample-weather', '1.0.0', zip);
    assert.deepEqual(errs, []);
    assert.deepEqual(meta, raw(extra).meta);
  }
  for (const extra of [unsupported, ...trailingDot, overflow]) {
    const { status, stderr } = run(extra);
    assert.equal(status, 1, stderr);
    for (const error of raw(extra).errs) assert.ok(stderr.includes(error), stderr);
  }
});
