# 找指针 (Find Pointer)

左右或上下快速晃动鼠标，系统指针会立刻放大并带上一圈醒目的高亮描边；指针停下约 1 秒后自动恢复原样，方便一眼找到指针在哪。

Shake the mouse quickly left-right or up-down and the system pointer grows and gets a bright high-contrast outline; it returns to normal about a second after the pointer stops.

## 用法

- 启用插件后顶栏会出现「找指针」。左键点它打开面板，右键弹出菜单。
- 面板里可以看监听状态、点「立即放大一次」预览效果，或点「恢复默认指针」手动还原。
- 在插件设置里调整：

| 设置 | 默认 | 说明 |
| --- | --- | --- |
| 放大倍数 | 3 倍 | 1.5–4 倍，按当前指针大小等比放大 |
| 高亮描边 | 开 | 给放大的指针加琥珀色亮边和黑色外沿，亮、暗背景都看得清 |
| 停下后保持 | 1 秒 | 指针停下多久后恢复原样，最长放大 3 秒 |
| 灵敏度 | 标准 | 灵敏更容易触发，迟钝需要幅度更大的晃动 |
| 顶栏显示名称 | 开 | 关掉后顶栏只留图标 |

## 工作原理

- `main.js` 在顶栏和面板显示状态，并用 `desk.run` 分段运行同目录的 `big-cursor.ps1`（每段 40 秒，结束立即续上）。修改设置或停用插件时，会通过一个命名事件立刻叫停正在跑的那一段，脚本恢复指针后马上退出，新设置随即生效。
- `big-cursor.ps1` 用 Windows 的 `GetCursorPos` 采样指针位置，在短时间内出现足够多次折返（换向）时判定为晃动；若已到本段结束时间但指针正放大着，会等这次放大自然结束再退出。
- 判定后读取 `HKCU\Control Panel\Cursors` 中当前指针方案的文件路径（只读），先确定基准尺寸（取 `SM_CXCURSOR` 与当前指针方案里 `CursorBaseSize` 中较大的，再量每个角色加载后的位图），按放大后的尺寸缩放箭头、文本选择、手形等 12 种静态指针，再用 `SetSystemCursor` 临时换上它们；本来已经比目标尺寸大的指针不会被缩小。
- 开启「高亮描边」时，先把放大后的指针分别画到纯黑、纯白两张 32 位位图上，由两者的差值还原出带透明度的像素（这样带透明通道的指针方案和单色的系统指针都能正确处理），再按每个像素到指针轮廓的距离，在外侧画一圈琥珀色（#FFC400）亮边和一圈黑色外沿（亮边约 6% 指针高度，黑边约亮边一半），生成新的指针并把热点按同样的偏移对齐，所以点击位置不变；不同角色的指针按各自形状都有描边。
- 指针停下或到达最大保持时间后，用 `SystemParametersInfo(SPI_SETCURSORS)` 让系统按当前方案恢复原来的指针；即使锁屏等原因导致采样失败，到达最大保持时间也会照常恢复。不改注册表，不改系统设置；两块忙碌动画指针（等待、后台运行）保持原样。
- 预览和监听通过一个会话内的命名互斥量排队：同一时间只有一方能改系统指针，且放大期间一直占着它。所以「立即放大一次」不会和监听的放大叠成两倍，预览也不会被新一段监听或到期的恢复打断（反过来也一样，预览占着时晃动会被跳过）。
- 脚本正常退出前一定会先恢复指针；插件载入时也会先恢复一次，防止上次异常中断留下放大的指针。面板里的「恢复默认指针」可以随时手动还原。
- 常驻内存：PowerShell 启动并编译完 C# 后会调用 `EmptyWorkingSet` 把已用不到的运行库页面换出，空闲时工作集约 2–5 MB（启动瞬间约 76 MB，约半秒后回落）；峰值部分来自 PowerShell 自身，约 62 MB 私有提交可由系统随时分页。

## 权限与隐私

- 唯一声明的权限是 `run`：`desk.run` 启动本机的 Windows PowerShell 来运行插件自带的脚本。
- 不联网、不下载任何内容、不写文件、不收集任何信息。
- 由于脚本以当前用户身份运行，请只启用你信任的插件。

## English

Shake the mouse quickly back and forth and the pointer enlarges for a moment; it shrinks back about a second after you stop moving. The top bar item opens a panel with a live status, an "Enlarge now" preview button and a "Restore pointer" button. Factor, how long it stays enlarged and sensitivity can be changed in the plugin settings.

`main.js` runs `big-cursor.ps1` in 40-second cycles through `desk.run` (the only permission is `run`). Changing a setting or disabling the plugin signals a named event, so the running cycle exits within a moment and restores the pointer; a cycle keeps going until an active enlargement finishes even past its deadline. The script samples the pointer with `GetCursorPos`, counts direction reversals within a short window, takes the configured pointer size (larger of `SM_CXCURSOR` and the scheme's `CursorBaseSize`, then each role's loaded bitmap), scales the cursor roles of the user's current scheme (read-only from `HKCU\Control Panel\Cursors`) with `LoadImage`/`CopyImage`; when the highlight outline is on, each enlarged cursor is drawn over black and over white 32-bit bitmaps to recover its transparent pixels (so both alpha-blended schemes and monochrome stock cursors work), then given an amber (#FFC400) rim plus a black outer edge based on the distance to the cursor shape, with the hotspot shifted by the same padding; the styled icons are then swapped in with `SetSystemCursor`; a pointer already larger than the target is never shrunk. The original scheme is restored with `SystemParametersInfo(SPI_SETCURSORS)` when the pointer stops, when the 3-second cap is reached (also if pointer sampling fails, for example on the lock screen) or before the script exits. A session-wide named mutex serializes preview and monitoring: only the holder may change the cursor and it keeps the lock for the whole enlarged period, so previews never stack with a monitoring enlargement or get cut short, and shakes are skipped while a preview is showing. After compiling its C# helper, the script calls `EmptyWorkingSet`, so the idle working set stays around 2-5 MB (about 76 MB briefly at start-up); the ~62 MB private commit is pageable. No network, no files written, no data collected; registry and system settings are left untouched.
