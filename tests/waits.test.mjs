import test from 'node:test';
import assert from 'node:assert/strict';
import { GitHub } from '../tools/lib/github.mjs';
import { waits } from '../tools/lib/waits.mjs';
import { ID, stage } from './demo.mjs';

const OWN = 'own/plugins';
/** 收集、发布一轮，再对一次 issue */
function desk() {
  const s = stage(), r = s.w.repo(OWN);
  r.issues = [];
  return { s, v: r.issues, open: () => r.issues.filter(i => i.state === 'open'), async go(o = {}) {
    const x = await s.round(), regs = s.repo.regs.map(x => x.r);
    return { ...x, did: await waits({ gh: new GitHub({ fetch: s.w.fetch, token: 'gh', pause: 1 }), fetch: s.w.fetch, token: 'gh', own: OWN, regs, plugins: x.res.state.plugins, ...o }) };
  } };
}

test('等批准时开一个 issue，不重复开；批准后自动关掉', async () => {
  const d = desk();
  d.s.ship('1.0.0');
  await d.go({ dry: true });
  assert.equal(d.v.length, 0, '预演时什么都不做');
  let x = await d.go();
  assert.equal(d.v.length, 1);
  const i = d.v[0];
  assert.equal(i.title, `等待批准：${ID} 1.0.0`);
  assert.match(i.body, /^@own /);
  assert.match(i.body, /第一次收录/);
  // 点链接新建的文件，填上名字就是一份有效的批准
  const u = new URL(i.body.match(/\((https:\/\/github\.com\/own\/plugins\/new\/[^)]+)\)/)[1]);
  assert.equal(u.searchParams.get('filename'), `policy/approvals/${ID}/1.0.0.json`);
  assert.deepEqual(JSON.parse(u.searchParams.get('value')), { ...x.of(ID).approve, reviewedBy: '' });
  assert.deepEqual((await d.go()).did, []);
  assert.equal(d.v.length, 1);
  d.s.approve(x.of(ID));
  await d.go();
  assert.deepEqual([i.state, i.state_reason, i.comments], ['closed', 'completed', ['1.0.0 已批准并收录。']]);
  assert.deepEqual((await d.go()).did, []);
});
test('作者又发新版本时换一个 issue；维护者自己关掉的不再提醒', async () => {
  const d = desk();
  d.s.ship('1.0.0'); d.s.approve((await d.go()).of(ID)); await d.go();
  d.s.ship('1.1.0', { permissions: 'net' }); await d.go();
  assert.match(d.open()[0].body, /compare\/v1\.0\.0\.\.\.v1\.1\.0/);
  d.s.ship('1.2.0', { permissions: 'net' }); await d.go();
  assert.deepEqual(d.open().map(i => i.title), [`等待批准：${ID} 1.2.0`]);
  assert.deepEqual([d.v[1].state_reason, d.v[1].comments], ['not_planned', ['作者又发布了 1.2.0，请看新的那个 issue。']]);
  d.v[2].state = 'closed';
  assert.deepEqual((await d.go()).did, []);
  assert.equal(d.open().length, 0);
});
test('暂停收录时关掉，恢复后重新提醒；别人仿写的 issue 不碰', async () => {
  const d = desk();
  d.s.ship('1.0.0'); await d.go();
  d.v.push({ number: 99, title: 'x', body: d.v[0].body.replace('1.0.0/', '9.9.9/'), state: 'open', user: { login: 'someone' }, comments: [] });
  d.s.repo.regs[0].r.status = 'frozen'; await d.go();
  assert.deepEqual(d.open().map(i => i.number), [99]);
  d.s.repo.regs[0].r.status = 'active'; await d.go();
  assert.deepEqual(d.open().map(i => i.title), ['x', `等待批准：${ID} 1.0.0`]);
});
