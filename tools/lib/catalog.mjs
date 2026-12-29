// 新目录的规则：收集作者发布的版本、决定能不能自动收录、合成清单。
// 收集只读、没有任何凭据；发布前会用同样的规则再判断一遍
import { sha, ver, cmp, same, HEX, COMMIT, REPO, ID, kind } from './util.mjs';
import { inspect, picture, LIMIT } from './plugin.mjs';

/** 目前程序支持到的能力版本；更高的照样收，只有新版程序会显示能装 */
const RESERVED = ['island'];

/** 注册记录。owned：旧商店里已有的插件名，转交给作者时要写明 takeover */
export function registry(list, { owned, kinds }) {
  const errs = [], repos = new Set();
  for (const { file, r } of list) {
    const bad = m => errs.push(`registry/${file}: ${m}`);
    if (!r || typeof r !== 'object') { bad('不是 JSON 对象'); continue; }
    const odd = Object.keys(r).filter(k => !['id', 'repo', 'repositoryId', 'ownerId', 'channel', 'category', 'license', 'status', 'takeover'].includes(k));
    if (odd.length) bad(`不认识 ${odd.join('、')}`);
    if (!ID.test(r.id ?? '') || file !== `${r.id}.json`) bad('id 要和文件名一致，用小写字母、数字和连字符，2–32 个字符');
    // Only the first-party release feed may share the legacy island ID.
    const official = r.id === 'island' && r.repo === 'perfree/deskglaze-island' &&
      r.repositoryId === 1516200985 && r.ownerId === 34746579 && r.takeover === true;
    if ((RESERVED.includes(r.id) && !official) || /^(con|prn|aux|nul|com\d|lpt\d)$/.test(r.id)) bad('这个名字保留');
    if (owned.includes(r.id) && r.takeover !== true) bad('旧商店里已经有这个插件；确认转交后由维护者写上 "takeover": true');
    if (!REPO.test(r.repo ?? '')) bad('repo 写成 作者/仓库');
    if (repos.has(r.repo?.toLowerCase())) bad('一个仓库只收一个插件');
    repos.add(r.repo?.toLowerCase());
    if (![r.repositoryId, r.ownerId].every(n => Number.isSafeInteger(n) && n > 0)) bad('repositoryId、ownerId 要写数字');
    if (r.channel !== 'stable') bad('channel 只支持 stable');
    if (!kinds.includes(kind(r.category))) bad(`category 只能是 ${kinds.join('、')}`);
    if (typeof r.license !== 'string' || !/^[A-Za-z0-9.+ ()-]{2,60}$/.test(r.license)) bad('license 写许可证名称，如 MIT');
    if (r.status === 'legacy') {
      if (!owned.includes(r.id) || r.takeover !== true) bad('legacy 只适用于仍有旧版兼容包的接管条目');
    } else if (!['active', 'frozen', 'delisted'].includes(r.status)) bad('status 只能是 active、frozen、delisted、legacy');
  }
  return errs;
}
export function revocations(v, errs = []) {
  const seen = new Set();
  for (const r of v) {
    const ok = ID.test(r?.id ?? '') && Object.keys(r).sort().join() === 'id,reason,scope,sha256' && (r.scope === 'package' ? HEX.test(r.sha256 ?? '') : r.scope === 'all' && r.sha256 === null) && typeof r.reason === 'string' && r.reason && [...r.reason].length <= 80;
    const k = `${r?.id} ${r?.sha256}`;
    if (!ok) errs.push(`policy/revoked.json: ${r?.id} 写法不对`); else if (seen.has(k)) errs.push(`policy/revoked.json: ${r.id} 重复`);
    seen.add(k);
  }
  return errs;
}
export const banned = (revoked, id, pack) => revoked.some(r => r.id === id && (r.scope === 'all' || r.sha256 === pack));

/** 维护者的批准只对这一个包有效：身份、提交、内容、能力有一样不同就不算 */
export const approval = (reg, rel) => ({ repositoryId: reg.repositoryId, ownerId: reg.ownerId, tagCommit: rel.source.commit, version: rel.version, packageSha256: rel.package.sha256, iconSha256: rel.icon?.sha256 ?? null, previewSha256: rel.preview?.sha256 ?? null, capabilities: [...rel.permissions, ...rel.capabilities] });
export function approved(a, reg, rel) { return !!a && typeof a.reviewedBy === 'string' && a.reviewedBy.length > 0 && Object.entries(approval(reg, rel)).every(([k, v]) => same(a[k], v)); }
/** 为什么需要人看；空的就是可以自动收录。last：这个作者上一个收录的版本 */
export function reasons(reg, rel, entry, last) {
  const why = [], news = (a, b) => a.filter(x => !b.includes(x));
  if (!last) why.push('第一次收录');
  else {
    if (last.release.source.repositoryId !== reg.repositoryId || last.release.source.ownerId !== reg.ownerId) why.push('换了仓库或所有者');
    const p = news(rel.permissions, last.release.permissions), c = news(rel.capabilities, last.release.capabilities);
    if (p.length) why.push(`新增权限 ${p.join('、')}`);
    if (c.length) why.push(`新增能力 ${c.join('、')}`);
    if (!same(entry, last.entry)) why.push('改了执行入口');
  }
  if (rel.permissions.includes('run') || rel.capabilities.some(c => ['run', 'external-open'].includes(c))) why.push('能运行外部程序，每个版本都要看');
  return why;
}

const proseOf = m => ({ ...(m.about ? { about: m.about } : {}), ...(m.notes ? { notes: m.notes } : {}) });
const buildMeta = m => ({ name: m.name, desc: m.desc, author: m.author, ...proseOf(m) });
const buildRelease = ({ version, source, meta, files, pkg, icon, preview }) => ({
  version, source, api: meta.api, minApp: null, permissions: meta.permissions, capabilities: meta.capabilities,
  ...(meta.news ? { news: meta.news } : {}),
  package: pkg, files, icon, preview,
});

/** 看一个作者仓库。返回要更新的 { state } 和 { blobs }；新版本不合适时保留原来的，只记下 hold
 *  state：{ releases, meta, metaByPkg, entry, seen, hold } */
export async function visit(reg, old, { gh, approvals, full, mirrored = () => true }) {
  const s = structuredClone(old ?? { releases: [] }), blobs = new Map(), last = s.releases[0] ? { release: s.releases[0], entry: s.entry } : null;
  const hold = (version, why, more = {}) => ({ state: { ...s, hold: { version, why, ...more } }, blobs: new Map(), what: 'hold' });
  const who = await gh.repo(reg.repo);
  if (who.id !== reg.repositoryId || who.owner !== reg.ownerId || who.name.toLowerCase() !== reg.repo.toLowerCase() || !who.open) return hold(null, ['仓库改名、转让或重建过，核对后再更新注册记录']);
  // 上次没传到 CNB 的，要重新取一份内容
  const lack = last && ['package', 'icon', 'preview'].some(k => last.release[k] && !mirrored(`p-${reg.id}-v${last.release.version}/${last.release[k].name}`));
  // 有待处理的就不用缓存：批准文件可能刚合并
  const r = await gh.latest(reg.repo, s.hold || full || lack ? undefined : s.seen?.etag);
  if (r.status === 304) return { state: s, blobs, what: 'same' };
  const rel = r.json, version = rel.tag_name?.startsWith('v') ? rel.tag_name.slice(1) : '';
  if (rel.draft || rel.prerelease || !ver(version)) return hold(null, ['最新的正式发布，标签不是 v1.2.0 这样']);
  if (last && cmp(version, last.release.version) < 0) { delete s.hold; return { state: { ...s, seen: { etag: r.etag } }, blobs, what: 'older' }; }
  const commit = await gh.commit(reg.repo, rel.tag_name);
  const find = n => { const v = (rel.assets ?? []).filter(a => a.name === n && a.state !== 'starter'); if (v.length > 1) throw new Error(`有重复的附件 ${n}`); return v[0]; };
  const name = `${reg.id}-${version}.zip`, a = find(name);
  if (!a) return hold(version, [`发布里没有 ${name}`]);
  if (a.size > LIMIT.zip) return hold(version, ['安装包超过 24 MB']);
  const zip = await gh.asset(reg.repo, rel.tag_name, name, LIMIT.zip), sum = sha(zip);
  const swapped = last && cmp(version, last.release.version) === 0 && (sum !== last.release.package.sha256 || commit !== last.release.source.commit);
  if (swapped) return hold(version, ['同一个版本的包或标签被换过，已隔离。请作者发布新版本'], { packageSha256: sum, tagCommit: commit });
  const seen = { etag: r.etag };
  if (last && cmp(version, last.release.version) === 0) {
    delete s.hold;
    if (lack) {
      blobs.set(`p-${reg.id}-v${version}/${name}`, zip);
      for (const k of ['icon', 'preview']) { const f = last.release[k]; if (f) try { const b = await gh.asset(reg.repo, rel.tag_name, f.name, 512 << 10); if (sha(b) === f.sha256) blobs.set(`p-${reg.id}-v${version}/${f.name}`, b); } catch { /* 图片以后再补 */ } }
    }
    return { state: { ...s, seen }, blobs, what: 'same' };
  }

  const c = inspect(reg.id, version, zip);
  if (c.errs.length) return hold(version, c.errs.slice(0, 12), { packageSha256: sum });
  const pics = {};
  for (const [kind, names] of [['icon', ['icon.png']], ['preview', ['preview.jpg', 'preview.png']]]) {
    pics[kind] = null;
    const n = names.find(find);
    if (!n) continue;
    // 图片只是展示用的，取不到、不合规都不影响插件本身
    try { const b = await gh.asset(reg.repo, rel.tag_name, n, 512 << 10); if (!picture(kind, n, b)) { pics[kind] = { name: n, size: b.length, sha256: sha(b) }; blobs.set(`p-${reg.id}-v${version}/${n}`, b); } } catch { /* 下一个版本再说 */ }
  }
  const m = c.meta, wantFiles = c.files.map(f => ({ name: f.name, size: f.data.length, sha256: sha(f.data) })).sort((x, y) => x.name < y.name ? -1 : 1);
  const release = buildRelease({
    version,
    source: { type: 'github-release', repo: reg.repo, repositoryId: reg.repositoryId, ownerId: reg.ownerId, tag: rel.tag_name, commit },
    meta: m,
    files: wantFiles,
    pkg: { name, size: zip.length, sha256: sum },
    icon: pics.icon,
    preview: pics.preview,
  });
  const meta = buildMeta(m);
  const metaByPkg = { ...(s.metaByPkg ?? {}), [sum]: proseOf(m) };
  const why = reasons(reg, release, m.entry, last);
  if (why.length && !approved(approvals[`${reg.id}/${version}`], reg, release)) return hold(version, why, { approve: approval(reg, release) });
  blobs.set(`p-${reg.id}-v${version}/${name}`, zip);
  delete s.hold;
  return { state: { ...s, releases: [release, ...s.releases], meta, metaByPkg, entry: m.entry, seen }, blobs, what: 'new' };
}

/** 发布作业拿到收集结果后，不信它的结论，照同样的规则重查一遍 */
export function recheck(reg, old, now, blob, approvals) {
  const [r, ...rest] = now.releases;
  if (!same(rest, old?.releases ?? [])) throw new Error(`${reg.id}: 以前收录的版本被改动`);
  if (!r || typeof r !== 'object' || !r.source || typeof r.source !== 'object' || !r.package || typeof r.package !== 'object') throw new Error(`${reg.id}: 收集结果格式不对`);
  const pkgName = `${reg.id}-${r.version}.zip`;
  const zip = blob(`p-${reg.id}-v${r.version}/${pkgName}`), c = inspect(reg.id, r.version, zip), last = rest[0] ? { release: rest[0], entry: old.entry } : null;
  if (c.errs.length || sha(zip) !== r.package.sha256 || zip.length !== r.package.size) throw new Error(`${reg.id}: 安装包核对不上`);
  const wantFiles = c.files.map(f => ({ name: f.name, size: f.data.length, sha256: sha(f.data) })).sort((x, y) => x.name < y.name ? -1 : 1);
  const picCheck = (kind, f, names) => {
    if (f === null) return null;
    if (!f || typeof f !== 'object' || typeof f.name !== 'string' || !names.includes(f.name) || typeof f.sha256 !== 'string' || !HEX.test(f.sha256)) return undefined;
    const bytes = blob(`p-${reg.id}-v${r.version}/${f.name}`);
    if (picture(kind, f.name, bytes)) return undefined;
    return { name: f.name, size: bytes.length, sha256: sha(bytes) };
  };
  const wantIcon = picCheck('icon', r.icon, ['icon.png']), wantPreview = picCheck('preview', r.preview, ['preview.jpg', 'preview.png']);
  if (wantIcon === undefined || wantPreview === undefined) throw new Error(`${reg.id}: 图片元数据格式不对`);
  const wantSource = { type: 'github-release', repo: reg.repo, repositoryId: reg.repositoryId, ownerId: reg.ownerId, tag: `v${r.version}`, commit: r.source.commit };
  const wantPkg = { name: pkgName, size: zip.length, sha256: sha(zip) };
  const wantRelease = buildRelease({ version: r.version, source: wantSource, meta: c.meta, files: wantFiles, pkg: wantPkg, icon: wantIcon, preview: wantPreview });
  const wantMeta = buildMeta(c.meta);
  const wantMetaByPkg = { ...(old?.metaByPkg ?? {}), [wantPkg.sha256]: proseOf(c.meta) };
  if (!same(r, wantRelease) || !same(now.entry, c.meta.entry) || !same(now.meta, wantMeta) || !same(now.metaByPkg ?? null, wantMetaByPkg)) throw new Error(`${reg.id}: 收集结果与安装包不一致`);
  if (typeof r.source.commit !== 'string' || !COMMIT.test(r.source.commit) || last && cmp(r.version, last.release.version) <= 0) throw new Error(`${reg.id}: 来源不对`);
  if (reasons(reg, r, c.meta.entry, last).length && !approved(approvals[`${reg.id}/${r.version}`], reg, r)) throw new Error(`${reg.id}: 没有批准`);
}

/** 留下最新的，以及能力要求更低、旧一些的程序还用得上的 */
export function keep(list) {
  const v = [];
  for (const r of list) if (!v.length || r.api < v.at(-1).api) v.push(r);
  return v;
}

/** 合成清单内容。ready(标签/文件名)：CNB 上已经核对过的才能写进去 */
export function compose({ legacy, regs, state, revoked, top, featured = [], installs = {}, categories, ready }) {
  const out = [], lost = [], ids = [...new Set([...Object.keys(legacy), ...regs.map(r => r.id)])].sort();
  for (const id of ids) {
    const reg = regs.find(r => r.id === id), s = state[id], l = legacy[id];
    if (reg?.status === 'delisted') continue;
    const good = r => !banned(revoked, id, r.package.sha256);
    const tag = r => r.source.type === 'legacy' ? `legacy-${id}-${r.source.ref}` : `p-${id}-v${r.version}`;
    // Suspend the external feed without revoking packages or losing the legacy entry.
    const own = reg?.status === 'legacy' ? [] : (s?.releases ?? []).filter(good);
    const all = [...keep(own.filter(r => ready(`${tag(r)}/${r.package.name}`))), ...(l && good(l.release) ? [l.release] : [])].filter(r => ready(`${tag(r)}/${r.package.name}`));
    if (!all.length) { if ((s?.releases.length || l) && !banned(revoked, id, null) && (own.length || l && good(l.release))) lost.push(id); continue; }
    const m = all[0].source.type === 'legacy' ? l.meta : s.meta, pic = (r, k) => r[k] && ready(`${tag(r)}/${r[k].name}`) ? r[k] : null;
    // 按实际选中的主版本匹配 about / notes，避免最新包镜像失败或被撤销回退旧版时展示新版文案
    const prose = all[0].source.type === 'legacy'
      ? proseOf(l.meta)
      : (s.metaByPkg && Object.hasOwn(s.metaByPkg, all[0].package.sha256)
        ? s.metaByPkg[all[0].package.sha256]
        : (all[0].package.sha256 === s.releases[0]?.package.sha256 ? proseOf(s.meta) : {}));
    out.push({ id, category: kind(reg?.category ?? l.meta.category), author: m.author, name: m.name, desc: m.desc, ...prose, releases: all.map(r => ({ ...r, icon: pic(r, 'icon'), preview: pic(r, 'preview') })) });
  }
  const has = id => out.some(p => p.id === id);
  return { content: { top: has(top) ? top : null, featured: [...new Set(featured)].filter(has), installs: Object.fromEntries(Object.entries(installs).filter(([id]) => has(id)).sort(([a], [b]) => a < b ? -1 : 1)), categories, plugins: out, revoked }, lost };
}

/** 发布前最后一道：不能悄悄少了插件，历史撤销只增不减 */
export function regress(prev, content, { delisted, allowed = [] }) {
  const errs = [];
  if (!content.plugins.length) errs.push('目录是空的');
  for (const p of prev?.plugins ?? []) if (!content.plugins.some(x => x.id === p.id) && !delisted.includes(p.id) && !allowed.includes(p.id) && !content.revoked.some(r => r.id === p.id)) errs.push(`${p.id} 不见了`);
  for (const r of prev?.revoked ?? []) if (!content.revoked.some(x => x.id === r.id && x.scope === r.scope && x.sha256 === r.sha256)) errs.push(`${r.id} 的撤销记录不能删`);
  if (prev?.top && !content.top && !delisted.includes(prev.top) && !content.revoked.some(r => r.id === prev.top)) errs.push('推荐的插件不见了');
  return errs;
}
