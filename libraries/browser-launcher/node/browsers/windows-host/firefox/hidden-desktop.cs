using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

/// <summary>Starts a program on a desktop that nobody sees, because Firefox without a window does not draw with the graphics card.</summary>
public static class HiddenDesktop
{
    const uint AllAccess = 0x10000000;
    const uint AccessListAndIntegrityLabel = 0x4 | 0x10;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct StartupInfo
    {
        public int Size;
        public string Reserved;
        public string Desktop;
        public string Title;
        public int X, Y, Width, Height, Columns, Rows, Fill, Flags;
        public short ShowWindow, ReservedSize;
        public IntPtr ReservedBytes, Input, Output, Error;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct ProcessInformation
    {
        public IntPtr Process, Thread;
        public int ProcessId, ThreadId;
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr CreateDesktopW(string name, IntPtr device, IntPtr mode, int flags, uint access, IntPtr security);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool CreateProcessW(string program, StringBuilder commandLine, IntPtr processSecurity, IntPtr threadSecurity, bool inherit, uint flags, IntPtr environment, string folder, ref StartupInfo startup, out ProcessInformation information);

    [DllImport("user32.dll", SetLastError = true)]
    static extern IntPtr GetThreadDesktop(int threadId);

    [DllImport("kernel32.dll")]
    static extern int GetCurrentThreadId();

    [DllImport("user32.dll", SetLastError = true)]
    static extern bool GetUserObjectSecurity(IntPtr handle, ref uint parts, byte[] descriptor, int length, out int needed);

    [DllImport("user32.dll", SetLastError = true)]
    static extern bool SetUserObjectSecurity(IntPtr handle, ref uint parts, byte[] descriptor);

    [DllImport("kernel32.dll")]
    static extern bool CloseHandle(IntPtr handle);

    static void AllowWhatTheNormalDesktopAllows(IntPtr desktop)
    {
        var parts = AccessListAndIntegrityLabel;
        var normal = GetThreadDesktop(GetCurrentThreadId());
        GetUserObjectSecurity(normal, ref parts, null, 0, out var length);
        var descriptor = new byte[length];
        if (!GetUserObjectSecurity(normal, ref parts, descriptor, length, out _) || !SetUserObjectSecurity(desktop, ref parts, descriptor))
        {
            throw new Win32Exception();
        }
    }

    public static Process Start(string desktop, string program, string arguments)
    {
        var handle = CreateDesktopW(desktop, IntPtr.Zero, IntPtr.Zero, 0, AllAccess, IntPtr.Zero);
        if (handle == IntPtr.Zero)
        {
            throw new Win32Exception();
        }
        AllowWhatTheNormalDesktopAllows(handle);
        var startup = new StartupInfo { Desktop = @"WinSta0\" + desktop };
        startup.Size = Marshal.SizeOf(startup);
        var commandLine = new StringBuilder("\"" + program + "\" " + arguments);
        if (!CreateProcessW(program, commandLine, IntPtr.Zero, IntPtr.Zero, false, 0, IntPtr.Zero, null, ref startup, out var information))
        {
            throw new Win32Exception();
        }
        var running = Process.GetProcessById(information.ProcessId);
        _ = running.Handle;
        CloseHandle(information.Thread);
        CloseHandle(information.Process);
        return running;
    }
}
