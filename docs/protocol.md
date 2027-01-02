# 清单协议

新版 DeskGlaze 用两份签名清单：主程序的 `app-v1.json`（在 deskglaze 仓库生成）和商店的 `index-v2.json`（本仓库生成）。旧版继续用 `index.txt`，两者互不影响。

外层：`{"kid": 密钥编号, "payload": Base64 的 JSON, "signature": Base64 的 Ed25519 签名}`，只有这三项。

签名的内容是 `DeskGlaze/1\n角色\n密钥编号\n` 接上解码后的 payload 原始字节。角色是 `app` 或 `store`，由读取的入口决定，不看文件里写了什么。先验签，再解析。

内层的字段见 [schemas/](../schemas)。通用规则：

| | app | store |
| --- | --- | --- |
| kind / schema | app / 1 | store / 2 |
| 最大 | 256 KB | 8 MB |
| 有效期 / 剩多少时续签 | 90 / 45 天 | 14 / 7 天 |

- `serial` 只增不减。程序记住见过的最大序号：更小的不要，同一个序号内容不同就报错
- 签发时间最多比本机晚 10 分钟；过期的只能看，不能据此安装
- 清单里不写下载地址，只写文件名、大小和 SHA-256，地址由程序按固定的规则拼出来

地址（`ORG` 是 CNB 的组织）：

| | CNB | GitHub |
| --- | --- | --- |
| 目录 | `cnb.cool/ORG/deskglaze-plugins/-/releases/download/channel-v1/index-v2.json` | 本仓库 `dist-v1` 分支 |
| 作者的插件 | `…/download/p-{id}-v{version}/{文件}` | 作者仓库的 Release |
| 旧插件 | `…/download/legacy-{id}-{ref}/{文件}` | 本仓库 `{ref}` 提交里的 `plugins/{id}/{文件}`，逐个下载 |

`tests/vectors.json` 是两边共用的样本，用的是测试密钥，正式程序不认。

## 插件清单与最低 API 版本

`plugins[].firstListedAt` 是可选的首次上架时间，使用正整数 Unix 秒。相同 ID 的后续版本沿用原值。客户端按「最新」排序时按此时间降序排列，时间相同的保持原序，缺少时间的排在末尾并保持原序。

`api` 表示插件所需的最低宿主能力版本。`permissions` 的合法值由 [index-v2.json](../schemas/index-v2.json) 约束，和安装包检查共用同一份权限顺序。新增权限需要审核。

API 11 把 `sound`、`calendar` 和 `spectrum` 追加到 API 10 的权限表末尾，分别授权本地声音与语音、已同步日历的只读访问和五段频谱。声明其中任一权限需 `api=11` 或更高版本。升级插件时要核对权限变化，保留旧版用户可安装的兼容版本。开发示例见[插件开发手册](writing.md#api-11)。

`provides=island-host` 在插件自身的 plugin.ini 中声明，活动发布者与提供者的接口见[公共岛协议 v1](writing.md#公共灵动岛协议-v1)。JS 提供者需要 island 权限，声明式提供者无需读取快照。旧版活动无需改清单。API 10 的 `opt_scene=1` 为可选扩展，提供者按当前页面和授权接收 `surface`，缺少字段时继续兼容早期宿主。`island` 兼容包保留在同一条目的版本列表末尾，客户端按顺序选择首个兼容版本。`contribute=control:名称` 会计入 control 能力。
