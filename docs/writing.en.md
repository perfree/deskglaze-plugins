# DeskGlaze plugin developer handbook

[简体中文](writing.md) · **English**

**New to plugins? Start with the water counter below.** All you need is Notepad and an installed copy of DeskGlaze. Once you see **0 cups** in the top bar, use the table to find the features you need. This guide covers API 10. Older plugins continue to run with their declared API version.

## Find a task

| I want to | Start here | Code to adapt |
| --- | --- | --- |
| Run my first plugin | [Show some text](#step-1-show-some-text) · [Count clicks](#step-2-count-a-cup-with-each-click) | [Weather template](../template) |
| Let users change colors, options and language | [Configuration and settings](#configuration-and-settings) | [Official island settings](https://github.com/perfree/deskglaze-island/blob/main/plugin.ini) |
| Handle clicks, save data or call a web API | [JavaScript basics](#javascript-basics) · [Permissions](#permissions) | [Interactive demo](../plugins/js-demo) |
| Appear in the top bar, Dock and Control Center | [Placement and commands](#placement-and-commands) | [Workbench](../examples/plugins/workbench) |
| Show a countdown, progress or a canvas on the island | [Add the counter to the island](#step-3-add-the-counter-to-the-island) · [Publish an activity](#publish-an-activity) | [Island gauge](https://github.com/perfree/deskglaze/tree/main/examples/plugins/js-island) |
| Make my own island | [Build your own island](#build-your-own-island) | [Official island](https://github.com/perfree/deskglaze-island) · [Orbit](https://github.com/perfree/deskglaze-island-orbit) |
| Add buttons, charts, inputs or dialogs | [Custom panels](#custom-panels) · [Canvas](#canvas) | [Widgets](../plugins/js-widgets) |
| Read CPU usage, adjust volume, manage windows or read files | [Native APIs](#native-apis) | [System monitor](../examples/plugins/workbench/main.js) |
| Share data between plugins | [Plugin communication](#plugin-communication) | [Subscriber](../examples/plugins/workbench-client) |
| Build a desktop pet, floating window or multi-monitor widget | [Layers and floating windows](#layers-and-floating-windows) | [Desktop pet](../plugins/capybara) |
| Style the desktop or host a tray window | [Themes](#themes) · [Icon packs](#icon-packs) · [Native tray slots](#native-tray-slots) | [Example theme](../plugins/theme-paper) · [Argus](../plugins/argus) |
| Reuse PowerShell, Python or a command-line tool | [External scripts](#external-scripts) · [Countdowns and reminders](#countdowns-and-reminders) | [Pomodoro](../plugins/pomodoro) |
| Fix errors, package, publish and update | [Troubleshooting](#troubleshooting) · [Packaging and publishing](#packaging-and-publishing) | [Packaging script](../template/tools/package.mjs) |

[Example index](#example-index) · [Manifest fields](#pluginini) · [Settings controls](#settings-controls) · [Events](#events) · [Built-in commands](#built-in-commands) · [Replace the clock](#replace-a-top-bar-module) · [Search](#app-search) · [Common calls](#common-calls)

## Step 1. Show some text

1. Press `Win + R`, enter `%APPDATA%\DeskGlaze\plugins` and press Enter. If the `plugins` folder is missing, create it inside `%APPDATA%\DeskGlaze`.
2. Create a folder called `water-demo`. Its name is the plugin **ID**. DeskGlaze uses it to find your settings and data. Keep the folder name even if you rename the plugin later.
3. Create `plugin.ini` inside it. Paste the two lines below and save as UTF-8. In File Explorer, turn on **View → Show → File name extensions** to make sure the file doesn't end in `.txt`.

```ini
name=Water counter
text=0 cups
```

4. Open **Settings → Plugins → Reload** in DeskGlaze. Find **Water counter** and enable it. **You should see 0 cups in the top bar.** If it's missing, check that the Plugins module is visible in the top bar layout.

Think of `plugin.ini` as a list of instructions, one `key=value` per line. `name` labels your plugin in Settings. `text` appears in the top bar. For a simple system readout, that's enough. Try replacing both lines with the three below to show memory usage every two seconds.

```ini
name=Memory usage
text=Memory {mem}%
every=2
```

## Step 2. Count a cup with each click

In `water-demo`, **replace the entire contents of `plugin.ini`** with the manifest below. Create `main.js` alongside it.

```text
water-demo/
├── plugin.ini
└── main.js
```

**plugin.ini**

```ini
name=Water counter
desc=Count or reset cups from the top bar
author=Your name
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
  const label = cups + (cups === 1 ? ' cup' : ' cups')
  desk.bar({ text: label })
  desk.panel([
    { tag: 'title', text: label },
    { tag: 'bar', text: 'Goal of 8 cups', value: Math.min(100, cups * 12.5) },
    { tag: 'button', text: 'Add a cup', act: 'add' },
    { tag: 'button', text: 'Reset', act: 'reset' }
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

**Try it out.** Save both files and reload. Click **0 cups** in the top bar, then **Add a cup**. The bar and panel should both show **1 cup**. Close and reopen the panel to see that the count sticks. Click **Reset** to return to zero.

| In the code | What it does here |
| --- | --- |
| `desk` | Tools built into DeskGlaze. You don't need to install a library. |
| `draw()` | Sends the current count to the top bar and panel. Call it again after changing the count. |
| `tag` | Identifies the kind of control. `button` creates a button and `bar` draws a progress bar. |
| `act` | Names the action a button sends. You can translate the label, but keep the action name in sync with the handler. |
| `desk.on` | Registers a function that DeskGlaze calls when an event occurs, such as a button press. |
| `desk.storage` | Saves data locally for this instance. This example resets only when you click **Reset**. The count carries over at midnight. |

## Step 3. Add the counter to the island

1. Enable any island in **Settings → Plugins**. The official island works well for this example.
2. Append `island=1` to `plugin.ini` on its own line.
3. Inside `draw()`, insert this code immediately after `desk.bar(...)`. Leave the rest of the function in place.

```js
desk.island(cups > 0 && cups < 8 ? {
  text: label,
  value: Math.round(cups / 8 * 100),
  level: 'active'
} : null)
```

**Check the result.** Click **Reset**, then **Add a cup**. A water activity should appear. It disappears at eight cups or when you reset. If music or another activity takes the main spot, expand the island and check the activity tabs. Switch islands and try again with the same counter code.

The counter is an **activity publisher**. It tells DeskGlaze what to show. An **island provider** draws the island itself. You only need `provides=island-host` to build a provider. Publishing an activity requires no `island` permission.

[↑ Back to the task list](#find-a-task)

---

## Configuration and settings

### Choose how your plugin runs

| What you want | What to write | How it works |
| --- | --- | --- |
| Clock, network speed or memory | Use variables in `text` and set `every` | DeskGlaze calculates the values without a script process. |
| Immediate interaction, network requests or a persistent service | `js=main.js` | QuickJS loads the file once and responds to events. |
| Run an existing command | `run=command` | Each refresh or click starts a process. DeskGlaze reads its output and the process exits. |
| Change the appearance or icons | `look_` or `icons` | DeskGlaze reads the settings and assets directly. |

If you specify both `js` and `run`, versions with JavaScript support prefer `js`. Lines starting with `#` are comments. Give each menu item, control, setting and command its own line.

### Choose a version

`version=1.0.0` is your plugin's release number. `api=10` means the installed app must support at least plugin API 10. Choose the **highest minimum** among the features you use. The counter uses JavaScript and publishes an activity, so `api=4` is enough.

| Minimum API | What it adds |
| --- | --- |
| 2 / 3 | 2 adds reminders, scheduled wake-ups and countdowns. 3 adds island activities. |
| 4 / 5 | 4 adds JavaScript, themes, Control Center and search. 5 adds layers, layout and island canvases. |
| 6 / 7 | 6 adds icon packs. 7 adds local process communication and more input events. |
| 8 / 9 | 8 adds multi-monitor support and Dock item positions. 9 adds layer materials and colors with transparency. |
| 10 | Island providers, multiple placements, commands, multiple instances, plugin services, dedicated processes and additional native APIs |

### plugin.ini

| Key | Purpose | Default |
| --- | --- | --- |
| `author` / `tag` | Author and store category. Use one of `效率` `时间` `AI` `开发` `系统` `监控` `影音` `生活` `趣味` `主题` `其他`. |  |
| `name` / `desc` | Name and short one-line summary shown in Settings and store cards | Folder name |
| `about` / `note` / `news` | Store description, author notes, and release notes. Each language allows up to 8 / 6 / 6 lines respectively. Use no suffix, `.zh`, or `.en`. |  |
| `version` | Your plugin version, e.g. `1.0.0` |  |
| `place` | `bar` for the top bar, `dock` for a Dock widget or `island` for the island | `bar` |
| `island` | Show an [island](#dynamic-island) activity in addition to `place`. Set `1` to let the script decide, or supply the activity directly. | Off |
| `icon` | Hex code for a Segoe Fluent Icons glyph, e.g. `E9D9` | None |
| `text` | Display text. Variables are allowed. |  |
| `sub` | Small secondary text for Dock widgets |  |
| `value` | A number from 0 to 100. Dock widgets draw it as a ring. |  |
| `color` | Text or ring color, e.g. `#30D158`. Leave blank to follow the theme. |  |
| `cover=1` | Show the current album cover in the Dock or on the island. |  |
| `anim=bars` | Volume bars in the top bar or on the island |  |
| `stack=1` | Separate two parts of `text` with **two spaces** to stack them in smaller type and save width. Available since 0.2.4. Earlier releases show one line. |  |
| `lyrics=online` | If local lyrics are missing, send the song title and artist to QQ Music and lrclib.net. Also applies to the island. | Local only |
| `provides=island-host` | Implement the [public island protocol v1](#public-island-protocol-v1). Start with the [minimal manifest](../examples/plugins/island-minimal) or [custom drawing example](../examples/plugins/island-custom). | |
| `contribute` | A placement and name, such as `bar:load`, `dock:memory`, `island:status`, `control:monitor` or `layer:clock`. Use one line per placement. |  |
| `command` | A command ID, a vertical bar and a title. Up to 32 per language. |  |
| `background`, `isolate` | Set to 1 to run without a UI or in a dedicated child process, respectively. | 0 |
| `instance` | One additional instance name per line, up to 16. Unavailable for providers and slots. |  |
| `run` | Command to run. `{dir}` expands to the plugin folder. |  |
| `panel` | Open `custom` for your own panel or `monitor` for the built-in resource monitor on click. Right-click still opens the menu. |  |
| `width` | Custom panel width from 220 to 760 | 320 |
| `ui` | One custom panel element per line |  |
| `every` | Refresh interval in seconds. `5m` means five minutes. Zero runs once at load. External scripts have a five-second minimum for periodic runs. | 0 |
| `timeout` | External script timeout in seconds, 1–60 | 10 |
| `memory` | External script memory limit in MB, 16–512 | 128 |
| `menu` | One menu item per line. Empty labels are hidden. |  |
| `set` | One setting per line. See below. |  |
| `api` | Minimum API version from the table above |  |
| `js` | A `.js` file directly inside the plugin folder |  |
| `permissions` | Comma-separated [permissions](#permissions) |  |
| `replaces` | [Replace a built-in top bar module](#replace-a-top-bar-module) |  |
| `control` | [Control Center](#control-center) shape. Choose `tile`, `row` or `button`. |  |
| `search`, `search_key` | [App search](#app-search) |  |
| `look_…` | [Themes](#themes) |  |
| `icons`, `icon_app`, `icon_sys` | [Icon packs](#icon-packs) require `api=6` or later |  |

### Variables

- System values include `{cpu}` `{mem}` `{mem_used}` `{mem_total}` `{down}` `{up}` `{battery}` `{disk_free}` `{uptime}` and `{self}` (memory used by DeskGlaze).
- `{time:HH:mm}` uses the same formatting as the top bar clock. Try `{time:M/d ddd}` for the date and weekday.
- Music fields include `{music}` `{title}` `{artist}` `{lyric}` `{progress}` (0–100) and `{played}`. Track changes, pauses and new lyric lines update automatically. Set `every` for progress and elapsed time. The display hides when there's no music.

### Settings controls

Add `set=` lines to give your plugin a gear button in the plugin list. Clicking it opens your settings.

```
text={@show}
color={@color}
every={@every}
set=show  | Display  | choice CPU:{cpu}%; Memory:{mem}%
set=every | Interval | slider 1 10 1 2 s
set=color | Color     | color
```

Write `set=key | label | type and arguments`. Refer to the chosen value as `{@key}` elsewhere in the manifest.

| Control | Syntax | Result |
| --- | --- | --- |
| Toggle | `switch 1` (default on) | `1` or `0` |
| Slider | `slider min max step default unit` | Number |
| Single choice | `choice label:value; label:value`, first option by default | Selected value |
| Color | `color` with an optional default | `#RRGGBB` or empty for automatic |
| Text | `text default` | User input with quotes removed |

DeskGlaze saves choices in `config.ini` and leaves your plugin files untouched.

### Languages

Add a language code to a key to override it in that language. The supported codes are `zh` (default, suffix optional) and `en`.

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

- Missing translations fall back to the original key. `set.en` replaces settings by key. Adding even one `menu.en`, `ui.en`, `about.en`, `note.en` or `news.en` replaces that entire group, so include all entries for that language.
- Store limits are 24 characters for `name.en` and 80 for `desc.en`.
- For `about` / `note` / `news`, use no suffix or `.zh` for Chinese. You can mix both forms for the same key. They form one group in manifest order and share the Chinese line limit. Use `.en` for English. Each key with English text needs at least one Chinese line, but the line counts can differ. Other suffixes such as `about.ja` cause a validation error even if the value is empty.
- After trimming whitespace, each line of these three keys can contain up to 200 / 160 / 160 characters in Chinese or 360 / 280 / 280 in English, respectively. Lines cannot be empty. Raw values cannot contain control characters, bidirectional text controls, or line or paragraph separators.
- External scripts can read `DESKGLAZE_LANG` (`zh` or `en`). Older versions may omit this environment variable.

<details>
<summary>Store category reference</summary>

### Categories

Pick one `tag` based on what the plugin does. Copy the exact value in the first column, even for English plugins.

| Store tag | Examples |
| --- | --- |
| `效率` | Productivity — tasks, notes, Pomodoro, calculators, translation, screenshots and files |
| `时间` | Time — clocks, calendars, countdowns and timetables |
| `AI` | Chat, writing tools and usage quotas |
| `开发` | Development — Git, Docker, ports, encoding tools and example plugins |
| `系统` | System — volume, power, windows and quick toggles |
| `监控` | Monitoring — CPU, memory, network speed, disks and temperatures |
| `影音` | Media — playback, lyrics, podcasts and video |
| `生活` | Lifestyle — weather, news, stocks, exchange rates, budgeting, health and learning |
| `趣味` | Fun — desktop pets, effects and games |
| `主题` | Themes — colors, icon packs and wallpapers |
| `其他` | Other — use when no category fits |

</details>

[↑ Back to the task list](#find-a-task)

---

## JavaScript basics

`js=main.js` tells DeskGlaze which file to load. Each instance has its own variables and timers. Top-level code runs immediately, so a call to `draw()` at the end of the file shows your initial UI.

In VS Code, put [deskglaze.d.ts](../sdk/deskglaze.d.ts) next to `main.js` and add `/// <reference path="./deskglaze.d.ts" />` on the first line. Type `desk.` to see available methods. Leave this file out of your package.

You get standard JavaScript plus `desk`, `console`, `fetch` and timers. The runtime has no DOM, `window` or Node modules. It loads one file and supports top-level `await`. You can't use `import`.

### Display content

| Call | What it does |
| --- | --- |
| `desk.bar({ text, icon, color, act, open, args })` | Set top bar content. Without `panel=`, clicking follows `open` or sends an `act` event. Pass `null` to clear it. |
| `desk.sub(text)` | Set the second line of a `place=dock` widget. |
| `desk.menu([{ text, icon, act, open, args, sep }])` | Set up to 30 right-click menu items. Use `{ sep: true }` for a separator. |
| `desk.panel([element, …])` | Define the panel that opens on click. Set `panel=custom` in the manifest. |
| `desk.island({ text, sub, icon, color, value, level })` | Publish an [island](#dynamic-island) activity. Pass `null` to withdraw it. Declare `island=1` or, on API 10, `contribute=island:status`. |
| `desk.control({ text, sub, icon, check, value, act })` | Set [Control Center](#control-center) content or clear it with `null`. |
| `desk.layer(name, { x, y, w, h, draw, … })` | Put a canvas anywhere on screen. Use `screen` for another monitor and `null` to remove it. See [Layers](#layers-and-floating-windows). |
| `desk.dock.poke(id, { x, y, screen })` | Nudge a Dock icon. See [Interact with Dock icons](#interact-with-dock-icons). |
| `desk.notify({ title, sub, icon })` | Show a reminder. Limit of five per ten minutes. |
| `desk.open(target, args)` | Open a URL or [built-in command](#built-in-commands). Programs and files require `run`. |

To write [panel elements](#elements) as objects, use `tag` for the element type and `text` for the label. Keep the other option names. These two examples create the same row.

```
row Buy milk | check=0 act=flip:0
```

```js
desk.panel([
  { tag: 'row', text: 'Buy milk', check: false, act: 'flip:0' }
])
```

Object strings can include `"` and `|`. Booleans `true` and `false` work like `1` and `0`.

The following properties are read-only.

| Property | Meaning |
| --- | --- |
| `desk.settings` | Current values of `set=` entries, such as `desk.settings.mins`. They are strings. Use `Number()` before doing math. |
| `desk.lang` | UI language, `zh` or `en` |
| `desk.dark` | Whether dark mode is active |
| `desk.api` | API level supported by the app |

### Events

```js
const off = desk.on('act', ({ act, text }) => { /* … */ });
off(); // Unsubscribe when finished
```

| Event | Payload | When it fires |
| --- | --- | --- |
| `act` | `{ act, text }` | A user activates a control with an `act`. `text` holds the input text or the new control value. |
| `set` | New settings | The user changes a setting. `desk.settings` already reflects the change. |
| `theme` | `{ dark }` | Light or dark mode changes. |
| `show`, `hide` |  | The panel opens or closes. Run panel-only updates while it's open. |
| `window` | `{ title, exe }` | The foreground window changes. Requires `window`. |
| `media` | `{ title, artist, playing }` | The track or playback state changes. Requires `media`. |
| `search` | `{ q }` | The user searches the app panel. See [App search](#app-search). |
| `layer`, `space` |  | Pointer input on a layer or layout changes around it. See [Layers](#layers-and-floating-windows). |

If only the panel needs fresh data, wait until it opens to start refreshing.

```js
let timer = 0;
desk.on('show', () => { timer = setInterval(draw, 1000); draw(); });
desk.on('hide', () => clearInterval(timer));
```

Use `setTimeout`, `setInterval`, `clearTimeout` and `clearInterval`. Each plugin can have 200 timers. The shortest `setInterval` is 100 ms.

Registering a listener returns a function you can call to unsubscribe. Use `unload` for synchronous cleanup on disable or hot reload. A crash can skip this event, so save important data as it changes.

```js
const off = desk.on('theme', ({ dark }) => console.log('Dark mode', dark))
desk.on('unload', () => off())
```

`desk.id` is the current plugin ID, `desk.instance` the instance suffix, `desk.api` the host API level and `desk.lang` either `zh` or `en`. Read `desk.settings`, request a change to a writable setting with `desk.set(key, value)` and suggest text values with `desk.hints(key, suggestions)`.

### Save data and read files

```js
desk.storage.set('list', [{ text: 'Buy milk', done: false }]);
desk.storage.get('list', []); // Use the second argument if missing
desk.storage.remove('list');
```

Store up to 1 MB of JSON-serializable data per plugin. It survives plugin updates, reloads and app restarts.

For a countdown, save the **end time**. You can recalculate the correct remaining time even after a restart.

`desk.readText('words.txt')` reads text within your plugin folder only. The size limit is 1 MB, or 32 MB from API 6 onward.

### Permissions

JavaScript plugins start without network or system access. Declare what you need in the manifest. Users see your permissions in Settings and in the store.

```ini
permissions=net,media
```

| Permission | What it allows |
| --- | --- |
| `net` | `fetch` |
| `run` | Call `desk.run` or launch programs and files with `desk.open`. |
| `window` | Get the active window title and executable name. With `api=8` and `layer`, also see app names in the Dock and top bar. |
| `media` | Receive current track information. |
| `layer` | Draw anywhere on screen. See [Layers](#layers-and-floating-windows). |
| `layout` | Read window positions and sizes. Titles and program names stay private. |
| `ipc` | Use local messages and named pipes. |
| `island` | Let the active JavaScript island provider read public activities, render the island and change focus. Publishers can skip this. |
| `bus` | Broadcast events or provide services to approved callers while running. |
| `audio`, `devices` | Control output and microphone audio (`audio`) or wireless devices (`devices`). |
| `manage`, `apps` | Manage listed windows (`manage`) or applications (`apps`). |
| `files`, `clipboard` | Access instance files and user-approved directories (`files`) or the system clipboard (`clipboard`). |
| `wallpaper`, `notifications` | Access the wallpaper (`wallpaper`) or current notifications (`notifications`). |

The [native API table](#native-apis) covers calls, units and limits. `desk.permissions` lists the permissions declared for this instance. WebView2 windows require `run` and the optional component.

A call without the required permission throws an error. Check the log for the missing permission. Request only what you use. `run` grants the user's own privileges and receives extra review.

External `run=` scripts already run with the user's privileges. For them, `permissions` describes their behavior without enforcing limits.

### Network requests

Declare `net`. Use `fetch` as in a browser, with `method`, `headers` and `body`.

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

- The response provides `ok`, `status`, `text()` and `json()`.
- Use `https`. Plain `http` is limited to `localhost` and `127.0.0.1`.
- Each request has a 15-second timeout, a 256 KB upload limit and a 1 MB response limit.
- An object in `body` is serialized as JSON. Set `Content-Type` yourself in `headers`.
- Handle network failures and timeouts with `try` and `catch`.

### Run a command

Declare `run`. The call returns the command output. `timeout` is in seconds, from 1 to 60, with a default of 10.

```js
const out = await desk.run('cmd /c ver', { timeout: 5 });
```

Network requests and commands share four concurrent slots. Extra work queues up. Never splice web content or user input directly into a command.

### Built-in commands

Use these with `desk.open(':settings')` or the `open` field of a menu item, button or search result. They need no permission.

| Command | Action | Command | Action |
| --- | --- | --- | --- |
| `:apps` | App panel | `:lock` | Lock computer |
| `:settings` | Settings | `:dnd` | Do Not Disturb |
| `:control` | Control Center | `:dark` | Toggle dark mode |
| `:monitor` | Resource monitor | `:autohide` | Toggle Dock auto-hide |
| `:notes` | Notifications | `:prev` | Previous track |
| `:calendar` | Calendar | `:playpause` | Play or pause |
| `:tasks` | Task View | `:next` | Next track |
| `:desktop` | Show desktop | `:plugin:plugin-id` | Open a plugin panel |

[↑ Back to the task list](#find-a-task)

---

## Placement and commands

One script can show content in several places. This Workbench example updates four places from a single system reading. Put the first block in `plugin.ini` and the second in `main.js`.

The full [Workbench example](../examples/plugins/workbench) adds periodic refreshes and data sharing.

```ini
name=Workbench
api=10
js=main.js
panel=custom
contribute=bar:load
contribute=dock:memory
contribute=island:status
contribute=control:monitor
command=refresh | Refresh status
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
desk.commands.register("refresh", {title:"Refresh status"}, refresh)
desk.panel([{tag:"button", text:"Refresh status", act:"refresh"}])
await refresh()
```

Users can toggle the top bar and Dock separately and drag Dock items to reorder them. If several plugins replace one built-in module, the first visible candidate in the user's configuration wins. If all are empty, the built-in module returns.

Commands appear in plugin shortcut settings, app search and the plugin menu. Control Center can invoke them by `act`. Manifest commands work in external scripts through `DESKGLAZE_ACTION`. Registering a dynamic JavaScript command returns a function to unregister it. Use `background=1` for a service with no visible UI. Add `instance=work` and `instance=home` on separate lines to create `package-id~work` and `package-id~home`. Each instance has its own enable switch, settings, storage and runtime. They share the package code. Island providers and tray slots have one instance only.

Click **Refresh status** in the panel. All four displays should update together.

### Match names across files

| Manifest | Script | Result |
| --- | --- | --- |
| `contribute=bar:load` | `desk.bar('load', {text:'CPU 15%'})` | Show CPU usage in the top bar. |
| `contribute=dock:memory` | `desk.dock.item('memory', {text:'42%',value:42})` | Show memory usage with a Dock ring. |
| `contribute=island:status` | `desk.island('status', {text:'Syncing'})` | Publish to the active island. Pass `null` to withdraw. |
| `contribute=control:monitor` | `desk.control({text:'Refresh',act:'refresh'})` | Add a Control Center action. |
| `command=refresh \| Refresh status` | `desk.commands.register('refresh', {title:'Refresh status'}, refresh)` | Reuse one handler for menus, search and shortcuts. |

Placement, command and instance names accept letters, digits, dots, underscores and hyphens, up to 48 characters. Repeating a placement type doesn't add another component of that type. Use distinct `desk.layer` names for layers and request `layer`. For a JavaScript service without a UI, set `background=1`.

### Replace a top bar module

Users can drag any top bar plugin to the left, center or right. Your plugin gets this behavior automatically.

To take the place of a built-in module, add this to the manifest.

```ini
replaces=clock
```

Enable the plugin to put it in the clock's position. Disable it to restore the clock. You can also call `desk.bar(null)` to bring back the clock whenever your plugin has nothing to display.

| ID | Module | ID | Module |
| --- | --- | --- | --- |
| `app` | Active app name | `notif` | Notifications |
| `menu` | App menu | `clock` | Clock |
| `tray` | Tray icons | `start` | Start |
| `desks` | Virtual desktops | `tasks` | Tasks |
| `ime` | Input method | `user` | User |
| `status` | Status icons |  |  |

List multiple IDs separated by commas to use the first one the user has visible. The top-left icon and the plugin area are reserved.

### Control Center

```ini
control=tile
```

| Shape | Appearance |
| --- | --- |
| `tile` | Square, two per row. Good for toggles. |
| `row` | Full width. Good for a slider or status text. |
| `button` | Small icon-only button, five per row. |

```js
desk.control({ text: 'Eye care', sub: on ? 'On' : 'Off', icon: 'E706', check: on, act: 'eye' });
```

- Add `check` for a toggle.
- Give a `row` a `value` from 0 to 100 for a slider. Dragging sends the new value as `text`.
- If you omit `act`, a click sends `control` as the action.
- Users can move or remove the item in **Settings → Control Center**.

In a `run=` script, print `control Eye care | sub=On check=1 act=eye` after `===`.

### App search

Set `search=1` in the manifest. DeskGlaze will ask your plugin for matches when the user types in the app panel.

```js
desk.on('search', ({ q }) => {
  if (!q.startsWith('#')) return [];
  return [{ text: `Color ${q}`, sub: 'Press Enter to copy', icon: 'E790', copy: q }];
});
```

Return an array. Your handler can be `async`. Each result accepts the following fields.

| Key | Meaning |
| --- | --- |
| `text`, `sub`, `icon` | Main text, secondary line and icon |
| `open`, `args` | Open a URL or built-in command. Launching programs requires `run`. |
| `act` | Send an `act` event. |
| `copy` | Copy this text. |

Set just one of `open`, `act` or `copy`. If several are present, the first in that order wins. Up to six results appear per plugin.

DeskGlaze waits for a pause of about 0.1 seconds before asking. If the query changes while you're working, DeskGlaze discards stale results.

For network requests or specialized results, set a prefix. With the example below, typing `gh` followed by a space and a query invokes your plugin. `q` contains only the query.

```ini
search=1
search_key=gh
```

Search terms are private. Don't log them. If you send queries over the network, explain that in `desc`.

[↑ Back to the task list](#find-a-task)

---

## Dynamic Island

Making a timer, task list or download indicator? Start with [Publish an activity](#publish-an-activity). If you want to design the whole island, read [Build your own island](#build-your-own-island).

### Publish an activity

| What you have | Smallest change |
| --- | --- |
| INI only | Add `island=CPU {cpu}% \| value={cpu} level=passive`. |
| JS | Add `island=1` and follow [the counter example](#step-3-add-the-counter-to-the-island). |
| Command-line script | Add `island=1` and print `island Activity text` on its own line after `===`. |
| Island-only display | Set `place=island`. If you omit `island`, the first line becomes a passive activity. |

Each publisher controls its own activity. Call `desk.island(null)` to withdraw it. Users can block a particular plugin from appearing on the island. If no provider is enabled, the plugin keeps working everywhere else.

**Command-line output example.** Replace the sample timestamp with your actual end time in Unix seconds.

```text
{left:1798182000} | icon=E916
===
island Focus {left:1798182000} | value={left:1798182000:1500} color=#FF5E57 sub="Ends at 14:20"
wake 1798182000
title Pomodoro
```

**If the script omits the `island` line on its next run, the activity disappears.** Include it only while something is happening.

For a script-free version, put the activity directly in the manifest. Variables work like those in `text` and update at the `every` interval.

```
text={cpu}%
every=2
island=CPU {cpu}% | value={cpu} level=passive
```

| Option | Meaning |
| --- | --- |
| `level` | `passive` shows a small dot on the side. `active` (default) can take the main pill. `urgent` also pops up when it appears. |
| `value` | Progress from 0 to 100, shown as a ring around the icon |
| `icon` `color` | Icon and color. The icon defaults to the manifest icon. |
| `sub` | Second line when expanded. Defaults to the plugin name. |

- Keep text short. The pill clips overflow. You can use `{left:…}` in text, `sub` and `value`.
- Countdowns and downloads take priority. Music and `active` plugins come next, in the order users choose in island settings. Paused music yields its place.
- Only scripts can use `urgent`. Unchanged content won't pop up twice. It shares a limit of five alerts per ten minutes with `notify`. Full screen and Do Not Disturb suppress pop-ups.
- Users can hide activities in plugin settings or the right-click menu.
- `place=island` shows the plugin only on the island. Without an `island` entry, the first line becomes a `passive` activity.

### Expanded content

When the island expands on hover, it shows about four lines from the plugin [panel](#custom-panels) under the title. It keeps `row`, `bar`, `button` and `cell` in order and skips other elements. Put the most important items first and reuse that panel. Clicking a button sends an `act` event to JavaScript or reruns an external script with the action name. With `panel=custom`, clicking the title opens the full panel.

See the complete [Pomodoro example](../plugins/pomodoro/pomodoro.ps1).

### Build your own island

Create a folder called `my-island`. Save this as `plugin.ini`, reload and enable it. Look for a thin line at the top of your screen. Turn on **Always visible** in the plugin settings to show the time and date. The `island` ID belongs to the official provider.

```ini
name=My island
api=10
provides=island-host
opt_shape=1
opt_left=1
opt_right=2
flash_idle={@idle}
set=idle | Always visible | switch 0
flash_jobs=1
```

**Test switching.** Enable another provider and open the details of an enabled provider to switch to that island. If you disable the active provider, DeskGlaze falls back to another enabled, compatible provider in ID order. With none enabled, the island disappears. DeskGlaze recognizes the old official island's `place=island` and shared settings. The host keeps the activity order and block list across switches.

Both [Dynamic Island](https://github.com/perfree/deskglaze-island) and [Orbit](https://github.com/perfree/deskglaze-island-orbit) have their own repositories. Each defines options in `plugin.ini` and draws pages in `main.js`. The store keeps a compatible `island` package for older clients under the same ID. Use your own ID and let users opt in to idle display.

<details>
<summary>Shape, size, music and alert options</summary>

| Key | Values |
| --- | --- |
| `opt_shape` | `0` attached to the top edge, `1` floating pill |
| `opt_blend` | `0` automatic, `1` black, `2` blend into the top bar |
| `opt_size` | `0` standard, `1` wide, `2` compact |
| `opt_width` | Expanded width in logical pixels, 440–720. Overrides `opt_size`. |
| `opt_header` | Custom navigation height, up to 96. Defaults to 0. |
| `opt_motion` | For example, `80,24,180,27` sets hover, thin-line hover and leave delays in milliseconds, then spring angular frequency. Ranges are 10–1000, 10–1000, 50–2000 and 12–40. When using `frame.transition`, the provider interprets the fourth field and `flash_bounce`. |
| `opt_press` | `0` opens on hover, `1` opens on click, `2` previews on hover and opens on click. |
| `opt_context` | Set to 1 for preview, maximized, covered and pass-through states in `surface.context`. The app filename requires the `window` permission. |
| `opt_avoid`, `opt_avoid_apps` | `0` keeps the layout, `1` shows a thin line in full screen or when a window overlaps the island, `2` also passes pointer events through. For overlap, hold Shift for one second to interact. Maximizing alone does not trigger avoidance. In full screen both indicator modes pass input through. A comma-separated list of executable names requires the `window` permission. |
| `opt_slots` | 1 to 4 slots, default 2. The host reads `opt_left`, `opt_right`, `opt_third` and `opt_fourth` in order using the same values. |
| `opt_min_width` | Minimum idle pill width, up to 600. Set to 0 for automatic sizing. |
| `opt_parts`, `opt_span` | Limit the number of side-by-side activities (1 to 4) and total width (240 to 860). |
| `opt_overview` | Set to 1 for CPU, memory, timers and permitted activity summaries in `surface.overview` on the expanded Home page. Bind `page.N` to open page index N from the current snapshot. |
| `opt_left`, `opt_right` | `0` blank, `1` clock, `2` date, `3` weather, `4` CPU, `5` memory, `6` battery |
| `opt_city` | Weather city. DeskGlaze queries Open-Meteo only when weather is selected and a city is set. |
| `opt_lines` | Number of expanded lyric lines. The official island offers 0, 1, 3 or 5. |
| `flash_idle`, `flash_bounce` | Stay visible when idle, bounce animation |
| `flash_jobs`, `flash_volume`, `flash_device` | Download or copy progress, volume changes, audio device switches |
| `flash_power`, `flash_low`, `flash_net` | Charging, low battery, network changes |
| `flash_lock`, `flash_dnd`, `flash_mic` | Caps Lock, Do Not Disturb, microphone or camera in use |
| `flash_note`, `flash_clip`, `flash_hist` | Island notifications, copied URL prompt, in-memory clipboard history |

</details>

### Draw a custom island

Append these three lines to the `plugin.ini` above. The `island` permission allows the active provider to receive public activity summaries. For custom buttons and click handling, try [custom sample](../examples/plugins/island-custom/main.js).

```ini
js=main.js
permissions=island
opt_header=36
```

Create `main.js` in the same directory. Expand the island to see **Activities** and a count. Each time DeskGlaze sends a snapshot, draw one frame from it. Return its `rev` number so an old frame can't overwrite a newer one.

```js
desk.islandHost.onChange(state => {
  if (state.version !== 1) return
  const { rev, expanded, activities } = state
  desk.islandHost.render({
    rev,
    bg: '#142039',
    radius: 16,
    header: expanded
      ? ['text 20 0 300 32 12 l #FFFFFF Activities ' + activities.length]
      : []
  })
})
```

### Public island protocol v1

| Snapshot field | Meaning |
| --- | --- |
| version / rev | Protocol version and snapshot sequence number. Return `rev` unchanged when rendering. Stale frames are ignored. |
| provider / focus | Provider and focused activity IDs. Built-ins use IDs such as `:music`, `:timer` and `:tools`. |
| expanded / width / height | Expansion state, logical width and content height. The height excludes extra navigation and temporary prompts. |
| activities | Allowed activities in user order, with `id`, `text`, `sub`, `icon`, `color`, `value`, `level` and `canvas`. Other plugins' file paths, actions and storage stay private. |

In `render`, `draw` paints the background. `compact` replaces the idle display or a single plain-text activity. `header` draws below the expanded tabs at the height set by `opt_header` (maximum 96). Define up to 16 clickable regions in `buttons` as `{x,y,w,h,act}` objects. A click sends the provider an `act` event. Call `desk.islandHost.focus(id)` to switch activities. See the [complete example](../examples/plugins/island-custom/main.js).

### Draw compact activities, tabs and context menus

Add `opt_scene=1` to the manifest. When `s.surface?.chrome === 1`, the provider controls the following areas. Activity publishers can skip this section. DeskGlaze owns the window, animation, permissions, hit testing and publisher canvases. Call `render` on state changes. Avoid per-frame timers.

Start with a single button that opens all activities. Insert this code in the next example's `onChange` before `render(frame)`.

```js
if (s.surface?.chrome === 1) {
  frame.context = [
    {bind:'publisher', when:'publisher'},
    {bind:'pages', text:'All activities'},
    {bind:'provider', when:'system'}
  ]
  if (s.expanded) {
    frame.nav = ['text 16 0 88 40 13 c #FFFFFF All activities']
    frame.navHits = [{x:16,y:4,w:88,h:32,bind:'pages'}]
  }
}
```

| Goal | What to read and return |
| --- | --- |
| Compact activities | Map `surface.parts` and `dots` to `frame.parts` (up to 4) and `dots` (up to 2) in order. Read `kind,w,h` and return `{draw:[…]}` with up to 32 commands relative to each slot. Draw dots at 24×24. Keep an empty `{}` for a publisher with `canvas:true`. |
| Media and timers | Media provides `title,lyric,text`. Return `cover` and `meter` rectangles to place native art and live levels. Timers provide `left,total` and stopwatches `elapsed` in seconds. When `surface.sensor` exists, use up to 16 commands in `frame.sensor` for the idle line. |
| Tabs | Read `index,kind,selected,active` from `surface.pages`. Draw `frame.nav` within `surface.top` pixels using up to 128 commands and 64 `navHits`. Bind `page.2` to open index 2 in this snapshot. Use `pages` for all activities and `labels` for system page names in index order. The host adds a list shortcut if any page is missing. |
| Shortcuts | `keep` toggles pinning, reflected by `surface.kept`. `prefs` opens settings and `panel` opens the current activity panel. Use `act` alone to notify your own script. |
| Context menu | Return up to 32 entries in `context`. Filter by `when` using `publisher`, `system` or a page kind, or omit it. Bind `publisher` or `provider` to insert that plugin’s menu, or `sep` for a separator. Other entries need `text` and either `act` or `bind`. Supported bindings include `lead`, `leave`, `hush`, `pages`, `prefs` and `keep`. DeskGlaze filters unavailable actions and preserves publisher commands. |
| Notification icons | Return `frame.logos = [{index:0,x:18,y:5,w:34,h:34}]` for up to six rows. Leave space for the icon and keep `note.0` for clicks. DeskGlaze draws a notification image, app icon or fallback glyph without exposing paths. |
| Alerts | When `surface.alert` is present, return `frame.alert` with `icon,title` rectangles, an optional `sub` rectangle and background `draw`. When `tip` is true, the area below the page is `s.width-24` wide and `alert.h` high. Otherwise use the window dimensions. The host retains the message and click target. |

Page and notification indices apply only to the current snapshot. Return its `rev`. Old hit regions expire. All rectangles use `{x,y,w,h}`. See the [custom island](../examples/plugins/island-custom/main.js).

### Animate an icon between the two layouts

Publishing an activity? Keep using the activity API. Switching islands requires no changes to your plugin. This section is for island authors.

Run the [custom island](../examples/plugins/island-custom/main.js), turn on **Always visible** and hover over the idle home page. The clock grows as the island opens and shrinks as it closes. Send a layout for each state. The host matches the two layers named `clock` and draws the intermediate frames.

Insert this before `desk.islandHost.render(frame)`. Here `s` is the incoming state and `frame` already contains `rev:s.rev`. Leave room for the icon by starting text at x=32 when compact and x=56 when expanded.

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

| What to change | How |
| --- | --- |
| Timing | Return `transition` in both layouts. Set `open`, `close`, `resize` for size changes within a state, and `page` for page fade-in. Each accepts 0–1200 ms. Zero finishes immediately. Choose `linear` for constant speed, `smooth` for slow ends, `out` to slow down at the end or `spring` for a little bounce. The host respects global animation speed and disabled animations. |
| Fading text | `split` (0.1–0.9) is the point between compact and expanded where both text layouts are transparent. Shared layers stay visible. `lift` offsets expanded content vertically by −96 to 96 pixels. `blend` (0.05–1) controls the width of the top bar color transition. |
| Layers | Up to eight `frame.layers` use the top left of the whole island as the origin. Match `id` and `source` on the same activity to interpolate position, size and corner radius. Use unique IDs of up to 48 ASCII letters, digits, dots, underscores or hyphens. Unmatched layers fade with their layout. Compact content follows the first matched layer marked `follow:true`. |
| Drawing icons | The default `source:'canvas'` accepts up to 16 commands in `draw`. Use a square of side `unit` (default 24). The compact drawing is used during motion, so supply the same artwork at both ends. Parts and dots accept up to four local `layers` each. These use slot coordinates and never match across slots. Leave publisher canvases intact. |
| Native images | Use `source:'media.art'` or `source:'media.meter'` on media activities with the `media` permission. Set `radius` for art and include a fallback `draw` for missing images. Notifications accept `source:'notification.0'` through `notification.5` with the `notifications` permission. Resources are scoped to their activity. |
| Background | Set `frame.bg` and `frame.opacity` (0–1). Media layouts can use the optional `surface.tone` (#RRGGBB) to tint the background. Set `frame.blend:true` to let `opt_blend` blend a custom background into the top bar. |

**Declare hit regions separately.** For example, a cover at `{x:18,y:top+4,w:74,h:74}` can open the player with `{x:18,y:4,w:74,h:74,bind:'player'}` in `frame.controls`. Body hits exclude the tabs and header height. Outgoing frames cannot trigger actions.

On the expanded media page, use a `source:'media.words'` layer in `frame.layers` for the active row when the provider has the `media` permission, `surface.motion === 1` and `surface.data.wordLine` is true. DeskGlaze highlights that row using the original timestamps. Draw the other rows yourself. When word timing is unavailable, draw all rows using `data.lyrics` and `data.line`.

This is optional in API 10. Keep static layouts when `surface.motion` is absent. Slot `cover` and `meter` rectangles and `frame.logos` still work. Draw a given resource only once. Avoid sending layouts on a JS animation timer.

### Add a five-minute timer to the expanded home page

Add `opt_scene=1` to the previous manifest and replace the previous `onChange` with the example below. Open the home tab and click the button to start a timer. Plugins that only publish an activity can skip this step.

```js
desk.islandHost.onChange(s => {
  if (s.version !== 1) return
  const frame = {rev: s.rev}
  if (s.expanded && s.surface?.page === 'home' && s.surface.data?.timers) {
    frame.bodyHeight = 56
    frame.body = [
      'rect 16 8 150 36 12 #28555E',
      'text 16 8 150 36 13 c #FFFFFF Start 5 min'
    ]
    frame.controls = [{x:16, y:8, w:150, h:36, bind:'timer.300'}]
  }
  desk.islandHost.render(frame)
})
```

Earlier API 10 hosts omit `surface` and draw their own pages. When present, `page` identifies the page, `top` gives the tab height and `idle` holds the idle labels. Page data is available only when expanded and authorized. DeskGlaze preserves the original publisher panel and actions. Switching clears the previous frame, hit regions and clipboard history. Publishers do not have to resend their activities.

**Upgrading an older installation**　Updating the app preserves the existing island and activity settings. If the official provider lacks a script, open the island, select **View plugin update** and review the new permissions in plugin settings. The “…” shortcut still opens the activity list offline and while the update is pending. Manifest-only providers with their own IDs do not get this prompt.

**Match the system appearance**　The optional `surface.accent` color is adjusted for dark backgrounds. Home page `data.calendar` includes `year`, `month` (1–12), `day`, `weekday` (Sunday is 0) and `sundayFirst`. While expanded, `surface.battery` can supply `level` and `charging`. Draw the level in your navigation strip. Older providers without a custom strip can use `frame.status` (up to 12 characters). If `surface.typography` is true, the canvas accepts `bold` with the same arguments as `text`. Use plain text on earlier hosts.

Use up to 128 canvas commands in `body`. Coordinates start at the top left of the content area. `bodyHeight` accepts 36–420 logical pixels. Add up to 64 rectangles in `controls`. Give each either an `act` for your own script or a `bind` for physical interaction on that page. Use the current item's `index` instead of paths or window handles.

| Page | Permission | Data and common bindings |
| --- | --- | --- |
| `home` | island | `clock`, `date`, `timers`, `minutes`. `timer.300` takes seconds. `watch` starts a stopwatch. |
| `timer`, `watch` | island | `left`, `elapsed`, `running`. Use `pause` and `add.60` for timers, `watch` for the stopwatch and `stop` for either. |
| `media` | media | `title`, `artist`, `lyrics`, `position`. Use `media.0`, `media.1`, `media.2` or `seek`. |
| `jobs` | window | `items`. `job.0` focuses a window. |
| `audio`, `devices` | audio or devices | `volume`, `mute`, `output.0` on the audio page and `mic` on the devices page. |
| `files`, `drop` | files | Names and selection state. `mark.0`, `file.0`, `drop.0`. Copying also requires clipboard. |
| `clipboard` | clipboard | `items` contains snippets. `copy.0`, `pin.0` and `remove.0`. |
| `notifications` | notifications | App, title and body lines. `ask` requests system access and `note.0` opens a notification. |

All pages require `island`. Request extra permissions only as needed. See the [official provider source](https://github.com/perfree/deskglaze-island/blob/main/main.js) for a complete implementation.

### Compatibility checklist

1. Enable the official island and Workbench. Check for CPU usage in the top bar, memory in the Dock and a RAM activity on the island.
2. Switch to Orbit. Select Workbench in the expanded navigation and refresh it. Return to the official island and check that the activity order and blocked entries are unchanged.
3. Enable the legacy island gauge. Check the canvas and clicks. Block the activity and confirm it disappears on both providers.
4. Enable the Workbench subscriber to test messages across processes. Disable both providers and verify that the top bar, Dock and service still work independently.

[↑ Back to the task list](#find-a-task)

---

## Custom panels

Set `panel=custom` in the manifest. For a simple list use `desk.panel([row, row])` with `act` on buttons. For groups, partial updates or direct button callbacks, use the object form below. For a configuration-only plugin, skip to [Panels without JavaScript](#panels-without-javascript).

### Partial updates and dialogs

Reuse `plugin.ini` from step 2, change `api` to `10` and replace `main.js` with the following. Click the button and choose a number. Only the text with ID `count` changes. Cancel leaves it alone.

```js
desk.bar({text: 'Goal'})
desk.panel({
  type: 'column', gap: 6,
  children: [
    {type: 'text', id: 'count', text: 'Daily goal 8 cups'},
    {type: 'button', text: 'Change goal', onClick: async () => {
      const n = await desk.ui.dialog('How many cups a day?', [
        {title: '6 cups', value: 6}, {title: '8 cups', value: 8}
      ])
      if (n !== null) desk.ui.update('count', {text: 'Daily goal ' + n + ' cups'})
    }}
  ]
})
```

| Layout | How to build it |
| --- | --- |
| Vertical stack | `type:'column'` with items in `children` and spacing in `gap` |
| Row or grid | `type:'flex', direction:'row'` or `type:'grid', cols:2`, up to eight columns |
| Tabs | `type:'tabs'` with `title` and `children` on each child, up to eight tabs |
| Paged list | `type:'list'` or `'virtualList'` with unique `id` and `pageSize`, 30 items per page by default |
| Long panel | `type:'scroll'` uses native panel scrolling. |
| Basic formatting | `type:'markdown'` supports headings, bold text and lists. |
| In-panel menu | `await desk.ui.contextMenu([{title:'Open', value:'open'}])` returns `null` on cancel. |

`desk.ui.update` updates an object by `id` and returns `false` if it can't find it. For arrays, call `desk.panel` again. The runtime can send just the changed rows of a large flat list.

### Panels without JavaScript

Here is a script-free panel built with variables. It updates every second while open.

```ini
name=System overview
icon=E9D9
panel=custom
ui=title System overview | right={time:HH:mm}
ui=cell CPU | value={cpu}
ui=cell Memory | value={mem} color=#30D158
ui=gap
ui=row Download | icon=E896 right={down}
ui=row Upload | icon=E898 right={up}
ui=button Task Manager | open=taskmgr.exe
```

In an external script, print the elements after a line containing just `===`.

```
3 tasks
===
title To-do list
input Type a task and press Enter | act=add
gap
row Buy milk | check=0 act=flip:0
```

### Elements

Write one per line using `element text | option=value option="value with spaces" flag`. Adjacent elements share a card. `title` and `gap` start a new one. A panel takes up to 200 elements and scrolls if taller than the screen.

| Element | Appearance | Specific options |
| --- | --- | --- |
| `title` | Heading outside the card | `right` |
| `big` | Large number or text | `sub` for smaller text alongside it, `right` |
| `text` | Wrapping text | `size` for font size, `bold` |
| `row` | List row | `right`, `sub` for a smaller second line, `check=0/1` for a round checkbox |
| `bar` | Progress bar | `value` from 0 to 100, `right` |
| `cell` | Adjacent cells sit side by side | `right` for bold center text, `sub` below, `value` for a ring, `cols` on the first cell for up to eight per row, `check=1` to highlight |
| `chart` | Bar chart | `data=1,2,3` (up to 60), `labels="A,B,C"`, `right`, `size` for height, `fit` to scale from minimum to maximum instead of starting at zero |
| `button` | Side-by-side buttons, up to four per row | `check=1` for a primary button |
| `input` | One input per panel. The text is a placeholder. | `act` on Enter |
| `image` | Image. Use the filename as the text (PNG, JPG, WebP or BMP). | `size` for height |
| `line` / `gap` | Divider or new card |  |
| `switch` `slider` `select` `columns` `canvas` | Toggle, slider, segmented selector, columns and canvas from API 4 | See [Panel controls](#panel-controls). |

These options work across elements.

- `icon` takes a Segoe Fluent Icons code, or `w` followed by a [weather code](https://open-meteo.com/en/docs). Try `w61` for light rain or `w0n` for a clear night.
- `color=#RRGGBB` sets the color. `dim` softens it.
- `open` and `args` work like menu actions and close the panel.
- `act=name` reruns the script with the action and keeps the panel open.
- `refresh` is shorthand for `act=refresh`.

### Panel controls

API 4 added the controls below to `ui=`, `run=` and JavaScript. An interaction sends an `act` event with the new value in `text`. Update your state and redraw.

### Toggles, sliders and segmented selectors

```js
desk.panel([
  { tag: 'switch', text: 'Sound', sub: 'Play a sound when time is up', check: s.sound, act: 'sound' },
  { tag: 'slider', text: 'Duration', min: 5, max: 60, step: 5, value: s.mins, right: `${s.mins} min`, act: 'mins' },
  { tag: 'select', options: ['Day', 'Week', 'Month'], value: s.range, act: 'range' },
]);

desk.on('act', ({ act, text }) => {
  if (act === 'sound') s.sound = text === '1';
  if (act === 'mins') s.mins = Number(text);
  if (act === 'range') s.range = text;
  draw();
});
```

| Control | Options | Received `text` |
| --- | --- | --- |
| `switch` | `check`, `sub`, `icon`, `color` | `1` or `0` |
| `slider` | `value`, `min`, `max`, `step`, `right`, `icon` | Number |
| `select` | `options` for up to eight choices, `value` for the selected one | Selected text |

While dragging a slider, JavaScript receives updates about every 100 ms and always receives the final value on release. A `run=` plugin runs once on release.

The text equivalent looks like this.

```
switch Sound | check=1 act=sound
slider Duration | value=25 min=5 max=60 step=5 right="25 min" act=mins
select | options="Day,Week,Month" value=Week act=range
```

### Columns

Use up to four columns. Nesting columns is unsupported.

```js
desk.panel([
  { tag: 'columns', items: [
    [{ tag: 'text', text: 'Left' }],
    [{ tag: 'text', text: 'Right' }, { tag: 'button', text: 'OK', act: 'ok' }],
  ] }
])
```

In text form, put `columns | cols=2`, the left elements, `col`, the right elements and `end` on separate lines.

### Canvas

Use a canvas when your design needs custom drawing.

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

- `w` sets your coordinate width and `size` sets the height (20–400). The picture scales proportionally to fit the panel and display.
- Use up to 500 commands. In text form separate them with semicolons, as in `canvas | size=80 w=200 draw="…; …"`. Commands in that string cannot contain `"` or `|`.
- Set `act` to handle clicks. `text` gives `x,y` in the same coordinates you drew with.

| Command | Arguments in order |
| --- | --- |
| `rect` | x y width height cornerRadius color |
| `line` | x1 y1 x2 y2 thickness color |
| `circle` | x y radius color |
| `ring` | x y radius thickness fraction color. Fraction runs from 0 to 1, clockwise from the top. |
| `text` | x y width height fontSize alignment color text. Use `l`, `c` or `r` for alignment. |
| `poly` | thickness color x1 y1 x2 y2 … for a polyline |
| `icon` | x y size iconCode color |
| `img` | x y width height cornerRadius filename. Image in the plugin folder. Requires `api=5` or later. |
| `sprite` | x y width height columns rows frame filename. Frames in a sprite sheet start at 0. A negative width flips horizontally. Requires `api=5` or later. |

Use `#RRGGBB` or, from API 9, `#RRGGBBAA`. The last two digits set opacity from `00` (transparent) to `FF` (opaque). Theme colors adjust for light and dark mode. Use `fg` for text, `fg2` for secondary text, `accent` for emphasis and `track` for a subtle background.

[↑ Back to the task list](#find-a-task)

---

## Native APIs

**Start with a call that needs no permission.** Change `api` to `10` in the step 2 manifest and replace `main.js` with the code below. It reads memory usage on load and whenever you open the panel.

```js
async function refresh() {
  try {
    const info = await desk.system.stats()
    desk.bar({text: 'Memory ' + (info.mem ?? '—') + '%'})
    desk.panel([{tag: 'text', text: 'Total memory ' + (info.mem_total ?? '—') + ' GiB'}])
  } catch (e) {
    desk.bar({text: 'Reading unavailable'})
    console.warn(String(e))
  }
}
desk.on('show', refresh)
await refresh()
```

**Add one permission.** Reading the clipboard requires `permissions=clipboard`. If you already have `permissions=net`, change that line to `permissions=net,clipboard`. Wait for a deliberate user action before accessing sensitive data. Keep files, clipboard content and notifications out of logs.

In the examples, `await` waits for the system to respond. Devices can be unavailable, permissions missing or calls too slow. Use `try/catch` to keep the UI usable when a request fails.

See [deskglaze.d.ts](../sdk/deskglaze.d.ts) for signatures. Handle rejected promises and request only the permissions you need. `run` and external commands have the current user's privileges. A dedicated process isolates failures without limiting those privileges.

| API | Permission | Scope and units |
| --- | --- | --- |
| desk.system.stats / disk / power | None | CPU and memory percentages, memory in GiB. Pass a drive letter to `disk` for bytes. Battery data is `null` if absent. |
| desk.system.network / desktop | None | Bytes sent and received per second, zero on first sample. Virtual desktop indexes start at zero. |
| desk.system.screens / desk.dock.list | layout | Screen coordinates in pixels, scale, refresh rate and Dock items. App names also require `window`. |
| desk.audio.get / set / output | audio | Volume from 0 to 1, mute, output devices and requests to switch outputs |
| desk.devices.radio / microphoneMuted | devices | Wi-Fi, Bluetooth and microphone mute, subject to system permissions |
| desk.media.get / cover / seek | media | Position in seconds, lyrics and RGB artwork up to 48×48. `seek` takes a fraction from 0 to 1. |
| desk.windows.list / activate / minimize / maximize / restore / move | manage | Only window IDs listed by the host. Dimensions in physical pixels. |
| desk.apps.list / launch | apps | Cached apps. Only apps in the list can be launched. |
| desk.files.chooseFolder / list / readSelected / releaseFolder | files | The system picker grants read access to top-level UTF-8 files in the selected directory. Release or reload ends access. |
| desk.clipboard.readText / writeText | clipboard | Read up to 32,000 characters. |
| desk.files.readText / writeText | files | Inside the instance data folder's `files` directory, 1 MiB per file. Use `desk.readText` for bundled resources. |
| desk.wallpaper.color / set | wallpaper | Dominant color and JPG, PNG or BMP files in the plugin directory |
| desk.notification.list | notifications | Up to 32 current notifications. Use `desk.notify` to send a reminder. |
| desk.layer / desk.ui.window / desk.dock.poke | layer | Layers, floating windows and icon interaction |
| desk.events / desk.plugins | bus | Events, named services and targeted calls |
| desk.islandHost | island | Active provider access to public activities and rendering |
| desk.webview | run | Launch a separate HTML window on demand. |

Subscribe with `desk.on` to changes such as `power`, `network`, `desktop`, `volume`, `outputs` and `notifications`, then read fresh values as needed. Use `unload` for synchronous cleanup. Crashes may skip it. Host requests allow up to 32 pending calls, 64 calls per second per instance, a 16 KiB payload and a five-second timeout. File and device operations share the asynchronous task queue.

### Read a folder the user chooses

Declare `api=10`, `panel=custom` and `permissions=files` in a JavaScript plugin. This example opens the folder picker only after a click and displays the number of files at the top level.

```js
desk.bar({text:'Choose a folder'})
desk.panel([{tag:'button', text:'Select folder', act:'pick'}])
desk.on('act', async ({act}) => {
  if (act !== 'pick') return
  try {
    if (!await desk.files.chooseFolder()) return
    const names = await desk.files.list()
    desk.bar({text: names.length + ' files'})
  } catch (e) {
    console.warn(String(e))
  } finally {
    await desk.files.releaseFolder().catch(() => {})
  }
})
```

To read text, call `await desk.files.readSelected(filename)` before releasing access. Pass a plain filename. Each UTF-8 file can be up to 1 MiB. The list returns up to 512 entries. Access lasts only for this instance's current run. Use `desk.storage` for preferences, `desk.files.writeText` for larger text and `desk.readText` for packaged text.

### Common calls

Each snippet stands alone. Supply a real device or window ID when required. Explain what will change before modifying system settings.

| Task | JavaScript | Permission |
| --- | --- | --- |
| Read power status | `await desk.system.power()` | None |
| Get free space on drive D | `(await desk.system.disk('D')).free` | None |
| List screens | `await desk.system.screens()` | `layout` |
| List audio outputs | `(await desk.audio.get()).outputs` | `audio` |
| Set volume to 30% | `await desk.audio.set({volume:0.3})` | `audio` |
| Read the current track | `await desk.media.get()` | `media` |
| Activate the selected window | `await desk.windows.activate(id)` with an ID from `desk.windows.list()` | `manage` |
| Save user input | `await desk.files.writeText('draft.txt', text)` | `files` |
| Get current notifications | `await desk.notification.list()` | `notifications` |

`window` gives information about the active window. Listing and controlling windows requires `manage`. `net` covers web requests. Reading current network speed needs no network permission.

[↑ Back to the task list](#find-a-task)

---

## Plugin communication

When one plugin supplies the data and another displays it, choose between two approaches.

| Use case | Sender or provider | Receiver or caller |
| --- | --- | --- |
| Announce a change to listeners | `desk.events.emit` | `desk.events.on` |
| Answer queries from specific plugins | `desk.plugins.expose` | `desk.plugins.call` |

Enable both plugins and declare `api=10` and `permissions=bus` in each manifest. The app identifies the sender by its actual plugin ID. Put the two files below in `weather-demo` and `clock-demo` respectively. Give each folder a manifest with `js=main.js`.

**weather-demo/main.js**

```js
desk.bar({text: 'Sunny 26°'})
desk.plugins.expose('temperature', ['clock-demo'], () => 26)
desk.events.emit('weather.updated', {temp:26}).catch(console.warn)
```

**clock-demo/main.js**

```js
function show(temp) { desk.bar({text: 'Temperature ' + temp + '°'}) }
desk.events.on('weather.updated', (data, from) => {
  if (from === 'weather-demo') show(data.temp)
})
desk.plugins.call('weather-demo', 'temperature')
  .then(show, () => desk.bar({text: 'Weather plugin unavailable'}))
```

Enable the weather plugin first, then the clock. The clock should show **Temperature 26°**. Broadcasts reach only running listeners, so query once at startup. For private data, restrict the service to named callers and validate arguments. See [Workbench](../examples/plugins/workbench) and its [subscriber](../examples/plugins/workbench-client).

### Talk to a local program

Check which communication method the Windows program supports. `permissions=ipc` is available from API 7. For communication between plugins, use the bus above.

| Call | Use case |
| --- | --- |
| `await desk.ipc.listPipes(prefix)` | List local named pipes by prefix. |
| `await desk.ipc.pipe({name, text, timeout:1500})` | Read and write a local pipe with a known name and protocol. Pass `writeOnly:true` to send only. |
| `await desk.ipc.copyData({class:windowClass, text})` | Send a message to an app that explicitly supports `WM_COPYDATA`. |

Timeouts range from 50 to 3000 ms and default to 1500. Send binary data with `data` and request a byte response with `encoding:'bytes'`. Check whether the target was found, the call succeeded and the response was truncated.

[↑ Back to the task list](#find-a-task)

---

## Layers and floating windows

To create a draggable desktop window, declare `api=10` and `permissions=layer`. This is a complete `main.js`. Drag the top to move the window or the bottom-right corner to resize it.

```js
const widget = desk.ui.window('memo', {
  x: 120, y: 120, w: 240, h: 100,
  draw: ['text 12 10 216 30 14 l fg Remember to drink water']
})
desk.on('unload', () => widget.close())
```

Use `widget.update({w:300})` to resize and `widget.close()` to close. For custom mouse handling, animation or multiple monitors, use `desk.layer` below.

### HTML windows

For a browser layout, declare `permissions=run` and put `index.html` and its assets in the plugin folder. On a user action call `desk.webview.open('index.html',720,480)`. Close it with `desk.webview.close()`. Install the optional WebView2 component alongside DeskGlaze. The page runs in a separate window and its scripts can't access `desk` directly. A native panel is simpler for buttons and lists.

### Layer basics

Place a [canvas](#canvas) anywhere on screen. DeskGlaze positions and draws it, then reports mouse input and nearby layout. Your plugin decides how to move. Set `api=5` and `permissions=layer` in the manifest.

```js
desk.layer('clock', {
  x: 60, y: 90, w: 220, h: 80,
  level: 'desktop', glass: 22,
  draw: ['text 0 14 220 52 44 c fg 09:41'],
});
desk.layer('clock', { x: 80 }); // Send only changed fields
desk.layer('clock', null);      // Remove the layer
```

| Option | Meaning |
| --- | --- |
| `x` `y` `w` `h` | Position and size in logical pixels on the selected monitor. The top-left corner is 0,0. |
| `screen` | Target monitor, defaulting to the home screen. Requires `api=8` or later. See [Multiple monitors](#multiple-monitors). |
| `draw` | Same drawing commands as a panel canvas. One unit is one logical pixel. |
| `level` | `'desktop'` sits below all windows. The default stays on top. |
| `glass` | Corner radius of the host background. Omit on creation for no background, use `null` to remove it or `0` for square corners. |
| `material` | From API 9, choose `'follow'` for the app default, `'frost'` for frosted glass, `'liquid'` for liquid glass, `'clear'` for transparent or `'solid'` for a solid color. |
| `alpha` | From API 9, background opacity ranges from 0 to 1. Solid colors have a minimum of 0.9. Glass becomes more opaque when Windows transparency effects are off. |
| `blur` | From API 9, frosted and liquid glass blur ranges from 0 to 1. Higher values increase blur. |
| `hit` | `false` lets clicks pass through. Fully transparent pixels always pass them through. |
| `near` | Distance from the canvas that triggers a `near` event |

Each plugin gets up to 16 layers. They hide automatically when an app goes full screen on their monitor. Updating only `x` and `y` moves the layer without repainting, which helps animation.

<details>
<summary>Advanced options for glass, background and blur</summary>

### Custom materials and drawing

`material`, `alpha` and `blur` affect only the `glass` background and default to following the app. Omit an option on update to keep its last value or pass `null` to restore its default. Desktop liquid glass uses system background blur and liquid highlights to keep passing foreground windows out of the background. Topmost layers can use the app's live refraction.

Declare `api=9` if you require these features. For older releases, keep `api=5` and check `desk.api`. Here's how to switch the clock above between a host background and custom drawing.

```js
if (desk.api >= 9) {
  desk.layer('clock', { glass: 22, material: 'frost', alpha: 0.65, blur: 0.8 });
  desk.layer('clock', { blur: null }); // Restore just the default blur
}
```

Draw your own background, borders, text and images. With the background disabled the canvas starts transparent, and clicks pass through fully transparent areas. You can also keep `glass` and draw on top.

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

### Mouse input on layers

Listen with `desk.on('layer', e => …)`. `e.name` identifies the layer. Check `e.type` to see what happened.

| `type` | When | Extra fields |
| --- | --- | --- |
| `down` `move` `up` | Press, drag, release | `x`, `y` and `button` (0 left, 1 right) |
| `enter` `leave` | Enter or leave the layer | `x` `y` |
| `wheel` | Scroll | `delta`, positive when scrolling up |
| `near` `far` | Move nearby or move away | `x` `y` |

Releasing the right mouse button opens the menu defined by `desk.menu`.

### Surrounding layout

Subscribe with `desk.on('space', s => …)` to receive layout changes.

This sketch shows the event fields with values omitted.

```text
{ w, h, scale, full, saver, idle,          // Screen size, scale, full screen, battery saver, idle for five minutes
  bar: { x, y, w, h, low, items: [{ x, w }] }, // low means bottom placement. items covers occupied segments.
  dock: { x, y, w, h, pos },               // pos 0 means bottom
  island: { x, y, w, h, open },            // open means expanded
  windows: [{ id, x, y, w, h }] }          // Visible windows, requires layout
```

Hidden or unopened surfaces may be absent. Check that a field exists before using it.

### Multiple monitors

> Declare `api=8`. This feature is available in versions after 0.2.5. Earlier API levels see only the home screen.

With `api=8`, the `space` event includes a `screens` array. The home screen comes first.

```text
{ …, screens: [{ id, home, left, top, w, h, scale, full, bar, dock, windows, … }] }
```

| Field | Meaning |
| --- | --- |
| `id` | Stable ID that you can save across restarts and reconnections |
| `home` | Whether this is the home screen |
| `left` `top` | Top-left corner in physical pixels across the entire desktop. Use this to locate monitors relative to each other. |
| Other fields | Same as the top level of `space`, local to this monitor. Only the home screen has the island. |

Set `screen` to place a layer on that monitor. It uses that monitor's coordinates, size and scale. Pass `null` to return home.

```js
desk.on('space', s => {
  const other = s.screens.find(v => !v.home);
  if (other) desk.layer('clock', { screen: other.id, x: other.w - 240, y: 60 });
});
```

When a monitor disconnects, its layer hides until it reconnects. To bring the layer home instead, check whether its `id` is still in `screens`.

Layer mouse events except wheel events gain two fields. `screen` identifies the monitor for `x` and `y`. `over` gives the monitor and position under the pointer. Use `over` when dragging across screens.

```js
desk.on('layer', e => {
  if (e.type === 'move') desk.layer(e.name, { screen: e.over.screen, x: e.over.x - 40, y: e.over.y - 40 });
});
```

### Dock icon and top bar positions

> Declare `api=8` on versions after 0.2.5. Plugins on earlier API levels keep the previous layout data.

With `api=8`, `space` includes positions for individual items.

```text
{ dock: { …, items: [{ id, kind, x, y, w, h, name }] },  // Dock icons in order
  bar: { …, parts: [{ id, kind, x, y, w, h, name }] } }  // Top bar sections
```

| Field | Meaning |
| --- | --- |
| `x` `y` `w` `h` | Position and size in layer coordinates, ready for positioning a layer. Values change as icons magnify on hover. |
| `id` | Stable only for this app session. Don't save it across restarts. The same app shares an ID between Dock and top bar. |
| `kind` | Item type, listed below |
| `name` | App or plugin name. Also requires `window`. Tray icons have no name. |

| `dock.items` kind | Meaning | `bar.parts` kind | Meaning |
| --- | --- | --- | --- |
| `app` | Application | `app` | App or window button |
| `group` | Group of apps | `logo` `start` `user` | Top-left logo, Start, user |
| `apps` | App panel | `title` `menu` | Active app name, app menu |
| `settings` | Settings | `tray` `more` `ime` | Tray icon, more, input method |
| `bin` | Recycle Bin | `desktop` | Virtual desktop |
| `tray` | Tray in the Dock | `control` `clock` `bell` | Control Center, clock, notifications |
| `plugin` | Plugin widget | `plugin` | Plugin |

Skip any new `kind` values you don't recognize.

### Interact with Dock icons

`desk.dock.poke(id, { x, y })` nudges an icon and lets it spring back. Declare `layer` and `api=8`.

```js
desk.on('space', s => {
  const icon = s.dock?.items?.find(i => i.kind === 'app');
  if (icon) desk.dock.poke(icon.id, { x: 12, y: 0 }); // Nudge 12 units to the right
});
desk.dock.poke(id); // Default nudge toward the screen interior
```

- `x` and `y` give the displacement along the screen axes. DeskGlaze limits it based on icon size.
- The hit area and indicator dot stay put. Repeated nudges combine until the icon is moving too fast to accept more.
- Animation stops when the Dock is hidden, a window is full screen or system animations are disabled.
- Only Dock icons support nudges.
- The default is the home Dock. Target another with `screen`, as in `desk.dock.poke(id, { x: 12, y: 0, screen: s.id })`.

See the [paw example](https://github.com/perfree/deskglaze/tree/main/examples/plugins/dock-paw) for a paw that reaches out and nudges a Dock icon.

[↑ Back to the task list](#find-a-task)

---

## Themes

A plugin that only uses `look_` settings is a theme. It needs no script and takes no top bar space.

```ini
name=Paper theme
desc=Beige background and dark brown text
author=Your name
tag=主题
version=1.0.0
api=4
icon=E790
set=color | Accent | color #B4552D
look_dark=2B2520,F1E6D6
look_light=F7F0E3,4A3B2A
look_accent={@color}
look_style=3
look_bar_h=34
look_bar_gap=6
look_bar_radius=12
```

- Enabling applies the theme. Disabling restores the previous appearance. User settings stay intact.
- The user's own adjustments take priority.
- Use `{@key}` to insert a `set=` value.
- Out-of-range numbers are clamped. Invalid entries are ignored.
- Themes change appearance only. Privacy and system behavior switches stay under user control.

**General appearance**

| Key | Value |
| --- | --- |
| `look_dark`, `look_light` | `background,text` colors for dark and light modes respectively |
| `look_accent` | Accent color in `RRGGBB` |
| `look_theme` | `0` system, `1` light, `2` dark, `3` automatically dark at night |
| `look_style` | Material. `0` frosted glass, `1` liquid glass, `2` transparent, `3` solid |
| `look_bar_style`, `look_panel_style`, `look_apps_style` | Top bar, panel and app panel materials. `0` follows the Dock. `1`–`4` select the four materials above in order. |
| `look_alpha`, `look_bar_alpha`, `look_panel_alpha`, `look_apps_alpha` | Background opacity from 0 to 1 |
| `look_blur` | Blur from 0 to 1 |
| `look_edge`, `look_shadow` | Edge intensity 0–1.6, shadow 0–2 |
| `look_font` | `0` system, `1` Microsoft YaHei, `2` DengXian, `3` SimSun, `4` KaiTi |
| `look_speed` | Animation speed 0.5–2 |

**Top bar**

| Key | Value |
| --- | --- |
| `look_bar_h`, `look_bar_w` | Height 24–48, width 40–100 percent |
| `look_bar_gap`, `look_bar_radius` | Distance from the screen edge 0–20, corner radius 0–24 |
| `look_bar_font`, `look_bar_icon` | Font size 11–18, icon size 12–22 |
| `look_bar_bold` | `1` for bold |
| `look_bar_pill` | Pills. `0` off, `1` per area, `2` per module |
| `look_bar_ink` | Text on transparent backgrounds. `0` automatic, `1` light, `2` dark |

**Dock and panels**

| Key | Value |
| --- | --- |
| `look_icon`, `look_gap`, `look_margin` | Icon size 28–80, gap 0–24, edge margin 0–40 |
| `look_radius` | Corner radius 0–0.5 relative to icon size |
| `look_magnify`, `look_mag_scale` | `1` to magnify on hover, scale 1.1–2.2 |
| `look_dot_style` | Running indicator. `0` default, `1` dot, `2` dash, `3` bar, `4` square, `5` none |
| `look_dot_accent` | `1` uses the accent color for the running indicator. |
| `look_icon_look` | Icons. `0` original, `1` monochrome, `2` accent, `3` soft |
| `look_tile` | `1` for uniform rounded squares |
| `look_labels`, `look_hover_box`, `look_dim`, `look_bounce` | Labels, hover highlight, dim inactive apps and bounce on launch. Each takes `1` or `0`. |
| `look_panel_radius`, `look_apps_radius` | Panel radius 0–32, app panel radius 0–40 |

To replace the clock or add a Control Center tile with your theme, combine `look_` options with `js`, `replaces` or `control` in the same plugin.

[↑ Back to the task list](#find-a-task)

---

## Icon packs

> Requires API 6 and a DeskGlaze release newer than 0.2.3.

Bundle images in a ZIP file to replace a set of app icons. Icon packs need no script or top bar space.

```ini
name=My icon pack
desc=Rounded icons for everyday apps
author=Your name
tag=主题
version=1.0.0
api=6
icon=E790
icons=icons.zip
icon_app=文件资源管理器, File Explorer | explorer.png
icon_sys=bell | bell.png
```

| Key | Meaning |
| --- | --- |
| `icons` | Image archive filename. Images match applications by name. For example, `notepad.png` matches `notepad.exe` and `微信.png` matches the app named 微信. |
| `icon_app` | Map exceptions explicitly with `app name, executable or app ID \| image`. List multiple aliases separated by commas and repeat the key for additional mappings. |
| `icon_sys` | Built-in icons. `prefs` Settings, `apps` app button, `logo` top-left logo, `control` Control Center, `bell` notifications, `bin` empty Recycle Bin, `bin1` nonempty Recycle Bin |

- Changes apply to the Dock, app panel, notifications and top bar tray. Disable the pack to restore the originals.
- User-selected icons and the user's icon folder take priority. Among enabled packs, the first enabled wins.
- Tray icons keep the app's own image when it flashes or changes to signal an alert.
- Use PNG, JPG, WebP, BMP or ICO. A 256×256 square works well. For a few icons, put the files directly in the plugin folder.
- ZIP files must contain images only, with UTF-8 filenames. Limits are 128 MB extracted and 8,192 files.
- Before distributing third-party icons, check that the license allows redistribution and include the license and source.
- See [whitesur-icons](../plugins/whitesur-icons). For your own repository, include `icons.zip` in the packaging script's `FILES` list. See [theme and icon pack packaging](#packaging-and-publishing).

[↑ Back to the task list](#find-a-task)

---

## External scripts

Use `run=` to show command-line output in the top bar. Put both files below in the same folder. For Windows PowerShell 5.1 scripts containing Chinese text, save `disk.ps1` as UTF-8 with BOM.

**plugin.ini**

```ini
name=Disk space
run=powershell.exe -NoProfile -File "{dir}\disk.ps1"
every=1800
timeout=20
memory=160
```

**disk.ps1**

```powershell
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$free = (Get-PSDrive -Name C).Free / 1GB
Write-Output ('Free on drive C {0:N1} GiB' -f $free)
```

The first output line appears in the top bar. To add a menu, print `---` next and one item per line. For a panel, set `panel=custom` and print `===` on its own line followed by one control per line. See [Panels without JavaScript](#panels-without-javascript). Scripts run with the current user's privileges. Languages such as Python require their runtime on the user's machine.

### Menu items and script output

```
Label | icon=E9D9 color=#FF453A open="target" args="arguments" value=60 refresh
```

- `open` accepts a program, file, folder, URL or `ms-settings:` link. Environment variables such as `%APPDATA%` work too.
- Use `open=:prev`, `:playpause` or `:next` to control playback.
- `refresh` reruns the plugin immediately on click.
- A line containing only `---` adds a separator.

<details>
<summary>Where to find actions, input and storage</summary>

### Script environment variables

| Variable | Contents |
| --- | --- |
| `DESKGLAZE_ACTION` | Clicked `act` name. Absent on regular refresh. |
| `DESKGLAZE_TEXT` | Input text, up to 200 characters |
| `DESKGLAZE_DATA` | Plugin data folder. Updates and uninstalls leave it intact. `image` looks here before the plugin folder. |
| `DESKGLAZE_API` | Highest API level the app supports. See [Choose a version](#choose-a-version). |

**Script tips**

- Only the **last** `|` on each line separates options. Strip newlines, vertical bars and control characters from web or user text before inserting it. For `right="…"` also remove `"` and `|` from the value.
- Each click starts a process. Aim to finish in half a second. Cache network data in `DESKGLAZE_DATA`.
- Opening a panel reruns the script if the last update was more than a minute ago.
- Start PowerShell scripts with `[Console]::OutputEncoding = [Text.Encoding]::UTF8` and save as UTF-8 with BOM.

See [Weather](../plugins/weather/weather.ps1), [Lunar calendar](../plugins/calendar/calendar.ps1) and [To-do list](../plugins/todo/todo.ps1).

</details>

### External script resource limits

Scripts for one instance run serially. The host runs up to three scripts at once, including up to two scheduled runs. Scripts run at low priority with a 25% CPU cap. A timeout or memory overrun ends the script and its children. After three consecutive failures, reload to resume. Full-screen apps pause scripts. Battery saver multiplies the interval by four.

**Enable only plugins you trust.** These resource limits leave scripts with the same access as your user account.

[↑ Back to the task list](#find-a-task)

---

## Countdowns and reminders

Give DeskGlaze an end time and it updates the remaining seconds on screen. Print `wake` if an external script should act at the deadline. Replace the fixed times below with future Unix timestamps.

> Available since DeskGlaze 0.2.2. Earlier releases skip `notify` and `wake` and display `{left:…}` literally. Check `DESKGLAZE_API` first. If it's absent, prompt the user to update.

Combine the three features to build a countdown without running a script every second.

```text
{left:1798182000} | icon=E916
===
notify Focus session complete | sub="Take a 5-minute break" icon=EC32
wake 1798182000
title Pomodoro
big {left:1798182000} | sub="Short break"
bar Remaining | value={left:1798182000:300}
```

Print `notify` and `wake` on their own lines after `===`. They stay out of the panel. The last line for each directive wins. All times are Unix seconds.

### Countdown `{left:…}`

| Syntax | Display |
| --- | --- |
| `{left:deadline}` | Remaining time as `mm:ss`, or `h:mm:ss` for an hour or more. Stops at `00:00`. |
| `{left:deadline:totalSeconds}` | Percentage remaining, 0–100. Use in `value=`. |

- Use these in the first line of script output or in panel text, `right`, `sub` and `value`. They don't work in menus, `notify` or `plugin.ini`.
- DeskGlaze updates the display every second without invoking the script. Updates stop when hidden, full screen or expired.
- Only countdown placeholders expand in script output. Variables such as `{cpu}` remain literal.

### Reminder `notify Title | sub="Details" icon=E916`

- At the end of the run, a banner names the plugin. If island notifications are enabled it appears on the island. Click it to open the plugin panel.
- These reminders need no system notification permission, work independently of Dock-style notifications and stay out of Notification Center.
- Do Not Disturb suppresses banners. Full screen delays them until you leave full screen.
- Each plugin gets five per ten minutes. Extra reminders are dropped. Only the latest pending reminder is kept. Print it once when the event happens.

### Scheduled wake-up `wake timestamp`

- DeskGlaze runs the script again at the scheduled time with `DESKGLAZE_ACTION` set to `wake`. Reserve that name when choosing button actions.
- Each run replaces the previous schedule. Omitting `wake` cancels it. If a click or panel opening runs the script early, print the same deadline again.
- Past deadlines trigger immediately, with a minimum of five seconds between wake-ups. Failures retry until three consecutive failures.
- Scheduling works independently of `every` and stays on time in battery saver. Full screen, sleep or closing DeskGlaze can delay it until the app resumes. Save the deadline in `DESKGLAZE_DATA` and check it on every run, even if `DESKGLAZE_ACTION` is absent.

See [Pomodoro](../plugins/pomodoro/pomodoro.ps1).

<details>
<summary>Local lyric filenames and location</summary>

Save UTF-8 files as `%APPDATA%\DeskGlaze\lyrics\Artist - Title.lrc`. Replace characters invalid in filenames with `_`.

</details>

[↑ Back to the task list](#find-a-task)

---

## Native tray slots

Use `slot=tray_child` to host an existing Windows taskbar monitor in the top bar. For ordinary JavaScript icons use `desk.bar`. Enable the top bar and tray takeover, then check the tool's window class. This example requires Argus to be installed and running.

```ini
name=Argus taskbar monitor
desc=Show the Argus monitor in the top bar
place=bar
slot=tray_child
slot_class=ArgusTaskbarMonitor
slot_title=Argus
slot_classic=auto
slot_max=600
```

A slot hosts a native child window of the primary taskbar. Secondary taskbar children and standalone floating windows are unsupported. The control receives no keyboard focus. Other monitors can mirror its display.

- In **Settings → System → Displays → Native taskbar plugins**, choose where slots appear. All visible top bars show them by default. The tray monitor gets priority for the interactive native window. Other monitors mirror the slot area through DWM. If the hosting bar hides or a window goes full screen, another visible bar can take over.
- Selecting one screen moves all native slots together. Disconnect it to fall back temporarily to the tray monitor. Reconnect it to restore the selection. Regular top bar plugins keep their layout.
- Slots appear in the `plugins` module of the top bar layout. By default this is in `bar_right` to the left of the tray icons.

<details>
<summary>Slot options and ignored settings</summary>

### Slot fields

| Key | Required | Default | Allowed values | Meaning |
| --- | --- | --- | --- | --- |
| `slot` | **Yes** | None | `tray_child` | Enable declarative hosting of tray children. Settings reports unknown slot types. |
| `slot_class` | **Yes** | Empty | Up to 256 characters after stripping control characters | Win32 child window class. Exact match ignoring ASCII case. A missing class prevents activation and appears in Settings. |
| `slot_title` | No | Empty | Up to 256 characters after stripping control characters | Exact child window title ignoring ASCII case. Leave empty to match by `slot_class` alone. |
| `slot_classic` | No | `auto` | `auto`, `1`, `true`, `0`, `false` | Create classic bounds inside the proxy `Shell_TrayWnd` (`ReBarWindow32 → MSTaskSwWClass → MSTaskListWClass`). Enabled unless **every** enabled slot explicitly opts out with `0` or `false`. |
| `slot_max` | No | `600` | Finite number clamped to `40`–`1200` | Maximum reserved width before DPI scaling, in logical pixels. Both layout and `SetWindowRgn` clip to this limit to avoid covering other modules. |
| `slot_seek` | No | `0` | `1`, `true`, `0`, `false` | Enable for tools such as MangoDisk that search for free taskbar space. Try it if DeskGlaze can't find the tool and its log reports missing controls or no room. |
| `run` | No | Empty | Command supporting `{dir}` and `{@key}` | Optional one-time launch for a valid, enabled slot without `slot_err`. Runs once at startup, reload, enable or a `set=` change. `every=0` is enforced. Launch waits if `plugins` is absent from the bar, `tray_host` is off or all screens are full screen. `{@key}` strips quotes and control characters but leaves shell metacharacters. Keep untrusted input out of commands. |
| `timeout` / `memory` | No | `10` and `128` | `1`–`60` seconds and `16`–`512` MB | Only for `run=`. For PowerShell `Add-Type` try `memory=384` and `timeout=30`. |

### Ignored fields

With `slot=tray_child`, declarative hosting ignores the following fields and starts no periodic timer.
- `every` silently becomes zero without `run=`. With `run=`, a positive interval logs a warning about one-time execution and resets to zero.
- `text`, `icon`, `sub`, `value`, `anim`, `cover`, `panel`, `ui`

> The child window handles mouse events directly, so the slot skips DeskGlaze's `Hit::Plug` click and menu handling. The one-time `run=` command's output stays off the bar. Launch, job, pipe, attribute, timeout or nonzero exit errors go into `p.err` and appear after the actual slot status. The hosted width remains visible.

</details>

<details>
<summary>Advanced Windows discovery, layout and multiple slots</summary>

#### Host discovery and window properties
- With tray takeover enabled (`tray_host=1`), DeskGlaze creates a proxy `Shell_TrayWnd` on a dedicated tray thread and keeps it first in Z order so `FindWindowW("Shell_TrayWnd", NULL)` finds it first.
- Its style is `WS_POPUP` with extended styles `WS_EX_TOOLWINDOW | WS_EX_TOPMOST | WS_EX_NOACTIVATE`.
- Height matches the physical top bar content height `bar_h * scale`. Width is `anchor + 1`, with the rightmost pixel reserved for `TrayNotifyWnd`.
- The proxy stays inside `[bar.left, bar.right]`. With `max_anchor = bar_w - 1`, `h_left + h_w <= bar.right`. This keeps tools from mistaking the taskbar for an auto-hidden one and adding `WS_EX_TRANSPARENT`, which would let clicks pass through.

#### Virtual bounds and a stable anchor
- DeskGlaze always creates `TrayNotifyWnd` at `(anchor, 0, 1, bar_h)` at the bottom of the Z order.
- Classic mode adds the following child hierarchy. Each starts at `(0, 0, anchor, bar_h)` at the bottom with `WS_CHILD | WS_VISIBLE | WS_CLIPSIBLINGS` and `WS_EX_NOPARENTNOTIFY | WS_EX_TRANSPARENT`.
  ```text
  Shell_TrayWnd
   ├── TrayNotifyWnd      (x=anchor, w=1)
   └── ReBarWindow32      (x=0, w=anchor)
        └── MSTaskSwWClass   (x=0, w=anchor)
             └── MSTaskListWClass (x=0, w=anchor, WS_VISIBLE)
  ```
- In the right and center areas, `anchor` defaults to `min(bar_w - 1, max(sum_max_px, 960 * scale))` with 64 px of hysteresis. When tray icons shift `slot_right`, only the proxy `Shell_TrayWnd` moves. Keeping `MSTaskSwWClass` the same size prevents repeated recalculation or cumulative shrinking.
- In the left area, where `slot_right` is small, `anchor` adjusts toward `room_left.max(200 * scale)` to avoid covering left-side modules.
- DeskGlaze resets the virtual bounds only when `anchor`, `bar_h` or `classic` changes.

#### Discovery, clipping and overlaps
- While a slot is enabled and the bar is visible, a 250 ms timer calls `EnumChildWindows(Shell_TrayWnd, ...)`. It selects visible children with positive width and height, skipping the four virtual handles above.
- Each window goes to the first matching `SlotSpec`. DeskGlaze checks `slot_class` first and `slot_title` if supplied.
- For matching rectangles, DeskGlaze follows these steps.
  1. Clip to `[0..anchor] × [0..bar_h]`.
  2. If rectangles from different plugins intersect, set `overlap = true`. Log once on state change and warn in Settings. Both plugins remain visible.
  3. Compute `total_px = (max_x - min_x).min(sum_max_px)` and clip horizontally to `[max_x - total_px, max_x]` so the visible area matches the reserved width.
  4. Build the union with `CombineRgn(RGN_OR)` and apply it to the `Shell_TrayWnd` proxy using `SetWindowRgn`. Only child rectangles are visible and receive mouse input. Everything else passes through to the top bar.
- For multiple tools, keep `slot_classic=auto` or `1`. Prefer tools that narrow `MSTaskSwWClass` while respecting space already reserved. Two tools that both force themselves immediately left of `TrayNotifyWnd` can overlap and trigger a warning. DeskGlaze runs as `asInvoker` and respects Win32 UIPI restrictions on repositioning elevated child windows.

#### Visibility, stacking and shutdown
- The proxy hides and the 250 ms timer stops if the bar is disabled, hidden or full screen, if `plugins` leaves the bar, or if `arrange()` drops it for lack of space. DeskGlaze keeps `anchor`, `bar_h`, bounds and last measured width to avoid cycling between clipping, clearing and showing.
- `raise_bar(bar)` checks whether the proxy is above the bar. When needed, `SWP_ASYNCWINDOWPOS` places it immediately above the bar and below open menus, the island and notification banners without blocking the UI thread.
- Some tools such as X-Battery avoid small topmost windows covering the taskbar. While slots are enabled, DeskGlaze adds transparent space below the island, plugin layers and music bar so their windows are more than 16 pixels taller than the taskbar. Third-party overlays can still cause these tools to move.
- Before disabling a plugin or classic mode, DeskGlaze checks the virtual container for children owned by external processes. If present, it hides the container with `SW_HIDE` to preserve those windows.

</details>

<details>
<summary>Configurable slots, MangoDisk and multiple tools</summary>

#### A configurable slot

`Plugin::parse()` reads `set=` first, then expands `{@key}` in other lines. Use this to expose maximum width, classic mode and the title in **Settings → Plugins**.

```ini
name=Taskbar monitor
desc=Host a monitor on Shell_TrayWnd
place=bar
set=cls | Window class | text MyTaskbarMonitor
set=ttl | Window title (optional) | text
set=maxw | Maximum width | slider 80 800 20 360 px
set=classic | Classic bounds | switch 1
slot=tray_child
slot_class={@cls}
slot_title={@ttl}
slot_classic={@classic}
slot_max={@maxw}
```

### Tools that look for space such as MangoDisk

```ini
name=MangoDisk status
desc=Show MangoDisk in the top bar
place=bar
slot=tray_child
slot_class=MangoDiskTaskbarStatus
slot_seek=1
```

With `slot_seek=1`, these behaviors help the tool find room.
- An invisible one-pixel button lets the tool detect that the taskbar is ready.
- Until the target appears, the full host area is available behind the top bar, keeping clicks working. This step is skipped if another slot is already visible.
- Once the target appears, only its region and six extra logical pixels on each side remain. If the tool hides during taskbar movement, the region is held for up to four seconds.
- The tool draws its own background and text colors.

#### Enable multiple slots

Create separate folders under `%APPDATA%\DeskGlaze\plugins\`, such as `argus\plugin.ini` and `traffic\plugin.ini`. Enable both in **Settings → Plugins**. Tools that respect classic `MSTaskSwWClass` sizing or occupy separate areas appear side by side at `plugins` and share the combined clipping region.

</details>

<details>
<summary>Diagnose invisible or unclickable slots</summary>

### Slot status messages

Open **Settings → Plugins** to check the live status of an enabled slot. The table describes what each message means.

| Status | What to check |
| --- | --- |
| Unknown slot type | Use `slot=tray_child`. |
| Missing `slot_class` | Check whether `slot_class=` is empty after `{@key}` substitution. |
| Enable tray takeover | With `tray_host=0`, DeskGlaze doesn't host `Shell_TrayWnd`. |
| Enable the top bar | Check both the global switch and the home monitor's top bar. |
| Enable the Plugins module | Include `plugins` in `bar_left`, `bar_center` or `bar_right`. |
| Tray host unavailable | The proxy `Shell_TrayWnd` hasn't started or creation failed. Check that Explorer's taskbar exists. |
| Hidden with the top bar | A full-screen window or auto-hide has hidden the bar. |
| Insufficient top bar space | `arrange()` temporarily dropped `plugins`. Reduce `slot_max` or remove other modules. |
| Waiting for window (class name) | No visible child under the `Shell_TrayWnd` proxy matches `slot_class` and, if set, `slot_title`. Enable taskbar monitoring in the tool **after** starting DeskGlaze. |
| Hosted (width in px) | Working normally. |
| Width limited | The tool exceeds `slot_max`. Increase it to reduce clipping. |
| Overlapping slots | Two or more rectangles intersect. Check how each tool docks or handles classic sizing. |

---

### Slot troubleshooting

1. **Monitoring is on but the slot keeps waiting for a window.**
   - If the tool started first, it may still be attached to Explorer's old `Shell_TrayWnd`. Some tools ignore `TaskbarCreated`. Argus, for example, looks again when the old host is destroyed. Toggle taskbar monitoring off and on, or restart the tool. A one-time `run=` script can check the parent and request reattachment. DeskGlaze's `JobObject` ends the script tree including ordinary child launchers. A separately managed process needs an independent launch mechanism such as a service, scheduled task or WMI `Win32_Process.Create`.
   - Verify `slot_class` with Spy++, Inspect or WinSpy and check `slot_title`. Try a blank title to rule out title differences.
2. **The tool appears but ignores clicks or hover.**
   - Check that the tool has click-through disabled and the DeskGlaze log shows no overlaps.
   - If `plugins` sits on the edge of a narrow floating bar, check whether the tool thinks the taskbar is auto-hidden.
3. **Text is hard to see against the bar.**
   - The slot preserves native transparency and leaves the system theme registry alone. Adjust colors in the tool or have it follow the system theme.
4. **Changes have no effect.**
   - After editing `plugin.ini`, use **Settings → Plugins → Reload** or toggle the plugin.
   - Exit DeskGlaze before editing `config.ini` by hand so the in-memory settings won't overwrite it on exit.
5. **The monitor doesn't return to the Windows taskbar after disabling the slot or quitting.**
   - When the last slot or proxy closes, DeskGlaze tries to return responsive children to Explorer's `Shell_TrayWnd` using `SetParent`. UIPI can block this for elevated tools. A hung tool can also prevent it. Restart the tool or toggle its taskbar monitor to reattach.

</details>

[↑ Back to the task list](#find-a-task)

---

## Troubleshooting

### Start with the symptom

| Symptom | First check |
| --- | --- |
| Missing from Settings | Check the spelling of `plugin.ini`. It must sit directly in the plugin folder. Look for an extra folder inside the ZIP. |
| Enabled but missing from the top bar | Check the Plugins module, `place` and whether the script calls `desk.bar` on load. |
| Clicking does nothing | Check `panel=custom` and match each button's `act` to the handler. Redraw after changing state. |
| Adding `1 + 5` gives `15` | Settings are strings. Convert with `Number(desk.settings.key)` first. |
| Only the island is missing | Enable a provider, allow the plugin on the island and publish nonempty content. A passive activity may be just a dot. |
| No data from another plugin | Enable both plugins and declare `bus` in both. Check folder names, instance suffixes, service name and allowed callers. |
| Permission denied | Check [Permissions](#permissions). List required permissions on one line, save and reload. |
| High CPU or gradual slowdown | Check timers, JavaScript heap and callback duration in plugin details. Stop updates while hidden. Watch for continued growth in process or handle counts after disabling. |

Open the plugin details under **Settings → Plugins** and read recent logs. Use `console.log` to trace execution, `console.warn` for recoverable issues and `console.error` for errors. Saving normally triggers a reload in about a second. Reload manually if needed. Multiple plugins usually share a runtime, so disabling one can leave the process running. Set `isolate=1` temporarily to measure that instance in its own process.

### Command-line tools

The first three steps need only Notepad. For scaffolding, batch checks and previews, use [tools/plugin.py](../tools/plugin.py) with Python 3.10 or later. Run these commands one at a time from the plugin repository root. Replace the `--exe` path with your installation path.

```powershell
python tools/plugin.py create my-clock
python tools/plugin.py check my-clock
python tools/plugin.py dev my-clock --once --exe "D:\soft\DeskGlaze\deskglaze.exe"
python tools/plugin.py pack my-clock
```

| Action | Expected result |
| --- | --- |
| `create` | Create a JavaScript plugin folder with a manifest, entry point and type hints. Existing folders are protected. |
| `check` | Print OK or the line with a problem. If Node.js is installed, also check JavaScript syntax. |
| `dev` | Run real QuickJS with temporary data and print JSON. Omit `--once` to watch files. |
| `pack` | Create `my-clock-1.0.0.zip`. Stop if the file already exists. Keep only the files you intend to ship in the plugin folder. |

**Preview limits.** `dev` uses sample system data and an empty plugin bus. Test actual desktop rendering, mouse input, multiple monitors, plugin communication and system actions in DeskGlaze. Direct local calls can still run, so preview trusted code only. Test INI-only plugins inside the app.

### JavaScript resource limits

Each JavaScript instance gets its own QuickJS runtime in a shared child process by default. API 10 adds `isolate=1` for a dedicated process. With no JavaScript enabled, no script process starts. Process isolation contains failures. Still review permissions and sources.

| Resource | Per plugin |
| --- | --- |
| Memory | 32 MB |
| One callback | Two seconds. Three consecutive timeouts stop the plugin. |
| Network requests and commands | Four concurrent, 64 queued |
| Timers | 200 |
| Panel | 200 elements, 256 KB per update |
| Saved data | 1 MB |

Time spent waiting for `fetch`, `desk.run` or timers doesn't count toward the two seconds.

[↑ Back to the task list](#find-a-task)

---

## Packaging and publishing

### Pre-release checklist

- Extract and test locally. Check reload, settings changes, disabling and re-enabling. For island plugins, also [switch providers](#compatibility-checklist).
- Use 2–32 lowercase letters, digits or hyphens for the folder name. Start with a letter or digit. Limit `name` to 24 characters and `desc` to 40. Include the author and category. Name any websites the plugin contacts.
- Include only required source and assets. Exclude account information, local settings, unlicensed images and programs. A regular package allows 20 files and 20 MB extracted. Put `plugin.ini` at the ZIP root.
- Keep required permissions together on a single `permissions=` line. Use local HTML, CSS and JavaScript for HTML windows and mention the optional WebView2 component. Leave out the host, type declarations and native executables.

### Choose a publishing route

| Stage | Maintain your own GitHub repository | Contribute to the plugin repository |
| --- | --- | --- |
| First release | Copy the template, publish a release and submit a registration | Submit the source folder |
| Updates | Push a new release tag | Open a pull request for each update |
| Availability | Store in DeskGlaze 0.2.4 and later | Older stores can also read small packages. The required API determines whether they run. |

### Publish from your own repository

Copy the [template](../template) into your public repository. Edit `ID` and `FILES` in `tools/package.mjs`, then update the manifest, entry point, license and images. Run `node tools/package.mjs` and inspect `dist`. Test locally, then push a tag matching `version`, such as `v1.0.0`. The template workflow packages and publishes the release.

For your first registration, open a pull request (PR).

1. Get the two numeric IDs with `gh api repos/owner/repo --jq '.id, .owner.id'`.
2. Open a PR against the plugin repository adding just `registry/plugin-id.json`.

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

Maintainers verify ownership, check that the license allows mirroring (including icons and previews) and review the first release. Once approved, it appears in newer versions of the DeskGlaze store.

Pick a `category` from [tags.txt](../tags.txt) using the [category table](#categories). For themes and icon packs use `主题`. Set `license` to your plugin license, such as `MIT`.

You can keep your own account and keys. No organization membership or CNB registration is required.

<details>
<summary>Adapt the template for a theme or icon pack</summary>

Follow the same process, removing `main.js` and the `js=` line from `plugin.ini`. Also remove the template's `command`, `contribute` and `panel` entries. Include `icon=`, for example `icon=E790`.

**Themes** use `api=4` and some `look_` settings in `plugin.ini`. See [Themes](#themes). Set the file list in `tools/package.mjs` as follows.

```js
const FILES = ['plugin.ini', 'LICENSE.txt'];
```

**Icon packs** store the images in `icons.zip` in the repository. Add `api=6` and `icons=icons.zip` to `plugin.ini`. See [Icon packs](#icon-packs). Use the following package file list.

```js
const FILES = ['plugin.ini', 'icons.zip', 'NOTICE.txt', 'LICENSE.txt'];
```

- Include images only in `icons.zip`. Limits are 128 MB extracted and 8,192 files. The entire plugin must fit within 20 MB.
- For third-party icons, include the author, source and license in `NOTICE.txt`. Use the license required by the icons for `LICENSE` and the registry's `license` field. Distribution requires redistribution rights.
- If all icons are yours, you can omit `NOTICE.txt` and remove it from `FILES`.

</details>

### Publish updates

Change `version` and push the matching tag. The store checks every three hours. The following changes trigger further review. The previous version stays available during review.

- Adding permissions (`permissions=`) or capabilities such as `control=`, `replaces=`, `search=`, `look_` or `icons=`
- Changing the `js=` entry file or the `run=` command
- Every release of a plugin that can launch external programs through `run=`, the `run` permission or a menu opening a local app

### Release requirements

- Use a three-part tag such as `v1.2.0`. Attach `plugin-id-1.2.0.zip` with `plugin.ini` at the root.
- Include up to 20 files totaling at most 20 MB, with no subfolders. Declare `api=`.
- Specify `version`, `api`, `js`, `run` and `permissions` at most once each, without language variants.
- Attach `icon.png` and `preview.jpg` separately. Only images needed at runtime belong in the ZIP.
- **Keep published packages unchanged.** Fix problems in a new release. Replacing the ZIP or moving a tag quarantines the release until a new version appears.
- Renaming or transferring the repository pauses listing. Submit a PR to update the registration.
- Only stable releases count. The store skips prereleases.

### Contribute to this repository

1. Fork the [plugin repository](../README.md). Create `plugins/your-plugin/` using lowercase letters, digits and hyphens.
2. Add `plugin.ini` and any scripts you need. Show a single line or build a [custom panel](#custom-panels) with cards, charts, buttons and inputs.
3. Add store images if possible. Without an icon the store uses the first character of the name.
   - `icon.png` should be square, 128–512 pixels per side, up to 64 KB.
   - Use `preview.jpg` or `preview.png` with a 2:1 aspect ratio, ideally 720×360, up to 400 KB.
4. Test the folder in `%APPDATA%\DeskGlaze\plugins\`.
5. If you have Node.js, run `node tools/index.mjs` to check your entry. Then submit a PR.

Leave `index.txt` and `index-more.txt` unchanged. They are generated after merging. Maintainers manage the top recommendation in `top.txt` and featured plugins in `featured.txt`. See `tags.txt` and the [category guide](#categories). Open an issue before suggesting a new category.

## Example index

Each link opens a source folder. After downloading, place the example folder directly under `%APPDATA%\DeskGlaze\plugins` and keep its original name.

| Feature | Example |
| --- | --- |
| All default provider options | [Official island](https://github.com/perfree/deskglaze-island) |
| Custom background and activity navigation | [Orbit](https://github.com/perfree/deskglaze-island-orbit) |
| Legacy activity on a new island | [Island gauge](https://github.com/perfree/deskglaze/tree/main/examples/plugins/js-island) |
| Multiple placements and a service in one instance | [Workbench](../examples/plugins/workbench) |
| Call a service from a dedicated process | [Workbench subscriber](../examples/plugins/workbench-client) |
| Top bar and panel | [js-demo](../plugins/js-demo) covers input, island activities, reminders, storage and settings. |
| Toggles, sliders, segments, columns and canvas | [js-widgets](../plugins/js-widgets) |
| Replace the clock and add a Control Center slider | [js-clock](../plugins/js-clock) |
| Add app search results | [js-search](../plugins/js-search) |
| Desktop pet that avoids windows and icons using layers, layout and sprites | [capybara](../plugins/capybara) |
| Snow landing on windows and the Dock | [snow](../plugins/snow) |
| Script-free theme | [theme-paper](../plugins/theme-paper) |
| Script-free icon pack | [whitesur-icons](../plugins/whitesur-icons) |

[↑ Back to the task list](#find-a-task)
