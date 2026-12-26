// Starts a game and ends once it is over. Windows tells it about every program
// the game starts, so it sleeps nearly all the time. What to do is in the
// environment, see src/backend/running_game.ts.
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

static class Game
{
    const int QueryAndWait = 0x1000 | 0x100000, Query = 0x1000;
    const uint Suspended = 4, NewProcess = 6, Forever = 0xffffffff;
    // How long a program like Steam may take to start a game it was asked for
    const int AskedSeconds = 60;

    [StructLayout(LayoutKind.Sequential)]
    struct Startup
    {
        public int Size;
        public IntPtr Reserved, Desktop, Title;
        public int X, Y, Width, Height, Columns, Rows, Fill, Flags;
        public short Show, Reserved2Size;
        public IntPtr Reserved2, Input, Output, Error;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct Started { public IntPtr Process, Thread; public int Id, ThreadId; }
    [StructLayout(LayoutKind.Sequential)]
    struct Message { public IntPtr Window; public uint Kind; public IntPtr A, B; public uint Time; public int X, Y; }
    [StructLayout(LayoutKind.Sequential)]
    struct JobPort { public IntPtr Key, Port; }

    [DllImport("kernel32")] static extern IntPtr OpenProcess(int access, bool inherit, int id);
    [DllImport("kernel32")] static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32")] static extern IntPtr GetStdHandle(int which);
    [DllImport("kernel32")] static extern uint ResumeThread(IntPtr thread);
    [DllImport("kernel32")] static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);
    [DllImport("kernel32")] static extern bool GetExitCodeProcess(IntPtr process, out int code);
    [DllImport("kernel32")] static extern bool GetProcessTimes(IntPtr process, out long start, out long end, out long kernel, out long user);
    [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr process, int flags, StringBuilder path, ref int size);
    [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern int GetPackageFamilyName(IntPtr process, ref int size, StringBuilder name);
    [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CreateProcess(string program, StringBuilder command, IntPtr a, IntPtr b, bool inherit, uint flags, IntPtr environment, string folder, ref Startup startup, out Started started);
    [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr security, string name);
    [DllImport("kernel32")] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32")] static extern bool SetInformationJobObject(IntPtr job, int kind, ref JobPort value, int size);
    [DllImport("kernel32")] static extern bool SetInformationJobObject(IntPtr job, int kind, byte[] value, int size);
    [DllImport("kernel32")] static extern IntPtr CreateIoCompletionPort(IntPtr file, IntPtr port, IntPtr key, int threads);
    [DllImport("kernel32")] static extern bool GetQueuedCompletionStatus(IntPtr port, out uint message, out IntPtr key, out IntPtr id, uint milliseconds);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern IntPtr CreateWindowEx(int extra, string kind, string title, uint style, int x, int y, int width, int height, IntPtr parent, IntPtr menu, IntPtr instance, IntPtr value);
    [DllImport("user32")] static extern bool DestroyWindow(IntPtr window);
    [DllImport("user32")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32")] static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32")] static extern bool AllowSetForegroundWindow(int id);
    [DllImport("user32")] static extern int GetWindowThreadProcessId(IntPtr window, out int id);
    [DllImport("user32")] static extern void keybd_event(byte key, byte scan, int flags, IntPtr extra);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern bool PeekMessage(out Message message, IntPtr window, uint first, uint last, uint remove);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern IntPtr DispatchMessage(ref Message message);
    [DllImport("ntdll")] static extern int NtQueryInformationProcess(IntPtr process, int kind, IntPtr value, int size, out int needed);

    static readonly string mode = Take("MODE"), folder = Take("FOLDER"), program = Take("PROGRAM"), storeApp = Take("APP");
    static readonly long since = long.Parse(Take("SINCE"));

    static int Main()
    {
        if (mode == "run") return Run();
        if (mode == "end")
        {
            foreach (int id in Find())
            {
                try { Process.GetProcessById(id).Kill(); } catch { }
            }
            return 0;
        }
        while (Find().Count == 0) Thread.Sleep(1000);
        Console.WriteLine("started");
        BringToFront(Find());
        Follow();
        return 0;
    }

    // The game must not get these
    static string Take(string name)
    {
        string value = Environment.GetEnvironmentVariable("ZERO_GAME_" + name) ?? "";
        Environment.SetEnvironmentVariable("ZERO_GAME_" + name, null);
        return value;
    }

    static int Run()
    {
        Startup startup = new Startup();
        startup.Size = Marshal.SizeOf(startup);
        startup.Flags = 0x100;
        startup.Input = GetStdHandle(-10);
        startup.Output = GetStdHandle(-11);
        startup.Error = GetStdHandle(-12);
        HoldFront();
        Started first;
        if (!CreateProcess(null, new StringBuilder(Arguments()), IntPtr.Zero, IntPtr.Zero, true, Suspended, IntPtr.Zero, null, ref startup, out first))
        {
            Console.Error.WriteLine(new Win32Exception(Marshal.GetLastWin32Error()).Message);
            return 1;
        }

        // Everything it starts belongs to the same job, which reports to the port
        IntPtr port = CreateIoCompletionPort(new IntPtr(-1), IntPtr.Zero, IntPtr.Zero, 1);
        IntPtr job = CreateJobObject(IntPtr.Zero, null);
        JobPort jobPort = new JobPort { Key = job, Port = port };
        SetInformationJobObject(job, 7, ref jobPort, Marshal.SizeOf(jobPort));
        AssignProcessToJobObject(job, first.Process);
        // The command of a store ends with Zero, a game does not
        if (!IsGame(first.Process)) EndWithThis(first.Process);
        ResumeThread(first.Thread);

        List<IntPtr> running = new List<IntPtr> { first.Process };
        bool isAsked = false;
        for (;;)
        {
            uint message;
            IntPtr key, id;
            // Every start and end wakes this up, the time is only for a lost one
            while (GetQueuedCompletionStatus(port, out message, out key, out id, running.Count > 0 ? 5000u : 0))
            {
                if (message == NewProcess && id.ToInt32() != first.Id)
                {
                    IntPtr process = OpenProcess(QueryAndWait, false, id.ToInt32());
                    if (process != IntPtr.Zero)
                    {
                        if (IsGame(process))
                        {
                            running.Add(process);
                            isAsked = false;
                        }
                        else
                        {
                            if (IsRequest(process, id.ToInt32())) isAsked = true;
                            CloseHandle(process);
                        }
                    }
                }
                running.RemoveAll(HasEnded);
            }
            running.RemoveAll(HasEnded);
            if (running.Count > 0) continue;

            // Programs which something else started for the game
            if (Follow()) isAsked = false;
            else if (!isAsked) break;
            else
            {
                isAsked = false;
                for (int i = 0; i < AskedSeconds && Find().Count == 0; i++) Thread.Sleep(1000);
            }
        }

        int code;
        GetExitCodeProcess(first.Process, out code);
        return code;
    }

    // Windows only shows a new program in front if the one in front started it.
    // Zero is minimized by then, so this takes its place until the game opens.
    static void HoldFront()
    {
        ManualResetEvent isReady = new ManualResetEvent(false);
        Thread thread = new Thread(() =>
        {
            // A tool window without a size: it is not seen, nor in the taskbar
            IntPtr window = CreateWindowEx(0x80, "STATIC", "", 0x90000000, 0, 0, 0, 0, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);
            MoveToFront(window);
            // For a game that is started by its launcher or by a store
            AllowSetForegroundWindow(-1);
            isReady.Set();
            while (GetForegroundWindow() == window)
            {
                Message message;
                while (PeekMessage(out message, IntPtr.Zero, 0, 0, 1)) DispatchMessage(ref message);
                Thread.Sleep(100);
            }
            DestroyWindow(window);
        });
        thread.IsBackground = true;
        thread.Start();
        isReady.WaitOne(2000);
    }

    // Windows refuses this to programs in the background, except while Alt is held
    static void MoveToFront(IntPtr window)
    {
        keybd_event(0x12, 0, 0, IntPtr.Zero);
        SetForegroundWindow(window);
        keybd_event(0x12, 0, 2, IntPtr.Zero);
    }

    static void BringToFront(List<int> games)
    {
        int front;
        GetWindowThreadProcessId(GetForegroundWindow(), out front);
        if (games.Contains(front)) return;
        foreach (int id in games)
        {
            try
            {
                IntPtr window = Process.GetProcessById(id).MainWindowHandle;
                if (window == IntPtr.Zero) continue;
                MoveToFront(window);
                return;
            }
            catch { }
        }
        HoldFront();
    }

    static bool HasEnded(IntPtr process) { return WaitForSingleObject(process, 0) == 0; }

    // Only this one, not what it starts
    static void EndWithThis(IntPtr process)
    {
        byte[] limits = new byte[144];
        // Kill on close, and silent breakaway
        BitConverter.GetBytes(0x2000 | 0x1000).CopyTo(limits, 16);
        IntPtr job = CreateJobObject(IntPtr.Zero, null);
        SetInformationJobObject(job, 9, limits, limits.Length);
        AssignProcessToJobObject(job, process);
    }

    // Waits until no program of the game runs. Says whether there was one.
    static bool Follow()
    {
        bool isFound = false;
        for (;;)
        {
            List<int> found = Find();
            if (found.Count == 0) return isFound;
            isFound = true;
            IntPtr process = OpenProcess(QueryAndWait, false, found[0]);
            // Not allowed for a program with more rights
            if (process == IntPtr.Zero) Thread.Sleep(1000);
            else
            {
                WaitForSingleObject(process, Forever);
                CloseHandle(process);
            }
        }
    }

    static List<int> Find()
    {
        List<int> found = new List<int>();
        ForEachProcess((id, process) => { if (IsGame(process)) found.Add(id); });
        return found;
    }

    static void ForEachProcess(Action<int, IntPtr> action)
    {
        int session = Process.GetCurrentProcess().SessionId;
        foreach (Process one in Process.GetProcesses())
        {
            using (one)
            {
                // Services are in another one
                if (one.SessionId != session) continue;
                IntPtr process = OpenProcess(Query, false, one.Id);
                if (process == IntPtr.Zero) continue;
                action(one.Id, process);
                CloseHandle(process);
            }
        }
    }

    static bool IsGame(IntPtr process)
    {
        long start, end, kernel, user;
        if (!GetProcessTimes(process, out start, out end, out kernel, out user) || start < since) return false;
        if (storeApp != "")
        {
            int size = 1024;
            StringBuilder name = new StringBuilder(size);
            return GetPackageFamilyName(process, ref size, name) == 0 && Same(name.ToString(), storeApp);
        }
        string path = PathOf(process);
        if (path == "") return false;
        if (program != "") return Same(program, path) || Same(program, Path.GetFileName(path));
        return folder != "" && path.StartsWith(folder, StringComparison.OrdinalIgnoreCase);
    }

    // A program that is already open gets started again to ask it for something,
    // and ends at once. Links to websites have nothing to do with a game.
    static bool IsRequest(IntPtr process, int id)
    {
        string path = PathOf(process);
        string windows = Environment.GetFolderPath(Environment.SpecialFolder.Windows) + "\\";
        if (path == "" || path.StartsWith(windows, StringComparison.OrdinalIgnoreCase)) return false;
        if (CommandOf(process).IndexOf("http", StringComparison.OrdinalIgnoreCase) >= 0) return false;
        bool isOpen = false;
        ForEachProcess((otherId, other) =>
        {
            long start, end, kernel, user;
            if (otherId == id || !Same(PathOf(other), path)) return;
            if (GetProcessTimes(other, out start, out end, out kernel, out user) && start < since) isOpen = true;
        });
        return isOpen;
    }

    static bool Same(string a, string b) { return a.Equals(b, StringComparison.OrdinalIgnoreCase); }

    static string PathOf(IntPtr process)
    {
        int size = 32768;
        StringBuilder path = new StringBuilder(size);
        return QueryFullProcessImageName(process, 0, path, ref size) ? path.ToString() : "";
    }

    static string CommandOf(IntPtr process)
    {
        const int size = 70000;
        IntPtr text = Marshal.AllocHGlobal(size);
        try
        {
            int needed;
            if (NtQueryInformationProcess(process, 60, text, size, out needed) != 0) return "";
            return Marshal.PtrToStringUni(Marshal.ReadIntPtr(text, 8), (ushort)Marshal.ReadInt16(text) / 2);
        }
        finally { Marshal.FreeHGlobal(text); }
    }

    // As they were given, quotes included
    static string Arguments()
    {
        string line = Environment.CommandLine;
        int end = line.StartsWith("\"") ? line.IndexOf('"', 1) + 1 : line.IndexOf(' ');
        return end > 0 ? line.Substring(end).TrimStart() : "";
    }
}
