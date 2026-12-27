// 安装次数：installs-v1 这个发布里每个插件有一个几个字节的文件，程序第一次装好某个插件时下载它一次，GitHub 会数下载了几次。
// 除了「有人下载了这个文件」，不收集任何东西
import { Fail, once } from './net.mjs';

export const TAG = 'installs-v1';
const HEAD = token => ({ Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', Authorization: `Bearer ${token}` });

/** 读出 { 插件: 次数 }，并给新插件补上文件。write 为假时只读 */
export async function installs({ gh, fetch, repo, token, ids, write }) {
  const post = async (url, body, type) => {
    const r = await once(fetch, url, { method: 'POST', body, max: 4 << 20, headers: { ...HEAD(token), 'Content-Type': type } });
    if (r.status !== 201) throw new Fail(`安装次数：GitHub 返回 ${r.status}`, r.status);
    return JSON.parse(r.body.toString('utf8'));
  };
  let rel;
  try { rel = await gh.release(repo, TAG); } catch (e) {
    if (e.status !== 404) throw e;
    if (!write) return {};
    rel = await post(`https://api.github.com/repos/${repo}/releases`, JSON.stringify({ tag_name: TAG, name: '安装次数', body: '用来数插件的安装次数，自动维护，请勿修改或删除：删掉文件，次数会从头数起。', prerelease: true, make_latest: 'false' }), 'application/json');
  }
  const out = {}, have = new Set();
  for (let page = 1; page <= 50; page++) {
    const { json } = await gh.api(`/repos/${repo}/releases/${rel.id}/assets?per_page=100&page=${page}`);
    for (const a of json) { const id = a.name.replace(/\.txt$/, ''); have.add(id); if (ids.includes(id) && Number.isSafeInteger(a.download_count) && a.download_count > 0) out[id] = a.download_count; }
    if (json.length < 100) break;
  }
  if (write) for (const id of ids.filter(i => !have.has(i))) await post(`https://uploads.github.com/repos/${repo}/releases/${rel.id}/assets?name=${id}.txt`, id, 'text/plain');
  return out;
}
