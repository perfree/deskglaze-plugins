<div align="center">

# DeskGlaze Plugin Repository

**The plugin store for [DeskGlaze](https://github.com/perfree/deskglaze): plugins, themes and icon packs, installed with one click.**

*[DeskGlaze 琉璃桌面](https://github.com/perfree/deskglaze) 的插件商店：插件、主题和图标包，点一下就能安装。*

### 🌏 [简体中文](README.md) ｜ **English**

[Submit a plugin](#submit-a-plugin) · [Requirements](#requirements) · [Security](#security) · [License](#license)

</div>

---

> [!NOTE]
> The guides linked below are currently in Chinese only.

DeskGlaze itself ships without plugins. Everything listed here can be installed and updated under Settings → Plugins → Plugin store.

You can keep a plugin in your own repository or submit it to `plugins/` here. Besides plugins that show information, run scripts or use JS, you can also make **themes** and **icon packs**, neither of which needs any code.

## Submit a plugin

First, pick what you want to make:

| What you want | How | Where to start |
| --- | --- | --- |
| Show information, run a script, a panel with cards | `plugin.ini`, plus a script if needed | [Plugin guide](docs/writing.md) |
| Instant response to clicks, desktop widgets, replacing built-in modules, search results | `js=` | [JS plugins](docs/js.md) |
| A theme: colors and the look of the top bar and Dock | A few `look_` lines | [Themes](docs/js.md#主题), example: [theme-paper](plugins/theme-paper) |
| An icon pack: replace a whole set of app icons | `icons=` and a zip of images | [Icon packs](docs/js.md#图标包), example: [whitesur-icons](plugins/whitesur-icons) |

Then pick where it lives. Both options work for everything above:

| | Your own repository (recommended) | This repository |
| --- | --- | --- |
| First time | One PR to register it | A PR with all the files |
| Updates | Push a new tag and it is listed automatically, usually without another PR | A PR every time |
| Who can see it | DeskGlaze 0.2.4 and later | All versions; if it uses newer features, users are asked to update DeskGlaze first |
| License | Your choice, as long as it allows mirroring | MIT, or your own `LICENSE.txt` in the folder |

### In your own repository

1. Copy [template/](template) to a public repository of yours and turn it into your plugin
2. Push a tag such as `v1.0.0`; it is checked, packaged and released automatically
3. Open a PR here that adds a single file, `registry/your-plugin-name.json`

Once a maintainer has reviewed the first version, it is listed. After that the store looks for new versions every 3 hours. For all the steps, see [Maintaining a plugin in your own repository](docs/publish-plugin.md).

### In this repository

1. Fork this repository and create a folder `plugins/your-plugin-name/` (lowercase letters, digits and hyphens)
2. Put a `plugin.ini` in it, and a script if you need one. A plugin can show a single line, or have a [custom panel](docs/writing.md#自定义面板) with cards, charts, buttons and input boxes. See the [plugin guide](docs/writing.md); for JS plugins, themes and icon packs, see [JS plugins, themes and UI extensions](docs/js.md)
3. Images are recommended, as they look better in the store (without them, the first character of the name is shown):
   - `icon.png`: the icon, square, 128–512 px per side, up to 64 KB
   - `preview.jpg` or `preview.png`: the preview, 2:1 (720×360 recommended), up to 400 KB
4. Try it in `%APPDATA%\DeskGlaze\plugins\` first and make sure it works
5. If you have Node.js, run `node tools/index.mjs` to check it, then open a PR

`index.txt` and `index-more.txt` are generated after merging, so don't edit them. Maintainers choose the plugins featured at the top of the store in `top.txt`; please leave that alone too. Categories are listed in `tags.txt`; open an issue first if you need a new one.

The simplest plugin is only a few lines:

```ini
name=开机时长
name.en=Uptime
desc=这次开机已经运行了多久
desc.en=How long the PC has been running
author=Your name
tag=监控
icon=E823
text={uptime}
every=60
```

## Requirements

- `plugin.ini` must be UTF-8 and have `name` (up to 24 characters), `desc` (up to 40 characters), `author`, a category in `tag` (one from [tags.txt](tags.txt), written in Chinese), and at least one of `text`, `run`, `js`, `icon`, `cover` and `value`. Add `name.en` and `desc.en` for users of the English interface
- At most 20 files per plugin, 20 MB in total, no subfolders. Plugins with a file over 1 MB are only listed in the store of newer DeskGlaze versions, because such a file stops the whole store from opening in older ones
- Images must show what the plugin really looks like, and you must have the right to use them
- Source code only: no exe, dll or archives, and no obfuscated scripts. The image zip of an [icon pack](docs/js.md#图标包) is the exception, and it may only contain images
- Scripts must not download and run other code, ask for administrator rights or collect personal information
- If it goes online, say in `desc` which site it connects to
- Write `api=4` if you use `js=`, `look_`, `replaces=`, `control=` or `search=`; `api=5` for the `layer` or `layout` permission; `api=6` for `icons=`, `icon_app=` or `icon_sys=`. Only declare the `permissions` you really use
- If built-in variables can do it, don't start a script; it uses fewer resources

## Security

- Every PR is reviewed by a maintainer before merging. For plugins in their own repository, the first version and any version that adds permissions or capabilities are also reviewed before they are listed
- The index records the commit and the SHA-256 of every file. Even when a file comes from a third-party mirror, it is not installed if the content differs
- Plugins are off after installation. Those that run scripts are marked before you install them, and JS plugins list the permissions they declare
- A review is no guarantee: `run=` scripts and JS plugins with the `run` permission have the same rights as you do, so only turn on plugins you trust

If you find a plugin with a problem, please open an [issue](https://github.com/perfree/deskglaze-plugins/issues).

## License

Plugins submitted to this repository are released under the [MIT](LICENSE) license. If a plugin folder has its own `LICENSE.txt`, that one applies; the icons in [whitesur-icons](plugins/whitesur-icons), for example, are GPL-3.0.

For maintainers: [handbook](docs/maintain.md) · [index protocol](docs/protocol.md) (both in Chinese)
