# 窗口分屏 / Window Snap

窗口分屏 1.1.0 适用于 DeskGlaze 0.2.9 及以上版本（API 11）。全部操作使用宿主原生接口，离线运行，无需外部进程。

## 使用方法

- 单击顶栏图标打开面板。默认跟随最近的前台窗口。点击面板顶部的窗口信息可刷新，点击下方「选择其他窗口」中的一项会激活并固定目标。要恢复自动选择，点「取消选定，跟随前台窗口」。列表最多显示 12 个其他窗口。
- 可选左右或上下半屏、四角、居中、最大化与还原、最小化。开启「带鱼屏三等分预设」还可选择左、中、右三分之一或左、右三分之二。
- 连接多块屏幕时，点上一块、下一块或指定屏幕。插件按窗口中心确定原屏幕，在目标可用区域内按比例保留位置和大小。可设置自动避让顶栏与 Dock、0 / 8 / 16 像素间距（随屏幕缩放）、65% / 75% / 85% 居中比例和高亮动画。
- 右击顶栏图标可快速分屏、跨屏、撤销或恢复最近保存的四套布局。顶栏可只显示图标、附带应用名或隐藏。控制中心方块可快速居中，再点可还原有位置记录的窗口。
- 在面板、顶栏右键菜单或快捷键中选择「双窗并排」，将目标屏幕上最前面的两个可见窗口按前两项有效自定义预设排列。两个区域需占满全高，左右相接并覆盖整个可用宽度，例如默认的 70/30。否则自动对半分屏。
- 「交换双窗位置」会交换所有屏幕中最前面两个可见窗口的位置和大小，支持跨屏。双窗操作会分别记录两个窗口的原位置。选中要还原的窗口，连续使用「撤销上次分屏」即可逐步回退。每个窗口最多撤销 5 步，最多记忆最近操作的 20 个窗口，重载后清空。

## 自定义分屏

### 可视化编辑分屏

在面板的「自定义分屏」下点「可视化编辑分屏」，或调用 `edit_custom_grid`。没有预设时也能打开。编辑器显示目标窗口所在屏幕的可用区域，拖动标题栏空白处可以移动编辑器。收起顶栏面板后仍能继续编辑。

1. 在空白处按住左键拖出一个区域，或点「+ 添加」。每个区域的宽、高至少为 5%，最多 8 个区域。也可以连续点「模板」，依次试用 70/30 加居中 80%、编程三区、带鱼屏 25/50/25 和非对称 60/40 加顶部横条。每次切换都会替换当前草稿。
2. 拖动区域内部移动它，拖动四角或四边中点的圆形手柄调整大小。区域重叠时，点画布下的编号即可选中被遮挡的区域。点「删除」可移除选中项，「清空」可移除全部区域。
3. 点「吸附 5%」切换到 1% 微调，再点切回。靠近屏幕边缘、中线、三等分线或其他区域边缘约 2% 时会自动对齐并显示参考线。松开鼠标后参考线消失。
4. 点「保存」将整组区域写回插件设置，面板、右键菜单和前四个快捷键立即生效。新区域按编号命名。编辑器保存时会将名称中的中英文分隔符替换为空格，必要时缩短名称以满足 300 字符限制。点「取消」、右上角 ✕ 或再次调用命令会放弃草稿。

### 在设置中编辑分屏

要改名、排序或输入精确数值，点面板里的「在设置中编辑分屏」。输入框的建议也提供上述四套模板。选「清空自定义分屏」或留空即可移除预设，面板仍保留编辑入口。

每项写成 `名称:左,上,宽,高`，用分号分隔。例如：

```text
左70%:0,0,70,100; 右30%:70,0,30,100; 居中80%:10,5,80,90
```

- 四个数都是当前屏幕可用区域的百分比，左、上从左上角算起。可写小数，数字后的 `%` 可省略。宽、高至少为 5%，区域不能超出屏幕。间距和顶栏、Dock 避让设置同样生效。
- 支持中英文冒号、逗号和分号。名称可含冒号，如 `16:9 居中:10,5,80,90`。只写 `0,0,50,100` 会自动命名为「50×100%」。
- 设置最多 300 个字符。面板按顺序显示前 8 个有效预设，并提示跳过的无效或超额项。右键菜单和快捷键 `custom_1` 至 `custom_4` 对应前 4 个有效预设，调整顺序后立即生效。
- 点击「预览自定义网格」，在当前屏幕上查看所有有效区域的编号与边界。鼠标可穿透预览，窗口不会移动。预览在 2.5 秒后消失，也可以再次点击或关闭面板提前结束。

自定义预设保存在本机插件设置中，工作区布局保存在本机插件存储中，重启电脑后均保留。撤销记录只存在内存中，重载插件或重启后清空。

## 应用启动自动分屏

默认关闭。在插件设置中填写 `进程名:预设`，多条规则用分号隔开。也可以点击输入建议填入示例，清空即关闭。

```text
Code.exe:snap_left; WeChat.exe:custom_1
```

- 只写带 `.exe` 的文件名，不区分大小写。最多采用 12 条有效规则，同名取第一条。
- 可用左右、上下半屏（`snap_left`、`snap_right`、`snap_top`、`snap_bottom`）、四角（`snap_tl`、`snap_tr`、`snap_bl`、`snap_br`）、居中（`snap_center`）、最大化（`snap_max`）、三等分（`third_left`、`third_center`、`third_right`）、三分之二（`two_left`、`two_right`），以及已配置的 `custom_1` 至 `custom_4`。
- 应用首个窗口出现后，插件等待 450 毫秒，只尝试分屏一次。若窗口已移动、缺少匹配的可见窗口或自定义预设，或等待超过 2.5 秒，就跳过本次操作。之后手动移动窗口不会触发规则。关闭该应用所有窗口再打开时可再次触发。

## 工作区布局

在布局名称框输入名称并按回车保存，留空或点「自动命名并保存」会生成「布局 N」。点击布局名称恢复，点击「更新布局」用当前可见窗口覆盖原记录，保留名称和列表位置。点击「删除」移除对应布局。最多保存 6 套，每套最多 24 个可见窗口，合计上限 64 KiB。存满 6 套后仍可更新。

`layout_1` 至 `layout_3` 按面板列表顺序恢复前 3 套布局。新布局插入首位，删除布局会让后面的布局前移。对应位置为空时，插件会提示先保存布局。

恢复时仅匹配正在运行的窗口。同一应用先匹配标题相同的窗口，再按标题相似度逐一配对。原屏幕断开时使用主屏。面板或通知会显示成功数和总数，标题相同或变化较大时可能匹配不准。

API 11 未提供最大化标志，插件根据窗口边界和最近操作判断。尚未收到窗口边界时，插件使用主屏作为起点，跨屏时在目标屏幕居中。此时不能保存布局，也无法记录原位置供撤销。应用自身的尺寸限制可能影响最终结果。

## 快捷键 / Shortcuts

在 DeskGlaze 插件详情页自行绑定快捷键。插件不预占任何组合键。
Assign shortcuts in the plugin details in DeskGlaze. No key combinations are reserved.

| 命令 ID / Command ID | 操作 | Action |
| --- | --- | --- |
| `snap_left` | 左半屏 | Snap Left |
| `snap_right` | 右半屏 | Snap Right |
| `snap_center` | 居中大窗 | Center Window |
| `snap_max` | 最大化 / 还原 | Maximize / Restore |
| `snap_tl` | 左上四分屏 | Top-Left Quarter |
| `snap_tr` | 右上四分屏 | Top-Right Quarter |
| `snap_bl` | 左下四分屏 | Bottom-Left Quarter |
| `snap_br` | 右下四分屏 | Bottom-Right Quarter |
| `move_next` | 移至下一块屏 | Move to Next Screen |
| `undo_snap` | 撤销上次分屏 | Undo Last Snap |
| `pair_side` | 双窗并排 | Tile Top Two Windows |
| `swap_pair` | 交换双窗位置 | Swap Top Two Windows |
| `custom_1` | 自定义分屏 1 | Custom Snap 1 |
| `custom_2` | 自定义分屏 2 | Custom Snap 2 |
| `custom_3` | 自定义分屏 3 | Custom Snap 3 |
| `custom_4` | 自定义分屏 4 | Custom Snap 4 |
| `edit_custom_grid` | 可视化编辑分屏 | Visual Split Editor |
| `layout_1` | 恢复布局 1 | Restore Layout 1 |
| `layout_2` | 恢复布局 2 | Restore Layout 2 |
| `layout_3` | 恢复布局 3 | Restore Layout 3 |

## 权限与隐私 / Permissions and privacy

| 权限 / Permission | 用途 | Purpose |
| --- | --- | --- |
| `manage` | 枚举、激活、移动、最大化、还原与最小化窗口 | List, activate, move, maximize, restore and minimize windows |
| `layout` | 读取屏幕、缩放比例与可见窗口边界 | Read screens, scaling and visible window bounds |
| `window` | 获取前台应用和标题，启用规则时监听应用启动和关闭 | Track the foreground app and title, plus app launches and closures when rules are enabled |
| `layer` | 接收桌面布局事件，显示交互式分屏编辑器、鼠标可穿透的高亮与网格预览 | Receive desktop layout events, run the interactive split editor and show click-through highlights and grid previews |

无需 `run` 或 `net`。面板关闭时不轮询。自动分屏规则保存在本机设置中。仅在保存或更新布局时将布局名、应用可执行文件名、标题片段（可能包含文档名）、屏幕标识和相对位置与大小写入本机插件存储。

Window Snap 1.1.0 uses native APIs in DeskGlaze 0.2.9 or later (API 11). It runs offline, starts no external process and requests neither `run` nor `net`. There is no polling while the panel is hidden. Auto-snap rules stay in local settings. Saved layouts stay in local plugin storage. They contain layout names, executable names, short title hints that can include document names, screen IDs and relative positions and sizes.

## Using Window Snap

- Click the top bar icon to open the panel. Window Snap follows the foreground window by default. Click the target to refresh, or select one of up to 12 other windows to activate and pin it. Choose **Follow active window** to unpin it.
- Choose halves, quarters, center, maximize, restore or minimize. Enable ultrawide presets for thirds and two-thirds. Set the centered size to 65%, 75% or 85%, select a DPI-scaled gap of 0, 8 or 16 pixels, and optionally avoid the bar and Dock or highlight snaps.
- Move to the previous, next or a specific screen. The window center determines its current screen. Moves preserve the relative position and size within the destination work area.
- Choose **Tile Top Two Windows** in the panel or top bar menu, or bind a shortcut. The first two visible windows on the target screen use the first two valid custom zones if they span the full height and meet side by side across the work area, as in the default 70/30 split. Otherwise the windows get equal halves.
- **Swap Top Two Windows** exchanges the positions and sizes of the two frontmost visible windows, even across screens. Both actions record each window separately. Select a window and repeat **Undo Last Snap** to step back up to five times. History covers the last 20 windows and clears on reload.
- Right-click the top bar for common actions and the four newest layouts. The bar can show an icon, include the app name or stay hidden. The Control Center tile centers the window and can return it to its previous position.
- Enter a layout name and press Enter, or save with an automatic name. Click a layout to restore it. **Update layout** replaces its windows while keeping its name and list position. **Delete** removes it. The six layouts share 64 KiB, with up to 24 visible windows each. Updates work even with six layouts saved.
- Shortcuts `layout_1` through `layout_3` restore the first three entries in panel order. New layouts go to the top and deleting an entry shifts later entries up. An empty slot shows a message.
- Restore matches running windows once each by executable and title, preferring exact titles. Similar titles can cause mismatches. A disconnected screen falls back to the primary screen. The result shows how many windows were restored.

API 11 supplies no maximized flag, so Window Snap estimates it from window bounds and recent actions. Before bounds arrive, it assumes the primary screen and centers moves on the destination. Layout capture and undo need known window positions. Apps may enforce their own size limits.

## Custom snaps

### Visual Split Editor

Choose **Custom snaps → Visual split editor** in the panel or run `edit_custom_grid`, even with no presets. The canvas matches the work area of the target window’s screen. Drag the empty part of the title bar to move the editor. You can keep editing after the top bar panel closes.

1. Drag across empty space with the left mouse button or click **+ Add**. Each zone must be at least 5% wide and 5% high. You can have up to eight zones. **Template** cycles through 70/30 with an 80% center, three coding zones, ultrawide 25/50/25 and an asymmetric 60/40 split with a top strip. Each click replaces the draft.
2. Drag inside a zone to move it. Drag any of its eight handles to resize it. Use the numbers below the canvas to select overlapping zones. **Delete** removes the selection and **Clear** removes all zones.
3. Click **Snap 5%** to switch to 1% increments and click again to switch back. Edges within about 2% of the screen edges, center, thirds or other zone edges snap into alignment. Guides appear while dragging and disappear on release.
4. **Save** replaces the custom presets in Plugin Settings. The panel, right-click menu and first four custom shortcuts update immediately. The editor numbers new zones, replaces separators in names with spaces and shortens names when needed to fit the 300-character limit. **Cancel**, **✕** or running the command again discards the draft.

### Edit custom snaps in Settings

Click **Edit custom snaps in Settings** in the panel to rename or reorder zones or enter precise values. The field offers the same four templates. Choose **Clear custom snaps** or leave it empty to remove presets. The editor remains available.

Enter each preset as `Name:x,y,width,height` and separate presets with semicolons.

```text
Left 70%:0,0,70,100; Right 30%:70,0,30,100; Center 80%:10,5,80,90
```

- All four numbers are percentages of the current screen’s work area. Measure x and y from its top-left corner. Decimals and optional `%` signs are accepted. Width and height must each be at least 5%, and the rectangle must fit inside the work area. Gap and bar/Dock avoidance settings apply.
- Chinese punctuation works too. Names can contain colons, as in `16:9 Center:10,5,80,90`. Omit the name and colon to generate a label, e.g. `0,0,50,100` becomes **50×100%**.
- The field holds up to 300 characters. The panel shows the first eight valid presets and reports skipped entries. The right-click menu and shortcuts `custom_1` through `custom_4` follow the first four valid presets in order. Reordering takes effect immediately.
- Choose **Preview custom grid** to see numbered, click-through outlines on the current screen without moving any windows. The preview clears after 2.5 seconds, on a second click or when you close the panel.

DeskGlaze saves custom presets in local plugin settings and layouts in local plugin storage. Both survive a reboot. Undo history lives in memory and clears when the plugin reloads or the computer restarts.

## Auto-snap on app launch

Auto-snap is off by default. Enter semicolon-separated `exe:preset` rules in Plugin Settings or pick a suggestion. Clear the field to turn it off.

```text
Code.exe:snap_left; WeChat.exe:custom_1
```

- Use case-insensitive `.exe` filenames without paths. The first rule per executable wins, up to 12 valid rules.
- Choose halves (`snap_left`, `snap_right`, `snap_top`, `snap_bottom`), quarters (`snap_tl`, `snap_tr`, `snap_bl`, `snap_br`), `snap_center`, `snap_max` to maximize, thirds (`third_left`, `third_center`, `third_right`), two-thirds (`two_left`, `two_right`) or a configured `custom_1` through `custom_4`.
- When the app's first window appears, Window Snap waits 450 ms and tries once. It skips the move if the window has moved, the window or preset is unavailable, or the wait exceeds 2.5 seconds. Manual moves do not retrigger the rule. Closing all of the app's windows and reopening the app allows another snap.
