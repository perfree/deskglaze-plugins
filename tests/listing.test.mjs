import test from 'node:test';
import assert from 'node:assert/strict';
import { ID, stage } from './demo.mjs';
import { check, repoFiles } from '../tools/catalog.mjs';
import { validate } from '../tools/lib/util.mjs';

const files = repoFiles();

test('首次上架时间兼容旧目录，历史回填涵盖新旧两个商店', async () => {
  const history = files.firstListedAt;
  assert.equal(Object.keys(history).length, 83);
  assert.equal(history.hitokoto, 1798110280); // 早期 index.txt 无 time
  assert.equal(history['window-snap'], 1798794867);
  assert.equal(history.lulu, 1798805870); // 第 90 期
  const s = stage(files);
  const { res, plugin } = await s.round();
  assert.equal(plugin('island').firstListedAt, history.island);
  const p = res.doc.plugins[0];
  delete p.firstListedAt;
  assert.deepEqual(validate(files.schema, res.doc), []);
  for (const time of [0, -1, 1.5, '123']) {
    p.firstListedAt = time;
    assert.ok(validate(files.schema, res.doc).some(e => e.includes('/firstListedAt')));
    assert.throws(() => check({ ...files, firstListedAt: { test: time } }), /首次上架时间/);
  }
});

test('登记、等批准和镜像失败不提前计时，升级和下架再恢复沿用首次签发时间', async () => {
  const s = stage(files);
  s.ship('1.0.0');
  let r = await s.round();
  assert.equal(r.res.state.firstListedAt[ID], undefined);
  s.approve(r.of(ID));
  s.w.fail('asset-upload-confirmation', 500, 60);
  r = await s.round();
  assert.ok(r.res.failed.length);
  assert.equal(r.plugin(ID), undefined);
  assert.equal(r.res.state.firstListedAt[ID], undefined);
  s.w.faults.length = 0;
  r = await s.round();
  const first = r.res.doc.issuedAt;
  assert.equal(r.plugin(ID).firstListedAt, first);
  s.ship('1.1.0');
  r = await s.round();
  assert.ok(r.res.doc.issuedAt > first);
  assert.equal(r.plugin(ID).firstListedAt, first);
  s.repo.regs[0].r.status = 'delisted';
  r = await s.round();
  assert.equal(r.plugin(ID), undefined);
  assert.equal(r.res.state.firstListedAt[ID], first);
  s.repo.regs[0].r.status = 'active';
  assert.equal((await s.round()).plugin(ID).firstListedAt, first);
  assert.equal((await s.round()).res.doc, null);
});

test('普通旧插件按公开清单计时，大文件插件按签名目录计时', async () => {
  const s = stage({ ...files, firstListedAt: {} });
  const time = s.now - 3600;
  s.repo.index = s.repo.index.replace(/^time=\d+$/m, `time=${time}`);
  const r = await s.round();
  assert.equal(r.plugin('weather').firstListedAt, time);
  assert.equal(r.plugin('whitesur-icons').firstListedAt, r.res.doc.issuedAt);
  s.repo.index = s.repo.index.replace(/^time=\d+$/m, `time=${s.now}`);
  assert.equal((await s.round()).plugin('weather').firstListedAt, time);
});
