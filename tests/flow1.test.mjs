// 第三方插件从登记到下架，以及各种故障
import test from 'node:test';
import assert from 'node:assert/strict';
import { ID, REPO, stage } from './demo.mjs';
import { author, png } from './mock.mjs';
import { repoFiles, baseline, publish } from '../tools/catalog.mjs';
import { open } from '../tools/lib/seal.mjs';
import { recheck } from '../tools/lib/catalog.mjs';
import { sha } from '../tools/lib/util.mjs';

const files = repoFiles(), CH = 'channel-v1', IX = 'index-v2.json';
const cnbFile = (s, t = CH, f = IX) => s.w.cnb['ORG/deskglaze-plugins']?.[t]?.files[f];
/** 已经收录了 1.0.0 的环境 */
async function listed() { const s = stage(files); s.ship('1.0.0'); s.approve((await s.round()).of(ID)); const r = await s.round(); assert.equal(r.of(ID).what, 'new'); return s; }
const top = r => r.plugin(ID)?.releases[0].version;

test('首发要审核，普通更新自动收录，没有变化就什么都不传', async () => {
  const s = stage(files); s.ship('1.0.0');
  let r = await s.round();
  assert.deepEqual([r.of(ID).what, r.of(ID).why, r.plugin(ID), r.res.doc.plugins.length], ['hold', ['第一次收录'], undefined, `${files.index}\n${files.more ?? ''}`.match(/^\[/gm).length]);
  s.approve(r.of(ID)); r = await s.round();
  assert.equal(top(r), '1.0.0');
  s.ship('1.1.0'); r = await s.round();
  assert.deepEqual([r.of(ID).what, top(r)], ['new', '1.1.0']);
  // 两个入口是同一份文件，镜像的包与作者发布的一字不差
  assert.ok(cnbFile(s).equals(s.branch.files[IX]));
  assert.equal(sha(cnbFile(s, `p-${ID}-v1.1.0`, `${ID}-1.1.0.zip`)), r.plugin(ID).releases[0].package.sha256);
  const n = [s.w.count('asset-upload-url'), s.branch.saves, s.w.count('/releases/download/v1')];
  r = await s.round();
  assert.deepEqual([r.of(ID).what, r.res.doc, s.w.count('asset-upload-url'), s.branch.saves, s.w.count('/releases/download/v1')], ['same', null, ...n]);
});
test('加权限、改入口、运行程序都要审核，期间保留旧版', async () => {
  for (const [more, extra, why] of [[{ permissions: 'net' }, {}, /新增权限 net/], [{ js: 'b.js' }, { 'b.js': Buffer.from('1') }, /执行入口/], [{ menu: '记事本 | open=notepad.exe' }, {}, /外部程序/], [{ control: 'tile' }, {}, /新增能力 control/]]) {
    const s = await listed(); s.ship('1.1.0', more, extra);
    let r = await s.round();
    assert.match(r.of(ID).why.join(), why); assert.equal(top(r), '1.0.0');
    s.approve(r.of(ID)); r = await s.round();
    assert.equal(top(r), '1.1.0');
  }
});
test('批准只对那一个包有效', async () => {
  const s = stage(files); s.ship('1.0.0');
  s.approve((await s.round()).of(ID));
  s.ship('1.0.0', { desc: '换了内容' });
  assert.equal((await s.round()).of(ID).what, 'hold');
});
test('换包、移动标签、转让、降版本、预发布都不推进', async () => {
  const s = await listed();
  s.ship('1.0.0', { desc: '偷偷换掉' }); let r = await s.round();
  assert.match(r.of(ID).why.join(), /换过/); assert.equal(top(r), '1.0.0');
  s.ship('0.9.0'); r = await s.round();
  assert.equal(r.of(ID).what, 'older');
  s.w.release(REPO, 'v2.0.0-rc.1', author(ID, '2.0.0')); r = await s.round();
  assert.match(r.of(ID).why.join(), /标签/);
  s.w.repos[REPO].owner = 9; s.ship('1.1.0'); r = await s.round();
  assert.match(r.of(ID).why.join(), /转让/); assert.equal(top(r), '1.0.0');
});
test('作者的包不合规：说明原因，旧版照常', async () => {
  const s = await listed();
  s.ship('1.1.0', {}, { 'x.exe': Buffer.from('MZ') });
  const r = await s.round();
  assert.match(r.of(ID).why.join(), /x\.exe/); assert.equal(top(r), '1.0.0');
});
test('作者仓库连不上只影响它自己', async () => {
  const s = await listed(); s.w.fail(`/repos/${REPO}`, 500);
  const r = await s.round();
  assert.equal(r.of(ID).what, 'fail'); assert.equal(top(r), '1.0.0');
});
test('about / note / news 贯穿收集、复核与目录合成，篡改与回退均受保护', async () => {
  const s = await listed();
  const ini11 = 'name=天气示例\ndesc=展示示例文字，不联网\nauthor=sample-author\ntag=生活\nversion=1.1.0\napi=4\njs=main.js\nicon=E916\nabout=第一段详细说明\nabout=第二段补充介绍\nabout.en=Paragraph one\nnote=默认离线运行\nnews=新增详细更新说明\nnews.en=Added release notes\n';
  s.ship('1.1.0', {}, { 'plugin.ini': Buffer.from(ini11) });
  const r = await s.round();
  assert.equal(r.of(ID).what, 'new');
  const p = r.plugin(ID);
  assert.deepEqual(p.about, { zh: ['第一段详细说明', '第二段补充介绍'], en: ['Paragraph one'] });
  assert.deepEqual(p.notes, { zh: ['默认离线运行'] });
  assert.deepEqual(p.releases[0].news, { zh: ['新增详细更新说明'], en: ['Added release notes'] });

  // 篡改 about / notes / news / 删除可选字段 / 显式 news: null 均应被 recheck 拒绝
  const state = JSON.parse(s.branch.files['state.json'].toString('utf8'));
  const cur = structuredClone(state.plugins[ID]);
  const prev = { ...structuredClone(cur), releases: cur.releases.slice(1) };
  delete prev.metaByPkg?.[cur.releases[0].package.sha256];
  const blobOf = k => { const i = k.indexOf('/'); return cnbFile(s, k.slice(0, i), k.slice(i + 1)); };
  const reg = s.repo.regs.find(x => x.r.id === ID).r;
  // 未篡改的收集结果（含 icon.png）能通过 recheck
  recheck(reg, prev, structuredClone(cur), blobOf, s.repo.approvals);
  for (const mutate of [
    x => { x.releases[0].news = { zh: ['被篡改的更新说明'] }; },
    x => { x.releases[0].news = null; },
    x => { delete x.releases[0].news; },
    x => { x.meta.about = { zh: ['被篡改的简介'] }; },
    x => { x.meta.notes = { zh: ['被篡改的备注'] }; },
    x => { delete x.meta.notes; },
    x => { x.metaByPkg[x.releases[0].package.sha256] = { about: { zh: ['错位'] } }; },
    x => { const p = x.releases[0].package; x.releases[0].package = { sha256: p.sha256, size: p.size, name: p.name }; },
    x => { x.releases[0].package.extra = 1; },
    x => { const src = x.releases[0].source; x.releases[0].source = { commit: src.commit, tag: src.tag, ownerId: src.ownerId, repositoryId: src.repositoryId, repo: src.repo, type: src.type }; },
    x => { delete x.releases[0].source.type; },
    x => { x.releases[0].source.commit = [x.releases[0].source.commit]; },
    x => { x.releases[0].icon = { ...x.releases[0].icon, extra: 1 }; },
    x => { x.releases[0].icon = { ...x.releases[0].icon, size: x.releases[0].icon.size + 1 }; },
    x => { x.releases[0].icon = { ...x.releases[0].icon, sha256: [x.releases[0].icon.sha256] }; },
  ]) {
    const bad = structuredClone(cur);
    mutate(bad);
    assert.throws(() => recheck(reg, prev, bad, blobOf, s.repo.approvals), /不一致|格式不对|来源不对/);
  }
  // 伪造图片内容（普通文本但 size 和 sha256 匹配）也必须被 recheck 拒绝
  {
    const fakeImg = Buffer.from('not-a-real-png');
    const badImg = structuredClone(cur);
    badImg.releases[0].icon = { name: 'icon.png', size: fakeImg.length, sha256: sha(fakeImg) };
    assert.throws(
      () => recheck(reg, prev, badImg, k => k.endsWith('/icon.png') ? fakeImg : blobOf(k), s.repo.approvals),
      /图片元数据格式不对/,
    );
  }
  // 无 news 的版本若显式写入 news: null 也必须被 recheck 拒绝
  const ini12 = 'name=天气示例\ndesc=展示示例文字，不联网\nauthor=sample-author\ntag=生活\nversion=1.2.0\napi=4\njs=main.js\nicon=E916\nabout=1.2 新简介\nnote=1.2 新备注\n';
  s.ship('1.2.0', {}, { 'plugin.ini': Buffer.from(ini12) });
  // 模拟 1.2.0 CNB 镜像上传失败：目录回退到 1.1.0，展示的 about / notes 也必须精确停在 1.1.0 而非 1.2.0
  s.w.fail('asset-upload-confirmation', 500, 60);
  const rFail = await s.round();
  assert.ok(rFail.res.failed.length && top(rFail) === '1.1.0');
  assert.deepEqual(rFail.plugin(ID).about, { zh: ['第一段详细说明', '第二段补充介绍'], en: ['Paragraph one'] });
  assert.deepEqual(rFail.plugin(ID).notes, { zh: ['默认离线运行'] });
  s.w.faults.length = 0;
  // 恢复后 1.2.0 镜像补齐，展示 1.2.0 的文案；且未发新版本直接通过 publish() 篡改 meta 必须被拒绝
  const rOk = await s.round();
  assert.equal(top(rOk), '1.2.0');
  assert.deepEqual(rOk.plugin(ID).about, { zh: ['1.2 新简介'] });
  const state12 = JSON.parse(s.branch.files['state.json'].toString('utf8'));
  const cur12 = structuredClone(state12.plugins[ID]);
  const prev12 = { ...structuredClone(cur12), releases: cur12.releases.slice(1) };
  delete prev12.metaByPkg?.[cur12.releases[0].package.sha256];
  const blob12 = k => { const i = k.indexOf('/'); return cnbFile(s, k.slice(0, i), k.slice(i + 1)); };
  const badNullNews = structuredClone(cur12);
  badNullNews.releases[0].news = null;
  assert.throws(() => recheck(reg, prev12, badNullNews, blob12, s.repo.approvals), /不一致/);

  // 通过完整 publish() 验证未新增版本时篡改 meta.about / meta.notes 无法绕过复核
  const baseNow = await baseline(s.branch, s.keys, s.now, false);
  const forged = structuredClone(baseNow.state.plugins[ID]);
  forged.meta.about = { zh: ['未经复核的注入简介'] };
  await assert.rejects(
    publish({ repo: s.repo, base: baseNow, got: { plugins: { [ID]: forged }, blobs: new Map(), report: [], cursor: null }, branch: s.branch, cnb: s.cnb, keys: s.keys, kid: s.kid, key: s.key, now: s.now, log: () => {} }),
    /元数据被改动/,
  );

  // 撤销 1.2.0 后目录回退到 1.1.0，展示的 about / notes 随之恢复为 1.1.0 而非已撤销的 1.2.0
  s.repo.revoked = [{ id: ID, scope: 'package', sha256: cur12.releases[0].package.sha256, reason: '测试撤销' }];
  const rRev = await s.round();
  assert.equal(top(rRev), '1.1.0');
  assert.deepEqual(rRev.plugin(ID).about, { zh: ['第一段详细说明', '第二段补充介绍'], en: ['Paragraph one'] });
  assert.deepEqual(rRev.plugin(ID).notes, { zh: ['默认离线运行'] });

  // 从不含 metaByPkg 的旧版 state.json 升级并回退，且禁止无新版本时注入 metaByPkg: null
  const sLeg = await listed();
  const stLeg = JSON.parse(sLeg.branch.files['state.json'].toString('utf8'));
  delete stLeg.plugins[ID].metaByPkg;
  sLeg.branch.files['state.json'] = Buffer.from(JSON.stringify(stLeg, null, 1) + '\n');
  const baseLeg = await baseline(sLeg.branch, sLeg.keys, sLeg.now, false);
  const forgedNull = structuredClone(baseLeg.state.plugins[ID]);
  forgedNull.metaByPkg = null;
  await assert.rejects(
    publish({ repo: sLeg.repo, base: baseLeg, got: { plugins: { [ID]: forgedNull }, blobs: new Map(), report: [], cursor: null }, branch: sLeg.branch, cnb: sLeg.cnb, keys: sLeg.keys, kid: sLeg.kid, key: sLeg.key, now: sLeg.now, log: () => {} }),
    /元数据被改动/,
  );
  sLeg.ship('1.1.0', {}, { 'plugin.ini': Buffer.from(ini11) });
  sLeg.w.fail('asset-upload-confirmation', 500, 60);
  const rLegFail = await sLeg.round();
  assert.ok(rLegFail.res.failed.length && top(rLegFail) === '1.0.0');
  assert.equal(rLegFail.plugin(ID).about, undefined);
  assert.equal(rLegFail.plugin(ID).notes, undefined);
  sLeg.w.faults.length = 0;
  const rLegOk = await sLeg.round();
  assert.equal(top(rLegOk), '1.1.0');
  assert.deepEqual(rLegOk.plugin(ID).about, { zh: ['第一段详细说明', '第二段补充介绍'], en: ['Paragraph one'] });
});
