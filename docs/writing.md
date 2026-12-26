# 插件编写说明

每个插件是一个文件夹，里面放一个 UTF-8 编码的 `plugin.ini`。文件夹名就是插件标识。

放在 `%APPDATA%\DeskGlaze\plugins\`，然后在「设置 → 插件」点「重新载入」并打开开关（默认关闭）。

想分享给大家，按[提交说明](../README.md#提交插件)提 PR，合并后就会出现在「设置 → 插件 → 插件商店」里（需要多写一行 `author=`）。

想要点击立刻有反应、代替内置模块、进控制中心、加搜索结果或者做主题，看 [JS 插件、主题和界面扩展](js.md)。

## 三种写法

**只用内置变量**：不启动任何进程，开销最小，优先用这种。

```
name=系统监视
icon=E9D9
text={cpu}%  {mem}%
every=2
menu=任务管理器 | open=taskmgr.exe
```

**运行脚本**：定时运行命令，读取输出，进程随即退出。

```
name=磁盘空间
run=powershell.exe -NoProfile -ExecutionPolicy Bypass -File "{dir}\disk.ps1"
every=1800
timeout=20
memory=160
```

输出的第一行显示在顶栏，单独一行 `---` 之后的每行是一个菜单项。脚本可以用 PowerShell、Python、JavaScript、Lua 等任何能在命令行运行的语言，除了 PowerShell，其他的需要用户自己装好运行环境。

**自定义面板**：点击时打开自己的面板，放卡片、图表、列表、按钮、输入框。加一行 `panel=custom`，内容写在 `ui=` 里或由脚本输出，见[自定义面板](#自定义面板)。

## plugin.ini

| 键 | 含义 | 默认 |
| --- | --- | --- |
| `author` / `tag` | 作者 / 商店分类：`系统` `音乐` `时间` `效率` `生活` `主题` `其他` | |
| `name` / `desc` | 名称 / 设置页里的说明 | 文件夹名 |
| `place` | `bar` 顶栏、`dock` Dock 小组件、`island` 灵动岛 | `bar` |
| `island` | 除了 `place` 的位置，还能上[灵动岛](#灵动岛)：`1` 由脚本决定，或者直接写活动的内容 | 不上岛 |
| `icon` | Segoe Fluent Icons 图标的十六进制编码，如 `E9D9` | 无 |
| `text` | 显示的文字，可含变量 | |
| `sub` | 小字，仅 Dock 小组件 | |
| `value` | 0–100，Dock 小组件显示成圆环 | |
| `color` | 文字或圆环颜色，如 `#30D158`，留空跟随主题 | |
| `cover=1` | 显示正在播放的封面（Dock、灵动岛） | |
| `anim=bars` | 随音量跳动的音柱（顶栏、灵动岛） | |
| `lyrics=online` | 本地没有歌词时，把歌名和歌手发给 QQ 音乐和 lrclib.net 查询。启用后对灵动岛同样有效 | 只用本地 |
| `flash_名称` | **只有官方的灵动岛插件能用**。灵动岛的内置功能，`1` 打开、`0` 关闭：`volume` 音量、`power` 充电、`low` 低电量、`device` 输出设备、`net` 网络、`lock` 大写锁定、`dnd` 勿扰、`jobs` 应用进度、`mic` 麦克风与摄像头占用、`note` 通知、`clip` 复制的网址、`hist` 记录复制过的文字、`idle` 没有活动时也显示（关闭时只留一条细线，鼠标靠近展开） | 只有 `volume`、`power`、`hist` 打开 |
| `opt_left` `opt_right` | 同上，`opt_` 开头的都是。灵动岛平常显示的左右两格：`0` 无、`1` 时钟、`2` 日期、`3` 天气、`4` 处理器、`5` 内存、`6` 电量 | 0 |
| `opt_city` | 天气的城市。选了天气并填写后才联网（Open-Meteo） | |
| `opt_blend` | 灵动岛收起时：`0` 顶栏有底色时融入、`1` 始终黑色、`2` 始终融入 | 0 |
| `run` | 要运行的命令，`{dir}` 是插件文件夹 | |
| `panel` | 点击时打开的面板，右键仍是菜单：`custom` 自定义面板、`monitor` 内置的资源监视 | |
| `width` | 自定义面板的宽度，220–520 | 320 |
| `ui` | 自定义面板的一个元素，可写多行 | |
| `every` | 刷新间隔秒数，`5m` 表示 5 分钟。0 = 只在载入时执行一次；脚本最小 5 | 0 |
| `timeout` | 脚本超时秒数，1–60 | 10 |
| `memory` | 脚本内存上限 MB，16–512 | 128 |
| `menu` | 菜单项，可写多行；文字为空的不显示 | |
| `set` | 设置项，可写多行，见下节 | |

灵动岛上可以同时有多个插件：一个显示在胶囊里，其余缩成旁边的小圆点，滚轮或点击切换。写法见[灵动岛](#灵动岛)。

## 设置界面

写几行 `set=`，插件列表里就会出现齿轮按钮，点开是这个插件自己的设置页：

```
text={@show}
color={@color}
every={@every}
set=show  | 显示     | choice 处理器:{cpu}%; 内存:{mem}%
set=every | 刷新间隔 | slider 1 10 1 2 秒
set=color | 颜色     | color
```

格式是 `set=键 | 名称 | 类型与参数`，在其他行里用 `{@键}` 取值：

| 类型 | 写法 | 取到的值 |
| --- | --- | --- |
| 开关 | `switch 1`（默认值） | `1` 或 `0` |
| 滑块 | `slider 最小 最大 步长 默认 单位` | 数字 |
| 单选 | `choice 文字:值; 文字:值`，第一项是默认 | 选中项的值 |
| 颜色 | `color`，可跟默认值 | `#RRGGBB`，自动时为空 |
| 文本 | `text 默认值` | 输入的内容（引号会被去掉） |

用户的选择存在 `config.ini` 里，不会改动插件文件。

## 多语言

键名后面加语言代码，就只在那种语言下使用，目前有 `zh`（默认，可以不写）和 `en`：

```
name=网速
name.en=Network speed
menu=网络设置 | open=ms-settings:network
menu.en=Network settings | open=ms-settings:network
set=every | 刷新间隔 | slider 1 10 1 2 秒
set.en=every | Refresh every | slider 1 10 1 2 s
```

- 没写英文的键照常用原来的，可以只翻译一部分。`set.en` 按键名逐项替换；`menu.en`、`ui.en` 写了一条，就整组改用英文的
- 商店里的 `name.en` 最多 24 个字符，`desc.en` 最多 80 个
- 脚本从环境变量 `DESKGLAZE_LANG` 得到当前语言（`zh` 或 `en`），旧版本没有这个变量

## 变量

- 系统：`{cpu}` `{mem}` `{mem_used}` `{mem_total}` `{down}` `{up}` `{battery}` `{disk_free}` `{uptime}` `{self}`（本程序占用的内存）
- 时间：`{time:HH:mm}`，格式同顶栏时钟，如 `{time:M月d日 ddd}`
- 音乐：`{music}` `{title}` `{artist}` `{lyric}` `{progress}`（0–100）`{played}`。切歌、暂停、换句时自动更新，不需要写 `every`（`{progress}` `{played}` 需要）；没有音乐时隐藏

## 菜单项与脚本输出

```
文字 | icon=E9D9 color=#FF453A open="目标" args="参数" value=60 refresh
```

- `open`：程序、文件、文件夹、网址或 `ms-settings:`，支持 `%APPDATA%` 这类环境变量
- `open=:prev` / `:playpause` / `:next`：控制音乐
- `refresh`：点击后立即重新运行插件
- 单独一行 `---`：分隔线

## 自定义面板

不写脚本，用内置变量就能做一个（打开时每秒更新）：

```
name=系统概览
icon=E9D9
panel=custom
ui=title 系统概览 | right={time:HH:mm}
ui=cell 处理器 | value={cpu}
ui=cell 内存 | value={mem} color=#30D158
ui=gap
ui=row 下载 | icon=E896 right={down}
ui=row 上传 | icon=E898 right={up}
ui=button 任务管理器 | open=taskmgr.exe
```

用脚本时，把元素写在单独一行 `===` 之后：

```
3 项待办
===
title 待办清单
input 写点什么，按回车添加 | act=add
gap
row 买牛奶 | check=0 act=flip:0
```

### 元素

每行一个：`元素 文字 | 选项=值 选项="带空格的值" 开关`。相邻的元素自动放进同一张卡片，`title` 和 `gap` 会另起一张。最多 200 个，超出屏幕高度时可以滚动。

| 元素 | 显示 | 专用选项 |
| --- | --- | --- |
| `title` | 标题，在卡片外面 | `right` |
| `big` | 大号数字或文字 | `sub` 旁边的小字、`right` |
| `text` | 一段文字，自动换行 | `size` 字号、`bold` |
| `row` | 列表的一行 | `right`、`sub` 第二行小字、`check=0/1` 圆形勾选框 |
| `bar` | 进度条 | `value` 0–100、`right` |
| `cell` | 格子，相邻的并排 | `right` 中间的粗体、`sub` 底部小字、`value` 显示成圆环、`cols` 每行几个（写在第一个上，最多 8）、`check=1` 高亮 |
| `chart` | 柱状图 | `data=1,2,3`（最多 60 个）、`labels="一,二,三"`、`right`、`size` 高度、`fit` 按最小到最大缩放（默认从 0 画起） |
| `button` | 按钮，相邻的并排，每行最多 4 个 | `check=1` 显示成主按钮 |
| `input` | 输入框，每个面板一个，文字是提示语 | `act` 回车时的动作 |
| `image` | 图片，文字是文件名（png、jpg、webp、bmp） | `size` 高度 |
| `line` / `gap` | 分隔线 / 另起一张卡片 | |
| `switch` `slider` `select` `columns` `canvas` | 开关、滑块、分段、分栏、画布，能力版本 `4` 起可用 | 见[面板控件](js.md#面板控件) |

通用选项：

- `icon`：Segoe Fluent Icons 编码；或 `w` 加[天气代码](https://open-meteo.com/en/docs)显示天气图标，如 `w61` 小雨、`w0n` 夜间晴
- `color=#RRGGBB`、`dim`（变淡）
- `open`、`args`：点击后打开，与菜单项相同，面板随即关闭
- `act=名称`：点击后带着这个动作重新运行脚本，面板不关闭
- `refresh`：等同于 `act=refresh`

### 脚本能拿到的环境变量

| 变量 | 内容 |
| --- | --- |
| `DESKGLAZE_ACTION` | 点了哪个 `act`；平常刷新时没有 |
| `DESKGLAZE_TEXT` | 输入框里的文字，最多 200 字 |
| `DESKGLAZE_DATA` | 本插件存数据的文件夹，更新、卸载插件都不会动它。`image` 先在这里找图片，再找插件文件夹 |
| `DESKGLAZE_API` | 能力版本，现在是 `4`。`2` 起支持 `notify`、`wake` 和 `{left:…}`，`3` 起支持 `island`，`4` 起支持 [JS 插件和新控件](js.md)；0.2.2 之前没有这个变量 |

注意：

- 只认一行里**最后一个** `|`。外部来的文字（网页内容、用户输入）放在竖线前面是安全的；要放进 `right="…"` 里，先去掉其中的 `"` 和 `|`
- 每次点击都会启动一次脚本，尽量在半秒内完成；网络数据可以存进 `DESKGLAZE_DATA` 重复使用
- 内容超过一分钟没更新时，打开面板会自动重新运行脚本
- PowerShell 脚本开头加上 `[Console]::OutputEncoding = [Text.Encoding]::UTF8`，文件存成带 BOM 的 UTF-8

完整例子：[天气](../plugins/weather/weather.ps1)、[农历日历](../plugins/calendar/calendar.ps1)、[待办清单](../plugins/todo/todo.ps1)。

## 倒计时、提醒与定时唤醒

> DeskGlaze 0.2.2 起可用。旧版本会跳过 `notify`、`wake`，并把 `{left:…}` 原样显示出来，所以请先检查环境变量 `DESKGLAZE_API`，没有时提示用户更新。

三样配合起来，脚本不用定时运行就能做倒计时：

```
{left:1798182000} | icon=E916
===
notify 专注完成 | sub="休息 5 分钟" icon=EC32
wake 1798182000
title 番茄钟
big {left:1798182000} | sub="短休息"
bar 剩余 | value={left:1798182000:300}
```

`notify` 和 `wake` 写在 `===` 之后，单独一行，不会显示在面板里；写了多行时以最后一行为准。时间都是 Unix 秒。

### 倒计时 `{left:…}`

| 写法 | 显示 |
| --- | --- |
| `{left:截止时刻}` | 剩余时间 `mm:ss`，满一小时为 `h:mm:ss`，到点后停在 `00:00` |
| `{left:截止时刻:总秒数}` | 剩余的百分比 0–100，用在 `value=` 里 |

- 可以用在脚本输出的第一行文字，以及面板元素的文字、`right`、`sub`、`value` 里；菜单项、`notify` 和 `plugin.ini` 里不行
- 由主程序每秒更新，不会运行脚本；看不见（顶栏收起、全屏）或已经到点时不更新
- 脚本输出里只认这一种，`{cpu}` 之类仍然原样显示

### 提醒 `notify 标题 | sub="内容" icon=E916`

- 这次运行结束时弹一条横幅，上面标明来自哪个插件；灵动岛打开了「通知显示在岛上」时显示在岛上。点一下打开插件的面板
- 不需要系统的通知权限，也不受「用 Dock 样式显示通知」影响，不进通知中心
- 勿扰时不弹；全屏时留着，退出后再弹
- 每个插件 10 分钟内最多 5 条，超出的不显示；还没弹出来的只留最新一条。只在事情发生的那次运行输出它，不要每次都写

### 定时唤醒 `wake 时刻`

- 到时间再运行一次脚本，环境变量 `DESKGLAZE_ACTION` 是 `wake`（面板按钮的 `act` 不要用这个名字）
- 每次运行都会换掉上次约的时间，没写就是取消。还没到点时，因为点按钮、打开面板等原因运行了脚本，要再写一遍
- 写了过去的时间会马上运行，但两次唤醒至少隔 5 秒。那次运行失败会再试，连续失败 3 次后停下
- 与 `every` 互不影响，省电模式下也准时。全屏、睡眠、退出程序时不运行，恢复后补上：可能晚很久才被唤醒，所以要自己把截止时刻存进 `DESKGLAZE_DATA`，每次运行都检查过没过，不要只靠 `DESKGLAZE_ACTION`

完整例子：[番茄钟](../plugins/pomodoro/pomodoro.ps1)。

## 灵动岛

> 能力版本 `3` 起可用。旧版本会跳过 `island`，插件的其他部分照常，不用特意检查版本。

插件可以在有事情进行时出现在灵动岛上，结束后自己离开。需要用户装了并启用官方的「灵动岛」插件；没有它就没有岛，插件只在原来的位置显示。

清单里加一行 `island=1`，再由脚本决定什么时候上岛。`island` 写在 `===` 之后，单独一行，不会显示在面板里；写了多行时以最后一行为准：

```
{left:1798182000} | icon=E916
===
island 专注 {left:1798182000} | value={left:1798182000:1500} color=#FF5E57 sub="14:20 结束"
wake 1798182000
title 番茄钟
```

**每次运行都以这次的输出为准：没写 `island` 就是下岛。** 只在真的有事情进行时写它，不要当成常驻的显示位置。

不用脚本的话，把内容直接写在清单里，变量和 `text` 一样，按 `every` 更新：

```
text={cpu}%
every=2
island=处理器 {cpu}% | value={cpu} level=passive
```

| 选项 | 含义 |
| --- | --- |
| `level` | `passive` 只当旁边的小圆点；`active`（默认）可以占住胶囊；`urgent` 和 `active` 一样，出现时再弹一下 |
| `value` | 0–100，图标显示成圆环 |
| `icon` `color` | 图标和颜色，没写图标时用清单里的 |
| `sub` | 展开后的第二行小字，没写时是插件名称 |

- 文字尽量短，胶囊里放不下的会被截掉。`{left:…}` 可以用在文字、`sub` 和 `value` 里
- 谁占住胶囊：倒计时、下载进度始终在最前，然后是音乐和 `active` 的插件，先后由用户在灵动岛的设置里排；暂停的音乐会让位
- `urgent` 只有脚本能用。内容没变时不会重复弹，和 `notify` 合在一起每 10 分钟最多 5 次，勿扰、全屏时不弹
- 用户可以在插件的设置页或右键菜单里不让它上岛
- 直接写 `place=island` 的插件只在岛上显示，没有 `island` 时把第一行文字当作 `passive` 的活动

### 展开后的内容

鼠标停在岛上展开后，标题下面显示插件[面板](#自定义面板)里的 `row`、`bar`、`button`、`cell`，按原来的顺序，最多约四行；其他元素跳过。把最要紧的写在面板前面就行，不用另外准备一份。点按钮和在面板里一样，会带着 `act` 重新运行脚本。写了 `panel=custom` 的，点标题打开完整的面板。

完整例子：[番茄钟](../plugins/pomodoro/pomodoro.ps1)。

## 资源限制

脚本排队执行，同一时刻最多一个；低优先级，CPU 不超过 25%，超出内存上限或超时会连同子进程一起结束。连续失败 3 次后暂停，重新载入即可恢复。有全屏程序时暂停，省电模式下脚本间隔延长到 4 倍。

这些限制只管资源，**不是安全沙箱**：脚本拥有和你一样的权限，只启用信任的插件。

## 歌词文件

放在 `%APPDATA%\DeskGlaze\lyrics\歌手 - 歌名.lrc`，UTF-8 编码。文件名不能用的字符换成 `_`。
