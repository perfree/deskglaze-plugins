param(
    [double]$Factor = 2,
    [double]$Hold = 1,
    [int]$Sens = 1,
    [int]$Seconds = 40,
    [string]$Event = '',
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
    [DllImport("user32.dll")]
    static extern bool GetIconInfo(IntPtr hIcon, out ICONINFO info);
    [DllImport("gdi32.dll")]
    static extern int GetObject(IntPtr h, int c, out BITMAP bm);
    [DllImport("gdi32.dll")]
    static extern bool DeleteObject(IntPtr h);

    [StructLayout(LayoutKind.Sequential)]
    struct ICONINFO { public bool fIcon; public int xHotspot; public int yHotspot; public IntPtr hbmMask; public IntPtr hbmColor; }
    [StructLayout(LayoutKind.Sequential)]
    struct CURSORINFO { public int cbSize; public int flags; public IntPtr hCursor; public int x; public int y; }
    [StructLayout(LayoutKind.Sequential)]
    struct BITMAP { public int bmType; public int bmWidth; public int bmHeight; public int bmWidthBytes; public ushort bmPlanes; public ushort bmBitsPixel; public IntPtr bmBits; }
    [DllImport("user32.dll")]
    static extern bool GetCursorInfo(ref CURSORINFO info);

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

    // Width of the bitmap behind a cursor handle, so each role is scaled
    // from the size it really has (custom schemes may use larger cursors than
    // the nominal SM_CXCURSOR).
    static int CursorWidth(IntPtr hcur)
    {
        ICONINFO ii;
        if (!GetIconInfo(hcur, out ii)) return 0;
        int width = 0;
        try
        {
            BITMAP bm;
            if (ii.hbmColor != IntPtr.Zero && GetObject(ii.hbmColor, Marshal.SizeOf(typeof(BITMAP)), out bm) > 0 && bm.bmWidth > width)
                width = bm.bmWidth;
            if (ii.hbmMask != IntPtr.Zero && GetObject(ii.hbmMask, Marshal.SizeOf(typeof(BITMAP)), out bm) > 0 && bm.bmWidth > width)
                width = bm.bmWidth;
        }
        finally
        {
            if (ii.hbmColor != IntPtr.Zero) DeleteObject(ii.hbmColor);
            if (ii.hbmMask != IntPtr.Zero) DeleteObject(ii.hbmMask);
        }
        return width;
    }

    static int LiveCursorWidth()
    {
        try
        {
            CURSORINFO ci = new CURSORINFO();
            ci.cbSize = Marshal.SizeOf(typeof(CURSORINFO));
            if (!GetCursorInfo(ref ci) || ci.hCursor == IntPtr.Zero) return 0;
            return CursorWidth(ci.hCursor);
        }
        catch { return 0; }
    }

    static int Enlarge(double factor)
    {
        // Nominal metric plus the pointer actually on screen right now, so a
        // custom or accessibility pointer bigger than 32 px is scaled up from
        // its real size instead of being made smaller.
        int baseSize = BaseSize();
        int live = LiveCursorWidth();
        if (live > baseSize) baseSize = live;
        int applied = 0;
        for (int i = 0; i < Ids.Length; i++)
        {
            IntPtr src = IntPtr.Zero, h = IntPtr.Zero;
            try
            {
                string path = Registry.GetValue(@"HKEY_CURRENT_USER\Control Panel\Cursors", Names[i], null) as string;
                if (!string.IsNullOrEmpty(path))
                {
                    path = Environment.ExpandEnvironmentVariables(path.Trim());
                    if (File.Exists(path))
                        src = LoadImageW(IntPtr.Zero, path, IMAGE_CURSOR, baseSize, baseSize, LR_LOADFROMFILE);
                }
                if (src == IntPtr.Zero)
                {
                    // Empty registry value: the scheme uses the stock cursor of
                    // that role. CopyImage scales it and its hotspot.
                    IntPtr shared = LoadCursor(IntPtr.Zero, (IntPtr)(int)Ids[i]);
                    if (shared != IntPtr.Zero)
                        src = CopyImage(shared, IMAGE_CURSOR, baseSize, baseSize, 0);
                }
                if (src == IntPtr.Zero) continue;
                int natural = CursorWidth(src);
                if (natural < baseSize) natural = baseSize;
                int size = (int)Math.Round(natural * factor);
                if (size > 256) size = 256;
                // Never shrink a cursor that is already larger than the target.
                if (size <= natural) continue;
                h = CopyImage(src, IMAGE_CURSOR, size, size, 0);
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
                if (src != IntPtr.Zero) DestroyCursor(src);
            }
        }
        return applied;
    }

    static int BaseSize()
    {
        int b = GetSystemMetrics(SM_CXCURSOR);
        return b > 0 ? b : 32;
    }

    public static string Run(double factor, double holdSec, int sens, int seconds, string eventName)
    {
        int holdMs = (int)Math.Round(holdSec * 1000.0);
        if (holdMs < 100) holdMs = 100;
        int step = sens >= 2 ? 9 : (sens <= 0 ? 20 : 14);
        int need = sens >= 2 ? 3 : (sens <= 0 ? 5 : 4);
        int window = sens >= 2 ? 900 : (sens <= 0 ? 1000 : 800);

        RestoreCursors();
        EventWaitHandle stopEvent = null;
        if (!string.IsNullOrEmpty(eventName))
        {
            try
            {
                stopEvent = new EventWaitHandle(false, EventResetMode.ManualReset, eventName);
                stopEvent.Reset();
            }
            catch { stopEvent = null; }
        }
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
        // Keep running while a detected enlargement is still showing, even
        // past the cycle deadline, so it is not cut short after ~15 ms.
        while (sw.ElapsedMilliseconds < deadline || big)
        {
            if (lastTrim == 0 || sw.ElapsedMilliseconds - lastTrim >= 15000)
            {
                Trim();
                lastTrim = sw.ElapsedMilliseconds;
            }
            if (stopEvent != null)
            {
                if (stopEvent.WaitOne(15)) break;
            }
            else Thread.Sleep(15);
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
            if (now >= deadline) continue;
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
                int applied = Enlarge(factor);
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
        int holdMs = (int)Math.Round(holdSec * 1000.0);
        if (holdMs < 100) holdMs = 100;
        RestoreCursors();
        int applied = Enlarge(factor);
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
Write-Output ([DeskGlazeBigCursor]::Run($Factor, $Hold, $Sens, $Seconds, $Event))
