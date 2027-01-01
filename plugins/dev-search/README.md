# 开发搜索 / Dev Search

DeskGlaze API 11 · 1.2.0 · [English](#english)

在应用面板输入命令，选中结果后按回车复制。输入 `dev` 可查看速查表，按回车打开工具面板。插件不占用顶栏，离线运行。

## 搜索命令

| 输入示例 | 结果与操作 |
| --- | --- |
| `jwt <token>` | 严格解码三段式 Base64URL JWT。显示 `alg`、`sub`、`iss`、本地时间 `iat` / `exp` 及剩余或已过期时长。首行回车复制格式化载荷。只判断过期时间，**不验证签名**。 |
| `cron */15 9-17 * JAN-DEC MON-FRI` | 解释五字段表达式并列出本地时间接下来 3 次执行。只做预览，不创建任务。 |
| `md5 你好`、`sha256 abc`、`hash abc` | 计算 UTF-8 摘要。`hash` 同时给出 SHA-256 和 MD5。省略文本可计算空串摘要，命令后的第一个分隔符之外的空格均计入文本。 |
| `http 429`、`http gateway`、`http 网关` | 按状态码或中英文关键词查询 HTTP 1xx 至 5xx，显示分类及双语含义。 |
| `size 1.5GB`、`size 100Mbps`、`byte 1048576` | 换算 Bytes、KiB、MiB、GiB、MB、MB/s、Mbps。无单位按字节，`B` 为字节，`b` 为比特，`KB` 按 1000，`KiB` 按 1024。容量与速率按 1 秒互算，回车复制数值。 |
| `json {"id":42}` | 校验 JSON，分别复制压缩文本、两空格缩进的文本或转义后的 JSON 字符串。保留大整数和键顺序。 |
| `port 8080`、`port node`、`portu 53`、`portu` | 查看 TCP 监听或只读 UDP 本地端点。可按端口前缀或进程名片段筛选，显示本地地址、进程和 PID。回车复制 PID。 |
| `kill 3000`、`kill node` | 仅限精确 TCP 端口或完整进程名（不含 .exe）。默认关闭，启用后回车打开确认面板。 |
| `ip`、`ip4`、`ip6` | 显示 Wi-Fi、有线或离线状态及实时下行和上行速率。网卡地址优先显示默认路由和物理网卡，可展开查看最多 24 个地址。 |
| `uuid`、`pwd`、`pwd 20` | 生成 UUID v4，或含符号、仅字母数字两种随机密码。长度 8–64，`pwd_len` 默认 16。 |
| `= 2560/1.5`、`= -2^2`、`0xff`、`0b10110` | 算式求值和进制互转。打开 `bare_math` 可省略算式开头的等号。 |
| `ts`、`ts 0`、`ts 2026-12-27 02:00:00` | 当前 Unix 时间戳、秒或毫秒时间戳与日期互转，校验日历日期。 |
| `b64 文本`、`b64d ...`、`url 中文`、`urld ...` | UTF-8 Base64 和 URL 编解码，拒绝无效的编码。 |
| `#0A84FF`、`rgb(10,132,255)` | HEX、RGB 与 HSL 颜色转换。 |

Cron 按分、时、日、月、星期排列，支持 `*`、`*/n`、`a-b`、`a-b/n`、逗号列表、英文月份和星期缩写。星期日可用 0 或 7。日与星期均指定具体范围时，任意一项匹配即可。最多向前查找 17 年，遇到 2 月 31 日等无解日期会提示。

## 面板、权限与隐私

- **常驻 TCP 端口**。在 `watch_ports` 中用逗号分隔端口，默认 `3000, 5173, 8080`。按顺序保留前 8 个不重复的有效端口（1–65535），留空隐藏。仅在打开面板或点击刷新时批量查询一次。点击端口或进程可分别复制端口号或 PID。
- **最近结果**。只在内存保留最多 8 条去重结果，每次取允许记录的搜索中首个可复制结果。点击重复制，一键清空，卸载即丢弃。`pwd`、`jwt`、`b64`、`b64d`、`url`、`urld`、`json` 和 `kill` 均排除。插件不将查询、令牌、密码或结果写入磁盘、日志或 `desk.storage`。主动复制的内容可能由系统剪贴板历史保留。
- **结束进程**。`allow_kill` 默认关闭。开启后，确认区始终置顶，须在 30 秒内再次确认。执行前锁定进程句柄，复检创建时间、完整镜像名、当前用户、会话、关键进程标记和 TCP 监听端口归属。无法核实时拒绝操作，UDP 查询不提供结束操作。
- **仅需 `run`**。本地 `dev.ps1` 负责端口、网卡、确认后的进程操作和面板点击复制。随机值优先用宿主 `crypto.getRandomValues`，不可用时由脚本调用 Windows CSPRNG。PowerShell 受限时显示提示。原生 `desk.system.network()` 读取系统计数器，首次采样可能为零。JWT、Cron、摘要、HTTP、单位换算和 JSON 全在 JS 内完成，不调用外部进程，不发起网络请求。

## English

Type a command in the DeskGlaze Apps panel. Press Enter on a result to copy it. Search for `dev` and press Enter to open the toolbox. Dev Search runs offline and takes no bar space.

| Example | Result |
| --- | --- |
| `jwt <token>` | Strictly decode a three-part Base64URL JWT. See `alg`, `sub`, `iss`, local `iat` and `exp`, and time remaining or elapsed. Enter on the first row copies the pretty payload. Expiry is informational. **Signatures are never verified.** |
| `cron */15 9-17 * JAN-DEC MON-FRI` | Explain a five-field schedule and preview its next three local runs. No task is scheduled. |
| `md5 你好`, `sha256 abc`, `hash abc` | Copy a UTF-8 digest. `hash` offers both SHA-256 and MD5. Omit the text to hash the empty string. Spaces after the first separator count. |
| `http 429`, `http gateway` | Find 1xx–5xx status codes by number or Chinese or English keyword, with bilingual meanings and categories. |
| `size 1.5GB`, `size 100Mbps`, `byte 1048576` | Convert between Bytes, KiB, MiB, GiB, MB, MB/s and Mbps. Bare numbers are bytes. `B` means bytes, `b` means bits, KB uses 1000 and KiB uses 1024. Rates assume one second. Enter copies the number. |
| `json {"id":42}` | Validate JSON and copy minified, two-space pretty or string-escaped output. Large integers and key order are preserved. |
| `port 8080`, `port node`, `portu 53`, `portu` | Look up TCP listeners or read-only UDP endpoints by port prefix or process name substring. See local address, process and PID. Enter copies the PID. |
| `kill 3000`, `kill node` | Match an exact TCP port or complete process name without .exe. Disabled by default. Enter opens confirmation. |
| `ip`, `ip4`, `ip6` | Wi-Fi, wired or offline status, live download and upload speeds, and local addresses. Default routes and physical adapters come first. Expand to see up to 24 addresses. |
| `uuid`, `pwd`, `pwd 20` | Generate a UUID v4 or two password variants with symbols or alphanumeric characters. Length is 8–64, with `pwd_len` defaulting to 16. |
| `= 2560/1.5`, `= -2^2`, `0xff`, `0b10110` | Evaluate math and convert bases. Enable `bare_math` to omit the equals sign. |
| `ts`, `ts 0`, `ts 2026-12-27 02:00:00` | Get the current timestamp or convert between validated dates and Unix seconds or milliseconds. |
| `b64 hello`, `b64d ...`, `url hello`, `urld ...` | Encode or strictly decode UTF-8 Base64 and URL text. |
| `#0A84FF`, `rgb(10,132,255)` | Convert HEX and RGB colors and get HSL values. |

Cron fields are minute, hour, day of month, month and weekday. Use `*`, `*/n`, `a-b`, `a-b/n`, lists, English month and weekday abbreviations, and 0 or 7 for Sunday. When both day fields specify restricted ranges, either can match. The search stops after 17 years and reports impossible dates such as February 31.

### Panel, permissions and privacy

- **Watched TCP ports.** Set `watch_ports` to comma-separated numbers. The default is `3000, 5173, 8080`. The first eight distinct ports in 1–65535 are used. Clear the setting to hide the section. A single batch runs on panel open or manual refresh. Click a port or process to copy its port number or PID.
- **Recent results.** Keep the first copyable result of each eligible search in memory, up to eight distinct entries. Click to copy again or clear the list in one click. Unloading clears it too. The list excludes `pwd`, `jwt`, `b64`, `b64d`, `url`, `urld`, `json` and `kill`. The plugin never writes queries, tokens, passwords or results to disk, logs or `desk.storage`. System clipboard history may retain content you choose to copy.
- **Termination.** `allow_kill` is off by default. After enabling it, confirm at the top of the panel within 30 seconds. The helper holds the same process handle while rechecking creation time, full image name, current user, session, critical status and ownership of the listening TCP port. It refuses unverified targets. UDP results have no termination action.
- **Only `run` is required.** The bundled `dev.ps1` handles port and adapter queries, confirmed termination and panel copy clicks. UUIDs and passwords use host `crypto.getRandomValues` when available and fall back to the Windows CSPRNG. Restricted PowerShell environments show a warning. Native `desk.system.network()` reads system counters and may report zero on the first sample. JWT, cron, hashes, HTTP, units and JSON run entirely in JavaScript without external processes or network requests.
