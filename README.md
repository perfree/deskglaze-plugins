<div align="center">

# DeskGlaze 插件仓库

**[DeskGlaze 琉璃桌面](https://github.com/perfree/deskglaze) 的插件商店：插件、主题和图标包，点一下就能安装。**

*The plugin store for [DeskGlaze](https://github.com/perfree/deskglaze): plugins, themes and icon packs, installed with one click.*

### 🌏 **简体中文** ｜ [English](README.en.md)

[提交插件](#提交插件) · [要求](#要求) · [安全](#安全) · [许可](#许可)

</div>

---

主程序本身不带插件。这里收录的插件，用户可以在「设置 → 插件 → 插件商店」里直接安装和更新。

插件可以放在你自己的仓库，也可以提交到这里的 `plugins/`。除了显示信息、运行脚本和 JS 插件，还可以做**主题**和**图标包**，这两种都不用写代码。

## 提交插件

先看想做哪一种：

| 想做的 | 写法 | 从哪里开始 |
| --- | --- | --- |
| 显示信息、运行脚本、卡片面板 | `plugin.ini`，需要时加脚本 | [插件编写说明](docs/writing.md) |
| 点击立刻有反应、桌面小组件、代替内置模块、加搜索结果 | `js=` | [JS 插件](docs/js.md) |
| 主题：颜色、顶栏和 Dock 的外观 | 几行 `look_` | [主题](docs/js.md#主题)，例子 [theme-paper](plugins/theme-paper) |
| 图标包：换掉一整套应用图标 | `icons=` 加一个图片压缩包 | [图标包](docs/js.md#图标包)，例子 [whitesur-icons](plugins/whitesur-icons) |

再选放在哪里，上面几种都可以：

| | 放在自己的仓库（推荐） | 提交到本仓库 |
| --- | --- | --- |
| 第一次 | 提 PR 登记一次 | 提 PR，带上全部文件 |
| 以后更新 | 推送新标签，自动上架，多数不用再提 PR | 每次都提 PR |
| 谁能看到 | DeskGlaze 0.2.4 及更新的版本 | 所有版本，用了新能力的会提示先更新主程序 |
| 许可 | 自己定，要允许镜像分发 | MIT，或在文件夹里另附 `LICENSE.txt` |

### 放在自己的仓库

1. 复制 [template/](template) 到你的公开仓库，改成你的插件
2. 推送 `v1.0.0` 这样的标签，自动检查、打包并发布
3. 给本仓库提一个 PR，只加一个文件 `registry/你的插件名.json`

维护者看过第一个版本后就会上架，之后商店每 3 小时来看一次新版本。完整步骤见[在自己的仓库里维护插件](docs/publish-plugin.md)。

### 提交到本仓库

1. Fork 本仓库，新建文件夹 `plugins/你的插件名/`（小写字母、数字、连字符）
2. 在里面放 `plugin.ini`，需要时再放脚本。可以只显示一行信息，也可以做带卡片、图表、按钮、输入框的[自定义面板](docs/writing.md#自定义面板)。写法见[插件编写说明](docs/writing.md)；JS 插件、主题和图标包见 [JS 插件、主题和界面扩展](docs/js.md)
3. 建议加上图片，商店里更好看（没有时显示名称的第一个字）：
   - `icon.png`：图标，正方形，边长 128–512，不超过 64 KB
   - `preview.jpg` 或 `preview.png`：预览图，宽高比 2:1（推荐 720×360），不超过 400 KB
4. 先放到 `%APPDATA%\DeskGlaze\plugins\` 里试用，确认没问题
5. 有 Node.js 的话运行 `node tools/index.mjs` 自查，然后提交 PR

`index.txt` 和 `index-more.txt` 在合并后自动生成，不要手动修改。商店最上面推荐哪个插件由维护者写在 `top.txt` 里，「精选」有哪些写在 `featured.txt` 里，提交插件时也不要改。有哪些分类写在 `tags.txt` 里，各类放什么见[分类说明](docs/writing.md#分类)，需要新的分类请先开 issue。

最简单的插件只有几行：

```ini
name=开机时长
desc=这次开机已经运行了多久
author=你的名字
tag=监控
icon=E823
text={uptime}
every=60
```

## 要求

- `plugin.ini` 用 UTF-8 编码，必须有 `name`（24 字以内）、`desc`（40 字以内）、`author`，`tag` 写分类（[tags.txt](tags.txt) 里的一个），以及 `text`、`run`、`js`、`icon`、`cover`、`value` 中至少一项
- 每个插件最多 20 个文件，加起来不超过 20 MB，不能有子文件夹。有超过 1 MB 文件的只出现在新版 DeskGlaze 的商店里：旧版遇到了，整个商店都会打不开
- 图片要真实反映插件的样子，且你有权使用
- 只收源码：不收 exe、dll、压缩包，也不收混淆过的脚本。[图标包](docs/js.md#图标包)的图片压缩包除外，里面只能放图片
- 脚本不能下载并执行其他代码，不能要求管理员权限，不能收集个人信息
- 会联网的，在 `desc` 里写明连接哪个网站
- 用了 `js=`、`look_`、`replaces=`、`control=` 或 `search=` 的，要写 `api=4`；用了 `layer` 或 `layout` 权限的写 `api=5`；用了 `icons=`、`icon_app=` 或 `icon_sys=` 的写 `api=6`；只声明真正用到的 `permissions`
- 能用内置变量做到的，不要启动脚本，更省资源

## 安全

- 每个 PR 由维护者人工审查后才合并；自己仓库里的插件，第一个版本和新增权限、能力的版本也要看过才上架
- 清单记录了提交号和每个文件的 SHA-256。用户即使从第三方加速源下载，内容不一致也不会安装
- 插件装好后默认不启用。会运行脚本的插件，安装前会标明；JS 插件会列出它声明的权限
- 审查不能保证绝对安全：`run=` 脚本和声明了 `run` 权限的 JS 插件拥有和用户一样的权限，请只启用信任的插件

发现有问题的插件，请提 [issue](https://github.com/perfree/deskglaze-plugins/issues)。

## 许可

提交到本仓库的插件按 [MIT](LICENSE) 许可发布。插件文件夹里另有 `LICENSE.txt` 的以它为准，例如 [whitesur-icons](plugins/whitesur-icons) 的图标是 GPL-3.0。

维护者：[手册](docs/maintain.md) · [清单协议](docs/protocol.md)
