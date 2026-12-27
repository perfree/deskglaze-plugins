# 维护者手册

## 两条互不依赖的发布链

- **旧商店**：`plugins/` → `publish.yml` → `index.txt`。已发布的 DeskGlaze（0.1.0–0.2.3）都读它。不要改名、强推、转私有或删历史
- **大文件**：旧程序的 `index.txt` 里不能有超过 1 MB 的文件，这样的插件由 `publish.yml` 写进 `index-more.txt`，只有新商店读
- **新商店**：`registry/` + `policy/` + `index.txt`、`index-more.txt` → `catalog.yml` → `dist-v1` 分支和 CNB

新商店出任何问题，旧商店都照常。

## 第一次启用

1. 在 CNB 建公开仓库 `ORG/deskglaze-plugins`，初始化 `main` 分支和 README（说明这是镜像、上游地址、问题去哪反馈）。**不要绑定付费预算**
2. CNB 建访问令牌，只给这个仓库、只要 `repo-release` 读写
3. `node tools/keygen.mjs D:\离线\store.key`，私钥另存离线备份
4. GitHub 建 Environment `store-release`，只允许 `main` 分支，放两个 Secret：`CNB_TOKEN`、`STORE_SIGNING_KEY_B64`（私钥文件的内容）
5. `policy/keys.json` 填 `cnb` 和 `keys`：`{"cnb": "ORG/deskglaze-plugins", "current": "store-01", "keys": {"store-01": "公钥"}}`。同样的公钥和仓库写进主程序的 `release.conf`
6. 合并后设置仓库变量 `CNB_REPO`（有了它 `catalog.yml` 才会运行）
7. 手动运行 `catalog`，勾上「第一次发布」。38 个旧插件一个都不能少，否则不会发布；中途断了重新运行即可，传过的会跳过
8. 不登录打开 CNB 上的 `index-v2.json` 看看，再发布新版主程序

## 日常

| 要做的事 | 怎么做 |
| --- | --- |
| 审核新插件或敏感更新 | 会自动开一个「等待批准」的 issue 并 @ 仓库所有者。看过安装包后，点里面的链接新建批准文件，填上 `reviewedBy` 提交；收录后 issue 自动关掉。不批准就直接关掉 issue，这个版本不再提醒。`catalog` 运行摘要里也有同样的内容 |
| 暂停收录 / 下架 / 恢复 | `registry/{id}.json` 的 `status` 改成 `frozen` / `delisted` / `active` |
| 紧急撤销 | `policy/revoked.json` 加 `{"id": "x", "scope": "package", "sha256": "安装包的", "reason": "原因"}`；整个插件写 `"scope": "all", "sha256": null`。合并后自动发布，作者离线也能发。撤销过的不能再删掉 |
| 旧商店也要撤下 | 从 `plugins/` 删掉，并把名字写进 `policy/v1-removed.json`。旧程序不读新目录，**必须单独做** |
| 把旧插件转交给作者 | `registry` 里写 `"takeover": true`。旧版本继续留着，`plugins/` 里的不要删 |
| 旧程序也要收到某个更新 | 提单独的 PR 更新 `plugins/{id}/` |
| 误发了坏的 `index.txt` | 恢复 `plugins/` 后重新运行 `publish`，它会用更大的 `time`。不要直接还原成旧文件：用户会一直用坏的缓存 |

### 精选、分类和安装次数

- **精选**：改 `featured.txt`，合并到 main 后自动发布
- **分类**：有哪些、先后写在 `tags.txt`，各类放什么见 [writing.md](writing.md#分类)。给 `plugins/` 里的插件换分类写进 `kinds.txt`，不要改它的 `plugin.ini`，否则所有人都会看到一次假的更新；独立仓库的改 `registry/{id}.json`
- **安装次数**：程序第一次装好某个插件时，下载一次 `installs-v1` 发布里的 `插件名.txt`，GitHub 自己会数次数；`catalog` 每次运行读出来写进目录，并给新插件补上文件。除此之外不收集任何东西，用户可以在商店里关掉。不要删这个发布

## 出问题时

- **CNB 暂停或限额**：什么都不用做，程序会改用 GitHub。恢复后重新运行 `catalog`，只补缺的
- **定时任务停了**：目录 14 天后过期，过期后能看不能装。到 Actions 页启用 `catalog` 并手动运行，或选「只续签」。每次运行都会自动重新启用自己
- **私钥泄露**：停用 `catalog`，发布带新公钥的主程序。不能只靠泄露的密钥换钥
- **正常换钥**：先发布同时信任新旧公钥的主程序，等大家升级后再改 `current`
- **`dist-v1` 不完整**：看它的提交历史恢复，不要用「第一次发布」，那样序号会从头开始，所有用户都会拒绝

## tools/lib

`tools/lib/` 在主程序仓库的 `tools/release/lib/` 有一份同样的。改了之后在主程序仓库运行 `node tools/release/sync.mjs 本仓库路径`，那边的测试会核对。
