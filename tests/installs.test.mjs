import test from 'node:test';
import assert from 'node:assert/strict';
import { GitHub } from '../tools/lib/github.mjs';
import { installs, TAG } from '../tools/lib/installs.mjs';
import { stage } from './demo.mjs';
import { World } from './mock.mjs';

const REPO = 'own/plugins';
test('安装次数：第一次建好文件，以后只补新插件，超过一页也读得全', async () => {
  const w = new World(), r = w.repo(REPO), gh = new GitHub({ fetch: w.fetch, token: 'gh', pause: 1 }), run = (ids, write = true) => installs({ gh, fetch: w.fetch, repo: REPO, token: 'gh', ids, write });
  assert.deepEqual(await run(['aa'], false), {});
  assert.equal(r.tags[TAG], undefined, '只读时什么都不建');
  const ids = Array.from({ length: 130 }, (_, i) => `p${String(i).padStart(3, '0')}`);
  assert.deepEqual(await run(ids), {});
  const v = r.tags[TAG].rel.assets;
  assert.equal(v.length, 130);
  v[2].download_count = 7; v[125].download_count = 9;
  assert.deepEqual(await run([...ids, 'zz']), { p002: 7, p125: 9 });
  assert.equal(v.length, 131);
  // 已经下架的不算
  assert.deepEqual(await run(['p125']), { p125: 9 });
});
test('目录里有精选和安装次数；读不到次数时沿用上次的，也不倒退', async () => {
  const s = stage(), of = () => JSON.parse(Buffer.from(JSON.parse(s.branch.files['index-v2.json']).payload, 'base64'));
  s.repo.featured = ['weather', 'no-such', 'island', 'weather'];
  await s.round({ count: async ids => { assert(ids.includes('island')); return { island: 12, 'no-such': 3 }; } });
  assert.deepEqual([of().featured, of().installs], [['weather', 'island'], { island: 12 }]);
  await s.round({ count: async () => { throw new Error('断网'); } });
  assert.deepEqual(of().installs, { island: 12 });
  await s.round({ count: async () => ({ island: 2, weather: 5 }) });
  assert.deepEqual(of().installs, { island: 12, weather: 5 });
  await s.round({ renew: true });
  assert.deepEqual(of().installs, { island: 12, weather: 5 });
});
