// 新商店的目录：收集 → 核对 → 镜像到 CNB → 签名 → 发布到 dist-v1 分支和 CNB。维护说明见 docs/maintain.md
//   node tools/catalog.mjs --offline --dry-run        用自带的假数据走一遍，不联网
//   node tools/catalog.mjs --stage collect --out 目录  收集，只读，不需要凭据（可加 --id 插件名、--full 重查没变的）
//   node tools/catalog.mjs --stage publish --out 目录  复核、镜像、签名、发布（--dry-run 只看会做什么）
//   加 --renew 只续签，--mirror 只补镜像，--init 第一次发布
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { args, sha, same, quiet, validate, ID } from './lib/util.mjs';
import { open, seal, next, loadKey, pubHex } from './lib/seal.mjs';
import { load as legacyLoad, fromGit } from './lib/legacy.mjs';
import { registry, revocations, visit, recheck, compose, regress, banned } from './lib/catalog.mjs';
import { LIMIT } from './lib/plugin.mjs';
import { Cnb } from './lib/cnb.mjs';
import { GitHub, Branch } from './lib/github.mjs';
import { installs } from './lib/installs.mjs';
import { waits } from './lib/waits.mjs';

const root = path.resolve(import.meta.dirname, '..');
const FILE = 'index-v2.json', CHANNEL = 'channel-v1', FREE = 100 * 2 ** 30;
const json = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const rows = f => fs.readFileSync(f, 'utf8').split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#'));
const names = d => fs.existsSync(d) ? fs.readdirSync(d).filter(f => !f.startsWith('.')) : [];

/** 仓库里由维护者审核过的东西 */
export function repoFiles(dir = root) {
  const approvals = {};
  for (const id of names(path.join(dir, 'policy/approvals'))) for (const f of names(path.join(dir, 'policy/approvals', id))) approvals[`${id}/${f.replace(/\.json$/, '')}`] = json(path.join(dir, 'policy/approvals', id, f));
  return {
    regs: names(path.join(dir, 'registry')).filter(f => f.endsWith('.json')).map(file => ({ file, r: json(path.join(dir, 'registry', file)) })), approvals,
    firstListedAt: json(path.join(dir, 'policy/first-listed.json')),
    revoked: json(path.join(dir, 'policy/revoked.json')), removed: json(path.join(dir, 'policy/v1-removed.json')), index: fs.readFileSync(path.join(dir, 'index.txt'), 'utf8'), more: fs.existsSync(path.join(dir, 'index-more.txt')) ? fs.readFileSync(path.join(dir, 'index-more.txt'), 'utf8') : null, top: rows(path.join(dir, 'top.txt'))[0] ?? null,
    featured: fs.existsSync(path.join(dir, 'featured.txt')) ? rows(path.join(dir, 'featured.txt')) : [],
    categories: rows(path.join(dir, 'tags.txt')).map(l => l.split('=').map(s => s.trim())).map(([name, en]) => ({ name, en })), read: fromGit(dir), schema: json(path.join(root, 'schemas/index-v2.json')),
  };
}

/** 上次发布的清单和状态。查不到和「还没有」是两回事：后者必须写明 --init */
export async function baseline(branch, keys, now, init) {
  const f = await branch.load();
  if (!f) { if (!init) throw new Error('还没有 dist-v1 分支。第一次发布请加 --init'); return { state: { serial: 0, sha: null, plugins: {}, legacy: {}, mirror: {}, revoked: [], cursor: null }, text: null, doc: null }; }
  if (!f[FILE] || !f['state.json']) throw new Error('dist-v1 分支不完整，请人工检查，不能当作第一次发布');
  const text = f[FILE].toString('utf8'), state = JSON.parse(f['state.json'].toString('utf8')), o = open('store', keys, text, now);
  if (o.doc.serial !== state.serial || o.sha !== state.sha) throw new Error('dist-v1 的清单与状态对不上');
  return { state, text, doc: o.doc };
}
export function check(repo) {
  const legacy = [...`${repo.index}\n${repo.more ?? ''}`.matchAll(/^\[(.+)\]$/gm)].map(m => m[1]);
  const errs = [...registry(repo.regs, { owned: legacy, kinds: repo.categories.map(c => c.name) }), ...revocations(repo.revoked)];
  for (const [id, time] of Object.entries(repo.firstListedAt)) {
    if (!ID.test(id) || !Number.isSafeInteger(time) || time < 1) errs.push(`policy/first-listed.json: ${id} 的首次上架时间记录不合规`);
  }
  if (errs.length) throw new Error(errs.join('\n'));
}
const union = (a, b) => [...a, ...b.filter(x => !a.some(y => y.id === x.id && y.scope === x.scope && y.sha256 === x.sha256))];

/** 收集：返回 { plugins 有变化的, blobs, report, cursor }。一个作者出错只影响它自己 */
export async function collect({ repo, base, gh, only, full, budget = 100 }) {
  check(repo);
  const list = repo.regs.map(x => x.r).filter(r => r.status === 'active' && (!only || r.id === only)).sort((a, b) => a.id < b.id ? -1 : 1);
  if (only && !list.length) throw new Error(`没有注册 ${only}，或者它已冻结、下架`);
  const at = Math.max(0, list.findIndex(r => r.id > (base.state.cursor ?? ''))), line = [...list.slice(at), ...list.slice(0, at)];
  const plugins = {}, blobs = new Map(), report = [];
  let cursor = null, stop = false;
  const revoked = union(base.state.revoked, repo.revoked);
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let r; !stop && (r = line.shift());) {
      // 留一些额度给别的作业；没轮到的下一轮从这里继续
      if (gh.left < budget) { stop = true; cursor = r.id; report.push({ id: r.id, what: 'later', why: ['接口额度快用完，下一轮继续'] }); return; }
      const old = base.state.plugins[r.id];
      try {
        const v = await visit(r, old, { gh, approvals: repo.approvals, full, mirrored: k => !!base.state.mirror[k] });
        if (v.what === 'new' && banned(revoked, r.id, v.state.releases[0].package.sha256)) { report.push({ id: r.id, what: 'revoked', why: ['这个包已被撤销'] }); continue; }
        if (!same(v.state, old)) plugins[r.id] = v.state;
        for (const [k, b] of v.blobs) blobs.set(k, b);
        report.push({ id: r.id, what: v.what, version: v.state.releases[0]?.version, ...(v.state.hold ? { why: v.state.hold.why, next: v.state.hold.version, approve: v.state.hold.approve } : {}) });
      } catch (e) { report.push({ id: r.id, what: 'fail', why: [e.message] }); }
    }
  }));
  return { plugins, blobs, report: report.sort((a, b) => a.id < b.id ? -1 : 1), cursor };
}

/** 发布。先写 dist-v1（提交成功序号才算数），再把同一份文件放到 CNB；CNB 没放成的，下次运行会补上 */
/** count(插件们)：读安装次数。读不到时沿用上次的，不影响发布 */
export async function publish({ repo, base, got, branch, cnb, keys, kid, key, now, renew, mirror, dry, count, log = console.log }) {
  check(repo);
  const state = structuredClone(base.state), regs = repo.regs.map(x => x.r), blob = k => { const b = got.blobs.get(k); if (!b) throw new Error(`没有 ${k} 的内容`); return b; };
  const sameField = (a, b, k) => (!!a && Object.hasOwn(a, k)) === (!!b && Object.hasOwn(b, k)) && (!a || !Object.hasOwn(a, k) || same(a[k], b[k]));
  if (!renew && !mirror) for (const [id, s] of Object.entries(got.plugins)) {
    const reg = regs.find(r => r.id === id && r.status === 'active');
    if (!reg) continue;
    const prev = state.plugins[id];
    if (s.releases.length > (prev?.releases.length ?? 0)) recheck(reg, prev, s, blob, repo.approvals);
    else if (!same(s.releases, prev?.releases ?? []) || !sameField(s, prev, 'meta') || !sameField(s, prev, 'metaByPkg') || !sameField(s, prev, 'entry')) throw new Error(`${id}: 以前收录的版本或元数据被改动`);
    state.plugins[id] = s;
  }
  // 撤销只增不减，续签时也一起生效
  state.revoked = union(state.revoked, repo.revoked);
  const was = Object.fromEntries(Object.entries(state.legacy).map(([k, v]) => [k, v.release])), l = renew ? null : legacyLoad(repo.index, repo.read, was);
  // 文件太大、旧商店放不下的
  if (l && repo.more) {
    const m = legacyLoad(repo.more, repo.read, was, LIMIT.total);
    for (const [id, p] of Object.entries(m.plugins)) { if (l.plugins[id]) throw new Error(`${id} 同时在两份清单里`); l.plugins[id] = p; }
    for (const [k, b] of m.blobs) l.blobs.set(k, b);
  }
  if (l) { state.legacy = l.plugins; state.cursor = got.cursor; }

  // 每个要用到的文件：CNB 上核对过的才记进 mirror
  const failed = [], all = new Map([...(l?.blobs ?? []), ...got.blobs]);
  const wanted = Object.entries({ ...state.plugins }).flatMap(([id, s]) => s.releases.flatMap(r => [r.package, r.icon, r.preview].filter(Boolean).map(f => ({ k: `p-${id}-v${r.version}/${f.name}`, f })))).concat(Object.entries(state.legacy).flatMap(([id, { release: r }]) => [r.package, r.icon, r.preview].filter(Boolean).map(f => ({ k: `legacy-${id}-${r.source.ref}/${f.name}`, f }))));
  let used = Object.values(state.mirror).reduce((n, m) => n + m.size, 0);
  const line = renew ? [] : wanted.filter(w => state.mirror[w.k]?.sha256 !== w.f.sha256);
  if (used > FREE * 0.7) log(`⚠ CNB 已占用约 ${(used / 2 ** 30).toFixed(1)} GB，接近免费额度`);
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let w; (w = line.shift());) try {
      if (!cnb) throw new Error('没有配置 CNB');
      if (used + w.f.size > FREE * 0.85) throw new Error('CNB 占用超过 85%，暂停新增');
      const i = w.k.indexOf('/'), tag = w.k.slice(0, i), name = w.k.slice(i + 1), b = all.get(w.k) ?? await cnb.read(tag, name);
      if (!b || b.length !== w.f.size || sha(b) !== w.f.sha256) throw new Error('手头没有这个文件，下次收集时会重取');
      await cnb.put(tag, name, b, { info: { name: tag, body: 'DeskGlaze 插件的官方镜像。原始来源和许可见 https://github.com/perfree/deskglaze-plugins' } });
      state.mirror[w.k] = { sha256: w.f.sha256, size: w.f.size };
      used += w.f.size;
    } catch (e) { failed.push(`${w.k}: ${e.message}`); }
  }));

  let times = base.doc?.installs ?? {};
  if (count && !renew && !mirror) try {
    // 文件被删过、重新数起时，不让次数倒退
    for (const [id, n] of Object.entries(await count([...new Set([...Object.keys(state.legacy), ...regs.filter(r => r.status !== 'delisted').map(r => r.id)])].sort()))) times = { ...times, [id]: Math.max(n, times[id] ?? 0) };
  } catch (e) { log(`⚠ 没有读到安装次数，沿用上次的：${e.message}`); }
  const { content, lost } = compose({ legacy: state.legacy, regs, state: state.plugins, revoked: state.revoked, top: repo.top, featured: repo.featured, installs: times, categories: repo.categories, ready: k => !!state.mirror[k] });
  const errs = regress(base.doc, content, { delisted: regs.filter(r => r.status === 'delisted').map(r => r.id), allowed: repo.removed });
  // 第一次必须一个不少；以后个别没镜像好的，保留它上次的版本
  if (!base.doc) errs.push(...lost.map(id => `${id} 还没有镜像好`));
  if (errs.length) throw new Error(['目录不完整，没有发布：', ...errs, ...failed].join('\n'));
  // 按 ID 独立保存，下架、升级和旧插件转交作者时都沿用首次上架时间。
  const first = Object.assign(Object.create(null), repo.firstListedAt, state.firstListedAt);
  for (const p of base.doc?.plugins ?? []) if (p.firstListedAt) first[p.id] = p.firstListedAt;
  // index.txt 已在旧商店公开。index-more.txt 和独立发布的插件要等真正进入签名目录。
  for (const { id } of l?.index.list ?? []) first[id] ??= l.index.time;
  for (const p of content.plugins) p.firstListedAt = first[p.id] ??= now;
  state.firstListedAt = first;
  const doc = next('store', base.doc, content, now, state.serial + 1);
  let text = base.text;
  if (doc) {
    const bad = validate(repo.schema, doc);
    if (bad.length) throw new Error('目录不符合 schemas/index-v2.json：\n' + bad.slice(0, 20).join('\n'));
    if (dry) log(`预演：会签发序号 ${doc.serial}，${doc.plugins.length} 个插件`);
    else {
      text = seal('store', kid, doc, key);
      const o = open('store', keys, text, now);
      Object.assign(state, { serial: doc.serial, sha: o.sha });
    }
  }
  if (!dry && !same(state, base.state)) await branch.save({ [FILE]: Buffer.from(text), 'state.json': Buffer.from(JSON.stringify(state, null, 1) + '\n') }, doc ? `目录 ${doc.serial}` : '更新收集状态');
  // 固定入口每次都核对：上次没放成的在这里补上，放的始终是 dist-v1 里那一份
  if (cnb && !dry && text) try { if (await cnb.put(CHANNEL, FILE, Buffer.from(text), { over: true, info: { name: '插件目录', body: '程序读取的固定入口，自动更新，请勿手动修改' } })) log('CNB 的目录已更新'); } catch (e) { failed.push(`${CHANNEL}/${FILE}: ${e.message}`); }
  return { doc, text, state, failed, used };
}

const WHAT = { new: '新收录', same: '没有变化', older: '作者的最新发布比已收录的旧，不回退', hold: '待处理', fail: '失败', later: '没轮到', revoked: '已撤销' };
export function summary(got, res) {
  const v = ['## 插件目录', '', res?.doc ? `签发序号 ${res.doc.serial}，${res.doc.plugins.length} 个插件` : res ? '内容没有变化，没有重新签发' : '收集结果', ''];
  for (const [k, t] of Object.entries(WHAT)) { const n = got.report.filter(r => r.what === k); if (n.length) v.push(`- ${t}：${n.length} 个`); }
  for (const r of got.report.filter(r => r.why)) {
    v.push('', `### ${r.id}${r.next ? ' ' + quiet(r.next) : ''}`, ...r.why.map(w => `- ${quiet(w)}`));
    // 内容只有数字、摘要和固定的能力名，可以原样贴出来
    if (r.approve) v.push('', `看过安装包后，把下面的内容存成 \`policy/approvals/${r.id}/${r.approve.version}.json\`，补上 reviewedBy：`, '```json', JSON.stringify({ ...r.approve, reviewedBy: '' }, null, 2), '```');
  }
  if (res?.failed.length) v.push('', '### 没有完成', ...res.failed.map(f => `- ${quiet(f)}`), '', '重新运行 catalog 工作流会只补这些。');
  return v.join('\n') + '\n';
}

async function main() {
  const a = args(process.argv.slice(2), { stage: 1, out: 1, id: 1, full: 0, renew: 0, mirror: 0, init: 0, 'dry-run': 0, offline: 0 }), env = process.env, dry = !!a['dry-run'];
  if (a.offline) { const { demo } = await import('../tests/demo.mjs'); return demo({ id: a.id, dry }); }
  const conf = json(path.join(root, 'policy/keys.json')), now = Math.floor(Date.now() / 1000), stage = a.stage ?? 'collect', out = a.out ?? 'out';
  if (!['collect', 'publish'].includes(stage)) throw new Error('--stage 只能是 collect 或 publish');
  const repo = repoFiles(), branch = new Branch({ dir: root, dry }), gh = new GitHub({ fetch, token: env.GITHUB_TOKEN }), base = await baseline(branch, conf.keys, now, a.init);
  const say = t => { console.log(t); if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, t); };
  if (stage === 'collect') {
    const got = a.renew || a.mirror ? { plugins: {}, blobs: new Map(), report: [], cursor: base.state.cursor } : await collect({ repo, base, gh, only: a.id, full: a.full });
    fs.mkdirSync(out, { recursive: true });
    // 文件以摘要命名，名字里没有外来的内容
    const blobs = [...got.blobs].map(([k, b]) => { fs.writeFileSync(path.join(out, sha(b)), b); return [k, sha(b)]; });
    fs.writeFileSync(path.join(out, 'plan.json'), JSON.stringify({ serial: base.state.serial, plugins: got.plugins, report: got.report, cursor: got.cursor, blobs }));
    return say(summary(got));
  }
  const p = json(path.join(out, 'plan.json'));
  if (p.serial !== base.state.serial) throw new Error('收集之后已经有别的发布，请重新运行');
  const got = { ...p, blobs: new Map(p.blobs.map(([k, h]) => { if (!/^[0-9a-f]{64}$/.test(h)) throw new Error('收集结果不对'); const b = fs.readFileSync(path.join(out, h)); if (sha(b) !== h) throw new Error('收集结果被改动'); return [k, b]; })) };
  let key;
  if (!dry) {
    for (const k of ['STORE_SIGNING_KEY_B64', 'CNB_TOKEN', 'CNB_REPO']) if (!env[k]) throw new Error(`没有配置 ${k}，见 docs/maintain.md`);
    key = loadKey(env.STORE_SIGNING_KEY_B64);
    if (conf.keys[conf.current] !== pubHex(key)) throw new Error('签名私钥与 policy/keys.json 里的公钥不是一对');
    if (env.CNB_REPO !== conf.cnb) throw new Error('CNB_REPO 与 policy/keys.json 不一致');
  }
  const cnb = conf.cnb ? new Cnb({ repo: conf.cnb, token: env.CNB_TOKEN, fetch, dry, log: console.log }) : null;
  const own = env.GITHUB_REPOSITORY, count = own && env.GITHUB_TOKEN ? ids => installs({ gh, fetch, repo: own, token: env.GITHUB_TOKEN, ids, write: !dry }) : null;
  const res = await publish({ repo, base, got, branch, cnb, keys: conf.keys, kid: conf.current, key, now, renew: a.renew, mirror: a.mirror, dry, count });
  say(summary(got, res));
  // 提醒维护者去批准；没提醒成不影响已经发布的目录，下次运行会补上
  if (own && env.GITHUB_TOKEN) try {
    for (const t of await waits({ gh, fetch, token: env.GITHUB_TOKEN, own, regs: repo.regs.map(x => x.r), plugins: res.state.plugins, dry })) console.log((dry ? '预演：' : '') + t);
  } catch (e) { console.log(`::warning::等批准的 issue 没有更新：${quiet(e.message)}`); }
  if (res.failed.length) process.exitCode = 1;
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main().catch(e => { console.error('✗ ' + e.message); process.exitCode = 1; });
