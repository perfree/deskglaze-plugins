# 在自己的仓库里维护插件

插件放在你自己的 GitHub 仓库，想什么时候发版就什么时候发。登记一次之后，商店每 3 小时来看一次新版本。

普通插件、JS 插件、[主题](js.md#主题)和[图标包](js.md#图标包)都可以，DeskGlaze 0.2.4 起能在商店里看到。

## 第一次

1. 复制 [template/](../template) 到你的公开仓库，按里面的 README 改好，推送标签发布第一个版本
2. 查两个数字：`gh api repos/你/仓库 --jq '.id, .owner.id'`
3. 给本仓库提一个 PR，只加一个文件 `registry/插件名.json`：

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

`category` 是 [tags.txt](../tags.txt) 里的分类，各类放什么见[分类](writing.md#分类)，主题和图标包写 `主题`；`license` 写你的插件用的许可证，如 `MIT`。

不需要加入组织、注册 CNB 或交出任何密钥。

## 主题和图标包

步骤完全一样，只是不需要 `main.js`：从仓库里删掉它，再去掉 `plugin.ini` 里的 `js=`。两种都要写 `icon=`，如 `icon=E790`。

**主题**：`plugin.ini` 写 `api=4` 和几行 `look_`，写法见[主题](js.md#主题)。打包脚本 `tools/package.mjs` 里改成：

```js
const FILES = ['plugin.ini', 'LICENSE.txt'];
```

**图标包**：图片压成 `icons.zip` 放在仓库里，`plugin.ini` 写 `api=6` 和 `icons=icons.zip`，写法见[图标包](js.md#图标包)。打包脚本里改成：

```js
const FILES = ['plugin.ini', 'icons.zip', 'NOTICE.txt', 'LICENSE.txt'];
```

- `icons.zip` 里只能放图片，解开后最多 128 MB、8192 个文件；整个插件不超过 20 MB
- 图标不是自己画的，要在 `NOTICE.txt` 里写明作者、来源和许可证，`LICENSE` 和登记的 `license` 用图标要求的许可证。许可不允许再分发的不能上架
- 图标都是自己画的，可以不放 `NOTICE.txt`，也从 `FILES` 里去掉

## 以后更新

改 `version=`，推送同样版本的标签，就这样。下面几种会等维护者看过才上架，期间用户继续用旧版：

- 新增权限（`permissions=`）或能力（`control=`、`replaces=`、`search=`、`look_`、`icons=` 等）
- 换了 `js=` 的文件或 `run=` 的命令
- 能运行外部程序的插件（`run=`、`run` 权限、打开本机程序的菜单），每个版本都要看

## 规矩

- 标签 `v1.2.0`，版本三段；附件 `插件名-1.2.0.zip`，`plugin.ini` 直接在压缩包最外层
- 最多 20 个文件，合计 20 MB，没有子文件夹；必须写 `api=`
- `version`、`api`、`js`、`run`、`permissions` 这些只写一次，不能按语言分开写
- `icon.png`、`preview.jpg` 作为单独的附件，不用放进压缩包。插件运行时要用的图片才放进去
- **发布过的版本不能换包**。有问题就发下一个版本；换了包或移动标签会被隔离，直到有新版本
- 仓库改名、转让后会暂停收录，来提 PR 更新登记
- 只支持正式发布，预发布会被忽略

旧版 DeskGlaze（0.2.3 及更早）的商店只有 `plugins/` 里的插件，看不到这样登记的。
