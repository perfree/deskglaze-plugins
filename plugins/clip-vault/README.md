# 剪贴板与短语 · Clip Vault

适用于 DeskGlaze API 11。只申请 `clipboard` 权限，用于读取和写入系统剪贴板的文本。插件不联网，不执行外部程序，不申请文件访问权限。

## 日常使用

- 左键点击顶栏图标打开面板。**历史**和**置顶**支持输入关键词后按回车筛选，点击「清除筛选」恢复全部记录。默认点击一条即可复制。
- 选择**置顶与管理**，点击条目即可置顶或取消置顶。打开「点击删除单条」可逐条删除。**清空未置顶历史**需要在 5 秒内再次点击确认，保留置顶和短语。使用同名命令时也需执行两次。
- 在**常用短语**中输入 `公司邮箱 | hello@example.com` 后按回车，复制时只复制邮箱。直接输入正文会取前 18 个字符作为标题。「将当前剪贴板存为短语」会原样保存文本中的竖线和换行。「管理短语」下点击条目即可删除。
- 从面板、顶栏右键菜单或命令中选择**剪贴板去格式纯文本**，用纯文本覆盖当前剪贴板的富文本格式。换行从 CRLF 转为 LF，保留缩进和末尾空行。受宿主 32,000 字符（Unicode 码点）读取上限限制，当读取结果达到该上限时会拒绝转换并保持原剪贴板不变，避免长文本被静默截断；转换时会替换剪贴板中的其他格式。
- 右键菜单也能快速复制短语、置顶和最近记录。设置里可隐藏顶栏图标、显示历史条数或启用 2 秒的灵动岛复制提示。面板关闭时灵动岛提示与悬停展开均不展示已保存的剪贴板内容（仅显示快捷操作与计数）。

## 应用面板搜索

输入 `cb 邮箱`、`clip 邮箱` 或 `剪贴板 邮箱` 查找标题或正文。只输入前缀和空格可查看前 6 条。短语优先，其次是置顶，再是最近历史。搜索结果中的换行显示为 ↵，回车复制保存的完整正文。

设置里的「直接搜索历史与短语」允许不加前缀搜索，关键词去掉两端空白后至少两个字符。共享屏幕时可将搜索触发方式改为「关闭」。

## 隐私与容量

- 在控制中心点击磁贴、右键顶栏图标、切换面板开关或运行「暂停/恢复记录」命令，都能暂停自动记录。暂停状态会保存在本机。暂停期间剪贴板变化不会触发读取，恢复后也不会补录。手动保存剪贴板和去格式仍会按需读取。
- 暂停只影响自动记录。已有内容仍可在菜单、面板和启用的搜索中看到。数据通过 `desk.storage` 保存在本机，插件未额外加密。插件不记录搜索词，也不会将剪贴板内容、短语或搜索词写入日志。
- 默认自动跳过疑似私钥、常见令牌、JWT 和授权头。规则可能误判或漏掉密码、验证码等敏感内容。复制敏感内容前请先暂停。手动保存的短语不经过此过滤。
- 单条历史或短语正文最多保留前 6,000 个 Unicode 码点，最多 60 条短语。重复内容默认移到历史首位，已有置顶状态不变。
- 历史上限可选 30、50 或 80 条。超过条数或 650,000 字节的 UTF-8 JSON 总预算时，优先淘汰最旧的未置顶历史。调低上限不会删除已有置顶。受保护的内容占满空间后，需先手动删除部分记录或短语才能继续新增。

## English

Clip Vault runs locally on DeskGlaze API 11 with the **clipboard** permission alone. It uses native clipboard change events. It has no network, file or external command permissions.

Click the bar icon to browse, filter and copy clips. Use **Pin & manage** to pin, unpin or delete individual entries. To clear unpinned history, repeat the action within five seconds. Pins and snippets survive a clear. Under **Snippets**, enter `Title | body` or plain text, or save the current clipboard directly. **Convert to plain text** rewrites the clipboard as plain text (converting CRLF to LF and replacing other formats); if the host read reaches its 32,000 Unicode code-point limit, conversion is aborted so long clipboard text is never truncated. When the panel is closed, the optional island tip and its hover preview show only safe controls and counts without revealing saved entries.

Search with `cb `, `clip ` or `剪贴板 ` followed by an optional keyword. Results show up to six matches, with snippets first, then pins and recent clips. Select a result to copy its saved text. Direct mode accepts two or more characters without a prefix. Search can also be turned off.

Pause capture from the tile, menu, panel or command before copying sensitive data. The pause persists across restarts. Manual clipboard actions still work. Saved entries remain visible and searchable. Automatic secret detection can miss credentials, and manual saves bypass it. Data stays in local DeskGlaze storage without additional encryption. Clip Vault never logs clipboard text, snippets or queries.

Each saved body is limited to 6,000 Unicode code points. Keep up to 60 snippets and choose a history limit of 30, 50 or 80. Oldest unpinned clips are evicted first to respect that limit and the 650,000-byte JSON budget. If protected items fill the available space, remove some before adding more.
