// 假的 GitHub 和 CNB，都在内存里。没有登记的地址一律当作连不上，所以测试绝不会碰到真实网络
import { sha } from '../tools/lib/util.mjs';
import { pack } from '../tools/lib/zip.mjs';

const reply = (status, body = '', headers = {}) => new Response(status === 204 || status === 304 ? null : body, { status, headers });
const js = (o, h) => reply(200, JSON.stringify(o), h);

/** 一张合规的 PNG 头（检查只看文件头） */
export function png(w, h, more = 0) { const b = Buffer.alloc(33 + more); Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(b); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; }

export class World {
  constructor() { this.repos = {}; this.cnb = {}; this.calls = []; this.down = []; this.faults = []; this.next = 1; }
  /** 登记作者仓库 */
  repo(name, id = 100, owner = 10) { return this.repos[name] = { id, owner, name, tags: {}, latest: null }; }
  /** 作者发布一个版本；assets：{ 文件名: 内容 } */
  release(name, tag, assets, { commit = sha(tag + Object.keys(assets) + this.next++).slice(0, 40), latest = true, ...more } = {}) {
    const r = this.repos[name];
    r.tags[tag] = { commit, assets, rel: { tag_name: tag, draft: false, prerelease: false, html_url: '', published_at: '2026-12-26T00:00:00Z', body: '', ...more, assets: Object.entries(assets).map(([n, b]) => ({ id: this.next++, name: n, size: b.length, state: 'uploaded', digest: 'sha256:' + sha(b), browser_download_url: `https://github.com/${name}/releases/download/${tag}/${n}` })) } };
    if (latest) r.latest = tag;
    return r.tags[tag];
  }
  /** 让某类请求失败：match 是地址的一部分，times 次后恢复 */
  fail(match, status = 500, times = Infinity, method) { this.faults.push({ match, status, times, method }); }
  count(match, method) { return this.calls.filter(c => c.url.includes(match) && (!method || c.method === method)).length; }

  fetch = async (url, { method = 'GET', headers = {}, body } = {}) => {
    const u = new URL(url), p = decodeURIComponent(u.pathname), auth = headers.Authorization;
    this.calls.push({ url, method, auth });
    if (this.down.some(h => u.host === h || u.host.endsWith('.' + h))) throw new TypeError('fetch failed');
    const f = this.faults.find(f => url.includes(f.match) && f.times > 0 && (!f.method || f.method === method));
    if (f) { f.times--; return reply(f.status, '<html>验证码</html>'); }
    // 凭据只能出现在各自的接口上
    if (auth && !['api.github.com', 'uploads.github.com', 'api.cnb.cool'].includes(u.host)) throw new Error('把令牌发给了别的主机：' + u.host);
    const is = u.host === 'api.github.com' && p.match(/^\/repos\/([^/]+\/[^/]+)\/issues(?:\/(\d+))?(\/comments)?$/);
    if (is) return this.issues(this.repos[is[1]].issues, Number(is[2]), !!is[3], method, body && JSON.parse(body), u);
    if (method === 'POST' && u.host === 'api.github.com') { const r = this.repos[p.split('/').slice(2, 4).join('/')], o = JSON.parse(body); r.tags[o.tag_name] = { assets: {}, rel: { id: this.next++, tag_name: o.tag_name, assets: [] } }; return reply(201, JSON.stringify(r.tags[o.tag_name].rel)); }
    if (u.host === 'uploads.github.com') { const r = Object.values(this.repos[p.split('/').slice(2, 4).join('/')].tags).find(t => String(t.rel.id) === p.split('/')[5]); r.rel.assets.push({ name: u.searchParams.get('name'), download_count: 0 }); return reply(201, '{}'); }
    if (u.host === 'api.github.com') return this.github(p, headers, u);
    if (u.host === 'github.com') { const m = p.match(/^\/([^/]+\/[^/]+)\/releases\/download\/([^/]+)\/(.+)$/), t = m && this.repos[m[1]]?.tags[m[2]]; return t?.assets[m[3]] ? reply(302, '', { location: `https://release-assets.githubusercontent.com/x/${m[1]}/${m[2]}/${m[3]}?sig=secret` }) : reply(404); }
    if (u.host === 'release-assets.githubusercontent.com') { const m = p.match(/^\/x\/([^/]+\/[^/]+)\/([^/]+)\/(.+)$/); return reply(200, this.repos[m[1]].tags[m[2]].assets[m[3]]); }
    if (u.host === 'cnb.cool') { const m = p.match(/^\/([^/]+\/[^/]+)\/-\/releases\/download\/(.+)$/); return m ? reply(302, '', { location: `https://asset.cnb.cool/assets/t/${Buffer.from(m[1] + '|' + m[2]).toString('base64url')}` }) : reply(404); }
    if (u.host === 'asset.cnb.cool') { const [repo, k] = Buffer.from(p.split('/').at(-1), 'base64url').toString().split('|'), i = k.indexOf('/'), b = this.cnb[repo]?.[k.slice(0, i)]?.files[k.slice(i + 1)]; return b ? reply(200, b) : reply(404, '{}'); }
    if (u.host === 'api.cnb.cool') return this.cnbApi(u, p, method, auth, body);
    if (u.host === 'upload.example.com') { this.pending[p.slice(1)].data = Buffer.from(body); return reply(200); }
    throw new TypeError('fetch failed');
  };
  issues(all, n, note, method, o, u) {
    if (method === 'GET') return js(all.slice((u.searchParams.get('page') - 1) * 100, u.searchParams.get('page') * 100));
    if (method === 'POST' && !n) { all.push({ number: this.next++, state: 'open', user: { login: 'github-actions[bot]' }, comments: [], ...o }); return reply(201, '{}'); }
    const i = all.find(i => i.number === n);
    if (note) i.comments.push(o.body); else Object.assign(i, o);
    return reply(note ? 201 : 200, '{}');
  }
  github(p, headers, u) {
    const m = p.match(/^\/repos\/([^/]+\/[^/]+)(.*)$/), r = this.repos[m?.[1]];
    if (!r) return reply(404);
    const h = { 'x-ratelimit-remaining': String(this.left ?? 5000), 'x-ratelimit-reset': '0' };
    if (m[2] === '') return js({ id: r.id, owner: { id: r.owner }, full_name: r.name, private: false }, h);
    if (m[2] === '/releases/latest') { if (!r.latest) return reply(404); const o = r.tags[r.latest].rel, etag = `"${sha(JSON.stringify(o))}"`; return headers['If-None-Match'] === etag ? reply(304, null, h) : js(o, { ...h, etag }); }
    let x = m[2].match(/^\/releases\/tags\/(.+)$/); if (x) return r.tags[x[1]] ? js(r.tags[x[1]].rel, h) : reply(404);
    x = m[2].match(/^\/releases\/(\d+)\/assets$/); if (x) { const v = Object.values(r.tags).find(t => String(t.rel.id) === x[1]).rel.assets, n = Number(u.searchParams.get('page')); return js(v.slice((n - 1) * 100, n * 100), h); }
    // 附注标签：先指向标签对象，再指向提交
    x = m[2].match(/^\/git\/ref\/tags\/(.+)$/); if (x) return r.tags[x[1]] ? js({ object: { type: 'tag', sha: 't-' + x[1] } }, h) : reply(404);
    x = m[2].match(/^\/git\/tags\/t-(.+)$/); if (x) return js({ object: { type: 'commit', sha: r.tags[x[1]].commit } }, h);
    return reply(404);
  }
  pending = {};
  cnbApi(u, p, method, auth, body) {
    if (auth !== 'Bearer cnb-token') return reply(401, '{"errcode":16}');
    const [, repo, rest] = p.match(/^\/([^/]+\/[^/]+)\/-\/releases(.*)$/) ?? [], all = this.cnb[repo] ??= {};
    const o = body && JSON.parse(body), out = ([tag, r]) => ({ id: r.id, tag_name: tag, make_latest: r.latest, assets: Object.keys(r.files).map(name => ({ name })) });
    let m = rest.match(/^\/tags\/(.+)$/);
    if (m) return all[m[1]] ? js(out([m[1], all[m[1]]])) : reply(404, '{}');
    if (rest === '' && method === 'POST') { all[o.tag_name] = { id: 'r' + this.next++, latest: o.make_latest, prerelease: o.prerelease, files: {} }; return reply(201, JSON.stringify(out([o.tag_name, all[o.tag_name]]))); }
    m = rest.match(/^\/([^/]+)\/asset-upload-url$/);
    if (m) { const r = Object.values(all).find(r => r.id === m[1]); if (r.files[o.asset_name] && !o.overwrite) return reply(409, '{}'); const t = 'u' + this.next++; this.pending[t] = { r, name: o.asset_name, size: o.size }; return reply(201, JSON.stringify({ upload_url: `https://upload.example.com/${t}`, verify_url: this.verify ?? `https://api.cnb.cool/${repo}/-/releases/${m[1]}/asset-upload-confirmation/${t}/x?ttl=1`, expires_in_sec: 60 })); }
    m = rest.match(/^\/([^/]+)\/asset-upload-confirmation\/([^/]+)\//);
    if (m) { const w = this.pending[m[2]]; if (w.data?.length !== w.size || u.searchParams.get('ttl') !== '0') return reply(400, '{}'); w.r.files[w.name] = w.data; return reply(200); }
    return reply(404, '{}');
  }
}

/** 代替 dist-v1 分支 */
export class Memory {
  constructor(files = null) { this.files = files; this.saves = 0; }
  async load() { this.at = this.saves; return this.files && Object.fromEntries(Object.entries(this.files).map(([k, b]) => [k, Buffer.from(b)])); }
  async save(files) { if (this.at !== this.saves) throw new Error('别人抢先提交了'); this.files = files; this.at = ++this.saves; }
}

export const author = (id, version, more = {}, files = {}) => {
  const v = { name: '天气示例', desc: '展示示例文字，不联网', author: 'sample-author', tag: '生活', version, api: '4', js: 'main.js', icon: 'E916', ...more };
  const all = { 'plugin.ini': Buffer.from(Object.entries(v).filter(x => x[1] !== null).map(([k, x]) => `${k}=${x}\n`).join('')), 'main.js': Buffer.from(`desk.on('tick', () => ({ text: '晴 ${version}' }));\n`), ...files };
  return { [`${id}-${version}.zip`]: pack(Object.entries(all).filter(x => x[1]).map(([name, data]) => ({ name, data }))) };
};
