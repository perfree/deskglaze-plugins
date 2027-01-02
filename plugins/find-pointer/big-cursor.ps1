param(
    [double]$Factor = 3,
    [double]$Hold = 1,
    [int]$Sens = 1,
    [int]$Seconds = 40,
    [string]$Event = '',
    [int]$Glow = 1,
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
    [DllImport("gdi32.dll")]
    static extern IntPtr CreateCompatibleDC(IntPtr hdc);
    [DllImport("gdi32.dll")]
    static extern bool DeleteDC(IntPtr hdc);
    [DllImport("gdi32.dll")]
    static extern IntPtr SelectObject(IntPtr hdc, IntPtr obj);
    [DllImport("gdi32.dll")]
    static extern IntPtr CreateDIBSection(IntPtr hdc, ref BITMAPINFO pbmi, uint usage, out IntPtr bits, IntPtr hSection, uint offset);
    [DllImport("gdi32.dll")]
    static extern IntPtr CreateBitmap(int w, int h, uint planes, uint bitCount, IntPtr bits);
    [DllImport("user32.dll")]
    static extern bool DrawIconEx(IntPtr hdc, int x, int y, IntPtr hIcon, int cx, int cy, uint step, IntPtr hbrFlicker, uint flags);
    [DllImport("user32.dll")]
    static extern IntPtr CreateIconIndirect(ref ICONINFO info);

    [StructLayout(LayoutKind.Sequential)]
    struct ICONINFO { public bool fIcon; public int xHotspot; public int yHotspot; public IntPtr hbmMask; public IntPtr hbmColor; }
    [StructLayout(LayoutKind.Sequential)]
    struct BITMAP { public int bmType; public int bmWidth; public int bmHeight; public int bmWidthBytes; public ushort bmPlanes; public ushort bmBitsPixel; public IntPtr bmBits; }
    [StructLayout(LayoutKind.Sequential)]
    struct BITMAPINFOHEADER { public uint biSize; public int biWidth; public int biHeight; public ushort biPlanes; public ushort biBitCount; public uint biCompression; public uint biSizeImage; public int biXPelsPerMeter; public int biYPelsPerMeter; public uint biClrUsed; public uint biClrImportant; }
    [StructLayout(LayoutKind.Sequential)]
    struct BITMAPINFO { public BITMAPINFOHEADER bmiHeader; public uint bmiColors0; }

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

    static void RestoreCursors()
    {
        SystemParametersInfo(SPI_SETCURSORS, 0, IntPtr.Zero, SPIF_SENDCHANGE);
    }

    // Session-wide lock for cursor ownership. Only the holder may enlarge or
    // restore the system cursors, so a preview and a monitoring cycle never
    // stack their enlargements or cut each other's hold short. It is kept
    // while the pointer is enlarged, so the next Enlarge() always measures
    // the user's real cursor, never another operation's temporary one.
    const string LOCK_NAME = @"Local\DeskGlazeFindPointerCursor";

    static Mutex OpenLock()
    {
        try { return new Mutex(false, LOCK_NAME); }
        catch { return null; }
    }

    static bool AcquireLock(Mutex m, int timeoutMs)
    {
        if (m == null) return true;
        try { return m.WaitOne(timeoutMs, false); }
        catch (AbandonedMutexException) { return true; }
        catch { return false; }
    }

    static void ReleaseLock(Mutex m)
    {
        if (m == null) return;
        try { m.ReleaseMutex(); } catch { }
    }

    // Manual restore (-Restore): waits briefly for a preview or a monitoring
    // hold to end, then puts the user's scheme back.
    public static void Restore()
    {
        Mutex cursorLock = OpenLock();
        bool got = AcquireLock(cursorLock, 3000);
        try { RestoreCursors(); }
        finally { if (got) ReleaseLock(cursorLock); }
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

    // Rim thickness around an enlarged pointer of `size` pixels: a bright band
    // hugging the shape and a thin black edge outside it, so the pointer stays
    // visible on both light and dark backgrounds.
    static void RimMetrics(int size, out int band, out int edge, out int pad)
    {
        band = Math.Max(3, (int)Math.Round(size * 0.06));
        edge = Math.Max(2, (int)Math.Round(band / 2.0));
        pad = band + edge + 1;
    }

    // Distance (in pixels) from each pixel to the nearest opaque pixel, by a
    // two-pass chamfer transform, then paint the rim underneath the shape.
    // Pixels are premultiplied BGRA so the icon blends like a normal cursor.
    static byte[] AddRim(byte[] px, int canvas, int band, int edge)
    {
        int n = canvas * canvas;
        float[] d = new float[n];
        for (int i = 0; i < n; i++) d[i] = px[i * 4 + 3] >= 64 ? 0f : 1e6f;
        const float D2 = 1.4142f;
        for (int y = 0; y < canvas; y++)
        {
            for (int x = 0; x < canvas; x++)
            {
                int i = y * canvas + x;
                float v = d[i];
                if (v == 0f) continue;
                if (x > 0) v = Math.Min(v, d[i - 1] + 1f);
                if (y > 0)
                {
                    v = Math.Min(v, d[i - canvas] + 1f);
                    if (x > 0) v = Math.Min(v, d[i - canvas - 1] + D2);
                    if (x < canvas - 1) v = Math.Min(v, d[i - canvas + 1] + D2);
                }
                d[i] = v;
            }
        }
        for (int y = canvas - 1; y >= 0; y--)
        {
            for (int x = canvas - 1; x >= 0; x--)
            {
                int i = y * canvas + x;
                float v = d[i];
                if (v == 0f) continue;
                if (x < canvas - 1) v = Math.Min(v, d[i + 1] + 1f);
                if (y < canvas - 1)
                {
                    v = Math.Min(v, d[i + canvas] + 1f);
                    if (x < canvas - 1) v = Math.Min(v, d[i + canvas + 1] + D2);
                    if (x > 0) v = Math.Min(v, d[i + canvas - 1] + D2);
                }
                d[i] = v;
            }
        }
        // Amber #FFC400 for the bright band; the outer edge stays black.
        const float RR = 1f, RG = 196f / 255f, RB = 0f;
        float lim = band + edge;
        byte[] outPx = new byte[n * 4];
        for (int i = 0; i < n; i++)
        {
            float dist = d[i];
            float srcA = px[i * 4 + 3] / 255f;
            float bgA = 0f, bgR = 0f, bgG = 0f, bgB = 0f;
            if (dist <= band) { bgA = 1f; bgR = RR; bgG = RG; bgB = RB; }
            else if (dist <= lim) { bgA = 1f; }
            float keep = 1f - srcA;
            float oa = srcA + bgA * keep;
            float ob = px[i * 4] / 255f + bgB * keep;
            float og = px[i * 4 + 1] / 255f + bgG * keep;
            float or = px[i * 4 + 2] / 255f + bgR * keep;
            outPx[i * 4] = (byte)Math.Min(255f, ob * 255f + 0.5f);
            outPx[i * 4 + 1] = (byte)Math.Min(255f, og * 255f + 0.5f);
            outPx[i * 4 + 2] = (byte)Math.Min(255f, or * 255f + 0.5f);
            outPx[i * 4 + 3] = (byte)Math.Min(255f, oa * 255f + 0.5f);
        }
        return outPx;
    }

    static byte[] RenderOn(IntPtr hcur, int size, int canvas, int offset, int fill)
    {
        BITMAPINFO bi = new BITMAPINFO();
        bi.bmiHeader.biSize = (uint)Marshal.SizeOf(typeof(BITMAPINFOHEADER));
        bi.bmiHeader.biWidth = canvas;
        bi.bmiHeader.biHeight = -canvas;
        bi.bmiHeader.biPlanes = 1;
        bi.bmiHeader.biBitCount = 32;
        IntPtr bits;
        IntPtr dib = CreateDIBSection(IntPtr.Zero, ref bi, 0, out bits, IntPtr.Zero, 0);
        if (dib == IntPtr.Zero) return null;
        for (int i = 0; i < canvas * canvas; i++) Marshal.WriteInt32(bits, i * 4, fill);
        IntPtr dc = CreateCompatibleDC(IntPtr.Zero);
        if (dc == IntPtr.Zero) { DeleteObject(dib); return null; }
        IntPtr old = SelectObject(dc, dib);
        bool drawn = DrawIconEx(dc, offset, offset, hcur, size, size, 0, IntPtr.Zero, 3);
        SelectObject(dc, old);
        DeleteDC(dc);
        byte[] buf = null;
        if (drawn)
        {
            buf = new byte[canvas * canvas * 4];
            Marshal.Copy(bits, buf, 0, buf.Length);
        }
        DeleteObject(dib);
        return buf;
    }

    // Draws the cursor over black and over white, then recovers premultiplied
    // BGRA pixels. This works for alpha-blended scheme cursors and monochrome
    // stock cursors (AND/XOR mask) alike.
    static byte[] RenderCursor(IntPtr hcur, int size, int canvas, int offset)
    {
        byte[] black = RenderOn(hcur, size, canvas, offset, 0);
        byte[] white = RenderOn(hcur, size, canvas, offset, unchecked((int)0xFFFFFFFF));
        if (black == null || white == null) return null;
        byte[] px = new byte[canvas * canvas * 4];
        for (int i = 0; i < canvas * canvas; i++)
        {
            int o = i * 4;
            float diff = ((white[o] - black[o]) + (white[o + 1] - black[o + 1]) + (white[o + 2] - black[o + 2])) / 3f;
            if (diff < 0f) diff = 0f;
            if (diff > 255f) diff = 255f;
            px[o] = black[o];
            px[o + 1] = black[o + 1];
            px[o + 2] = black[o + 2];
            px[o + 3] = (byte)Math.Max(0f, Math.Min(255f, 255f - diff + 0.5f));
        }
        return px;
    }

    // Builds the rimmed version of an already enlarged cursor. The canvas grows
    // by `pad` on every side and the hotspot moves with it, so the pointer tip
    // stays exactly under the same screen pixel.
    static IntPtr Rimmed(IntPtr hcur, int size)
    {
        int band, edge, pad;
        RimMetrics(size, out band, out edge, out pad);
        int canvas = size + 2 * pad;
        if (canvas > 256) return IntPtr.Zero;
        byte[] px = RenderCursor(hcur, size, canvas, pad);
        if (px == null) return IntPtr.Zero;
        byte[] styled = AddRim(px, canvas, band, edge);
        BITMAPINFO bi = new BITMAPINFO();
        bi.bmiHeader.biSize = (uint)Marshal.SizeOf(typeof(BITMAPINFOHEADER));
        bi.bmiHeader.biWidth = canvas;
        bi.bmiHeader.biHeight = -canvas;
        bi.bmiHeader.biPlanes = 1;
        bi.bmiHeader.biBitCount = 32;
        IntPtr bits;
        IntPtr dib = CreateDIBSection(IntPtr.Zero, ref bi, 0, out bits, IntPtr.Zero, 0);
        if (dib == IntPtr.Zero) return IntPtr.Zero;
        Marshal.Copy(styled, 0, bits, styled.Length);
        IntPtr mask = CreateBitmap(canvas, canvas, 1, 1, IntPtr.Zero);
        ICONINFO srcIi;
        IntPtr icon = IntPtr.Zero;
        if (mask != IntPtr.Zero && GetIconInfo(hcur, out srcIi))
        {
            if (srcIi.hbmColor != IntPtr.Zero) DeleteObject(srcIi.hbmColor);
            if (srcIi.hbmMask != IntPtr.Zero) DeleteObject(srcIi.hbmMask);
            ICONINFO oi = new ICONINFO();
            oi.fIcon = false;
            oi.xHotspot = srcIi.xHotspot + pad;
            oi.yHotspot = srcIi.yHotspot + pad;
            oi.hbmMask = mask;
            oi.hbmColor = dib;
            icon = CreateIconIndirect(ref oi);
        }
        if (mask != IntPtr.Zero) DeleteObject(mask);
        DeleteObject(dib);
        return icon;
    }

    static int Enlarge(double factor, int glow)
    {
        // Scale from the user's configured pointer size (SM_CXCURSOR, or the
        // scheme's CursorBaseSize when the pointer is set larger), so custom or
        // accessibility pointers are not made smaller.
        int baseSize = BaseSize();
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
                int target = size;
                bool rim = glow > 0;
                if (rim)
                {
                    int band, edge, pad;
                    RimMetrics(size, out band, out edge, out pad);
                    while (size + 2 * pad > 256 && size - 2 > natural)
                    {
                        size -= 2;
                        RimMetrics(size, out band, out edge, out pad);
                    }
                    // The rim does not fit even after shrinking a little: drop
                    // the rim only and keep the full enlargement target.
                    if (size + 2 * pad > 256)
                    {
                        rim = false;
                        size = target;
                    }
                }
                // Never shrink a cursor that is already larger than the target.
                if (size <= natural) continue;
                h = CopyImage(src, IMAGE_CURSOR, size, size, 0);
                if (h == IntPtr.Zero) continue;
                if (rim)
                {
                    IntPtr styled = Rimmed(h, size);
                    if (styled != IntPtr.Zero)
                    {
                        DestroyCursor(h);
                        h = styled;
                    }
                }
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
        try
        {
            object v = Registry.GetValue(@"HKEY_CURRENT_USER\Control Panel\Cursors", "CursorBaseSize", null);
            if (v is int && (int)v > b) b = (int)v;
        }
        catch { }
        return b > 0 ? b : 32;
    }

    public static string Run(double factor, double holdSec, int sens, int seconds, string eventName, int glow)
    {
        int holdMs = (int)Math.Round(holdSec * 1000.0);
        if (holdMs < 100) holdMs = 100;
        int step = sens >= 2 ? 9 : (sens <= 0 ? 20 : 14);
        int need = sens >= 2 ? 3 : (sens <= 0 ? 5 : 4);
        int window = sens >= 2 ? 900 : (sens <= 0 ? 1000 : 800);

        Mutex cursorLock = OpenLock();
        bool owns = false;
        // Recover from an earlier interrupted run, unless a preview or another
        // cycle currently owns the cursors.
        if (AcquireLock(cursorLock, 0))
        {
            RestoreCursors();
            ReleaseLock(cursorLock);
        }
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
            long now = sw.ElapsedMilliseconds;
            POINT c;
            bool have = GetCursorPos(out c);
            if (big)
            {
                // The hold timer only advances on real movement, but the
                // maximum is checked even when sampling fails (lock screen,
                // secure desktop), so the pointer is restored on time.
                if (have && (c.X != lastX || c.Y != lastY)) { lastMove = now; lastX = c.X; lastY = c.Y; }
                if ((have && now - lastMove >= holdMs) || now - bigStart >= MAX_ENLARGE_MS)
                {
                    RestoreCursors();
                    big = false;
                    if (owns) { ReleaseLock(cursorLock); owns = false; }
                    cooldownUntil = now + 300;
                    ax = 0; dir = 0; flips.Clear();
                    if (have) { anchorX = c.X; anchorY = c.Y; }
                }
                continue;
            }
            if (!have) continue;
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
                int applied = 0;
                // A preview or another holder may own the cursors right now;
                // skip this shake instead of racing it. Ownership is kept for
                // the whole enlarged period and released on restore.
                if (AcquireLock(cursorLock, 0))
                {
                    applied = Enlarge(factor, glow);
                    if (applied > 0) owns = true;
                    else ReleaseLock(cursorLock);
                }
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
        if (owns) ReleaseLock(cursorLock);
        return "{\"triggers\":" + triggers + ",\"ms\":" + sw.ElapsedMilliseconds + "}";
    }

    public static string TestRun(double factor, double holdSec, int glow)
    {
        int holdMs = (int)Math.Round(holdSec * 1000.0);
        if (holdMs < 100) holdMs = 100;
        Mutex cursorLock = OpenLock();
        // Wait for a running monitoring enlargement (at most MAX_ENLARGE_MS)
        // so a preview never scales on top of it or cuts its hold short.
        if (!AcquireLock(cursorLock, MAX_ENLARGE_MS + 500))
            return "{\"applied\":0,\"busy\":true}";
        int applied = 0;
        try
        {
            RestoreCursors();
            applied = Enlarge(factor, glow);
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
        }
        finally { ReleaseLock(cursorLock); }
        return "{\"applied\":" + applied + "}";
    }
}
'@

Add-Type -TypeDefinition $code -Language CSharp

if ($Restore) {
    [DeskGlazeBigCursor]::Restore()
    Write-Output '{"restored":true}'
    exit 0
}
if ($Test) {
    Write-Output ([DeskGlazeBigCursor]::TestRun($Factor, $Hold, $Glow))
    exit 0
}
Write-Output ([DeskGlazeBigCursor]::Run($Factor, $Hold, $Sens, $Seconds, $Event, $Glow))
