# Show the Windows 11 touch keyboard (no-op when it is already open).
# Needs TabTip.exe (the touch keyboard COM server): prints "start-tabtip" when
# UIHostNoLaunch is not registered yet, and the plugin launches TabTip.
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class DeskGlazeTouchKeyboard {
    [ComImport, Guid("4ce576fa-83dc-4f88-951c-9d0782b4e376")]
    private class UIHostNoLaunch {}

    [ComImport, Guid("37c994e7-432b-4834-a2f7-dce1f13b834b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface ITipInvocation { void Toggle(IntPtr hwnd); }

    [ComImport, Guid("d5120aa3-46ba-44c5-822d-ca8092c1fc72")]
    private class FrameworkInputPane {}

    [ComImport, Guid("5752238b-24f0-495a-82f1-2fd593056796"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IFrameworkInputPane {
        int Advise([MarshalAs(UnmanagedType.IUnknown)] object pWindow, [MarshalAs(UnmanagedType.IUnknown)] object pHandler, out int pdwCookie);
        int AdviseWithHWND(IntPtr hwnd, [MarshalAs(UnmanagedType.IUnknown)] object pHandler, out int pdwCookie);
        int Unadvise(int pdwCookie);
        [PreserveSig] int Location(out RECT rc);
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct RECT { public int Left, Top, Right, Bottom; }

    [DllImport("user32.dll")]
    private static extern IntPtr GetDesktopWindow();

    private static bool IsOpen() {
        var pane = (IFrameworkInputPane)new FrameworkInputPane();
        try {
            RECT rc;
            int hr = pane.Location(out rc);
            if (hr != 0) throw new COMException("Location failed: 0x" + hr.ToString("X8"), hr);
            return rc.Right > rc.Left && rc.Bottom > rc.Top;
        } finally {
            Marshal.ReleaseComObject(pane);
        }
    }

    public static int Show() {
        if (IsOpen()) return 1;
        UIHostNoLaunch host = null;
        try {
            host = new UIHostNoLaunch();
            ((ITipInvocation)host).Toggle(GetDesktopWindow());
            return 0;
        } catch (COMException e) {
            if (e.HResult == unchecked((int)0x80040154)) return 2;
            throw;
        } finally {
            if (host != null) Marshal.ReleaseComObject(host);
        }
    }
}
'@
if ([DeskGlazeTouchKeyboard]::Show() -eq 2) { Write-Output 'start-tabtip' }
