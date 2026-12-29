# DeskGlaze 插件开发手册

**简体中文** · [English](writing.en.md)

**第一次写插件？先做下面的计数器。** 只需记事本和已安装的 DeskGlaze。能看到顶栏上的「0 杯」后，再挑自己需要的功能。本文以 API 10 为准，旧插件继续按各自声明的版本运行。

## 按需求找答案

| 我想做什么 | 直接看这里 | 可以照着改的代码 |
| --- | --- | --- |
| 让第一个插件跑起来 | [第一步，显示一行字](#第一步显示一行字) · [第二步，点一下记一杯](#第二步点一下记一杯) | [天气模板](../template) |
| 让别人在设置里改颜色、开关或语言 | [配置与设置](#配置与设置) | [带可选设置的官方岛](https://github.com/perfree/deskglaze-island/blob/main/plugin.ini) |
| 响应点击、保存数据、调用网络接口 | [JavaScript 入门](#javascript-入门) · [权限](#权限) | [交互演示](../plugins/js-demo) |
| 同时出现在顶栏、Dock 和控制中心 | [显示位置与命令](#显示位置与命令) | [工作台](../examples/plugins/workbench) |
| 把倒计时、进度或画布放到岛上 | [第三步，让计数器上岛](#第三步让计数器上岛) · [发布活动](#发布活动) | [岛上仪表](https://github.com/perfree/deskglaze/tree/main/examples/plugins/js-island) |
| 自己做一款灵动岛 | [制作灵动岛](#制作灵动岛) | [官方岛](https://github.com/perfree/deskglaze-island) · [环轨岛](https://github.com/perfree/deskglaze-island-orbit) |
| 做按钮、图表、输入框或弹窗 | [自定义面板](#自定义面板) · [画布](#画布) | [控件示例](../plugins/js-widgets) |
| 读取 CPU、调音量、操作窗口、读文件 | [原生能力](#原生能力) | [系统监控](../examples/plugins/workbench/main.js) |
| 在两个插件间交换数据 | [插件通信](#插件通信) | [订阅端](../examples/plugins/workbench-client) |
| 做桌面宠物、浮窗、多屏小组件 | [图层与浮窗](#图层与浮窗) | [桌面宠物](../plugins/capybara) |
| 做主题、图标包、托盘原生窗口 | [主题](#主题) · [图标包](#图标包) · [原生托盘插槽](#原生托盘插槽) | [主题示例](../plugins/theme-paper) · [Argus](../plugins/argus) |
| 复用 PowerShell、Python 或命令行程序 | [外部脚本](#外部脚本) · [倒计时与提醒](#倒计时与提醒) | [番茄钟](../plugins/pomodoro) |
| 排查错误、打包、发布和升级 | [调试与排错](#调试与排错) · [打包与发布](#打包与发布) | [发布模板](../template/tools/package.mjs) |

[示例索引](#示例索引) · [清单字段](#pluginini) · [设置控件](#设置界面) · [事件](#事件) · [内置命令](#可以打开的命令) · [替换时钟](#替换顶栏模块) · [搜索](#应用搜索) · [常用调用](#常用调用速查)

## 第一步，显示一行字

1. 按 `Win + R`，输入 `%APPDATA%\DeskGlaze\plugins`，回车。如果没有 `plugins` 文件夹，就在 `%APPDATA%\DeskGlaze` 里新建它。
2. 新建文件夹 `water-demo`。文件夹名是插件的 **ID**，决定它的配置和数据存在哪里。以后改显示名称时保留这个文件夹名。
3. 在里面创建 `plugin.ini`，复制下方内容，用 UTF-8 保存。资源管理器中打开「查看 → 显示 → 文件扩展名」，确认文件名末尾没有多一个 `.txt`。

```ini
name=喝水计数
text=0 杯
```

4. 在 DeskGlaze 打开「设置 → 插件 → 重新载入」，找到「喝水计数」并启用。**顶栏会出现 0 杯。** 如果找不到它，检查「顶栏 → 模块位置」中有没有显示「插件」。

`plugin.ini` 是插件的说明书，一行写一个 `键=值`。`name` 决定设置页显示什么名字，`text` 决定顶栏显示什么。只想显示系统信息，到这里就够了。例如把上面的两行换成下面三行，就会每两秒刷新一次内存占用。

```ini
name=内存占用
text=内存 {mem}%
every=2
```

## 第二步，点一下记一杯

回到 `water-demo`，**用下面的内容替换整个 `plugin.ini`**。再在同一层创建 `main.js`。

```text
water-demo/
├── plugin.ini
└── main.js
```

**plugin.ini**

```ini
name=喝水计数
desc=点击顶栏记录杯数，支持清零
author=你的名字
tag=生活
version=1.0.0
api=4
js=main.js
panel=custom
```

**main.js**

```js
let cups = desk.storage.get('cups', 0)

function draw() {
  desk.bar({ text: cups + ' 杯' })
  desk.panel([
    { tag: 'title', text: '已喝 ' + cups + ' 杯' },
    { tag: 'bar', text: '目标 8 杯', value: Math.min(100, cups * 12.5) },
    { tag: 'button', text: '喝一杯', act: 'add' },
    { tag: 'button', text: '清零', act: 'reset' }
  ])
}

desk.on('act', ({ act }) => {
  if (act === 'add') cups += 1
  else if (act === 'reset') cups = 0
  else return
  desk.storage.set('cups', cups)
  draw()
})

draw()
```

**试一下**　保存并重新载入。点顶栏的「0 杯」，再点「喝一杯」，顶栏和面板都会变成「1 杯」。关闭面板再打开，数字还在。点「清零」恢复到 0。

| 读代码时碰到的词 | 在这个例子里做什么 |
| --- | --- |
| `desk` | DeskGlaze 提供给脚本的工具集合，不用另装库 |
| `draw()` | 把最新的杯数送到顶栏和面板。修改变量后记得再调用它 |
| `tag` | 一行控件的类型。例如 `button` 是按钮，`bar` 是进度条 |
| `act` | 按钮发出的动作名。显示文字可以翻译，动作名要和处理代码一致 |
| `desk.on` | 注册回调。有人点按钮时，DeskGlaze 会通知这个函数 |
| `desk.storage` | 在本机保存这个实例的数据。示例只在点「清零」时重置，不自动跨日清零 |

## 第三步，让计数器上岛

1. 在「设置 → 插件」启用任意一个灵动岛，例如官方岛。
2. 在刚才的 `plugin.ini` 末尾追加一行 `island=1`。
3. 在 `draw()` 里面，紧接着 `desk.bar(...)` 后面插入下面这段。其他代码保持原样。

```js
desk.island(cups > 0 && cups < 8 ? {
  text: '已喝 ' + cups + ' 杯',
  value: Math.round(cups / 8 * 100),
  level: 'active'
} : null)
```

**检查结果**　点「清零」再点「喝一杯」，岛上应出现喝水活动。累积到 8 杯或点「清零」，活动消失。音乐等其他活动可能占着主位置，展开岛查看活动页签。切换到另一款岛后，喝水插件无需改代码。

这里的喝水插件是**活动发布者**，只管告诉 DeskGlaze 要展示什么。负责画整个岛的插件叫**灵动岛提供者**。只有自己做整座岛时才需要了解 `provides=island-host`。普通上岛插件不用申请 `island` 权限。

[↑ 回到目录](#按需求找答案)

---

## 配置与设置

### 先选写法

| 需求 | 写法 | 运行方式 |
| --- | --- | --- |
| 时钟、网速或内存 | 在 `text` 中填变量，用 `every` 设刷新间隔 | 主程序直接计算，无需脚本进程 |
| 点按钮后马上变化、联网、常驻服务 | `js=main.js` | QuickJS 载入一次，之后按事件运行 |
| 复用一个命令行脚本 | `run=命令` | 每次刷新或点击时启动，读取输出后退出 |
| 改外观或图标 | `look_` 或 `icons` | 直接读配置和资源 |

同一个插件同时写 `js` 和 `run` 时，支持 JS 的主程序优先使用 `js`。同一个文件里以 `#` 开头的行是注释。多条菜单、控件、设置和命令各写一行。

### 版本怎么填

`version=1.0.0` 是你发布的插件版本。`api=10` 表示插件使用的功能要求主程序至少支持第 10 版插件接口。选择用到的功能里**最高的数字**，例如计数器用到 JS 和上岛，写 `api=4` 就能工作。

| 最低 API | 新增能力 |
| --- | --- |
| 2 / 3 | 2 支持提醒、唤醒与倒计时，3 支持发布岛上活动 |
| 4 / 5 | 4 支持 JS、主题、控制中心和搜索，5 支持图层、布局和岛上画布 |
| 6 / 7 | 6 支持图标包，7 支持本地进程通信和扩展输入交互 |
| 8 / 9 | 8 提供多屏和 Dock 项目位置，9 支持图层材质和带透明度的颜色 |
| 10 | 灵动岛提供者、多位置、命令、多实例、插件服务、独立进程以及新增原生接口 |

### plugin.ini

| 键 | 用途 | 默认值 |
| --- | --- | --- |
| `author` / `tag` | 作者 / 商店分类：`效率` `时间` `AI` `开发` `系统` `监控` `影音` `生活` `趣味` `主题` `其他` | |
| `name` / `desc` | 名称 / 商店卡片与设置页的一句话简介 | 文件夹名 |
| `about` / `note` / `news` | 商店详情页完整简介、作者备注、当前版本更新内容。每种语言分别最多 8 / 6 / 6 行，支持无后缀、`.zh` 和 `.en` | |
| `version` | 插件自己的版本，如 `1.0.0` | |
| `place` | `bar` 顶栏、`dock` Dock 小组件、`island` 灵动岛 | `bar` |
| `island` | 除了 `place` 的位置，还能上[灵动岛](#灵动岛)：`1` 由脚本决定，或者直接写活动的内容 | 不上岛 |
| `icon` | Segoe Fluent Icons 图标的十六进制编码，如 `E9D9` | 无 |
| `text` | 显示的文字，可含变量 | |
| `sub` | 小字，仅 Dock 小组件 | |
| `value` | 0–100，Dock 小组件显示成圆环 | |
| `color` | 文字或圆环颜色，如 `#30D158`，留空跟随主题 | |
| `cover=1` | 显示正在播放的封面（Dock、灵动岛） | |
| `anim=bars` | 随音量跳动的音柱（顶栏、灵动岛） | |
| `stack=1` | 顶栏上把 `text` 里用**两个空格**隔开的两段叠成上下两行小字，占的宽度少一半。0.2.4 起有效，更早的版本照常显示一行 | |
| `lyrics=online` | 本地没有歌词时，把歌名和歌手发给 QQ 音乐和 lrclib.net 查询。启用后对灵动岛同样有效 | 只用本地 |
| `provides=island-host` | 实现[公共灵动岛协议 v1](#公共灵动岛协议-v1)。从[最小配置](../examples/plugins/island-minimal)或[自绘示例](../examples/plugins/island-custom)开始。 | |
| `contribute` | 位置和名称，如 `bar:load`、`dock:memory`、`island:status`、`control:monitor` 或 `layer:clock`，每种位置一行 | |
| `command` | 命令 ID、竖线和标题，每种语言最多 32 项，支持本地化 | |
| `background`、`isolate` | 设为 1 可分别开启无界面服务或独立子进程 | 0 |
| `instance` | 每行一个额外实例名，最多 16 个。提供者和插槽不支持 | |
| `run` | 要运行的命令，`{dir}` 是插件文件夹 | |
| `panel` | 点击时打开的面板，右键仍是菜单：`custom` 自定义面板、`monitor` 内置的资源监视 | |
| `width` | 自定义面板的宽度，220–760 | 320 |
| `ui` | 自定义面板的一个元素，可写多行 | |
| `every` | 刷新间隔秒数，`5m` 表示 5 分钟。0 = 只在载入时执行一次。脚本最小 5 | 0 |
| `timeout` | 脚本超时秒数，1–60 | 10 |
| `memory` | 脚本内存上限 MB，16–512 | 128 |
| `menu` | 菜单项，可写多行。文字为空的不显示 | |
| `set` | 设置项，可写多行，见下节 | |
| `api` | 最低能力版本，见上表 | |
| `js` | 脚本文件名，直接放在插件文件夹里，以 `.js` 结尾  | |
| `permissions` | 要用的[权限](#权限)，逗号隔开  | |
| `replaces` | [代替顶栏的内置模块](#替换顶栏模块)  | |
| `control` | [控制中心](#控制中心)里的形状：`tile`、`row`、`button`  | |
| `search`、`search_key` | [应用搜索](#应用搜索)  | |
| `look_…` | [主题](#主题)  | |
| `icons`、`icon_app`、`icon_sys` | [图标包](#图标包)，写 `api=6`  | |

### 变量

- 系统：`{cpu}` `{mem}` `{mem_used}` `{mem_total}` `{down}` `{up}` `{battery}` `{disk_free}` `{uptime}` `{self}`（本程序占用的内存）
- 时间：`{time:HH:mm}`，格式同顶栏时钟，如 `{time:M月d日 ddd}`
- 音乐：`{music}` `{title}` `{artist}` `{lyric}` `{progress}`（0–100）`{played}`。切歌、暂停、换句时自动更新，不需要写 `every`（`{progress}` `{played}` 需要）。没有音乐时隐藏

### 设置界面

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

### 多语言

键名后面加语言代码，就只在那种语言下使用，目前有 `zh`（默认，可以不写）和 `en`：

```ini
name=网速
name.en=Network speed
about.zh=在顶栏显示实时网速
about.en=Shows live network speed in the top bar
menu=网络设置 | open=ms-settings:network
menu.en=Network settings | open=ms-settings:network
set=every | 刷新间隔 | slider 1 10 1 2 秒
set.en=every | Refresh every | slider 1 10 1 2 s
```

- 没写英文的键照常用原来的，可以只翻译一部分。`set.en` 按键名逐项替换。`menu.en`、`ui.en`、`about.en`、`note.en`、`news.en` 写了一条，就整组改用英文的
- 商店里的 `name.en` 最多 24 个字符，`desc.en` 最多 80 个字符。
- `about` / `note` / `news` 的中文可省略后缀或写 `.zh`。同一个键混写时，按清单中的出现顺序合并为一组，共用中文行数上限。英文用 `.en`，每个有英文的键至少要有一行中文，中英文行数可以不同。其他语言后缀（如 `about.ja`）会报错，即使值为空。
- 这三个键每行去掉首尾空白后，中文分别最多 200 / 160 / 160 字，英文分别最多 360 / 280 / 280 个字符。每行不能为空，原始值不能含控制字符、双向文本控制符、行分隔符或段落分隔符。
- 脚本从环境变量 `DESKGLAZE_LANG` 得到当前语言（`zh` 或 `en`），旧版本没有这个变量

<details>
<summary>商店分类对照表</summary>

### 分类

`tag` 按用途选一个，不看显示在哪里：

| 分类 | 放什么 |
| --- | --- |
| `效率` | 待办、笔记、番茄钟、计算、翻译、截图、文件 |
| `时间` | 时钟、日历、倒数日、课程表 |
| `AI` | 对话、写作、用量额度 |
| `开发` | Git、Docker、端口、编解码、插件示例 |
| `系统` | 音量、电源、窗口、快捷开关 |
| `监控` | 处理器、内存、网速、磁盘、温度 |
| `影音` | 播放控制、歌词、播客、视频 |
| `生活` | 天气、新闻、股票汇率、记账、健康、学习 |
| `趣味` | 桌宠、特效、小游戏 |
| `主题` | 配色、图标包、壁纸 |
| `其他` | 都不合适时 |

</details>

[↑ 回到目录](#按需求找答案)

---

## JavaScript 入门

`js=main.js` 告诉主程序载入哪个文件。每个实例有自己的变量和计时器。脚本载入后先执行顶层代码，所以在文件末尾调用一次 `draw()` 就能显示初始界面。

使用 VS Code 时，可以把 [deskglaze.d.ts](../sdk/deskglaze.d.ts) 放到 `main.js` 旁边，在第一行写 `/// <reference path="./deskglaze.d.ts" />`。输入 `desk.` 就会看到可用的方法。打包时不用包含这个文件。

一个标准的 JS 环境，加上 `desk`、`console`、`fetch` 和定时器。没有 DOM、`window`，也没有 Node 的模块。只载入一个文件，不能 `import`。可以直接在最外层写 `await`。

### 界面

| 接口 | 说明 |
| --- | --- |
| `desk.bar({ text, icon, color, act, open, args })` | 顶栏内容。没有写 `panel=` 时，点一下会打开 `open`，或发出 `act` 事件。`null` 是清空 |
| `desk.sub(文字)` | 第二行小字，用于 `place=dock` 的小组件 |
| `desk.menu([{ text, icon, act, open, args, sep }])` | 右键菜单，最多 30 项。`{ sep: true }` 是分隔线 |
| `desk.panel([元素, …])` | 点击后打开的面板，清单里要写 `panel=custom` |
| `desk.island({ text, sub, icon, color, value, level })` | 上[灵动岛](#灵动岛)，`null` 是下岛。清单里写 `island=1`，API 10 也可写 `contribute=island:status` |
| `desk.control({ text, sub, icon, check, value, act })` | [控制中心](#控制中心)里的内容，`null` 是清空 |
| `desk.layer(名字, { x, y, w, h, draw, … })` | 在屏幕任意位置放一块画布，`null` 是拿掉。加上 `screen` 可以放到别的显示器。见[图层](#图层与浮窗) |
| `desk.dock.poke(id, { x, y, screen })` | 拨一下 Dock 上的图标，见[和 Dock 图标互动](#和-dock-图标互动) |
| `desk.notify({ title, sub, icon })` | 弹一条提醒，10 分钟内最多 5 条 |
| `desk.open(目标, 参数)` | 打开网页或[内置命令](#可以打开的命令)。打开程序和文件要 `run` 权限 |

把[面板元素](#元素)写成 JS 对象：`tag` 是元素名，`text` 是文字，其余选项同名。这两种写法完全一样：

```
row 买牛奶 | check=0 act=flip:0
```

```js
desk.panel([
  { tag: 'row', text: '买牛奶', check: false, act: 'flip:0' }
])
```

写成对象时，文字里有 `"`、`|` 也没关系。`true`、`false` 和 `1`、`0` 等价。

只读的信息：

| 属性 | 用途 |
| --- | --- |
| `desk.settings` | 清单里 `set=` 各项的当前值，如 `desk.settings.mins`。都是文字，要算的时候用 `Number()` |
| `desk.lang` | 界面语言，`zh` 或 `en` |
| `desk.dark` | 现在是不是深色 |
| `desk.api` | 能力版本 |

### 事件

```js
const off = desk.on('act', ({ act, text }) => { /* … */ });
off(); // 不想再听时
```

| 事件 | 内容 | 什么时候 |
| --- | --- | --- |
| `act` | `{ act, text }` | 点了写着 `act` 的东西。`text` 是输入框的文字，或控件的新值 |
| `set` | 设置的新值 | 用户改了设置，这时 `desk.settings` 已经是新的 |
| `theme` | `{ dark }` | 切换深色、浅色 |
| `show`、`hide` | | 面板打开、关上。只在打开时才需要的刷新可以放在这里 |
| `window` | `{ title, exe }` | 当前窗口变了，要 `window` 权限 |
| `media` | `{ title, artist, playing }` | 歌曲或播放状态变了，要 `media` 权限 |
| `search` | `{ q }` | 用户在应用面板里搜索，见[应用搜索](#应用搜索) |
| `layer`、`space` | | 图层上的鼠标、周围的布局，见[图层](#图层与浮窗) |

要更新的内容只在面板里时，打开了再刷新：

```js
let timer = 0;
desk.on('show', () => { timer = setInterval(draw, 1000); draw(); });
desk.on('hide', () => clearInterval(timer));
```

定时器用 `setTimeout`、`setInterval`、`clearTimeout`、`clearInterval`，每个插件最多 200 个，`setInterval` 最短 100 毫秒。

监听器会返回一个取消监听的函数。插件停用或热重载时可以在 `unload` 里做同步清理。异常退出时可能收不到这个事件，重要数据应在变化时保存。

```js
const off = desk.on('theme', ({ dark }) => console.log('深色模式', dark))
desk.on('unload', () => off())
```

`desk.id` 是当前插件 ID，`desk.instance` 是实例后缀，`desk.api` 是主程序支持的能力版本。`desk.lang` 为 `zh` 或 `en`。用 `desk.settings` 读设置，用 `desk.set(键, 值)` 请求修改允许写入的设置。`desk.hints(键, 候选数组)` 给文本设置提供建议。

### 保存数据和读文件

```js
desk.storage.set('list', [{ text: '买牛奶', done: false }]);
desk.storage.get('list', []); // 没有时返回第二个参数
desk.storage.remove('list');
```

能转成 JSON 的都能存，每个插件最多 1 MB。更新插件不会丢，重新载入和重启后还在。

倒计时要存**截止时刻**，不要存剩余秒数，这样重启之后也是准的。

`desk.readText('words.txt')` 读插件文件夹里的文本文件，最大 1 MB（能力版本 `6` 起是 32 MB），只能读自己的文件夹。

### 权限

JS 插件默认不能联网，也碰不到系统。要用什么就在清单里声明，用户在插件的设置页和商店里都能看到：

```ini
permissions=net,media
```

| 权限 | 可以做什么 |
| --- | --- |
| `net` | `fetch` |
| `run` | `desk.run`，以及用 `desk.open` 打开程序和文件 |
| `window` | 收到当前窗口的标题和程序名。写了 `api=8` 和 `layer` 的，还能知道 Dock 和顶栏上的应用名 |
| `media` | 收到正在播放的歌曲 |
| `layer` | 在屏幕任意位置显示内容，见[图层](#图层与浮窗) |
| `layout` | 知道各个窗口的位置和大小，没有标题和程序名 |
| `ipc` | 本地消息与命名管道 |
| `island` | 当前 JS 灵动岛提供者读取公共活动、绘制和切换焦点。活动发布者无需此权限 |
| `bus` | 运行中的插件广播事件或向允许的调用者提供服务 |
| `audio`、`devices` | 分别控制音频输出和麦克风、无线设备 |
| `manage`、`apps` | 分别操作已枚举的窗口和应用 |
| `files`、`clipboard` | 分别访问实例文件及用户授权的目录、系统剪贴板 |
| `wallpaper`、`notifications` | 分别访问壁纸和当前通知列表 |

[原生能力表](#原生能力)列出了接口、单位和调用限制。`desk.permissions` 可读取当前实例声明的权限。WebView2 窗口需要 `run` 和可选组件。

没有声明就调用会抛出错误，日志里会写明缺哪一项。只声明真正用到的：有了 `run` 就等于拥有和用户一样的权限，审查时会看得更严。

`run=` 插件本来就拥有用户的全部权限，`permissions` 对它只是说明，不起限制作用。

### 联网

要 `net` 权限。用法和浏览器的 `fetch` 相同，支持 `method`、`headers`、`body`：

```js
async function load() {
  try {
    const r = await fetch('https://api.github.com/repos/perfree/deskglaze');
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    desk.bar({ text: `${(await r.json()).stargazers_count}`, icon: 'E734' });
  } catch (e) {
    console.error(e);
    desk.bar({ text: '--', icon: 'E734' });
  }
}
setInterval(load, 30 * 60 * 1000);
load();
```

- 返回值有 `ok`、`status`、`text()`、`json()`
- 只能访问 `https` 和本机的 `http`（`localhost`、`127.0.0.1`）
- 每个请求最多 15 秒，发送最多 256 KB，收到最多 1 MB
- `body` 是对象时会自动转成 JSON，`Content-Type` 要自己写在 `headers` 里
- 断网、超时会抛出错误，记得 `try`

### 运行命令

要 `run` 权限。返回命令的输出，`timeout` 是最多等多少秒（1–60，默认 10）：

```js
const out = await desk.run('cmd /c ver', { timeout: 5 });
```

联网和命令一共最多同时进行 4 个，多的排队。不要把网页或用户输入的内容直接拼进命令里。

### 可以打开的命令

`desk.open(':settings')`、菜单和按钮的 `open`、搜索结果的 `open` 都能用，不需要权限：

| 命令 | 作用 | 命令 | 作用 |
| --- | --- | --- | --- |
| `:apps` | 应用面板 | `:lock` | 锁定电脑 |
| `:settings` | 设置 | `:dnd` | 勿扰 |
| `:control` | 控制中心 | `:dark` | 切换深色、浅色 |
| `:monitor` | 资源监视 | `:autohide` | Dock 自动隐藏 |
| `:notes` | 通知 | `:prev` | 上一首 |
| `:calendar` | 日历 | `:playpause` | 播放、暂停 |
| `:tasks` | 任务视图 | `:next` | 下一首 |
| `:desktop` | 显示桌面 | `:plugin:插件标识` | 打开某个插件的面板 |

[↑ 回到目录](#按需求找答案)

---

## 显示位置与命令

想把一个插件放到两个位置，可以只启动一个脚本。下面的工作台用同一次采样更新四个位置。先写 `plugin.ini`，再把第二段放进 `main.js`。

完整的[工作台示例](../examples/plugins/workbench)还增加了定时刷新和数据共享。

```ini
name=工作台
api=10
js=main.js
panel=custom
contribute=bar:load
contribute=dock:memory
contribute=island:status
contribute=control:monitor
command=refresh | 刷新状态
command.en=refresh | Refresh
```

```js
async function refresh() {
  const {cpu,mem} = await desk.system.stats()
  desk.bar("load",{text:"CPU "+cpu+"%"})
  desk.dock.item("memory",{text:mem+"%",value:mem,act:"refresh"})
  desk.control({text:"CPU "+cpu+"%",act:"refresh"})
  desk.island("status",{text:"RAM "+mem+"%",value:mem})
}
desk.commands.register("refresh", {title:"刷新状态"}, refresh)
desk.panel([{tag:"button", text:"刷新状态", act:"refresh"}])
await refresh()
```

用户可分别开关顶栏和 Dock、拖动调整 Dock 顺序。替换同一内置模块时，优先使用用户配置中第一个可见的候选。全部无内容时恢复内置模块。

命令在插件详情的快捷键设置、应用搜索、插件菜单中可用，控制中心可用 act 引用。清单命令也可用于 run 插件，对应 DESKGLAZE_ACTION。JS 动态命令返回注销函数。无可见界面的服务使用 `background=1`。额外写两行 `instance=work` 和 `instance=home` 可添加两个实例，ID 分别为 `包ID~work` 和 `包ID~home`。各自启用、配置、存储和运行，代码跟随原包。提供者和托盘插槽不生成多实例。

点击面板里的「刷新状态」，四个位置会一起更新。

### 名称如何对应

| 清单 | 脚本 | 作用 |
| --- | --- | --- |
| `contribute=bar:load` | `desk.bar('load', {text:'CPU 15%'})` | 顶栏显示 CPU |
| `contribute=dock:memory` | `desk.dock.item('memory', {text:'42%',value:42})` | Dock 显示内存及圆环 |
| `contribute=island:status` | `desk.island('status', {text:'同步中'})` | 在当前岛发布活动，传 `null` 撤下 |
| `contribute=control:monitor` | `desk.control({text:'刷新',act:'refresh'})` | 在控制中心提供入口 |
| `command=refresh \| 刷新状态` | `desk.commands.register('refresh', {title:'刷新状态'}, refresh)` | 让菜单、搜索和快捷键调用同一个函数 |

位置名、命令名和实例名使用字母、数字、点、下划线或连字符，最多 48 个字符。重复写同一种位置不会增加第二个同类组件。图层通过 `desk.layer` 的名字区分，仍需 `layer` 权限。没有 UI 的 JS 服务写 `background=1`。

### 替换顶栏模块

用户可以把任何一个顶栏插件单独拖到左、中、右的任意位置，插件不用做什么。

想代替内置模块，就在清单里写：

```ini
replaces=clock
```

启用后插件出现在时钟原来的位置，停用后恢复。插件没有内容（`desk.bar(null)`）时，原来的模块会自己回来，所以可以只在需要时才代替。

| 标识 | 模块 | 标识 | 模块 |
| --- | --- | --- | --- |
| `app` | 当前应用名 | `notif` | 通知 |
| `menu` | 应用菜单 | `clock` | 时钟 |
| `tray` | 托盘图标 | `start` | 开始 |
| `desks` | 虚拟桌面 | `tasks` | 任务 |
| `ime` | 输入法 | `user` | 用户 |
| `status` | 状态图标 | | |

可以用逗号写多个，会出现在用户正在显示的第一个的位置。左上角的图标和插件区不能代替。

### 控制中心

```ini
control=tile
```

| 形状 | 样子 |
| --- | --- |
| `tile` | 方块，一行两个，适合开关 |
| `row` | 整行，适合滑块或一段信息 |
| `button` | 小按钮，一行五个，只显示图标 |

```js
desk.control({ text: '护眼', sub: on ? '已打开' : '已关闭', icon: 'E706', check: on, act: 'eye' });
```

- 写了 `check` 就是开关
- `row` 写了 `value`（0–100）就是滑块，拖动后收到的 `text` 是新的值
- 没写 `act` 时，点一下收到的 `act` 是 `control`
- 用户可以在「设置 → 控制中心」里调整位置或去掉它

`run=` 脚本在 `===` 之后写一行 `control 护眼 | sub=已打开 check=1 act=eye`。

### 应用搜索

清单里写 `search=1`，用户在应用面板里输入时就会问你的插件：

```js
desk.on('search', ({ q }) => {
  if (!q.startsWith('#')) return [];
  return [{ text: `颜色 ${q}`, sub: '回车复制', icon: 'E790', copy: q }];
});
```

返回数组，也可以是 `async` 函数。每条结果：

| 键 | 含义 |
| --- | --- |
| `text`、`sub`、`icon` | 文字、第二行小字、图标 |
| `open`、`args` | 打开网页或内置命令。打开程序要 `run` 权限 |
| `act` | 发出 `act` 事件 |
| `copy` | 复制这段文字 |

`open`、`act`、`copy` 只用一个，都写时按这个顺序取第一个。每个插件最多显示 6 条。

用户停下输入约 0.1 秒后才会来问。还没回答时用户又改了内容，旧的结果会自动作废。

如果要联网查，或者结果不是谁都用得到，加一个前缀，只在用户输入「`gh` 内容」时才问你，`q` 里不含前缀：

```ini
search=1
search_key=gh
```

用户输入的内容是隐私：不要记录，要发到网上的必须在 `desc` 里写明。

[↑ 回到目录](#按需求找答案)

---

## 灵动岛

做计时器、待办或下载进度时，只需读[发布活动](#发布活动)。想自己设计整座岛时，再看[制作灵动岛](#制作灵动岛)。

### 发布活动

| 已有的插件 | 最少改动 |
| --- | --- |
| 只写 INI | 添加 `island=处理器 {cpu}% \| value={cpu} level=passive` |
| JS | 添加 `island=1`，再看[计数器上岛](#第三步让计数器上岛) |
| 命令行脚本 | 添加 `island=1`，在输出中的 `===` 后单独写一行 `island 活动文字` |
| 只想显示在岛上 | 写 `place=island`。省略 `island` 时，第一行文字作为次要活动 |

一个发布者只管理自己的活动。`desk.island(null)` 会撤下当前活动。用户可关闭某个插件的上岛权限。没有启用提供者时，其他显示位置照常工作。

**命令行输出示意**　把下面的示意时间换成实际结束时间，单位为 Unix 秒。

```text
{left:1798182000} | icon=E916
===
island 专注 {left:1798182000} | value={left:1798182000:1500} color=#FF5E57 sub="14:20 结束"
wake 1798182000
title 番茄钟
```

**外部脚本本次未输出 `island` 时，活动会下岛。** 只在真的有事情进行时写它，不要当成常驻的显示位置。

不用脚本的话，把内容直接写在清单里，变量和 `text` 一样，按 `every` 更新：

```
text={cpu}%
every=2
island=处理器 {cpu}% | value={cpu} level=passive
```

| 选项 | 含义 |
| --- | --- |
| `level` | `passive` 只当旁边的小圆点。`active`（默认）可以占住胶囊。`urgent` 和 `active` 一样，出现时再弹一下 |
| `value` | 0–100，图标显示成圆环 |
| `icon` `color` | 图标和颜色，没写图标时用清单里的 |
| `sub` | 展开后的第二行小字，没写时是插件名称 |

- 文字尽量短，胶囊里放不下的会被截掉。`{left:…}` 可以用在文字、`sub` 和 `value` 里
- 谁占住胶囊：倒计时、下载进度始终在最前，然后是音乐和 `active` 的插件，先后由用户在灵动岛的设置里排。暂停的音乐会让位
- `urgent` 只有脚本能用。内容没变时不会重复弹，和 `notify` 合在一起每 10 分钟最多 5 次，勿扰、全屏时不弹
- 用户可以在插件的设置页或右键菜单里不让它上岛
- 直接写 `place=island` 的插件只在岛上显示，没有 `island` 时把第一行文字当作 `passive` 的活动

### 展开后的内容

鼠标停在岛上展开后，标题下面显示插件[面板](#自定义面板)里的 `row`、`bar`、`button`、`cell`，按原来的顺序，最多约四行。其他元素跳过。把最要紧的写在面板前面就行，不用另外准备一份。点击按钮后，JS 收到 `act` 事件，外部脚本则带着动作名重新运行。写了 `panel=custom` 的，点标题打开完整的面板。

完整例子：[番茄钟](../plugins/pomodoro/pomodoro.ps1)。

### 制作灵动岛

先创建目录 `my-island`，把下面的配置保存为 `plugin.ini`，重新载入并启用。空闲时屏幕上沿会有一条细线。在插件设置中打开「平常也显示」就能看到时间和日期。`island` 这个 ID 留给官方岛。

```ini
name=我的灵动岛
api=10
provides=island-host
opt_shape=1
opt_left=1
opt_right=2
flash_idle={@idle}
set=idle | 平常也显示 | switch 0
flash_jobs=1
```

**切换验证**　启用另一款岛后，在已经启用的提供者详情中点「切换到这个灵动岛」。停用当前提供者时，从其余已启用且兼容的提供者中按 ID 回退。没有提供者时不显示岛。旧版官方岛的 `place=island` 和公共设置会自动兼容，活动顺序和屏蔽项保存在宿主中。

两款完整实现都在独立仓库里。[官方岛](https://github.com/perfree/deskglaze-island)和[环轨岛](https://github.com/perfree/deskglaze-island-orbit)各自用 `plugin.ini` 定义选项，用 `main.js` 画页面。商店里同名的 `island` 保留了旧客户端能装的兼容包。请使用自己的 ID，默认关闭空闲显示，用户主动开启后再显示。

<details>
<summary>展开查看形状、尺寸、音乐和提醒选项</summary>

| 键 | 可用值 |
| --- | --- |
| `opt_shape` | `0` 贴住屏幕上沿，`1` 悬浮胶囊 |
| `opt_blend` | `0` 自动，`1` 黑色，`2` 融入顶栏 |
| `opt_size` | `0` 标准，`1` 宽，`2` 紧凑 |
| `opt_width` | 自定义展开宽度，440～720 逻辑像素，优先于 `opt_size` |
| `opt_header` | 自绘导航高度，最多 96，默认 0 |
| `opt_motion` | 如 `80,24,180,27`，依次为普通悬停、细线悬停、离开延时（毫秒）和动画弹簧角频率。前三项范围为 10–1000、10–1000、50–2000，最后一项为 12–40。返回 `frame.transition` 时第四项和 `flash_bounce` 由插件自行解释。 |
| `opt_press` | `0` 悬停展开，`1` 点击展开，`2` 悬停预览、点击展开 |
| `opt_context` | 设为 1 后，`surface.context` 提供预览、最大化、遮挡和穿透状态。读取应用文件名需要 `window` 权限。 |
| `opt_avoid`、`opt_avoid_apps` | `0` 保持原样，`1` 全屏或遮挡灵动岛时收为细线，`2` 同时穿透鼠标，窗口遮挡时按住 Shift 一秒恢复交互。普通最大化本身不触发避让，全屏时两种模式的细线都不拦截输入。指定应用时用逗号分隔可执行文件名，需要 `window` 权限。 |
| `opt_slots` | 1 到 4 项，默认 2。依次读取 `opt_left`、`opt_right`、`opt_third` 和 `opt_fourth`，取值相同。 |
| `opt_min_width` | 空闲胶囊最小宽度，0 自适应，最大 600。 |
| `opt_parts`、`opt_span` | 开启并排后限制活动数量（1 到 4）和总宽度（240 到 860）。 |
| `opt_overview` | 设为 1 后，展开首页的 `surface.overview` 包含 CPU、内存、计时和权限允许的活动摘要。绑定 `page.N` 可以跳到当前快照中索引为 N 的页面。 |
| `opt_left`、`opt_right` | `0` 留空，`1` 时钟，`2` 日期，`3` 天气，`4` CPU，`5` 内存，`6` 电量 |
| `opt_city` | 天气城市，选用天气并填写后才联网查询 Open-Meteo |
| `opt_lines` | 展开显示歌词行数，官方岛提供 0、1、3、5 |
| `flash_idle`、`flash_bounce` | 空闲时仍显示、弹性动画 |
| `flash_jobs`、`flash_volume`、`flash_device` | 下载或复制进度、音量、音频设备切换 |
| `flash_power`、`flash_low`、`flash_net` | 充电、低电量、网络变化 |
| `flash_lock`、`flash_dnd`、`flash_mic` | 大写锁定、勿扰、麦克风和摄像头占用 |
| `flash_note`、`flash_clip`、`flash_hist` | 岛上通知、复制网址时提示、在内存保留复制历史 |

</details>

### 自己画岛的外观

在上面的 `plugin.ini` 中追加下面三行。`island` 权限允许当前提供者接收公开活动摘要。复制 [自绘示例](../examples/plugins/island-custom/main.js) 可以看到更完整的自绘按钮和点击处理。

```ini
js=main.js
permissions=island
opt_header=36
```

在同一目录新建 `main.js`。展开岛后会看到「活动」和当前活动数量。DeskGlaze 每次发送一份新的状态，插件根据这份状态画一帧。`rev` 像回执编号，用于防止旧画面覆盖新内容。

```js
desk.islandHost.onChange(state => {
  if (state.version !== 1) return
  const { rev, expanded, activities } = state
  desk.islandHost.render({
    rev,
    bg: '#142039',
    radius: 16,
    header: expanded
      ? ['text 20 0 300 32 12 l #FFFFFF 活动 ' + activities.length]
      : []
  })
})
```

### 公共灵动岛协议 v1

| 快照字段 | 含义 |
| --- | --- |
| version / rev | 协议版本与当前快照序号。绘制需原样返回 rev，过期绘制不生效 |
| provider / focus | 提供者与焦点 ID，内置项使用 :music、:timer、:tools 等标识 |
| expanded / width / height | 是否展开、逻辑宽度和内容高度。高度不含附加导航条和临时提示 |
| activities | 已获准显示的插件活动，按用户偏好排序。含 id、text、sub、icon、color、value、level、canvas，不含其他插件的文件路径、动作和存储 |

render 的 draw 是背景画布，旧版 compact 可替换单个普通文本活动或空闲内容。header 画在展开页签下方，高度由 opt_header 指定，最多 96。buttons 是该区域内的 `{x,y,w,h,act}` 数组，最多 16 项，点击后提供者收到 act。调用 `desk.islandHost.focus(id)` 可切换活动。参见[完整示例](../examples/plugins/island-custom/main.js)。

### 接管收起态、页签和右键菜单

在清单加入 `opt_scene=1`。收到 `s.surface?.chrome === 1` 时，可以自己画下面这些区域。只做上岛活动的插件可以跳过本节。宿主负责窗口、动画、权限、命中检测和原插件的画布及操作。不要用定时器逐帧调用 `render`。

最简单的做法是只画一个「全部活动」按钮。把这段放进下例的 `onChange` 里，在 `render(frame)` 之前执行。

```js
if (s.surface?.chrome === 1) {
  frame.context = [
    {bind:'publisher', when:'publisher'},
    {bind:'pages', text:'全部活动'},
    {bind:'provider', when:'system'}
  ]
  if (s.expanded) {
    frame.nav = ['text 16 0 88 40 13 c #FFFFFF 全部活动']
    frame.navHits = [{x:16,y:4,w:88,h:32,bind:'pages'}]
  }
}
```

| 想做什么 | 读什么、返回什么 |
| --- | --- |
| 画收起态 | 按 `surface.parts` 和 `dots` 的原顺序返回 `frame.parts`（最多 4 段）和 `dots`（最多 2 个）。每段以自己的左上角为原点，读取 `kind,w,h`，返回 `{draw:[…]}`，最多 32 条指令。小圆点按 24×24 画。`canvas:true` 的主内容由原插件绘制，留一个 `{}` 占位。 |
| 显示媒体和计时 | 媒体段可读 `title,lyric,text`，可返回 `cover` 和 `meter` 两个矩形，让宿主绘制封面和实时音量。计时器读 `left,total`，秒表读 `elapsed`，单位为秒。`surface.sensor` 存在时用 `frame.sensor` 画空闲细线，最多 16 条指令。 |
| 画页签 | 读取 `surface.pages` 的 `index,kind,selected,active`。在 `surface.top` 高的区域画 `frame.nav`（最多 128 条），把点击矩形放到 `navHits`（最多 64 个）。`page.2` 打开本次快照中 index 为 2 的页。`pages` 打开全部活动，`labels` 可按索引给系统页命名。遗漏页签时宿主保留列表入口。 |
| 放快捷按钮 | `keep` 切换固定展开，状态见 `surface.kept`。`prefs` 打开设置，`panel` 打开当前活动的面板。也可以只填 `act` 发给自己的脚本。 |
| 右键菜单 | `context` 最多 32 项。`when` 可选 `publisher`、`system`、具体的 kind 或省略。`publisher` 和 `provider` 插入对应插件自己的菜单，`sep` 分隔。其他项填 `text`，搭配 `act` 或 `bind` 二选一。可绑定 `lead`、`leave`、`hush`、`pages`、`prefs`、`keep`。宿主会过滤不适用项，保留原插件操作。 |
| 给通知放图标 | 在通知页返回 `frame.logos = [{index:0,x:18,y:5,w:34,h:34}]`，按通知顺序最多 6 个。给标题和正文留出左边距，点击仍绑定 `note.0`。宿主读取通知图片或应用图标，找不到时显示备用图标，不传文件路径。 |
| 临时提示 | 有 `surface.alert` 时用 `frame.alert` 返回 `icon,title` 矩形，可附加 `sub` 矩形和背景 `draw`。`tip` 为真时在展开页下方，宽为 `s.width-24`，高为 `alert.h`。其他情况用整个窗口尺寸。提示正文和点击目标由宿主保管。 |

页码和通知序号只在本次快照中有效。使用当前 `rev` 提交一帧，旧版本的点击区域会失效。所有矩形格式都是 `{x,y,w,h}`。完整例子见[自绘岛](../examples/plugins/island-custom/main.js)。

### 让一个图标在展开时平滑放大

只想让插件上岛？继续用原来的活动接口，换岛也不用改代码。下面是给做灵动岛的人看的。

运行[自绘岛](../examples/plugins/island-custom/main.js)，打开「平常也显示」，在空闲时移入、移出首页。时钟图标会在两个位置间变大、缩小。插件只交两张布局，宿主补齐中间帧。两边的图层都叫 `clock`，这就是宿主知道它们是同一个图标的原因。

把下面这段放在 `desk.islandHost.render(frame)` 之前。这里 `s` 是收到的状态，`frame` 已经带上 `rev:s.rev`。记得给图标留空，把收起时的文字放在 x=32 之后，展开时放在 x=56 之后。

```js
if (s.surface?.motion === 1) {
  frame.transition = {
    open: {ms:280, curve:'spring'},
    close: {ms:210, curve:'out'},
    resize: {ms:180, curve:'smooth'},
    page: {ms:150, curve:'out'},
    split:0.4, lift:6
  }
  const v = s.surface
  if (v.page === 'home' && !v.sensor && !v.alert &&
      (s.expanded || (v.parts?.length === 1 && !v.parts[0].canvas))) {
    const top = v.top + (frame.header?.length ? v.header : 0)
    const box = s.expanded
      ? {x:16, y:top+8, w:32, h:32}
      : {x:6, y:(s.height-20)/2, w:20, h:20}
    frame.layers = [{
      ...box, id:'clock', unit:24, follow:true,
      draw:['circle 12 12 11 #28555E', 'icon 5 5 14 E916 #75EAD3']
    }]
  }
}
```

| 要改什么 | 怎么填 |
| --- | --- |
| 开合和换页 | 收起和展开都返回 `transition`。用 `open` 控制展开，`close` 控制收起，`resize` 控制同一状态下的尺寸变化，`page` 控制内容换页淡入。每项都可填 0–1200 毫秒，0 立即完成。曲线有匀速 `linear`、两头慢 `smooth`、先快后慢 `out`、轻微回弹 `spring`。宿主尊重全局速度和关闭动画设置。 |
| 文字淡入淡出 | `split` 是从收起到展开时切换内容的位置，范围 0.1–0.9。两边文字在这里完全透明，共享图层仍显示。`lift` 是展开内容的垂直偏移，范围 −96 到 96。顶栏融合的过渡宽度 `blend` 为 0.05–1。 |
| 图层 | `frame.layers` 最多 8 个，以整个岛左上角为原点。两端用相同的 `id` 和 `source`，宿主就会在同一活动内移动、缩放图层并过渡圆角。ID 使用字母、数字、点、下划线或短横线，最长 48 个字符，同一帧不可重复。没有配对的图层随内容淡入淡出。首个设置 `follow:true` 的配对图层会带着收起态文字一起移动。 |
| 自绘图标 | 默认 `source:'canvas'`，`draw` 最多 16 条指令。按 `unit` 指定的正方形边长绘制，默认 24。动画使用收起端画稿，两端应提供同一张图。并排活动和小圆点用各自的 `layers`，每段最多 4 个，坐标相对于该段，不跨段配对。保留原插件的画布占位。 |
| 用系统图片 | 媒体活动可用 `source:'media.art'` 和 `source:'media.meter'`，需要 `media` 权限。封面可设 `radius`，没有封面时用 `draw` 画备用图。通知页用 `source:'notification.0'` 到 `notification.5`，需要 `notifications` 权限。资源只在对应活动有效。 |
| 背景 | 设置 `frame.bg` 和 `frame.opacity`（0–1）。若想跟随专辑颜色，可读取媒体页可选的 `surface.tone`（#RRGGBB）。`frame.blend:true` 允许自定义背景按 `opt_blend` 融入顶栏。 |

**点击区单独声明。** 例如展开页的封面放在 `{x:18,y:top+4,w:74,h:74}`，点击打开播放器要另外在 `frame.controls` 放 `{x:18,y:4,w:74,h:74,bind:'player'}`。点击区以正文为原点，不加页签和自绘导航高度。旧画面只用于绘制，不能触发操作。

展开音乐页时，如果有 `media` 权限且 `surface.motion === 1`、`surface.data.wordLine` 为真，可在 `frame.layers` 中为当前行放置 `source:'media.words'` 图层。宿主按原始时间高亮这一行，其他行仍由插件绘制。没有逐字时间时，使用 `data.lyrics` 和 `data.line` 绘制普通歌词。

这是 API 10 的可选能力。没有 `surface.motion` 时保留静态布局。旧的分段 `cover`、`meter` 和 `frame.logos` 写法仍可用。使用新图层时，同一位置只画一次。不要用 JS 定时器逐帧发送布局。

### 在展开的首页放一个五分钟计时按钮

在前面的配置里再加 `opt_scene=1`，用下面的代码替换上一个 `onChange`。展开首页，点一下按钮就能启动计时。只想发布活动的插件无需写这些代码。

```js
desk.islandHost.onChange(s => {
  if (s.version !== 1) return
  const frame = {rev: s.rev}
  if (s.expanded && s.surface?.page === 'home' && s.surface.data?.timers) {
    frame.bodyHeight = 56
    frame.body = [
      'rect 16 8 150 36 12 #28555E',
      'text 16 8 150 36 13 c #FFFFFF 计时 5 分钟'
    ]
    frame.controls = [{x:16, y:8, w:150, h:36, bind:'timer.300'}]
  }
  desk.islandHost.render(frame)
})
```

`surface` 是可选字段，早期 API 10 宿主没有它，继续交给宿主显示即可。`page` 是当前页，`top` 是公共页签高度，`idle` 是空闲文案数组。只有展开且有权限时才有对应的 `data`。宿主保留活动发布者自己的面板和点击操作。切换提供者会清空旧画面、点击区和剪贴板历史，活动发布者不用重新发送。

**从旧版升级**　只升级主程序会保留原来的官方岛和活动设置。旧配置包没有脚本，展开后点「查看插件更新」，在插件详情里查看并确认新增权限。没有网络或暂时不升级时，仍可点「…」打开活动列表。自定义岛请用自己的 ID，纯配置示例不会收到官方岛的升级提示。

**跟随系统外观**　可选字段 `surface.accent` 是适合深色背景的强调色。首页 `data.calendar` 提供 `year`、`month`（1–12）、`day`、`weekday`（周日为 0）和 `sundayFirst`。展开后有电池时可读取 `surface.battery.level` 和 `charging`。可直接在导航区绘制电量。旧版没有自绘导航时可用 `frame.status`（最多 12 字）。`surface.typography` 为真时可以把画布指令 `text` 换成 `bold` 加粗，参数相同。早期宿主缺少这些字段时请继续使用普通文字。

`body` 最多提交 128 条画布指令，坐标从内容区左上角开始。`bodyHeight` 取 36–420 逻辑像素。`controls` 最多 64 个矩形。每个矩形二选一，`act` 把事件发给你自己的脚本，`bind` 只在用户实际操作对应页面时执行。列表使用当前快照的 `index`，不要传路径或窗口句柄。

| 页面 | 权限 | 数据和常用绑定 |
| --- | --- | --- |
| `home` | island | `clock`、`date`、`timers`、`minutes`。`timer.300` 的单位是秒，`watch` 启动秒表 |
| `timer`、`watch` | island | `left`、`elapsed`、`running`。倒计时用 `pause`、`add.60`，秒表用 `watch`，两者都能 `stop` |
| `media` | media | `title`、`artist`、`lyrics`、`position`。`media.0`、`media.1`、`media.2`、`seek` |
| `jobs` | window | `items`，`job.0` 定位窗口 |
| `audio`、`devices` | audio 或 devices | 音量页用 `volume`、`mute`、`output.0`，设备页用 `mic` |
| `files`、`drop` | files | 文件名和选中状态。`mark.0`、`file.0`、`drop.0`。复制还需 clipboard |
| `clipboard` | clipboard | `items` 内有文本片段，`copy.0`、`pin.0`、`remove.0` |
| `notifications` | notifications | 应用、标题和正文行。`ask` 请求系统授权，`note.0` 打开通知 |

所有页面都需要 `island`。按需声明额外权限。完整用法见[官方岛源码](https://github.com/perfree/deskglaze-island/blob/main/main.js)。

### 兼容性自测

1. 启用官方岛和工作台，确认顶栏 CPU、Dock 内存和岛上 RAM 活动都能显示。
2. 启用环轨岛，在展开导航中选中工作台，点击刷新。恢复官方岛后，活动顺序和屏蔽项应保留。
3. 再启用旧版岛上仪表，核对画布与点击操作。禁用活动后，两个提供者都不应再显示它。
4. 启用工作台订阅，验证跨进程消息。关闭两个提供者后，顶栏、Dock 和服务仍能独立工作。

[↑ 回到目录](#按需求找答案)

---

## 自定义面板

先在清单写 `panel=custom`。简单列表用 `desk.panel([行, 行])`，按钮带 `act`。想分组、局部更新或给按钮直接传函数，用下面的对象写法。只用配置文件时，跳到[不写 JS 的面板](#不写-js-的面板)。

### 局部更新和弹窗

复用第二步的 `plugin.ini`，把 `api` 改为 `10`，用下面的代码替换 `main.js`。点击按钮后选一个数字，只有标为 `count` 的文字需要更新。选「取消」不会修改内容。

```js
desk.bar({text: '目标'})
desk.panel({
  type: 'column', gap: 6,
  children: [
    {type: 'text', id: 'count', text: '每天 8 杯'},
    {type: 'button', text: '修改目标', onClick: async () => {
      const n = await desk.ui.dialog('每天几杯？', [
        {title: '6 杯', value: 6}, {title: '8 杯', value: 8}
      ])
      if (n !== null) desk.ui.update('count', {text: '每天 ' + n + ' 杯'})
    }}
  ]
})
```

| 想要的布局 | 怎么写 |
| --- | --- |
| 从上往下排列 | `type:'column'`，子项写进 `children`，`gap` 指定间距 |
| 横向排列、网格 | `type:'flex', direction:'row'` 或 `type:'grid', cols:2`，最多 8 列 |
| 切换标签 | `type:'tabs'`，每个子项给 `title` 和 `children`，最多 8 项 |
| 分页列表 | `type:'list'` 或 `'virtualList'`，设置唯一 `id` 和 `pageSize`，默认每页 30 项 |
| 长面板 | `type:'scroll'` 复用原生面板滚动 |
| 简单排版 | `type:'markdown'` 支持标题、加粗和列表文本 |
| 面板内选项菜单 | `await desk.ui.contextMenu([{title:'打开', value:'open'}])`，取消返回 `null` |

`desk.ui.update` 根据对象节点的 `id` 更新，找不到时返回 `false`。数组写法仍可通过重新调用 `desk.panel` 刷新。大型平铺列表的变化行可由运行时增量发送。

### 不写 JS 的面板

不写脚本，用内置变量就能做一个（打开时每秒更新）：

```ini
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
| `switch` `slider` `select` `columns` `canvas` | 开关、滑块、分段、分栏、画布，能力版本 `4` 起可用 | 见[面板控件](#面板控件) |

通用选项：

- `icon`：Segoe Fluent Icons 编码。或 `w` 加[天气代码](https://open-meteo.com/en/docs)显示天气图标，如 `w61` 小雨、`w0n` 夜间晴
- `color=#RRGGBB`、`dim`（变淡）
- `open`、`args`：点击后打开，与菜单项相同，面板随即关闭
- `act=名称`：点击后带着这个动作重新运行脚本，面板不关闭
- `refresh`：等同于 `act=refresh`

### 面板控件

下面几种是能力版本 4 新增的，`ui=`、`run=` 脚本和 JS 都能用。用户操作后收到 `act` 事件，`text` 是新的值。收到后要更新自己的状态，再重新画一遍。

### 开关、滑块、分段

```js
desk.panel([
  { tag: 'switch', text: '声音', sub: '到点时响一声', check: s.sound, act: 'sound' },
  { tag: 'slider', text: '时长', min: 5, max: 60, step: 5, value: s.mins, right: `${s.mins} 分钟`, act: 'mins' },
  { tag: 'select', options: ['天', '周', '月'], value: s.range, act: 'range' },
]);

desk.on('act', ({ act, text }) => {
  if (act === 'sound') s.sound = text === '1';
  if (act === 'mins') s.mins = Number(text);
  if (act === 'range') s.range = text;
  draw();
});
```

| 控件 | 选项 | 收到的 `text` |
| --- | --- | --- |
| `switch` | `check`、`sub`、`icon`、`color` | `1` 或 `0` |
| `slider` | `value`、`min`、`max`、`step`、`right`、`icon` | 数字 |
| `select` | `options` 最多 8 项，`value` 是选中的那一项 | 选中的文字 |

拖动滑块时，JS 大约每 100 毫秒收到一次，松手时一定收到最终值。`run=` 插件只在松手时运行一次。

文字写法：

```
switch 声音 | check=1 act=sound
slider 时长 | value=25 min=5 max=60 step=5 right="25 分钟" act=mins
select | options="天,周,月" value=周 act=range
```

### 分栏

最多 4 栏，不能再套分栏：

```js
desk.panel([
  { tag: 'columns', items: [
    [{ tag: 'text', text: '左边' }],
    [{ tag: 'text', text: '右边' }, { tag: 'button', text: '好', act: 'ok' }],
  ] }
])
```

文字写法是 `columns | cols=2`、左边的元素、`col`、右边的元素、`end`，各占一行。

### 画布

现成的元素拼不出来时，自己画：

```js
desk.panel([
  { tag: 'canvas', w: 200, size: 80, act: 'pick', draw: [
    'rect 0 0 200 80 8 track',
    'ring 40 40 28 6 1 fg2',
    'ring 40 40 28 6 0.7 accent',
    'text 12 32 56 16 13 c fg 70%',
    'poly 2 #30D158 90 60 120 30 150 45 190 15',
  ] }
])
```

- `w` 是自己用的坐标宽度，`size` 是高度（20–400）。画面按比例缩放，不用管屏幕缩放和面板宽度
- 最多 500 条指令。文字写法里用分号隔开：`canvas | size=80 w=200 draw="…; …"`，其中不能有 `"` 和 `|`
- 写了 `act` 就可以点，收到的 `text` 是 `x,y`，和画的时候是同一套坐标

| 指令 | 参数 |
| --- | --- |
| `rect` | x y 宽 高 圆角 颜色 |
| `line` | x1 y1 x2 y2 粗细 颜色 |
| `circle` | x y 半径 颜色 |
| `ring` | x y 半径 粗细 比例 颜色。比例 0–1，从正上方顺时针 |
| `text` | x y 宽 高 字号 对齐 颜色 文字。对齐是 `l`、`c`、`r` |
| `poly` | 粗细 颜色 x1 y1 x2 y2 … 折线 |
| `icon` | x y 大小 图标编码 颜色 |
| `img` | x y 宽 高 圆角 文件名。插件文件夹里的图片，要写 `api=5` |
| `sprite` | x y 宽 高 列数 行数 第几格 文件名。一张图里排好的多格动作，从 0 数起。宽写负数就左右翻转。要写 `api=5` |

颜色写 `#RRGGBB`，API 9 起也能写 `#RRGGBBAA`（最后两位是不透明度，`00` 全透明，`FF` 不透明）。也可以用跟随主题的名字，深色、浅色都看得清：`fg` 文字、`fg2` 次要文字、`accent` 强调色、`track` 浅底。

[↑ 回到目录](#按需求找答案)

---

## 原生能力

**先试一个不用申请权限的调用。** 在第二步的清单中把 `api` 改成 `10`，用下面的代码替换 `main.js`。载入时读一次内存数据，以后每次打开面板再读一次。

```js
async function refresh() {
  try {
    const info = await desk.system.stats()
    desk.bar({text: '内存 ' + (info.mem ?? '—') + '%'})
    desk.panel([{tag: 'text', text: '总内存 ' + (info.mem_total ?? '—') + ' GiB'}])
  } catch (e) {
    desk.bar({text: '暂时无法读取'})
    console.warn(String(e))
  }
}
desk.on('show', refresh)
await refresh()
```

**再加一项权限。** 读取剪贴板要在清单里写 `permissions=clipboard`。如果已经有 `permissions=net`，把那行改成 `permissions=net,clipboard`。敏感操作放到用户主动点击后执行，不要把文件、剪贴板或通知内容写进日志。

下面带 `await` 的例子会等待系统返回结果。设备不可用、权限不足、操作超时都可能失败。用 `try/catch` 给用户留一个能继续使用的界面。

接口签名见 [deskglaze.d.ts](../sdk/deskglaze.d.ts)。请捕获 Promise 异常，权限或设备不可用时提供降级显示。只请求需要的权限。run 和外部命令拥有当前用户的系统权限，独立进程仅用于故障隔离。

| 接口 | 权限 | 范围和单位 |
| --- | --- | --- |
| desk.system.stats / disk / power | 无额外权限 | CPU、内存百分比和 GiB 容量。disk 传盘符，返回字节。无电池时为 null |
| desk.system.network / desktop | 无额外权限 | 收发字节每秒，首次采样为零。虚拟桌面下标从零开始 |
| desk.system.screens / desk.dock.list | layout | 显示器像素坐标、缩放、刷新率、Dock 项目。应用名另需 window |
| desk.audio.get / set / output | audio | 音量 0～1、静音、输出设备列表与切换请求 |
| desk.devices.radio / microphoneMuted | devices | Wi-Fi、蓝牙与麦克风静音，实际结果受系统授权影响 |
| desk.media.get / cover / seek | media | 进度秒数、歌词、最多 48×48 RGB 封面，seek 取 0～1 |
| desk.windows.list / activate / minimize / maximize / restore / move | manage | 仅宿主枚举的窗口 ID，尺寸使用物理像素 |
| desk.apps.list / launch | apps | 已缓存应用，只能启动列表中的项 |
| desk.files.chooseFolder / list / readSelected / releaseFolder | files | 由系统对话框授权，仅读取选中目录第一层的 UTF-8 文件。授权在释放或重载后失效 |
| desk.clipboard.readText / writeText | clipboard | 最多读取 32000 字符 |
| desk.files.readText / writeText | files | 实例数据目录内的 files 文件夹，单文件 1 MiB。包内资源继续使用 desk.readText |
| desk.wallpaper.color / set | wallpaper | 主色和插件目录内的 JPG、PNG、BMP |
| desk.notification.list | notifications | 最多 32 条当前通知，发提醒可用 desk.notify |
| desk.layer / desk.ui.window / desk.dock.poke | layer | 图层、浮动窗口、图标交互 |
| desk.events / desk.plugins | bus | 事件、具名服务和定向调用 |
| desk.islandHost | island | 当前提供者读取公开活动并绘制 |
| desk.webview | run | 按需启动独立 HTML 窗口 |

desk.on 支持 power、network、desktop、volume、outputs、notifications 等变更通知，收到后按需读取。unload 可做同步清理，异常退出时不能保证送达。宿主请求最多同时等待 32 个，每实例每秒最多处理 64 个，载荷最多 16 KiB，超时 5 秒。文件与设备操作复用异步任务队列。

### 读取用户选中的目录

在 JS 插件清单中声明 `api=10`、`panel=custom` 和 `permissions=files`。下例仅在用户按下按钮时弹出文件夹选择器，只显示第一层的文件数量。

```js
desk.bar({text:'选目录'})
desk.panel([{tag:'button', text:'选择文件夹', act:'pick'}])
desk.on('act', async ({act}) => {
  if (act !== 'pick') return
  try {
    if (!await desk.files.chooseFolder()) return
    const names = await desk.files.list()
    desk.bar({text: names.length + ' 个文件'})
  } catch (e) {
    console.warn(String(e))
  } finally {
    await desk.files.releaseFolder().catch(() => {})
  }
})
```

需要读取文本时，在释放授权前调用 `await desk.files.readSelected(文件名)`。只接受普通文件名，单个 UTF-8 文件不超过 1 MiB，列表最多返回 512 项。授权仅供当前实例本次运行使用。自己的设置用 `desk.storage`，较大的文本用 `desk.files.writeText`，随包的文本用 `desk.readText`。

### 常用调用速查

以下为独立片段。换成实际设备 ID 或窗口 ID 再调用。操作系统设置前应让用户知道会改动什么。

| 想做的事 | JS 调用 | 权限 |
| --- | --- | --- |
| 查看电源信息 | `await desk.system.power()` | 无 |
| 查看 D 盘可用容量 | `(await desk.system.disk('D')).free` | 无 |
| 列出屏幕 | `await desk.system.screens()` | `layout` |
| 列出声音输出设备 | `(await desk.audio.get()).outputs` | `audio` |
| 把音量设为 30% | `await desk.audio.set({volume:0.3})` | `audio` |
| 查看当前曲目 | `await desk.media.get()` | `media` |
| 激活用户选中的窗口 | `await desk.windows.activate(id)`，ID 来自 `desk.windows.list()` | `manage` |
| 保存用户输入 | `await desk.files.writeText('draft.txt', text)` | `files` |
| 查看当前通知 | `await desk.notification.list()` | `notifications` |

`window` 只提供当前窗口信息。列出和操作窗口需要 `manage`。`net` 用于请求网站，读取当前网速不需要它。

[↑ 回到目录](#按需求找答案)

---

## 插件通信

一个插件提供数据，另一个插件显示数据时，有两种做法。

| 什么时候用 | 发送方 | 接收方 |
| --- | --- | --- |
| 数据变化了，通知大家 | `desk.events.emit` | `desk.events.on` |
| 只允许指定插件查询 | `desk.plugins.expose` | `desk.plugins.call` |

两个插件都要在清单中写 `api=10` 和 `permissions=bus`，同时启用。主程序用插件的实际 ID 标记来源。下面的两个文件分别放在 `weather-demo` 和 `clock-demo` 目录里，各自配一份含 `js=main.js` 的清单。

**weather-demo/main.js**

```js
desk.bar({text: '晴 26°'})
desk.plugins.expose('temperature', ['clock-demo'], () => 26)
desk.events.emit('weather.updated', {temp:26}).catch(console.warn)
```

**clock-demo/main.js**

```js
function show(temp) { desk.bar({text: '气温 ' + temp + '°'}) }
desk.events.on('weather.updated', (data, from) => {
  if (from === 'weather-demo') show(data.temp)
})
desk.plugins.call('weather-demo', 'temperature')
  .then(show, () => desk.bar({text: '天气插件未就绪'}))
```

先启用天气插件，再启用时钟插件，时钟会显示「气温 26°」。广播只送给当时正在运行的接收者，所以订阅端启动时主动查一次。涉及隐私的数据用指定调用者的服务，并验证参数。完整示例见[工作台](../examples/plugins/workbench)和[订阅端](../examples/plugins/workbench-client)。

### 和本机程序通信

如果要对接的是另一个 Windows 程序，先确认它提供了哪种通信方式。`permissions=ipc` 从 API 7 开始可用。插件之间优先用上面的 bus 接口。

| 接口 | 适用场景 |
| --- | --- |
| `await desk.ipc.listPipes(prefix)` | 按前缀查看本机命名管道 |
| `await desk.ipc.pipe({name, text, timeout:1500})` | 使用已知名称和协议读写本机管道。只写时传 `writeOnly:true` |
| `await desk.ipc.copyData({class:windowClass, text})` | 目标程序明确支持 `WM_COPYDATA` 时发送消息 |

超时时间使用毫秒，范围 50～3000，默认 1500。二进制请求可传 `data`，使用 `encoding:'bytes'` 接收字节。返回结果要检查是否找到目标、是否成功和是否截断。

[↑ 回到目录](#按需求找答案)

---

## 图层与浮窗

要在桌面上画一个能拖动的悬浮窗，在清单中写 `api=10` 和 `permissions=layer`。下面是一个完整的 `main.js`。拖动顶部移动窗口，拖右下角调整尺寸。

```js
const widget = desk.ui.window('memo', {
  x: 120, y: 120, w: 240, h: 100,
  draw: ['text 12 10 216 30 14 l fg 今天也要记得喝水']
})
desk.on('unload', () => widget.close())
```

用 `widget.update({w:300})` 修改尺寸，`widget.close()` 关闭。要自己处理鼠标、动画和多屏坐标，用下方的 `desk.layer`。

### HTML 窗口

当界面需要浏览器布局时，声明 `permissions=run`，把 `index.html` 和相关资源放到插件目录，在用户主动打开时调用 `desk.webview.open('index.html',720,480)`，用 `desk.webview.close()` 关闭。需要主程序旁的可选 WebView2 组件。页面在独立窗口运行，页面脚本不能直接访问 `desk`。只要按钮和列表时用原生面板更省事。

### 图层基础

在屏幕任意位置放一块[画布](#画布)。主程序只管放在哪、画什么、把鼠标和周围的布局告诉插件，怎么动由插件决定。清单里写 `api=5` 和 `permissions=layer`：

```js
desk.layer('clock', {
  x: 60, y: 90, w: 220, h: 80,
  level: 'desktop', glass: 22,
  draw: ['text 0 14 220 52 44 c fg 09:41'],
});
desk.layer('clock', { x: 80 }); // 之后只写要改的几项
desk.layer('clock', null);      // 拿掉
```

| 选项 | 说明 |
| --- | --- |
| `x` `y` `w` `h` | 位置和大小。坐标是所在那块屏的逻辑像素，左上角是 0,0 |
| `screen` | 放在哪块屏，不写就在主位那块屏上，见[多显示器](#多显示器)。要写 `api=8` |
| `draw` | 和面板里的画布同一套指令，1 个单位就是 1 逻辑像素 |
| `level` | `'desktop'` 是贴在桌面上，在所有窗口下面。不写就在最上面 |
| `glass` | 主程序底板的圆角。新建时不写就没有底板，更新时写 `null` 可去掉，`0` 是直角 |
| `material` | API 9 起可选 `'follow'` 跟随主程序、`'frost'` 毛玻璃、`'liquid'` 液态玻璃、`'clear'` 透明或 `'solid'` 纯色 |
| `alpha` | API 9 起可单独设置底色不透明度，0–1，越大底色越浓。纯色最低为 0.9，系统禁用透明效果时玻璃会提高不透明度 |
| `blur` | API 9 起可设置毛玻璃和液态玻璃的模糊度，0–1，越大越模糊 |
| `hit` | `false` 是鼠标直接穿过去。画布上全透明的地方总会穿过去 |
| `near` | 一个距离：鼠标离画布这么近时收到 `near` 事件 |

每个插件最多 16 块。所在的屏全屏时自动收起。只改 `x`、`y` 时不会重画，做动画很省。

<details>
<summary>进阶 · 自己控制玻璃材质、底色和模糊</summary>

### 独立材质与自绘

`material`、`alpha`、`blur` 只影响 `glass` 底板，各自默认跟随主程序。更新时省略某项就保留上一次的值，写 `null` 恢复该项跟随。桌面层的液态玻璃采用系统背景模糊和液态高光，避免把经过的前景窗口采进底板。置顶层可以使用主程序的实时折射。

依赖新接口的插件可在清单中写 `api=9`。要兼容旧版，可保留 `api=5` 并检查 `desk.api`。例如，在上面的时钟上切换底板和自绘样式：

```js
if (desk.api >= 9) {
  desk.layer('clock', { glass: 22, material: 'frost', alpha: 0.65, blur: 0.8 });
  desk.layer('clock', { blur: null }); // 只恢复模糊度跟随
}
```

插件可以用自己的绘图函数生成背景、边框、文字和图片。关闭底板后，画布从透明开始，完全透明的区域会穿透鼠标。也可以保留 `glass`，在玻璃上叠加自己画的内容。

```js
function paper(time) {
  const color = desk.api >= 9 ? '#FFF5E8E6' : '#FFF5E8';
  return [
    `rect 0 0 220 80 16 ${color}`,
    'line 22 8 198 8 1 #DEC29B',
    `text 0 14 220 52 44 c #382D22 ${time}`,
  ];
}
desk.layer('clock', { glass: null, draw: paper('09:41') });
```

</details>

### 图层上的鼠标

`desk.on('layer', e => …)`，`e.name` 是图层的名字，`e.type` 是：

| `type` | 什么时候 | 另有 |
| --- | --- | --- |
| `down` `move` `up` | 按下、按着拖动、松开 | `x` `y`，`button` 是 0 左键、1 右键 |
| `enter` `leave` | 鼠标移上来、离开 | `x` `y` |
| `wheel` | 滚轮 | `delta`，往上为正 |
| `near` `far` | 鼠标到了附近并且动了、走远了 | `x` `y` |

松开右键会弹出 `desk.menu` 设的菜单。

### 周围的布局

`desk.on('space', s => …)`，有变化时收到：

下方是事件的数据结构示意，省略了具体数值。

```text
{ w, h, scale, full, saver, idle,          // 屏幕大小、缩放、是不是全屏、省电、5 分钟没人用
  bar: { x, y, w, h, low, items: [{ x, w }] }, // 顶栏。low 是在底部，items 是有内容的几段，其余地方是空的
  dock: { x, y, w, h, pos },               // pos 是 0 时在底边
  island: { x, y, w, h, open },            // 灵动岛，open 是展开着
  windows: [{ id, x, y, w, h }] }          // 看得见的窗口，要 layout 权限
```

收起来的、没有打开的不会出现，用之前先判断有没有。

### 多显示器

> 要写 `api=8`，0.2.5 之后的版本才有。没写的插件只看得到主位那块屏，和以前一样。

写了 `api=8`，`space` 事件里会多出 `screens`，每块屏一项，主位的在最前：

```text
{ …, screens: [{ id, home, left, top, w, h, scale, full, bar, dock, windows, … }] }
```

| 项 | 说明 |
| --- | --- |
| `id` | 编号，重启、重新插上都不变，可以存下来 |
| `home` | 是不是主位那块屏 |
| `left` `top` | 这块屏的左上角在整个桌面上的位置，是物理像素，用来看哪块屏在哪边 |
| 其余 | 和 `space` 最外层的一样，都是这块屏自己的。灵动岛只在主位上有 |

图层写上 `screen` 就放到那块屏上，坐标、大小和缩放都按那块屏算。写 `null` 回到主位：

```js
desk.on('space', s => {
  const other = s.screens.find(v => !v.home);
  if (other) desk.layer('clock', { screen: other.id, x: other.w - 240, y: 60 });
});
```

那块屏没接着时图层先藏起来，接上了再出现。想让它回到主位，就看 `screens` 里还有没有那个 `id`。

图层上的鼠标事件（滚轮除外）也多出两项：`screen` 是 `x`、`y` 按哪块屏算的，`over` 是鼠标实际在哪块屏的哪里。拖到别的屏时照 `over` 放：

```js
desk.on('layer', e => {
  if (e.type === 'move') desk.layer(e.name, { screen: e.over.screen, x: e.over.x - 40, y: e.over.y - 40 });
});
```

### Dock 图标和顶栏各块的位置

> 要写 `api=8`，0.2.5 之后的版本才有。没写的插件收到的和上面一样。

写了 `api=8`，`space` 事件里会多出每一块的位置：

```text
{ dock: { …, items: [{ id, kind, x, y, w, h, name }] },  // Dock 上的图标，从头到尾
  bar: { …, parts: [{ id, kind, x, y, w, h, name }] } }  // 顶栏上的各块
```

| 项 | 说明 |
| --- | --- |
| `x` `y` `w` `h` | 屏幕上的位置，和图层同一套坐标，可以直接拿来放图层。鼠标经过、图标放大时会跟着变 |
| `id` | 编号，主程序这次运行里不变，重启后会变，不要存下来。同一个应用在 Dock 和顶栏上的编号一样 |
| `kind` | 是什么，见下表 |
| `name` | 应用或插件的名字，要再声明 `window` 权限。托盘图标没有名字 |

| `dock.items` 的 `kind` | | `bar.parts` 的 `kind` | |
| --- | --- | --- | --- |
| `app` | 应用 | `app` | 应用按钮、窗口按钮 |
| `group` | 几个应用叠成的一组 | `logo` `start` `user` | 左上角标志、开始、用户 |
| `apps` | 应用面板 | `title` `menu` | 当前应用名、应用菜单 |
| `settings` | 设置 | `tray` `more` `ime` | 托盘图标、更多、输入法 |
| `bin` | 回收站 | `desktop` | 虚拟桌面 |
| `tray` | 放在 Dock 上的托盘 | `control` `clock` `bell` | 控制中心、时钟、通知 |
| `plugin` | 插件小组件 | `plugin` | 插件 |

以后可能会有新的 `kind`，不认识的跳过就好。

### 和 Dock 图标互动

`desk.dock.poke(id, { x, y })` 把 Dock 上的图标往那边拨一下，它自己晃着弹回来，要 `layer` 权限和 `api=8`：

```js
desk.on('space', s => {
  const icon = s.dock?.items?.find(i => i.kind === 'app');
  if (icon) desk.dock.poke(icon.id, { x: 12, y: 0 }); // 往右拨 12
});
desk.dock.poke(id); // 不写往哪边：朝屏幕里弹一下
```

- `x`、`y` 是屏幕方向上拨出去多远，太大的会按图标大小收住。
- 只是图标在动，点击的位置和下面的指示点不变。连着拨会叠在一起，正晃得厉害时多出来的不理。
- Dock 收起来、全屏，或者用户关了系统的动画效果时不会动。
- 只能拨 Dock 上的图标，顶栏上的不行。
- 默认拨主位那块屏的 Dock。写上 `screen` 就拨那块屏的，如 `desk.dock.poke(id, { x: 12, y: 0, screen: s.id })`。

完整的例子见[拨图标的爪子](https://github.com/perfree/deskglaze/tree/main/examples/plugins/dock-paw)：一只爪子伸到图标旁边，把它拨得晃一晃。

[↑ 回到目录](#按需求找答案)

---

## 主题

只写 `look_` 的插件就是主题，不需要脚本，也不会在顶栏占位置：

```ini
name=纸张主题
desc=米色底、深褐字
author=你的名字
tag=主题
version=1.0.0
api=4
icon=E790
set=color | 强调色 | color #B4552D
look_dark=2B2520,F1E6D6
look_light=F7F0E3,4A3B2A
look_accent={@color}
look_style=3
look_bar_h=34
look_bar_gap=6
look_bar_radius=12
```

- 启用时换上，停用后恢复原样，用户自己的设置不会被改写
- 用户自己动过的那几项，以用户的为准
- 可以用 `{@键}` 代入 `set=` 的设置
- 超出范围的数字会取最接近的值，写错的会忽略
- 只能改外观，隐私和系统行为的开关改不了

常用的：

| 键 | 值 |
| --- | --- |
| `look_dark`、`look_light` | 深色、浅色模式各自的 `底色,文字` |
| `look_accent` | 强调色 `RRGGBB` |
| `look_theme` | `0` 跟随系统、`1` 浅色、`2` 深色、`3` 夜间自动深色 |
| `look_style` | 材质：`0` 毛玻璃、`1` 液态玻璃、`2` 透明、`3` 纯色 |
| `look_bar_style`、`look_panel_style`、`look_apps_style` | 顶栏、面板、应用面板的材质：`0` 跟随 Dock，`1`–`4` 依次是上面四种 |
| `look_alpha`、`look_bar_alpha`、`look_panel_alpha`、`look_apps_alpha` | 底色浓度 0–1 |
| `look_blur` | 模糊 0–1 |
| `look_edge`、`look_shadow` | 边缘 0–1.6、阴影 0–2 |
| `look_font` | `0` 系统、`1` 雅黑、`2` 等线、`3` 宋体、`4` 楷体 |
| `look_speed` | 动画速度 0.5–2 |

顶栏：

| 键 | 值 |
| --- | --- |
| `look_bar_h`、`look_bar_w` | 高度 24–48、宽度 40–100（%） |
| `look_bar_gap`、`look_bar_radius` | 离屏幕边缘 0–20、圆角 0–24 |
| `look_bar_font`、`look_bar_icon` | 字号 11–18、图标 12–22 |
| `look_bar_bold` | `1` 粗体 |
| `look_bar_pill` | 胶囊：`0` 不用、`1` 每个区域一块、`2` 每个模块一块 |
| `look_bar_ink` | 透明时的文字：`0` 自动、`1` 浅色、`2` 深色 |

Dock 和面板：

| 键 | 值 |
| --- | --- |
| `look_icon`、`look_gap`、`look_margin` | 图标 28–80、间距 0–24、离边缘 0–40 |
| `look_radius` | 圆角 0–0.5，相对图标大小 |
| `look_magnify`、`look_mag_scale` | `1` 鼠标经过时放大、倍数 1.1–2.2 |
| `look_dot_style` | 运行指示：`0` 默认、`1` 圆点、`2` 短线、`3` 长条、`4` 方块、`5` 无 |
| `look_dot_accent` | `1` 运行指示用强调色 |
| `look_icon_look` | 图标：`0` 原样、`1` 黑白、`2` 强调色、`3` 柔和 |
| `look_tile` | `1` 统一成圆角方块 |
| `look_labels`、`look_hover_box`、`look_dim`、`look_bounce` | 名称、经过时高亮、没运行的变淡、启动时弹跳：`1` 或 `0` |
| `look_panel_radius`、`look_apps_radius` | 面板圆角 0–32、应用面板圆角 0–40 |

想一起换掉时钟或加控制中心的卡片，把 `look_` 和 `js`、`replaces`、`control` 写在同一个插件里就行。

[↑ 回到目录](#按需求找答案)

---

## 图标包

> 能力版本 `6` 起可用，需要比 0.2.3 新的 DeskGlaze。

把图片放进一个压缩包，就能换掉一整套应用图标，不需要脚本，也不会在顶栏占位置：

```ini
name=我的图标包
desc=圆角图标，换掉常用软件的图标
author=你的名字
tag=主题
version=1.0.0
api=6
icon=E790
icons=icons.zip
icon_app=文件资源管理器, File Explorer | explorer.png
icon_sys=bell | bell.png
```

| 键 | 含义 |
| --- | --- |
| `icons` | 图片压缩包的文件名。里面的图片按文件名自动对上应用：`notepad.png` 对应 `notepad.exe`，`微信.png` 对应「微信」 |
| `icon_app` | 名字对不上时写明：`应用名、程序名或应用标识，可以写几个 \| 图片`。可以写多行 |
| `icon_sys` | 内置图标：`prefs` 设置、`apps` 应用按钮、`logo` 左上角标志、`control` 控制中心、`bell` 通知、`bin` 空回收站、`bin1` 有内容的回收站 |

- Dock、应用面板、通知和顶栏托盘都会换。停用后恢复原样
- 用户自己选的图标和图标文件夹里的优先。启用了几个图标包时，先启用的优先
- 托盘图标在应用闪烁或换图提醒时，仍显示应用自己的图
- 图片用 png、jpg、webp、bmp 或 ico，建议正方形、边长 256。只有几张时也可以不压缩，直接放在插件文件夹里
- 压缩包里只能有图片，文件名用 UTF-8。解开后最多 128 MB、8192 个文件
- 用别人画的图标时，先确认许可允许再分发，并附上许可证和来源
- 完整的例子见 [whitesur-icons](../plugins/whitesur-icons)。放在自己的仓库时，把 `icons.zip` 写进打包脚本的 `FILES`，见[主题和图标包](#打包与发布)

[↑ 回到目录](#按需求找答案)

---

## 外部脚本

已经有命令行程序，想把运行结果放到顶栏时，使用 `run=`。示例中的两个文件放在同一目录。PowerShell 5.1 脚本含中文时，请把 `disk.ps1` 保存为带 BOM 的 UTF-8。

**plugin.ini**

```ini
name=磁盘空间
run=powershell.exe -NoProfile -File "{dir}\disk.ps1"
every=1800
timeout=20
memory=160
```

**disk.ps1**

```powershell
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$free = (Get-PSDrive -Name C).Free / 1GB
Write-Output ('C 盘剩余 {0:N1} GiB' -f $free)
```

输出第一行显示在顶栏。只想加菜单，在下一行写 `---`，随后每行是一项菜单。要输出面板，在清单中写 `panel=custom`，输出中另起一行写 `===`，随后每行是一项控件，见[不写 JS 的面板](#不写-js-的面板)。外部脚本按当前用户权限运行。使用 Python 等语言时，电脑上也要装好对应的运行环境。

### 菜单项与脚本输出

```
文字 | icon=E9D9 color=#FF453A open="目标" args="参数" value=60 refresh
```

- `open`：程序、文件、文件夹、网址或 `ms-settings:`，支持 `%APPDATA%` 这类环境变量
- `open=:prev` / `:playpause` / `:next`：控制音乐
- `refresh`：点击后立即重新运行插件
- 单独一行 `---`：分隔线

<details>
<summary>脚本从哪里读动作名、输入内容和存储位置</summary>

### 脚本能拿到的环境变量

| 变量 | 内容 |
| --- | --- |
| `DESKGLAZE_ACTION` | 点了哪个 `act`。平常刷新时没有 |
| `DESKGLAZE_TEXT` | 输入框里的文字，最多 200 字 |
| `DESKGLAZE_DATA` | 本插件存数据的文件夹，更新、卸载插件都不会动它。`image` 先在这里找图片，再找插件文件夹 |
| `DESKGLAZE_API` | 当前主程序支持的最高 API，详见[版本怎么填](#版本怎么填) |

注意：

- 只认一行里**最后一个** `|`。拼接来自网页或用户的文字前先过滤换行、竖线和控制字符。要放进 `right="…"` 里，先去掉其中的 `"` 和 `|`
- 每次点击都会启动一次脚本，尽量在半秒内完成。网络数据可以存进 `DESKGLAZE_DATA` 重复使用
- 内容超过一分钟没更新时，打开面板会自动重新运行脚本
- PowerShell 脚本开头加上 `[Console]::OutputEncoding = [Text.Encoding]::UTF8`，文件存成带 BOM 的 UTF-8

完整例子：[天气](../plugins/weather/weather.ps1)、[农历日历](../plugins/calendar/calendar.ps1)、[待办清单](../plugins/todo/todo.ps1)。

</details>

### 外部脚本资源限制

同一实例的外部脚本串行执行，宿主最多同时运行三个脚本，其中定时任务最多两个。脚本以低优先级执行，CPU 不超过 25%，超出内存上限或超时会连同子进程一起结束。连续失败 3 次后暂停，重新载入即可恢复。有全屏程序时暂停，省电模式下脚本间隔延长到 4 倍。

这些限制只管资源，**不是安全沙箱**：脚本拥有和你一样的权限，只启用信任的插件。

[↑ 回到目录](#按需求找答案)

---

## 倒计时与提醒

用结束时间计算倒计时，主程序会在显示时更新剩余秒数。外部脚本如果要在结束时执行动作，再输出 `wake`。把例子中的固定时间换成将来的 Unix 时间戳。

> DeskGlaze 0.2.2 起可用。旧版本会跳过 `notify`、`wake`，并把 `{left:…}` 原样显示出来，所以请先检查环境变量 `DESKGLAZE_API`，没有时提示用户更新。

三样配合起来，脚本不用定时运行就能做倒计时：

```text
{left:1798182000} | icon=E916
===
notify 专注完成 | sub="休息 5 分钟" icon=EC32
wake 1798182000
title 番茄钟
big {left:1798182000} | sub="短休息"
bar 剩余 | value={left:1798182000:300}
```

`notify` 和 `wake` 写在 `===` 之后，单独一行，不会显示在面板里。写了多行时以最后一行为准。时间都是 Unix 秒。

### 倒计时 `{left:…}`

| 写法 | 显示 |
| --- | --- |
| `{left:截止时刻}` | 剩余时间 `mm:ss`，满一小时为 `h:mm:ss`，到点后停在 `00:00` |
| `{left:截止时刻:总秒数}` | 剩余的百分比 0–100，用在 `value=` 里 |

- 可以用在脚本输出的第一行文字，以及面板元素的文字、`right`、`sub`、`value` 里。菜单项、`notify` 和 `plugin.ini` 里不行
- 由主程序每秒更新，不会运行脚本。看不见（顶栏收起、全屏）或已经到点时不更新
- 脚本输出里只认这一种，`{cpu}` 之类仍然原样显示

### 提醒 `notify 标题 | sub="内容" icon=E916`

- 这次运行结束时弹一条横幅，上面标明来自哪个插件。灵动岛打开了「通知显示在岛上」时显示在岛上。点一下打开插件的面板
- 不需要系统的通知权限，也不受「用 Dock 样式显示通知」影响，不进通知中心
- 勿扰时不弹。全屏时留着，退出后再弹
- 每个插件 10 分钟内最多 5 条，超出的不显示。还没弹出来的只留最新一条。只在事情发生的那次运行输出它，不要每次都写

### 定时唤醒 `wake 时刻`

- 到时间再运行一次脚本，环境变量 `DESKGLAZE_ACTION` 是 `wake`（面板按钮的 `act` 不要用这个名字）
- 每次运行都会换掉上次约的时间，没写就是取消。还没到点时，因为点按钮、打开面板等原因运行了脚本，要再写一遍
- 写了过去的时间会马上运行，但两次唤醒至少隔 5 秒。那次运行失败会再试，连续失败 3 次后停下
- 与 `every` 互不影响，省电模式下也准时。全屏、睡眠、退出程序时不运行，恢复后补上：可能晚很久才被唤醒，所以要自己把截止时刻存进 `DESKGLAZE_DATA`，每次运行都检查过没过，不要只靠 `DESKGLAZE_ACTION`

完整例子：[番茄钟](../plugins/pomodoro/pomodoro.ps1)。

<details>
<summary>歌词文件的命名和位置</summary>

放在 `%APPDATA%\DeskGlaze\lyrics\歌手 - 歌名.lrc`，UTF-8 编码。文件名不能用的字符换成 `_`。

</details>

[↑ 回到目录](#按需求找答案)

---

## 原生托盘插槽

已有一个会挂到 Windows 任务栏上的原生监控工具，想让它跟着顶栏显示时，才用 `slot=tray_child`。普通 JS 图标请用 `desk.bar`。先开启顶栏和托盘接管，再核对目标工具的窗口类名。下面的例子需要安装并运行 Argus。

```ini
name=Argus 任务栏监控
desc=在顶栏托管 Argus 原生任务栏监控窗口
place=bar
slot=tray_child
slot_class=ArgusTaskbarMonitor
slot_title=Argus
slot_classic=auto
slot_max=600
```

插槽接收主任务栏的原生子窗口。它不能接收副屏任务栏自身的子窗口或普通独立悬浮窗，也不会把键盘焦点交给控件。其他屏幕可以显示同步画面。

- 多屏下，进入「设置 → 系统 → 显示器 → 原生任务栏插件」选择显示范围。默认在所有可见顶栏显示。托盘所在屏优先承载原生窗口，可点击操作。其余屏使用 DWM 同步显示插槽区域。宿主顶栏收起或全屏时，其他可见顶栏可接手。
- 指定一块屏幕时，所有原生插槽一起移到该屏。拔掉这块屏幕后临时回到托盘所在屏，重新连接后恢复。普通顶栏插件的布局不受影响。
- 默认情况下，插槽内容会出现在顶栏「模块位置」中的 `plugins` 模块所在位置（默认配置位于 `bar_right` 的托盘图标左侧）。

<details>
<summary>插槽字段和忽略的设置</summary>

### 插槽专用字段

| 键 | 必填 | 默认值 | 取值 / 约束 | 说明 |
| --- | --- | --- | --- | --- |
| `slot` | **是** | 无 | `tray_child` | 开启声明式托盘子窗口托管。填写其他未知值会在设置页报错 `未知的 slot 类型`。 |
| `slot_class` | **是** | 空 | 最多 256 字符（去除控制字符） | 目标子窗口的 Win32 类名，**忽略 ASCII 大小写精确匹配**。为空时设置页报错 `缺少 slot_class` 且不会激活。 |
| `slot_title` | 否 | 空 | 最多 256 字符（去除控制字符） | 目标子窗口标题，**忽略 ASCII 大小写精确匹配**。留空表示仅按 `slot_class` 匹配。 |
| `slot_classic` | 否 | `auto` | `auto` / `1` / `true` / `0` / `false` | 控制是否在代理 `Shell_TrayWnd` 内创建经典边界层级（`ReBarWindow32 -> MSTaskSwWClass -> MSTaskListWClass`）。只要**任意一个**已启用插槽未显式设为 `0` / `false`，经典层级就会开启。 |
| `slot_max` | 否 | `600` | 有限浮点数，夹紧至 `40`–`1200` | 单个插槽在顶栏预留的最大逻辑宽度（DPI 缩放前像素）。超出时**顶栏占位与裁剪区域 `SetWindowRgn` 会同步限宽**，防止溢出覆盖其他模块。 |
| `slot_seek` | 否 | `0` | `1` / `true` / `0` / `false` | 目标软件会**自己在任务栏里找空位**时开启（如 MangoDisk）。插件显示「未找到」、而软件日志提示找不到任务栏控件或没有空间时，可以试试。 |
| `run` | 否 | 空 | 可执行命令（支持 `{dir}` 与 `{@键}`） | 可选的**一次性**启动命令：仅在插槽配置无误（无 `slot_err`）且插件启用时，于 DeskGlaze 启动、重新载入、启用插件或修改该插件 `set=` 设置项后执行一次（强制 `every=0`）。在 `plugins` 未放入顶栏、未开启 `tray_host` 或全部屏幕全屏时会延后触发。注意 `{@键}` 代入仅过滤引号与控制字符，不会转义 shell 元字符，请勿将不可信输入直接拼进命令行。 |
| `timeout` / `memory` | 否 | `10` / `128` | `1`–`60` 秒 / `16`–`512` MB | 仅在配合 `run=` 时生效（若脚本调用 PowerShell `Add-Type` 等，建议 `memory=384`、`timeout=30`）。 |

### 会被忽略的字段

`slot=tray_child` 属于声明式托管模式，以下普通插件字段不生效，也不会开启周期定时器：
- `every`（未配置 `run=` 时静默归零。配合 `run=` 误填 `every > 0` 会写日志 `声明式插槽仅支持一次性 run=（every=0），已忽略定时周期` 并强制归零）
- `text`、`icon`、`sub`、`value`、`anim`、`cover`、`panel`、`ui`

> 提示：由于鼠标事件直接穿透到原生子窗口处理，插槽区域本身不会触发 DeskGlaze 顶栏的 `Hit::Plug` 点击或菜单。一次性 `run=` 的标准输出不会渲染到顶栏，执行失败（包括启动失败、作业/管道/属性错误、超时或非零退出码）时会记录到 `p.err` 并作为后缀 `· 启动脚本：…` 附加在真实插槽状态后显示，不遮盖 `已托管（XXXpx）`。

</details>

<details>
<summary>进阶 · Windows 窗口发现、布局与多插槽交互</summary>

#### 宿主发现与窗口属性
- 当 DeskGlaze 开启「系统 → 接管托盘图标（`tray_host=1`）」时，会在独立托盘线程创建代理 `Shell_TrayWnd` 并维持在 Z 序首位，使 `FindWindowW("Shell_TrayWnd", NULL)` 优先命中它。
- 窗口样式：`WS_POPUP`，扩展样式 `WS_EX_TOOLWINDOW | WS_EX_TOPMOST | WS_EX_NOACTIVATE`。
- 高度严格等于顶栏物理内容高度 `bar_h * scale`。宽度为 `anchor + 1`（`TrayNotifyWnd` 占最右 `1 px`）。
- **边界不变量**：代理窗口始终被夹紧在顶栏矩形 `[bar.left, bar.right]` 内（`max_anchor = bar_w - 1`，确保 `h_left + h_w <= bar.right`），避免部分工具把任务栏误判为自动隐藏并给自身加上 `WS_EX_TRANSPARENT` 导致鼠标穿透。

#### 虚拟边界子窗口与固定锚点
- 总是创建 `TrayNotifyWnd`（位置 `(anchor, 0, 1, bar_h)`，位于 Z 序底部）。
- 开启经典层级时额外创建（初始尺寸均为 `(0, 0, anchor, bar_h)`，均带 `WS_CHILD | WS_VISIBLE | WS_CLIPSIBLINGS` 与 `WS_EX_NOPARENTNOTIFY | WS_EX_TRANSPARENT`，置底）：
  ```text
  Shell_TrayWnd
   ├── TrayNotifyWnd      (x=anchor, w=1)
   └── ReBarWindow32      (x=0, w=anchor)
        └── MSTaskSwWClass   (x=0, w=anchor)
             └── MSTaskListWClass (x=0, w=anchor, WS_VISIBLE)
  ```
- **固定锚点防抖动**：在右区/中区，`anchor` 默认取 `min(bar_w - 1, max(sum_max_px, 960 * scale))` 并带 `64 px` 滞回。托盘图标增减导致 `slot_right` 左右移动时，DeskGlaze **只平移代理 `Shell_TrayWnd` 本身，不改动 `MSTaskSwWClass` 尺寸**，避免工具反复重算或累计收窄。
- 在左区（`slot_right` 较小时），`anchor` 会按 `room_left.max(200 * scale)` 收敛，避免盖住左侧模块。
- **只有当 `anchor`、`bar_h` 或 `classic` 真正变化时**，DeskGlaze 才会重置虚拟边界尺寸。

#### 多插槽枚举、裁剪与重叠处理
- 仅在有启用的插槽且顶栏可见时开启 `250 ms` 定时器，通过 `EnumChildWindows(Shell_TrayWnd, ...)` 枚举所有**可见且宽高大于 0** 的子窗口（自动跳过上述 4 个虚拟边界句柄）。
- 每个窗口归属首个匹配的 `SlotSpec`（先比对 `slot_class`，`slot_title` 非空时再比对标题）。
- 对所有匹配矩形：
  1. 裁剪至 `[0..anchor] × [0..bar_h]`。
  2. 若**不同插件**的匹配矩形相交，标记 `overlap = true`，在状态变化时写入一次诊断日志并在设置页告警（**不会丢弃任何插件**，两者仍同时显示）。
  3. 计算总跨度 `total_px = (max_x - min_x).min(sum_max_px)`，并把所有裁剪矩形再水平收窄至 `[max_x - total_px, max_x]`，保证可见区域与顶栏占位宽度严格一致。
  4. 调用 `CombineRgn(RGN_OR)` 生成精确并集区域并通过 `SetWindowRgn` 应用到代理 `Shell_TrayWnd`——**只有子窗口实际所在矩形可见且接收鼠标，其余区域完全穿透至 DeskGlaze 顶栏**。
- **经典共存建议**：如果要同时挂载两个及以上任务栏工具，请保持 `slot_classic=auto`（或 `1`），并优先使用支持收窄 `MSTaskSwWClass` 且保留他人收窄余量的工具。若两个工具都忽略 `MSTaskSwWClass` 并强制贴在 `TrayNotifyWnd` 紧左侧，受 Win32 UIPI 限制（DeskGlaze 为 `asInvoker`）不会强行挪动提权子窗口，两者会重叠并触发告警。

#### 显隐联动、Z 序与安全退场
- **同步隐藏**：顶栏关闭、全屏窗口、自动隐藏收起、`plugins` 模块移出顶栏、或空间不足被 `arrange()` 丢弃时，代理窗口立即隐藏并停止 `250 ms` 定时器，同时保留 `anchor` / `bar_h` / 边界尺寸与上次测量宽度（防止截断—清空—重新显示的振荡死循环）。
- **Z 序控制**：`raise_bar(bar)` 先检查代理窗口是否已位于顶栏上方。仅在需要时以 `SWP_ASYNCWINDOWPOS` 插入顶栏紧上方（位于已打开的菜单、灵动岛、通知横幅之下），不会压住浮层也不阻塞 UI 线程。
- **避让型工具**：有的工具（如 X-Battery）会避开盖在任务栏上的置顶小窗。启用插槽时，DeskGlaze 会给灵动岛、插件图层和音乐条的窗口底部补一截全透明的高度，让它们高出任务栏 16 像素以上，不再被当成障碍物。其他软件盖在顶栏上的小窗仍可能让这类工具挪位。
- **外挂容器保护**：停用插件或关闭经典模式时，会先检查虚拟容器内是否挂有外部进程的子窗口。若存在则仅 `SW_HIDE` 保留，不递归销毁外部窗口。

</details>

<details>
<summary>进阶 · 可调插槽、MangoDisk 与多插槽示例</summary>

#### 带用户可调设置项的通用插槽插件

`Plugin::parse()` 会先解析 `set=`，再将 `{@键}` 代入非 `set` 行，因此可以直接把最大宽度、经典模式、窗口标题暴露到「设置 → 插件」子页面：

```ini
name=通用任务栏监控
desc=托管挂靠到 Shell_TrayWnd 的自定义监控窗口
place=bar
set=cls | 窗口类名 | text MyTaskbarMonitor
set=ttl | 窗口标题（可留空） | text
set=maxw | 最大宽度 | slider 80 800 20 360 px
set=classic | 经典边界模式 | switch 1
slot=tray_child
slot_class={@cls}
slot_title={@ttl}
slot_classic={@classic}
slot_max={@maxw}
```

### 自己找空位的软件（以 MangoDisk 为例）

```ini
name=MangoDisk 状态
desc=把 MangoDisk 的任务栏监控显示在顶栏
place=bar
slot=tray_child
slot_class=MangoDiskTaskbarStatus
slot_seek=1
```

`slot_seek=1` 时：
- 代理窗口里多一个看不见的 1 像素按钮，供这类软件确认任务栏已经就绪。
- 目标窗口出现之前，整段宿主区域都敞开，但压在顶栏下面，不影响点击。同时有别的插槽正在显示时不会敞开。
- 出现之后只保留它所在的区域，左右各多留 6 逻辑像素。软件因任务栏移动而暂时藏起来时，最多保持原样 4 秒。
- 底色和文字颜色由软件自己绘制，DeskGlaze 不会改动。

#### 多插槽同时启用

只需在 `%APPDATA%\DeskGlaze\plugins\` 下分别建立多个插件目录（例如 `argus\plugin.ini`、`traffic\plugin.ini`）并在「设置 → 插件」里同时打开开关即可。只要两者均遵循经典 `MSTaskSwWClass` 收窄或停靠在互不重叠的区域，它们会并排显示在顶栏 `plugins` 位置并共享精确裁剪区域。

</details>

<details>
<summary>排查插槽无法显示或无法点击</summary>

### 插槽状态说明

打开「设置 → 插件」时，已启用的插槽插件会显示以下实时状态：

| 显示文案 | 含义与排查方向 |
| --- | --- |
| `未知的 slot 类型` | `slot=` 不是 `tray_child`。 |
| `缺少 slot_class` | 未填写 `slot_class=`（或 `{@键}` 代入后为空）。 |
| `需要开启「系统 → 接管托盘图标」` | `tray_host=0`，DeskGlaze 未接管 `Shell_TrayWnd`。 |
| `需要开启顶栏显示` | 顶栏总开关或主位屏顶栏被关闭。 |
| `需要在「顶栏 → 模块位置」启用「插件」` | `bar_left` / `bar_center` / `bar_right` 中均未包含 `plugins`。 |
| `托盘宿主未就绪` | 代理 `Shell_TrayWnd` 尚未创建或启动失败（如找不到 Explorer 任务栏）。 |
| `顶栏已隐藏（随顶栏同步隐藏）` | 当前处于全屏或顶栏自动隐藏收起状态。 |
| `顶栏空间不足，已暂隐` | 顶栏宽度预算不足，`arrange()` 暂时丢弃了 `plugins` 插槽占位。可调小 `slot_max` 或精简其他顶栏模块。 |
| `等待窗口出现（<类名>）` | 宿主已就绪，但代理 `Shell_TrayWnd` 下暂未发现可见且匹配 `slot_class`（及 `slot_title`）的子窗口。确认目标工具已开启任务栏监控，且是在 DeskGlaze 启动**之后**挂载的。 |
| `已托管（XXXpx）` | 正常工作。 |
| `… · 已限宽` | 目标窗口实际宽度超过 `slot_max`，已按上限裁剪。可调大 `slot_max`。 |
| `… · 检测到与其他插槽窗口重叠` | 至少两个已启用插槽的匹配矩形相交，请检查工具自身的停靠位置或经典收窄兼容性。 |

---

### 插槽常见问题

1. **工具开启了任务栏监控，但一直显示「等待窗口出现」**
   - 如果该工具在 DeskGlaze 启动**之前**就已运行，它可能仍挂在 Explorer 的旧 `Shell_TrayWnd` 上，且不会因为 `TaskbarCreated` 自动重新查找宿主（例如 Argus 仅在旧宿主窗口销毁时重查）。将该工具的任务栏监控**关开一次**或重启该工具即可。也可以给该插槽插件配置一次性 `run=` 脚本，在启动时检测到子窗口仍挂在非 DeskGlaze 宿主下时自动协助重挂（注意 DeskGlaze 的 `JobObject` 会结束脚本进程树及普通子启动器，只有由外部服务/计划任务或 WMI `Win32_Process.Create` 拉起的进程才能脱离作业）。
   - 核对 `slot_class`（可用 Spy++、Inspect 或 WinSpy 查看目标子窗口的真实类名）以及 `slot_title` 是否完全一致（留空 `slot_title` 可先排除标题差异）。
2. **显示正常，但鼠标点不到或悬停无反应**
   - 确认目标工具自身未启用鼠标穿透，且 DeskGlaze 日志中无异常重叠。
   - 若把 `plugins` 放到极窄的悬浮顶栏边缘，确认工具自身没有把任务栏误判为自动隐藏状态。
3. **文字与 DeskGlaze 顶栏底色对比度低**
   - 插槽保持被托管窗口原生透明渲染，不加不透明底块也不改系统主题注册表。请在目标工具的配色设置中调整字色或跟随系统深浅色。
4. **插件变更后未生效**
   - 修改 `plugin.ini` 后点「设置 → 插件 → 重新载入」，或重新开关该插件。
   - 如使用 `config.ini` 手工编辑，请在 DeskGlaze 退出状态下修改以免退出时被内存配置覆盖。
5. **停用插槽或退出 DeskGlaze 后，外部监控工具未立即回到原任务栏**
   - 停用最后一个插槽或关闭代理时，DeskGlaze 会尝试将响应正常的外部子窗口通过 `SetParent` 交还给 Explorer 的 `Shell_TrayWnd`。若目标工具以更高权限运行（UIPI 拒绝跨权限 `SetParent`）或未响应消息，系统会阻止交还。此时重开/重挂该工具的任务栏监控即可恢复。

</details>

[↑ 回到目录](#按需求找答案)

---

## 调试与排错

### 先看现象

| 现象 | 先做什么 |
| --- | --- |
| 设置里找不到插件 | 检查文件名是否为 `plugin.ini`，目录能否直接看到它。压缩包多套了一层文件夹也会读不到 |
| 已启用但顶栏没内容 | 检查顶栏的「插件」模块是否显示、`place` 是否正确、脚本载入后是否调用过 `desk.bar` |
| 点了没反应 | 检查 `panel=custom`、按钮的 `act` 以及回调中的动作名。修改数据后别忘了重新绘制 |
| 改设置后 `1 + 5` 得到 `15` | 设置值都是字符串。先用 `Number(desk.settings.键名)` 转成数字 |
| 只在岛上看不到 | 检查是否有启用的提供者、是否允许这个插件上岛、有没有发布非空活动。次要活动可能只显示小圆点 |
| 收不到其他插件的数据 | 双方都要启用并声明 `bus`。对照文件夹名、实例后缀、服务名和调用者名单 |
| 提示权限不足 | 查[权限](#权限)，在同一行列出实际需要的权限，保存后重新载入 |
| CPU 偏高或越跑越慢 | 先看插件详情的定时器数、JS 堆和回调耗时。面板隐藏时停止刷新，停用后观察进程和句柄有没有持续增加 |

在「设置 → 插件」打开对应插件的详情，查看「最近的日志」。用 `console.log` 检查流程，`console.warn` 记录可以恢复的问题，`console.error` 记录错误。修改文件保存后通常约一秒自动重载，未生效时手动重新载入。JS 运行时一般由多个插件共享，停用一个插件后进程仍可能保留。排查高负载时，可以暂时给它设置 `isolate=1`，这样能单独观察这个进程。

### 命令行工具

前面三个步骤只需记事本。要生成项目、批量检查或预览输出时，再用 [tools/plugin.py](../tools/plugin.py)。下面的命令在插件仓库根目录逐行执行，要求 Python 3.10 以上。把最后一个参数中的安装路径换成你电脑上的实际位置。

```powershell
python tools/plugin.py create my-clock
python tools/plugin.py check my-clock
python tools/plugin.py dev my-clock --once --exe "D:\soft\DeskGlaze\deskglaze.exe"
python tools/plugin.py pack my-clock
```

| 操作 | 预期结果 |
| --- | --- |
| `create` | 创建一个新的 JS 插件目录，内含清单、入口和类型提示。已有目录不会被覆盖 |
| `check` | 输出 OK 或具体出错行。安装了 Node.js 时会额外检查 JS 语法 |
| `dev` | 用真实 QuickJS 和临时数据目录运行 JS，输出 JSON。去掉 `--once` 可监听文件变化 |
| `pack` | 生成 `my-clock-1.0.0.zip`，已有同名文件时停止。只选要交付的文件放进插件目录 |

**预览的限制**　`dev` 的系统数据是固定样本，消息总线没有其他插件。它不显示真实桌面，不会代替鼠标、多屏、跨插件或系统操作测试。直接调用的本机接口仍可执行，务必先确认代码可信。纯 INI 插件请在 DeskGlaze 内测试。

### JS 资源限制

JS 实例默认在共享子进程中各自运行 QuickJS。API 10 支持 `isolate=1` 单独运行实例。没有启用 JS 时不创建脚本进程。独立进程用于故障隔离，仍须审查插件权限和来源。

| | 每个插件 |
| --- | --- |
| 内存 | 32 MB |
| 一次回调 | 2 秒，连着超时 3 次就停掉这个插件 |
| 联网和命令 | 同时 4 个，排队 64 个 |
| 定时器 | 200 个 |
| 面板 | 200 个元素，单次内容 256 KB |
| 保存的数据 | 1 MB |

等待 `fetch`、`desk.run` 和定时器的时间不算在 2 秒里。

[↑ 回到目录](#按需求找答案)

---

## 打包与发布

### 发布前检查

- 先在本机解压测试，检查重新载入、修改设置、停用和重新启用。涉及上岛时再做一次[换岛测试](#兼容性自测)。
- 文件夹名用 2～32 位小写字母、数字和连字符，以字母或数字开头。`name` 最多 24 字，`desc` 最多 40 字。写明作者和分类，联网时说明连接的网站。
- 只带插件需要的源码和资源。不要提交账号信息、本地配置、未授权的图片或程序。普通包最多 20 个文件，解压后合计不超过 20 MB，`plugin.ini` 直接位于压缩包根目录。
- 文件里保留一份 `permissions=`，按需列出能力。HTML 窗口使用本地 HTML、CSS 和 JS，并提示用户需要可选 WebView2 组件。不要把宿主、类型文件或原生可执行文件打进安装包。

### 选一种发布方式

| | 自己维护 GitHub 仓库 | 提交到插件仓库 |
| --- | --- | --- |
| 第一次 | 复制模板、发版、提交登记记录 | 提交插件源码目录 |
| 后续更新 | 发布新版本标签 | 每次提交更新请求 |
| 可见范围 | DeskGlaze 0.2.4 起的商店 | 旧商店也能读小包，能否运行取决于 API 版本 |

### 在自己的仓库里维护插件

复制 [template](../template) 到你自己的公开仓库。修改 `tools/package.mjs` 里的 `ID` 和 `FILES`，再改清单、入口、许可证和图片。运行 `node tools/package.mjs` 检查 `dist` 里的文件。先本地试用，再推送与 `version` 一致的标签，例如 `v1.0.0`。模板中的工作流会打包发布。

第一次登记时请按以下步骤提交 PR（合并请求）。

1. 查两个数字：`gh api repos/你/仓库 --jq '.id, .owner.id'`
2. 给插件仓库提一个 PR，只加一个文件 `registry/插件名.json`：

```json
{
  "id": "sample-weather",
  "repo": "sample-author/deskglaze-weather",
  "repositoryId": 123456789,
  "ownerId": 12345678,
  "channel": "stable",
  "category": "生活",
  "license": "MIT",
  "status": "active"
}
```

维护者会核对仓库是不是你的、许可证是否允许镜像分发（包括图标和预览图），并看第一个版本的内容。通过后出现在新版 DeskGlaze 的商店里。

`category` 是 [tags.txt](../tags.txt) 里的分类，各类放什么见[分类](#分类)，主题和图标包写 `主题`。`license` 写你的插件用的许可证，如 `MIT`。

不需要加入组织、注册 CNB 或交出任何密钥。

<details>
<summary>发布主题或图标包时如何调整模板</summary>

步骤完全一样，只是不需要 `main.js`：从仓库里删掉它，再去掉 `plugin.ini` 里的 `js=`。同时去掉模板的 command、contribute 和 panel 声明。两种都要写 `icon=`，如 `icon=E790`。

**主题**：`plugin.ini` 写 `api=4` 和几行 `look_`，写法见[主题](#主题)。打包脚本 `tools/package.mjs` 里改成：

```js
const FILES = ['plugin.ini', 'LICENSE.txt'];
```

**图标包**：图片压成 `icons.zip` 放在仓库里，`plugin.ini` 写 `api=6` 和 `icons=icons.zip`，写法见[图标包](#图标包)。打包脚本里改成：

```js
const FILES = ['plugin.ini', 'icons.zip', 'NOTICE.txt', 'LICENSE.txt'];
```

- `icons.zip` 里只能放图片，解开后最多 128 MB、8192 个文件。整个插件不超过 20 MB
- 图标不是自己画的，要在 `NOTICE.txt` 里写明作者、来源和许可证，`LICENSE` 和登记的 `license` 用图标要求的许可证。许可不允许再分发的不能上架
- 图标都是自己画的，可以不放 `NOTICE.txt`，也从 `FILES` 里去掉

</details>

### 以后更新

修改 `version` 并推送对应的标签。商店每 3 小时检查一次。下列变更需要额外审核，等待期间用户仍然可以安装旧版本。

- 新增权限（`permissions=`）或能力（`control=`、`replaces=`、`search=`、`look_`、`icons=` 等）
- 换了 `js=` 的文件或 `run=` 的命令
- 能运行外部程序的插件（`run=`、`run` 权限、打开本机程序的菜单），每个版本都要看

### 发布文件要求

- 标签 `v1.2.0`，版本三段。附件 `插件名-1.2.0.zip`，`plugin.ini` 直接在压缩包最外层
- 最多 20 个文件，合计 20 MB，没有子文件夹。必须写 `api=`
- `version`、`api`、`js`、`run`、`permissions` 这些只写一次，不能按语言分开写
- `icon.png`、`preview.jpg` 作为单独的附件，不用放进压缩包。插件运行时要用的图片才放进去
- **发布过的版本不能换包**。有问题就发下一个版本。换了包或移动标签会被隔离，直到有新版本
- 仓库改名、转让后会暂停收录，来提 PR 更新登记
- 只支持正式发布，预发布会被忽略

### 提交到本仓库

1. Fork（在自己的账号下复制）[插件仓库](../README.md)，新建文件夹 `plugins/你的插件名/`（小写字母、数字、连字符）
2. 在里面放 `plugin.ini`，需要时再放脚本。可以只显示一行信息，也可以做带卡片、图表、按钮、输入框的[自定义面板](#自定义面板)。
3. 建议加上图片，商店里更好看（没有时显示名称的第一个字）：
   - `icon.png`：图标，正方形，边长 128–512，不超过 64 KB
   - `preview.jpg` 或 `preview.png`：预览图，宽高比 2:1（推荐 720×360），不超过 400 KB
4. 先放到 `%APPDATA%\DeskGlaze\plugins\` 里试用，确认没问题
5. 有 Node.js 的话运行 `node tools/index.mjs` 自查，然后提交 PR

`index.txt` 和 `index-more.txt` 在合并后自动生成，不要手动修改。商店最上面推荐哪个插件由维护者写在 `top.txt` 里，「精选」有哪些写在 `featured.txt` 里，提交插件时也不要改。有哪些分类写在 `tags.txt` 里，各类放什么见[分类说明](#分类)，需要新的分类请先开 issue。

## 示例索引

下载后将示例文件夹直接放到 `%APPDATA%\DeskGlaze\plugins` 下，保留原文件夹名。示例链接打开的是源码目录。

| 想参考的功能 | 打开哪个示例 |
| --- | --- |
| 默认岛的全部选项 | [官方岛](https://github.com/perfree/deskglaze-island) |
| 自定义背景和活动导航 | [环轨岛](https://github.com/perfree/deskglaze-island-orbit) |
| 旧活动在新岛上显示 | [岛上仪表](https://github.com/perfree/deskglaze/tree/main/examples/plugins/js-island) |
| 一个实例显示多处、提供服务 | [工作台](../examples/plugins/workbench) |
| 独立进程调用服务 | [工作台订阅](../examples/plugins/workbench-client) |
| 顶栏和面板 | [js-demo](../plugins/js-demo) · 顶栏、面板、输入框、灵动岛、提醒、保存数据、设置 |
| 开关、滑块、分段、分栏、画布 | [js-widgets](../plugins/js-widgets) |
| 代替顶栏的时钟，控制中心里的滑块 | [js-clock](../plugins/js-clock) |
| 往应用搜索里加结果 | [js-search](../plugins/js-search) |
| 图层、布局和动作图：会避开窗口和图标的桌面宠物 | [capybara](../plugins/capybara) |
| 图层和布局：雪落在窗口顶上和 Dock | [snow](../plugins/snow) |
| 主题，没有脚本 | [theme-paper](../plugins/theme-paper) |
| 图标包，没有脚本 | [whitesur-icons](../plugins/whitesur-icons) |

[↑ 回到目录](#按需求找答案)
