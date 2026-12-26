# 额度岛 / Quota Island

在 DeskGlaze v0.2.3+（API 5）的灵动岛、顶栏和液态玻璃桌面组件中查看 **Codex**、**Antigravity (Gemini)** 与 **Claude Code** 的 5 小时 / 7 天双周期用量及重置时间。

## 数据来源与联网说明

- **Codex**：通过本机 `codex.exe app-server --listen stdio://` 调用 `account/rateLimits/read`（由 Codex CLI 联网至 OpenAI）。
- **Antigravity (Gemini)**：先校验 `agy.exe --version >= 1.5.22`，再调用 `agy.exe usage --json` 并仅解析共享 Gemini 组（由 `agy` CLI 联网至 Google）。
- **Claude Code（可选，纯本地）**：不修改用户现有配置。如需启用，可在 Claude Code 的 `statusLine` 中接入本目录的 `claude-status.ps1`（已有状态栏可管道复制输入并加 `-Quiet`），脚本仅将脱敏后的 `5h / 7d` 百分比与重置时间写入 `%APPDATA%\DeskGlaze\plugins-data\quota-island\claude.json`。

## 隐私与安全

- 不读取、不保存任何账号凭据、Token、Cookie、对话内容或项目信息；
- 不自动拉起登录页、不发送模型推理请求、不下载或执行远端代码、不申请管理员权限；
- 仅在白名单适配器解析通过后渲染数字与重置时间，CLI 原始报错内容不会透传到界面。
