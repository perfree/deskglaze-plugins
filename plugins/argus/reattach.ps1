$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class DgSlotProbe {
    public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("kernel32.dll")]
    private static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern bool QueryFullProcessImageNameW(IntPtr process, uint flags, StringBuilder path, ref uint size);
    [DllImport("kernel32.dll")]
    private static extern bool CloseHandle(IntPtr handle);

    // Process.Path may require VM read access even for a simple image name.
    public static string ImagePath(uint pid) {
        var h = OpenProcess(0x1000, false, pid); // PROCESS_QUERY_LIMITED_INFORMATION
        if (h == IntPtr.Zero) return null;
        try {
            var path = new StringBuilder(32768);
            uint size = (uint)path.Capacity;
            return QueryFullProcessImageNameW(h, 0, path, ref size) ? path.ToString() : null;
        } finally { CloseHandle(h); }
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern IntPtr FindWindowW(string lpClassName, string lpWindowName);

    [DllImport("user32.dll")]
    public static extern bool EnumWindows(EnumProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern uint RegisterWindowMessageW(string name);
    [DllImport("user32.dll")]
    private static extern bool PostMessageW(IntPtr h, uint msg, IntPtr wParam, IntPtr lParam);

    // Only notify this monitor's control window. Broadcasting TaskbarCreated
    // would also tell every unrelated tray app to rebuild its icons.
    public static bool RequestRefresh(uint owner) {
        uint msg = RegisterWindowMessageW("TaskbarCreated");
        if (owner == 0 || msg == 0) return false;
        bool sent = false;
        EnumWindows((h, lp) => {
            if (PidOf(h) == owner && ClassOf(h) == "ArgusTaskbarMonitorControl") {
                sent = PostMessageW(h, msg, IntPtr.Zero, IntPtr.Zero);
            }
            return !sent;
        }, IntPtr.Zero);
        return sent;
    }

    [DllImport("user32.dll")]
    public static extern bool EnumChildWindows(IntPtr hWndParent, EnumProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetClassNameW(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowTextW(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll")]
    public static extern int GetWindowLongW(IntPtr hWnd, int nIndex);

    [StructLayout(LayoutKind.Sequential)]
    private struct Margins { public int left, right, top, bottom; }

    [DllImport("dwmapi.dll", ExactSpelling = true)]
    private static extern int DwmExtendFrameIntoClientArea(IntPtr hWnd, ref Margins margins);

    // Restore the transparent client area used by DeskGlaze's tray host.
    public static void RefreshGlass(IntPtr tray) {
        var margins = new Margins { left = -1, right = -1, top = -1, bottom = -1 };
        int hr = DwmExtendFrameIntoClientArea(tray, ref margins);
        if (hr < 0) Console.Error.WriteLine("DeskGlaze tray glass: HRESULT 0x{0:X8}", hr);
    }

    private const int GWL_STYLE = -16;
    private const int WS_VISIBLE = 0x10000000;

    public static string ClassOf(IntPtr h) {
        var sb = new StringBuilder(257);
        int n = GetClassNameW(h, sb, sb.Capacity);
        return n > 0 ? sb.ToString(0, n) : "";
    }

    public static string TitleOf(IntPtr h) {
        var sb = new StringBuilder(256);
        int n = GetWindowTextW(h, sb, sb.Capacity);
        return n > 0 ? sb.ToString(0, n) : "";
    }

    public static uint PidOf(IntPtr h) {
        uint pid = 0;
        GetWindowThreadProcessId(h, out pid);
        return pid;
    }

    public static IntPtr[] FindAllTrays() {
        var list = new List<IntPtr>();
        EnumWindows((h, lp) => {
            if (string.Equals(ClassOf(h), "Shell_TrayWnd", StringComparison.OrdinalIgnoreCase)) {
                list.Add(h);
            }
            return true;
        }, IntPtr.Zero);
        return list.ToArray();
    }

    // Returns owning PID of the first matching child window, or 0 if not found.
    public static uint FindChildPid(IntPtr parent, string targetClass, string targetTitle, bool requireWsVisible) {
        uint found = 0;
        EnumChildWindows(parent, (h, lp) => {
            if (requireWsVisible && (GetWindowLongW(h, GWL_STYLE) & WS_VISIBLE) == 0) return true;
            if (!string.Equals(ClassOf(h), targetClass, StringComparison.OrdinalIgnoreCase)) return true;
            if (!string.IsNullOrEmpty(targetTitle) && !string.Equals(TitleOf(h), targetTitle, StringComparison.OrdinalIgnoreCase)) return true;
            found = PidOf(h);
            return false;
        }, IntPtr.Zero);
        return found;
    }
}
"@

$mySession = (Get-Process -Id $PID).SessionId
$dgPids = @(Get-Process -Name 'deskglaze' -ErrorAction SilentlyContinue | Where-Object { $_.SessionId -eq $mySession } | ForEach-Object { [uint32]$_.Id })
if ($dgPids.Count -eq 0) { exit 0 }

$dgTray = [IntPtr]::Zero
for ($i = 0; $i -lt 40; $i++) {
    $top = [DgSlotProbe]::FindWindowW('Shell_TrayWnd', $null)
    if ($top -ne [IntPtr]::Zero -and ($dgPids -contains [DgSlotProbe]::PidOf($top))) {
        $dgTray = $top
        [DgSlotProbe]::RefreshGlass($dgTray)
        break
    }
    Start-Sleep -Milliseconds 200
}
if ($dgTray -eq [IntPtr]::Zero) { exit 0 }

$onDg = $false
$otherPid = [uint32]0
$otherTray = [IntPtr]::Zero
foreach ($tray in [DgSlotProbe]::FindAllTrays()) {
    if ($tray -eq $dgTray) {
        if ([DgSlotProbe]::FindChildPid($tray, 'ArgusTaskbarMonitor', 'Argus', $false) -ne 0) { $onDg = $true }
    } elseif ($otherPid -eq 0) {
        $p = [DgSlotProbe]::FindChildPid($tray, 'ArgusTaskbarMonitor', 'Argus', $true)
        if ($p -ne 0) { $otherPid = $p; $otherTray = $tray }
    }
}
if ($onDg -or $otherPid -eq 0) { exit 0 }

$argus = Get-Process -Id $otherPid -ErrorAction SilentlyContinue
if ($null -eq $argus -or $argus.SessionId -ne $mySession) { exit 0 }
if ($argus.Name -notin @('argus-admin', 'argus')) {
    [Console]::Error.WriteLine("unexpected owner process '$($argus.Name)' (PID $otherPid)")
    exit 1
}

function Show-ArgusHelp {
    if (!$env:DESKGLAZE_LANG -or $env:DESKGLAZE_LANG -eq 'zh') {
        [Console]::Error.WriteLine('无法自动重新挂接 Argus。请保持 DeskGlaze 运行，在 Argus 中关闭再打开任务栏监控，或重启 Argus。')
    } else {
        [Console]::Error.WriteLine('Cannot reconnect Argus automatically. With DeskGlaze running, toggle the taskbar monitor off and on in Argus or restart Argus.')
    }
    exit 1
}

# Newer Argus versions can find the new host themselves, including when
# elevated. Only older monitors still attached to the old tray need a restart.
if ([DgSlotProbe]::RequestRefresh($otherPid)) {
    for ($i = 0; $i -lt 20; $i++) {
        Start-Sleep -Milliseconds 100
        if ([DgSlotProbe]::FindChildPid($dgTray, 'ArgusTaskbarMonitor', 'Argus', $false) -eq $otherPid) { exit 0 }
    }
}
if ([DgSlotProbe]::FindWindowW('Shell_TrayWnd', $null) -ne $dgTray -or
    [DgSlotProbe]::FindChildPid($otherTray, 'ArgusTaskbarMonitor', 'Argus', $true) -ne $otherPid) { exit 0 }

$exePath = [DgSlotProbe]::ImagePath($otherPid)
if ([string]::IsNullOrWhiteSpace($exePath)) { try { $exePath = $argus.Path } catch {} }
if ([string]::IsNullOrWhiteSpace($exePath) -or [IO.Path]::GetFileName($exePath) -ne "$($argus.Name).exe") { Show-ArgusHelp }

$exeDir = Split-Path -Path $exePath -Parent
$launcher = Join-Path $exeDir 'argus-launcher.exe'
$useLauncher = Test-Path -LiteralPath $launcher
$canDirectFallback = ($argus.Name -ne 'argus-admin') -and (Test-Path -LiteralPath $exePath)
if (-not $useLauncher -and -not $canDirectFallback) {
    [Console]::Error.WriteLine("argus-launcher.exe not found next to $exePath")
    exit 1
}

function Invoke-ArgusLauncher([string]$Path) {
    try {
        $p = Start-Process -FilePath $Path -ArgumentList '--argus-launch', 'dev.argus.taskmanager', '--hidden' -PassThru -Wait -WindowStyle Hidden -ErrorAction Stop
        if ($null -eq $p) {
            return @{ Ok = $false; Code = 1; Err = "failed to start $Path" }
        }
        if ($p.ExitCode -ne 0) {
            return @{ Ok = $false; Code = $p.ExitCode; Err = "argus-launcher exited with code $($p.ExitCode)" }
        }
        return @{ Ok = $true; Code = 0; Err = '' }
    } catch {
        return @{ Ok = $false; Code = 1; Err = "failed to start ${Path}: $($_.Exception.Message)" }
    }
}

function Invoke-ArgusCim([string]$Path, [string]$WorkDir) {
    try {
        $cmd = "`"$Path`" --hidden"
        $r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $cmd; CurrentDirectory = $WorkDir } -ErrorAction Stop
        if ($null -eq $r -or $r.ReturnValue -ne 0) {
            $rc = if ($null -eq $r) { 'null' } else { "$($r.ReturnValue)" }
            return @{ Ok = $false; Code = 1; Err = "Win32_Process.Create returned $rc" }
        }
        return @{ Ok = $true; Code = 0; Err = '' }
    } catch {
        return @{ Ok = $false; Code = 1; Err = "Win32_Process.Create failed: $($_.Exception.Message)" }
    }
}

try {
    if ($argus.HasExited -or [DgSlotProbe]::FindChildPid($dgTray, 'ArgusTaskbarMonitor', 'Argus', $false) -ne 0 -or
        [DgSlotProbe]::FindChildPid($otherTray, 'ArgusTaskbarMonitor', 'Argus', $true) -ne $otherPid) { exit 0 }
    Stop-Process -InputObject $argus -Force -ErrorAction Stop
} catch {
    Show-ArgusHelp
}

try {
    Wait-Process -Id $argus.Id -Timeout 8 -ErrorAction Stop
} catch {
    if (Get-Process -Id $argus.Id -ErrorAction SilentlyContinue) {
        [Console]::Error.WriteLine("$($argus.Name) (PID $($argus.Id)) did not exit within 8s")
        exit 1
    }
}

Start-Sleep -Milliseconds 300

# Even if tray::direct() temporarily drops DeskGlaze's Shell_TrayWnd to HWND_BOTTOM
# or DeskGlaze exits mid-restart, always relaunch Argus with a recovery route so it is not left stopped.
if ($useLauncher) {
    $res = Invoke-ArgusLauncher -Path $launcher
    if (-not $res.Ok) {
        $firstErr = $res.Err
        if ($canDirectFallback) {
            $res = Invoke-ArgusCim -Path $exePath -WorkDir $exeDir
        } else {
            Start-Sleep -Milliseconds 500
            $res = Invoke-ArgusLauncher -Path $launcher
        }
        if (-not $res.Ok) {
            [Console]::Error.WriteLine("$firstErr; recovery failed: $($res.Err)")
            exit $(if ($res.Code -ne 0) { $res.Code } else { 1 })
        }
    }
} else {
    $res = Invoke-ArgusCim -Path $exePath -WorkDir $exeDir
    if (-not $res.Ok) {
        $firstErr = $res.Err
        Start-Sleep -Milliseconds 500
        $res = Invoke-ArgusCim -Path $exePath -WorkDir $exeDir
        if (-not $res.Ok) {
            [Console]::Error.WriteLine("$firstErr; recovery failed: $($res.Err)")
            exit 1
        }
    }
}
