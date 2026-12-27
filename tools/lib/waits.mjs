// 有版本等批准时开一个 issue，维护者就能收到邮件；批准后自动关掉。
// 每个版本单独开：改已有的 issue 不会再发邮件。只认机器人自己开的，别人照着写的不算
import { Fail, once } from './net.mjs';
import { quiet } from './util.mjs';

const BOT = 'github-actions[bot]', MARK = /<!-- wait:([a-z0-9-]+)\/([0-9.]+)\/([0-9a-f]{64}) -->/;
const page = u => `https://github.com/${u}`;

/** 一个等批准的版本 → issue。mail：维护者的 GitHub 名字，@ 到了才一定有邮件 */
export function issue({ reg, hold, last, own, mail }) {
  const a = hold.approve, v = a.version, file = `policy/approvals/${reg.id}/${v}.json`, text = JSON.stringify({ ...a, reviewedBy: '' }, null, 2) + '\n';
  return {
    title: `等待批准：${reg.id} ${v}`,
    body: [
      `@${mail} 插件 **${reg.id}** 的 ${v} 版等着批准，批准前用户收不到它。`, '', ...hold.why.map(w => `- ${quiet(w)}`), '',
      `**看一下**：[发布页](${page(reg.repo)}/releases/tag/v${v}) · [安装包](${page(reg.repo)}/releases/download/v${v}/${reg.id}-${v}.zip)${last ? ` · [和 ${last} 比改了什么](${page(reg.repo)}/compare/v${last}...v${v})` : ''}`, '',
      `**批准**：[点这里新建批准文件](${page(own)}/new/main?filename=${encodeURIComponent(file)}&value=${encodeURIComponent(text)})，在 \`reviewedBy\` 里填上你的名字再提交。也可以自己新建 \`${file}\`：`, '', '```json', text.trimEnd(), '```', '',
      '合并到 main 后会自动收录，并关掉这个 issue。不想批准就直接关掉，这个版本不会再提醒。', '',
      `<!-- wait:${reg.id}/${v}/${a.packageSha256} -->`,
    ].join('\n'),
  };
}

/** 让 issue 和现在等批准的版本对上。regs：注册记录；plugins：发布后的收集状态。返回做了什么 */
export async function waits({ gh, fetch, token, own, regs, plugins, dry }) {
  const send = async (method, path, body) => {
    const r = await once(fetch, `https://api.github.com/repos/${own}/issues${path}`, { method, body: JSON.stringify(body), max: 4 << 20, headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } });
    if (r.status !== 200 && r.status !== 201) throw new Fail(`GitHub 返回 ${r.status}`, r.status);
  };
  const had = [], did = [];
  for (let n = 1; n <= 20; n++) {
    const { json } = await gh.api(`/repos/${own}/issues?state=all&creator=${encodeURIComponent(BOT)}&per_page=100&page=${n}`);
    for (const i of json) { const m = !i.pull_request && i.user?.login === BOT && i.body?.match(MARK); if (m) had.push({ n: i.number, open: i.state === 'open', body: i.body, id: m[1], version: m[2], sum: m[3] }); }
    if (json.length < 100) break;
  }
  const now = regs.filter(r => r.status === 'active' && plugins[r.id]?.hold?.approve).map(reg => ({ reg, hold: plugins[reg.id].hold, last: plugins[reg.id].releases[0]?.version }));
  const is = (i, w) => i.id === w.reg.id && i.version === w.hold.approve.version && i.sum === w.hold.approve.packageSha256;
  // 关着的也算提醒过：那是维护者自己关的，不再烦他
  for (const w of now.filter(w => !had.some(i => is(i, w)))) {
    did.push(`开 issue：${w.reg.id} ${w.hold.approve.version}`);
    if (!dry) await send('POST', '', issue({ ...w, own, mail: own.split('/')[0] }));
  }
  for (const i of had.filter(i => i.open && !now.some(w => is(i, w)))) {
    const ok = plugins[i.id]?.releases.some(r => r.version === i.version && r.package.sha256 === i.sum), next = now.find(w => w.reg.id === i.id)?.hold.approve.version;
    did.push(`关 issue #${i.n}：${i.id} ${i.version}`);
    if (dry) continue;
    await send('POST', `/${i.n}/comments`, { body: ok ? `${i.version} 已批准并收录。` : next ? `作者又发布了 ${next}，请看新的那个 issue。` : '这个版本不用再批准了：作者撤下或换掉了它，或者插件已暂停收录。' });
    // 不是批准的，去掉记号：以后又等批准时还会再提醒
    await send('PATCH', `/${i.n}`, { state: 'closed', state_reason: ok ? 'completed' : 'not_planned', ...(ok ? {} : { body: i.body.replace(MARK, '').trimEnd() }) });
  }
  return did;
}
