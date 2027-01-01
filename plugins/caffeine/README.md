# 防息屏 / Keep Awake

**1.2.0 · DeskGlaze API 11 · Windows**

在控制中心点击方块图标切换手动防息屏，点击卡片打开面板。可选 30 分钟、1 小时、2 小时、一直，或自定义 5–240 分钟。重启后仍按原截止时刻结束。关闭「同时防止屏幕熄灭」后只阻止自动休眠。顶栏倒计时、灵动岛提醒和计时结束通知可分别关闭。

### 快捷键

在插件详情的快捷键设置中绑定以下命令。

| 命令 | 操作 |
| --- | --- |
| `toggle_awake` | 开关防息屏，使用已选时长 |
| `awake_30m` | 从现在开始防息屏 30 分钟 |
| `awake_1h` | 从现在开始防息屏 1 小时 |
| `cycle_plan` | 切换下一个 Windows 电源计划，末项回到首项 |

### 自动防息屏

以下选项默认关闭。手动开关只控制手动计时。退出全屏、关闭应用或日程结束都不会中断手动计时。只要还有一个来源有效，就会继续防息屏。面板会列出当前自动来源。

- **全屏和应用触发**可单独启用。进入全屏或指定应用启动时，插件自动防息屏。进程名用逗号分隔，如 `PowerPnt.exe, vlc`，忽略路径、大小写和末尾的 `.exe`。最后一个匹配实例关闭时解除应用触发。清空列表即可停用。
- **日程**支持一个本地时间段，如 `09:00-18:00`、`每天 09:00-22:00` 或 `工作日 22:00-06:00`。也可用 `daily` 或 `weekdays` 前缀。使用 24 小时制，时分各两位，起止不能相同。工作日按开始日计算，周五夜间的日程到周六早晨结束。启用或修改时立即判断是否在时段内，休眠时错过的开始事件不补发。格式错误时面板会提示，留空关闭。
- **低电量保护**可选 15%、20% 或 30%。面板显示电量与供电状态。未插电且未充电时，如果电量达到或低于所选阈值，插件会停止所有防息屏并通知。也可启用**锁屏时自动关闭**。解除保护或解锁不会恢复已结束的手动计时。

### 电源计划与权限

点击计划名称即可切换。启用「插电/电池自动切换电源计划」后，在计划下分别设置插电和电池默认值，再点一次可取消。偏好保存在本机。只有供电方式改变才自动切换，手选计划会保留到下次插拔电源。部分现代待机设备只公开一个计划，此时轮换不会更改计划。

- `run` 用于运行随附的 `caff.ps1`，通过 `SetThreadExecutionState` 重置空闲计时，通过 `PowrProf.dll` 读取和切换计划。PowerShell 受限语言模式可能阻止调用，面板会提示。
- `window` 仅用于指定应用触发。填写应用列表后才监听应用启动和关闭事件，不读取窗口标题。电池、锁屏、全屏、日程和快捷键使用 API 11 原生功能，无需额外权限。插件不联网，无需管理员权限。

保持唤醒时每 20 秒发送一次心跳，没有常驻 PowerShell 进程。建议系统息屏和休眠超时至少设为 1 分钟。合盖、主动睡眠或省电调度延迟可能中断保护。面板关闭后不再轮询电源计划。

---

## English

Click the Control Center tile icon to toggle manual Keep Awake. Open the card to choose 30 minutes, 1 hour, 2 hours, Always, or a custom 5–240 minutes. Timers retain their original deadlines across restarts. Turn off **Keep display awake** to allow the screen to turn off while preventing automatic sleep. The top bar countdown, Dynamic Island badge and timer notification have separate settings.

### Shortcuts

Assign global shortcuts in the plugin's shortcut settings.

| Command | Action |
| --- | --- |
| `toggle_awake` | Toggle manual Keep Awake using the selected duration |
| `awake_30m` | Start a fresh 30-minute timer |
| `awake_1h` | Start a fresh one-hour timer |
| `cycle_plan` | Switch to the next Windows power plan, wrapping to the first |

### Automatic Keep Awake

All automation is off by default. The manual switch controls only the manual timer. Leaving fullscreen, closing an app or ending a schedule leaves that timer intact. Keep Awake continues while any source remains active. The panel lists active automatic sources.

- **Fullscreen and app triggers** work independently. Enable fullscreen detection or enter comma-separated process names such as `PowerPnt.exe, vlc`. Matching ignores paths, case and the optional `.exe` suffix. App protection lasts from launch until the last matching instance closes. Clear the list to disable it.
- **Schedules** use one local time range such as `09:00-18:00`, `daily 09:00-22:00` or `weekdays 22:00-06:00`. The prefixes `每天` and `工作日` also work. Use two-digit hours and minutes in 24-hour time with distinct endpoints. Weekdays refer to the start day, so Friday night can run into Saturday morning. Loading or editing a schedule checks the current time. Missed starts during sleep are skipped. Invalid entries show a panel hint. Clear the field to disable scheduling.
- **Low battery protection** stops all sources and sends a notification at or below the selected 15%, 20% or 30% threshold when unplugged and not charging. The panel shows battery level and power source when available. You can also **stop on lock**. Unlocking or restoring power does not restart a stopped manual timer.

### Power plans and permissions

Select a plan to switch immediately. Enable **Switch power plans on AC / battery** to set a default for each power source under the plans. Select the same default again to clear it. Preferences stay on this device. Automatic switches happen only when plugging in or unplugging, so a manual override lasts until the next transition. Cycling has no effect on Modern Standby devices that expose a single plan.

- `run` runs the bundled `caff.ps1` helper. It resets the idle timer through `SetThreadExecutionState` and reads or switches plans through `PowrProf.dll`. The panel reports restrictions such as PowerShell Constrained Language Mode.
- `window` is used only for app triggers. The plugin listens for app starts and closes only when the app list has entries. It never reads window titles. Battery, lock, fullscreen, schedules and shortcuts need no extra permissions in API 11. The plugin works offline without administrator rights.

Keep Awake sends a pulse every 20 seconds while active. No PowerShell process stays open, and the hidden panel does not poll power plans. Set display and sleep timeouts to at least one minute. Closing the lid, explicit sleep or power-saving delays may interrupt protection.
