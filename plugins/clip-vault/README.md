# 剪贴板与短语 · Clip Vault

DeskGlaze API 11 · v1.1.0 · [English](#english)

**关机、重启、退出 DeskGlaze 或重新加载插件都不会清空历史。** 要清空未置顶历史，请在 5 秒内再次执行同一操作。置顶和短语会保留。

## 记录、搜索与暂停

- 点击顶栏图标打开面板。「历史」「置顶」和「常用短语」默认各显示 **5 条**。在设置中拖动「面板展示历史条数」滑块（`visible_history`，3–20 条）即可调整，保存上限不变。列表放不下时，标题显示当前范围和总数（如 `1–5 / 12`）。拖动列表下方的滚动条可逐条移动，也可用「上一页」「下一页」翻页。
- 在「历史」或「置顶」中输入关键词，按回车筛选。点击条目复制原文。选择「置顶与管理」后可切换置顶，打开「点击删除单条」可逐条删除。右键菜单可快速复制短语、置顶和最近记录。
- 在应用面板输入 `cb 邮箱`、`clip 邮箱` 或 `剪贴板 邮箱`，最多返回 6 条。只输入前缀和空格或匹配分数相同时，依次显示短语、置顶和最近历史，同组内保留原顺序。「直接搜索」支持至少两个字符的无前缀搜索，也可以关闭搜索。
- 「模糊搜索」（`fuzzy_search`）默认开启，适用于应用搜索和面板筛选。连续匹配排在最前。多个词用空格分隔，顺序不限，标题和正文合起来须包含每个词（最多 8 个）。单个词至少两个字符时可按顺序跳字，字符间距过大则不匹配。例如 `dgp` 能找到 `DeskGlaze Plugins`，`剪贴方` 能找到「剪贴板配置方案」。关闭后只匹配连续文本，保留原顺序。两种模式都忽略大小写，最多取查询的前 64 个 Unicode 码点。
- 通过面板、顶栏右键菜单、控制中心磁贴或命令暂停记录。暂停状态会保留到下次启动。暂停期间不自动读取剪贴板，恢复后不补录。手动操作、菜单和搜索仍可用。
- 设置中可隐藏顶栏图标、显示条数或启用 2 秒复制提示。面板关闭时，灵动岛提示和悬停展开都不显示已保存的内容。

## 文本变换

在「点击复制」模式使用以下工具。操作在本机完成，成功后会用纯文本替换剪贴板中的其他格式。

| 操作 | 效果 |
| --- | --- |
| 去格式纯文本 | 将 CRLF 转为 LF，保留缩进和末尾空行。 |
| 整理空白 / 合并单行 | 去掉每行两端空白及首尾空行，连续空行只留一个。 |
| 大小写切换 | ASCII 小写字母较多时转大写，否则转小写。其他字符保持原样。 |
| JSON 格式化 | 按两空格缩进，保留原始数字精度。JSON 无效时不改写剪贴板。 |
| 提取链接 / 邮箱 | 按出现顺序去重，每行一项。未找到时不改写剪贴板。 |

五个可绑定命令为 `toggle_pause`、`copy_plain`、`clear_history`、`format_json` 和 `trim_lines`。清空命令同样需要两次确认。

## 动态短语与标签

在「常用短语」输入 `跟进 #工作 | {date} 已收到：{clip}` 并按回车。也可直接输入正文，自动取前 18 个字符作为标题。「将当前剪贴板存为短语」保留竖线和换行。

- 面板、右键菜单和应用搜索都会在**选中复制时**展开正文中的占位符，原模板不变。`{date}`、`{time}`、`{datetime}` 分别使用本地时间 `YYYY-MM-DD`、`HH:mm:ss`、`YYYY-MM-DD HH:mm`。
- 只有正文含 `{clip}` 才为展开操作读取剪贴板。多处占位符共用一次读取，剪贴板中没有文本时填入空串。读取失败、超时或结果为空时保留原剪贴板。
- 标题和正文都支持 `#工作`、`#sql` 等标签。最多显示 6 个不同的快捷标签，选「全部」重置。应用搜索可用 `cb #工作` 或 `cb #工作 跟进` 查找短语。标签不区分大小写，放在标题中就不会随正文复制。
- 在「管理短语」中点选条目，输入 `标题 | 内容` 后回车原位更新。可点「复制原稿」获取未展开的模板，再粘贴修改（标题中的 `|` 和 `\` 会自动转义为 `\|` 与 `\\`）。也可选择「取消编辑」或「删除这条短语」。

## 备份和导入

在「管理短语」中点「导出短语 JSON」，再把剪贴板内容粘贴到安全位置。插件会跳过这次导出的自动记录。下例备份只包含短语模板，不含历史、设置或前台应用信息。

```json
{"version":1,"snippets":[{"title":"跟进 #工作","text":"{date} 已收到：{clip}"}]}
```

从其他应用复制备份前，建议暂停记录。复制后点「从剪贴板导入短语」。插件先校验整份 JSON，再清理控制字符，按标题 80、正文 6,000 个 Unicode 码点截取。相同正文只保留一份。导入会显示实际新增条数，超出剩余容量的条目会跳过。格式错误时整批不导入。

**读取上限**为 32,000 个 Unicode 码点。达到上限或读取期间剪贴板发生变化时，文本变换、含 `{clip}` 的展开和导入都会取消，即使已经暂停记录。为避免导出后无法再通过剪贴板导入，若短语 JSON 序列化后达到 32,000 个码点，导出会直接取消并保持剪贴板不变，需先精简部分短语再导出。

## 权限与存储

- `clipboard` 用于接收变更通知及读写文本。`window` 仅用于忽略指定前台应用。插件只在内存里比对最近收到的进程文件名，不使用窗口标题，不保存或记录观察到的进程名。插件不联网，不申请文件或运行外部程序的权限。
- 「自动跳过疑似密钥/Token」默认开启，同时检查私钥、令牌、JWT、授权头、额外关键词和前台应用。关键词按子串匹配，进程名按完整文件名匹配，均用逗号分隔且不区分大小写。默认忽略 `KeePass.exe`、`KeePassXC.exe`、`1Password.exe` 和 `Bitwarden.exe`。清空应用列表即可单独关闭应用过滤。
- 前台应用不一定是复制来源，敏感文本检测也可能漏判。复制敏感内容前请先暂停。手动保存和导入绕过上述过滤。数据保存在本机 `desk.storage`，没有额外加密。插件不记录剪贴板、短语或搜索词到日志。
- 最多 60 条短语，每条历史或短语正文最多 6,000 个码点。历史上限可选 30、50 或 80 条。重复内容默认移到首位并保留置顶状态。达到条数或 650,000 字节的 UTF-8 JSON 总预算时，优先淘汰最旧的未置顶历史。置顶和短语不会被自动淘汰。

## English

**History survives shutdown, reboot, app exit and plugin reload.** To clear unpinned history, repeat the action within five seconds. Pins and snippets are kept.

### Capture and search

Open the bar icon to see **5 items** at a time in History, Pinned or Snippets. Adjust **Visible clips in panel** (`visible_history`, 3–20) without changing the storage limit. Longer lists show the current range and total, such as `1–5 / 12`. Drag the scrollbar below the rows to move one item at a time or use **Prev** and **Next** to page through the list.

In History or Pinned, type a filter and press Enter, then select a row to copy it. Use **Pin & manage** to toggle pins or enable individual deletion. The context menu offers quick access to snippets, pins and recent clips.

Search with `cb `, `clip ` or `剪贴板 ` and an optional keyword. Up to six results appear. With an empty query or equal scores, snippets come first, then pins and recent history, keeping the original order within each group. Direct mode accepts at least two characters without a prefix. App search can also be disabled.

**Fuzzy search** (`fuzzy_search`) is on by default for both app search and panel filters. Contiguous matches rank first. Space-separated terms can appear in any order, but all must occur in the title or body (up to eight terms). For a single term of at least two characters, letters may be skipped if the matches stay close together and in order. For example, `dgp` finds `DeskGlaze Plugins` and `剪贴方` finds `剪贴板配置方案`. Turn it off to keep only contiguous matches in the original order. Both modes ignore case and use the first 64 Unicode code points of the query.

Pause capture from the panel, bar menu, tile or command. Pause persists across restarts. Clip Vault skips automatic reads while paused and never backfills missed clips. Manual actions, the menu and search still work. With the panel closed, the optional two-second island tip and hover view never show saved content.

### Offline text tools

In **Tap to copy** mode, these tools replace clipboard formats with plain text on success.

- **Convert to plain text** converts CRLF to LF and keeps indentation and trailing blank lines.
- **Trim & Compact** trims each line, removes outer blank lines and collapses consecutive blank lines into one.
- **Toggle Case** uppercases ASCII letters if lowercase letters dominate. Otherwise it lowercases them.
- **Format JSON** indents by two spaces, preserving numeric precision. Invalid JSON leaves the clipboard intact.
- **Extract URLs / Emails** lists unique matches in order, one per line. No matches leave the clipboard intact.

Bind `toggle_pause`, `copy_plain`, `clear_history`, `format_json` or `trim_lines` to shortcuts. The clear command also requires two steps.

### Snippets and tags

In **Snippets**, enter `Follow-up #work | {date} Received {clip}` or just the body. A missing title defaults to the first 18 characters. **Save clipboard as snippet** keeps literal pipes and line breaks.

The panel, menu and app search expand placeholders only when you select a snippet. Stored templates stay intact. Local placeholders are `{date}` (YYYY-MM-DD), `{time}` (HH:mm:ss) and `{datetime}` (YYYY-MM-DD HH:mm). Only templates containing `{clip}` need a clipboard read, shared across all occurrences. A textless clipboard supplies an empty string. Read failure, timeout or an empty result leaves the clipboard untouched.

Add tags such as `#work` or `#sql` to titles or bodies. Up to six distinct tags appear as quick filters. Choose **All** to reset. Search for `cb #work` or `cb #work follow` to match whole tags regardless of case. Put tags in titles to keep them out of copied text.

Under **Manage snippets**, select an item, enter `Title | text` and press Enter to update it in place. **Copy draft** copies the unexpanded template for pasting and editing (escaping `|` and `\` in the title as `\|` and `\\`). You can also cancel or delete the selected snippet.

### Clipboard backup

Use **Export snippets JSON** in **Manage snippets** and paste the backup somewhere safe. It contains only templates in the form `{"version":1,"snippets":[{"title":"Greeting","text":"Hello {date}"}]}`. The plugin skips its own export during automatic capture.

Pause capture before copying a backup from another app, then choose **Import snippets from clipboard**. An invalid document is rejected as a whole. Import cleans control characters, limits titles to 80 and bodies to 6,000 Unicode code points, skips duplicate bodies and items that exceed capacity, and reports the number added.

DeskGlaze reads at most 32,000 Unicode code points. Text tools, `{clip}` expansion and imports stop at that limit or if the clipboard changes during a read, even while paused. To avoid producing a backup that cannot be imported back via the clipboard, export is canceled without modifying the clipboard if the serialized JSON reaches 32,000 code points; trim snippets before exporting.

### Permissions and limits

- `clipboard` provides change events and text access. `window` is used only for foreground exclusions. Clip Vault compares the latest executable basename in memory, ignores window titles and never stores or logs observed process names. It requests no network, file or external command access.
- **Skip possible keys and tokens** covers private keys, tokens, JWTs, authorization headers, extra keyword substrings and exact executable names. Lists are comma-separated and case-insensitive. The default exclusions are `KeePass.exe`, `KeePassXC.exe`, `1Password.exe` and `Bitwarden.exe`. Empty the app list to disable only app exclusions.
- The foreground app may differ from the copy source, and secret detection can miss sensitive text. Pause before copying secrets. Manual saves and imports bypass these filters. Data stays in local `desk.storage` without additional encryption. Clipboard text, snippets and search terms are never logged.
- Keep up to 60 snippets and choose 30, 50 or 80 history entries. Each saved body is limited to 6,000 code points. Duplicates move to the top by default and keep their pin. The oldest unpinned clips are evicted first to respect the count and 650,000-byte UTF-8 JSON limits. Pins and snippets are protected.
