param(
    [double]$Factor = 2,
    [double]$Hold = 1,
    [int]$Sens = 1,
    [int]$Seconds = 30,
    [switch]$Test,
    [switch]$Restore
)

# BigCursorWatch for the DeskGlaze "find-pointer" plugin.
# Runs one detection cycle (-Seconds), restores the user's cursor scheme with
# -Restore, or previews the enlargement with -Test. During a cycle it polls the
# pointer, enlarges the cursor roles with SetSystemCursor() after a shake, and
# always puts the user's scheme back with SystemParametersInfo(SPI_SETCURSORS)
# before exiting. Nothing is downloaded, written to disk, or sent anywhere.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$code = @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using Microsoft.Win32;

public static class DeskGlazeBigCursor
{
    const uint IMAGE_CURSOR = 2;
    const uint LR_LOADFROMFILE = 0x0010;
    const uint SPI_SETCURSORS = 0x0057;
    const uint SPIF_SENDCHANGE = 0x0002;

    [StructLayout(LayoutKind.Sequential)]
    struct POINT { public int X; public int Y; }

    [DllImport("user32.dll")]
    static extern bool GetCursorPos(out POINT p);
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr LoadImageW(IntPtr hInst, string name, uint type, int cx, int cy, uint flags);
    [DllImport("user32.dll", SetLastError = true)]
    static extern IntPtr LoadCursor(IntPtr hInst, IntPtr name);
    [DllImport("user32.dll", SetLastError = true)]
    static extern IntPtr CopyImage(IntPtr h, uint type, int cx, int cy, uint flags);
    [DllImport("user32.dll", SetLastError = true)]
    static extern bool SetSystemCursor(IntPtr hcur, uint id);
    [DllImport("user32.dll", SetLastError = true)]
    static extern bool SystemParametersInfo(uint action, uint param, IntPtr vparam, uint winini);
    [DllImport("user32.dll")]
    static extern int GetSystemMetrics(int index);
    [DllImport("user32.dll")]
    static extern bool DestroyCursor(IntPtr h);
    [DllImport("psapi.dll")]
    static extern bool EmptyWorkingSet(IntPtr hProcess);

    // PowerShell loads the .NET runtime and compiler pages that are never
    // touched again while polling. Ask Windows to page them out so the idle
    // helper only keeps a few MB resident.
    static void Trim()
    {
        try { EmptyWorkingSet(Process.GetCurrentProcess().Handle); } catch { }
    }

    // Standard cursor roles that are static images. The two animated busy
    // cursors (Wait, AppStarting) are left alone.
    static readonly uint[] Ids = { 32512, 32513, 32515, 32516, 32642, 32643, 32644, 32645, 32646, 32648, 32649, 32651 };
    static readonly string[] Names = { "Arrow", "IBeam", "Crosshair", "UpArrow", "SizeNWSE", "SizeNESW", "SizeWE", "SizeNS", "SizeAll", "No", "Hand", "Help" };
    const int SM_CXCURSOR = 13;
    const int MAX_ENLARGE_MS = 3000;

    public static void RestoreCursors()
    {
        SystemParametersInfo(SPI_SETCURSORS, 0, IntPtr.Zero, SPIF_SENDCHANGE);
    }

    static int Enlarge(int baseSize, double factor)
    {
        int size = (int)Math.Round(baseSize * factor);
        if (size > 256) size = 256;
        if (size <= baseSize) return 0;
        int applied = 0;
        for (int i = 0; i < Ids.Length; i++)
        {
            IntPtr h = IntPtr.Zero;
            try
            {
                string path = Registry.GetValue(@"HKEY_CURRENT_USER\Control Panel\Cursors", Names[i], null) as string;
                if (!string.IsNullOrEmpty(path))
                {
                    path = Environment.ExpandEnvironmentVariables(path.Trim());
                    if (File.Exists(path))
                        h = LoadImageW(IntPtr.Zero, path, IMAGE_CURSOR, size, size, LR_LOADFROMFILE);
                }
                if (h == IntPtr.Zero)
                {
                    // Empty registry value: the scheme uses the stock cursor of
                    // that role. CopyImage scales it and its hotspot.
                    IntPtr shared = LoadCursor(IntPtr.Zero, (IntPtr)(int)Ids[i]);
                    if (shared != IntPtr.Zero)
                        h = CopyImage(shared, IMAGE_CURSOR, size, size, 0);
                }
                if (h == IntPtr.Zero) continue;
                if (SetSystemCursor(h, Ids[i]))
                {
                    applied++;
                    h = IntPtr.Zero;
                }
            }
            catch { }
            finally
            {
                if (h != IntPtr.Zero) DestroyCursor(h);
            }
        }
        return applied;
    }

    static int BaseSize()
    {
        int b = GetSystemMetrics(SM_CXCURSOR);
        return b > 0 ? b : 32;
    }

    public static string Run(double factor, double holdSec, int sens, int seconds)
    {
        int baseSize = BaseSize();
        int holdMs = (int)Math.Round(holdSec * 1000.0);
        if (holdMs < 100) holdMs = 100;
        int step = sens >= 2 ? 9 : (sens <= 0 ? 20 : 14);
        int need = sens >= 2 ? 3 : (sens <= 0 ? 5 : 4);
        int window = sens >= 2 ? 900 : (sens <= 0 ? 1000 : 800);

        RestoreCursors();
        Stopwatch sw = Stopwatch.StartNew();
        long deadline = (long)Math.Max(1, seconds) * 1000L;
        int triggers = 0;
        bool big = false;
        long bigStart = 0, lastMove = 0, cooldownUntil = 0;
        POINT p;
        if (!GetCursorPos(out p)) p = new POINT();
        int anchorX = p.X, anchorY = p.Y, lastX = p.X, lastY = p.Y;
        int ax = 0, dir = 0;
        long lastTrim = 0;
        Queue<long> flips = new Queue<long>();
        while (sw.ElapsedMilliseconds < deadline)
        {
            if (lastTrim == 0 || sw.ElapsedMilliseconds - lastTrim >= 15000)
            {
                Trim();
                lastTrim = sw.ElapsedMilliseconds;
            }
            Thread.Sleep(15);
            POINT c;
            if (!GetCursorPos(out c)) continue;
            long now = sw.ElapsedMilliseconds;
            if (big)
            {
                if (c.X != lastX || c.Y != lastY) { lastMove = now; lastX = c.X; lastY = c.Y; }
                if (now - lastMove >= holdMs || now - bigStart >= MAX_ENLARGE_MS)
                {
                    RestoreCursors();
                    big = false;
                    cooldownUntil = now + 300;
                    ax = 0; dir = 0; flips.Clear();
                    anchorX = c.X; anchorY = c.Y;
                }
                continue;
            }
            if (now < cooldownUntil) { anchorX = c.X; anchorY = c.Y; lastX = c.X; lastY = c.Y; continue; }
            int dx = c.X - anchorX, dy = c.Y - anchorY;
            int adx = Math.Abs(dx), ady = Math.Abs(dy);
            if (adx < step && ady < step) continue;
            int axis = adx >= ady ? 1 : 2;
            int d = axis == 1 ? Math.Sign(dx) : Math.Sign(dy);
            if (d == 0) continue;
            if (axis != ax || dir == 0)
            {
                ax = axis; dir = d; anchorX = c.X; anchorY = c.Y; flips.Clear();
                continue;
            }
            if (d == dir) { anchorX = c.X; anchorY = c.Y; continue; }
            dir = d; anchorX = c.X; anchorY = c.Y;
            flips.Enqueue(now);
            while (flips.Count > 0 && now - flips.Peek() > window) flips.Dequeue();
            if (flips.Count >= need)
            {
                int applied = Enlarge(baseSize, factor);
                if (applied > 0)
                {
                    triggers++;
                    big = true; bigStart = now; lastMove = now; lastX = c.X; lastY = c.Y;
                    flips.Clear(); ax = 0; dir = 0;
                }
                else
                {
                    cooldownUntil = now + 400;
                    flips.Clear(); ax = 0; dir = 0;
                }
            }
        }
        if (big) RestoreCursors();
        return "{\"triggers\":" + triggers + ",\"ms\":" + sw.ElapsedMilliseconds + "}";
    }

    public static string TestRun(double factor, double holdSec)
    {
        int baseSize = BaseSize();
        int holdMs = (int)Math.Round(holdSec * 1000.0);
        if (holdMs < 100) holdMs = 100;
        RestoreCursors();
        int applied = Enlarge(baseSize, factor);
        if (applied > 0)
        {
            Stopwatch sw = Stopwatch.StartNew();
            POINT last;
            if (!GetCursorPos(out last)) last = new POINT();
            long lastMove = 0;
            while (sw.ElapsedMilliseconds < MAX_ENLARGE_MS)
            {
                Thread.Sleep(15);
                POINT c;
                if (!GetCursorPos(out c)) continue;
                long now = sw.ElapsedMilliseconds;
                if (c.X != last.X || c.Y != last.Y) { lastMove = now; last.X = c.X; last.Y = c.Y; }
                if (now - lastMove >= holdMs) break;
            }
            RestoreCursors();
        }
        return "{\"applied\":" + applied + "}";
    }
}
'@

Add-Type -TypeDefinition $code -Language CSharp

if ($Restore) {
    [DeskGlazeBigCursor]::RestoreCursors()
    Write-Output '{"restored":true}'
    exit 0
}
if ($Test) {
    Write-Output ([DeskGlazeBigCursor]::TestRun($Factor, $Hold))
    exit 0
}
Write-Output ([DeskGlazeBigCursor]::Run($Factor, $Hold, $Sens, $Seconds))
