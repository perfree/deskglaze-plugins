$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class DgSlotProbe {
    public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern IntPtr FindWindowW(string lpClassName, string lpWindowName);

    [DllImport("user32.dll")]
    public static extern bool EnumWindows(EnumProc lpEnumFunc, IntPtr lParam);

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
        break
    }
    Start-Sleep -Milliseconds 200
}
if ($dgTray -eq [IntPtr]::Zero) { exit 0 }

$onDg = $false
$otherPid = [uint32]0
foreach ($tray in [DgSlotProbe]::FindAllTrays()) {
    if ($tray -eq $dgTray) {
        if ([DgSlotProbe]::FindChildPid($tray, 'ArgusTaskbarMonitor', 'Argus', $false) -ne 0) { $onDg = $true }
    } elseif ($otherPid -eq 0) {
        $p = [DgSlotProbe]::FindChildPid($tray, 'ArgusTaskbarMonitor', 'Argus', $true)
        if ($p -ne 0) { $otherPid = $p }
    }
}
if ($onDg -or $otherPid -eq 0) { exit 0 }

$argus = Get-Process -Id $otherPid -ErrorAction SilentlyContinue
if ($null -eq $argus -or $argus.SessionId -ne $mySession) { exit 0 }
if ($argus.Name -notin @('argus-admin', 'argus')) {
    [Console]::Error.WriteLine("unexpected owner process '$($argus.Name)' (PID $otherPid)")
    exit 1
}

$exePath = $null
try { $exePath = $argus.Path } catch {}
if ([string]::IsNullOrWhiteSpace($exePath)) {
    [Console]::Error.WriteLine("cannot read executable path for $($argus.Name) (PID $otherPid); check elevation level")
    exit 1
}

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
    Stop-Process -Id $argus.Id -Force -ErrorAction Stop
} catch {
    [Console]::Error.WriteLine("failed to stop $($argus.Name) (PID $($argus.Id)): $($_.Exception.Message)")
    exit 1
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
