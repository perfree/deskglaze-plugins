# 虚拟键盘

在 DeskGlaze 顶栏放一个键盘按钮，点击打开 Windows 11 触摸键盘；也可在插件设置里切换为经典屏幕键盘（osk.exe）。

## 实现

- Windows 11 触摸键盘由 `TabTip.exe` 提供。`touch-keyboard.ps1` 调用 shell 未公开的 COM 接口 `UIHostNoLaunch` / `ITipInvocation.Toggle`（与任务栏触摸键盘按钮相同的路径）调出键盘，并用 `IFrameworkInputPane.Location()` 判断键盘是否已打开，已打开时保持原样、不误关。
- `TabTip.exe` 尚未运行时 `UIHostNoLaunch` 未注册，脚本输出 `start-tabtip`，由 `main.js` 用 `desk.open` 启动 `TabTip.exe`。
- 经典模式直接用 `desk.open` 打开 `%SystemRoot%\System32\osk.exe`。
- 不联网；需要 `permissions=run` 来运行脚本与启动上述系统程序。

## 设置

- 键盘样式：Windows 11 触摸键盘（默认）/ 经典屏幕键盘
- 显示「键盘」文字：顶栏显示图标加文字，或仅图标

## 依赖

- Windows 11（Windows PowerShell 5.1 自带，无需额外安装）
