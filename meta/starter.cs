// The Zero.exe people start. It opens the launcher in zero_files, so that an
// update only replaces two things and never touches the data folder.
using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

[assembly: AssemblyTitle("Zero Game Launcher")]
[assembly: AssemblyProduct("Zero Game Launcher")]
[assembly: AssemblyCopyright("Copyright (C) 2026 HattDroid")]

static class Starter
{
    static int Main(string[] args)
    {
        try
        {
            string root = AppDomain.CurrentDomain.BaseDirectory;
            bool isUpdate = args.Length == 1 && args[0] == "--update";
            Update(root, isUpdate);
            string exe = Path.Combine(root, "zero_files", "Zero.exe");
            if (!File.Exists(exe))
                throw new FileNotFoundException("The zero_files folder is missing. Unzip Zero.exe and zero_files into the same folder.");

            ProcessStartInfo info = new ProcessStartInfo(exe, isUpdate ? "" : Arguments());
            info.UseShellExecute = false;
            using (Process zero = Process.Start(info))
            {
                // Steam and shortcuts follow this program while a game runs
                if (args.Length == 0 || isUpdate) return 0;
                zero.WaitForExit();
                return zero.ExitCode;
            }
        }
        catch (Exception error)
        {
            MessageBox.Show(error.Message, "Zero", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    // Puts a downloaded version in place. This fails while Zero runs, the files
    // stay for another start then.
    static void Update(string root, bool wait)
    {
        string next = Path.Combine(root, "data", "update", "ready");
        string old = Path.Combine(root, "data", "update", "old");
        // The computer was turned off in between
        if (!Directory.Exists(Path.Combine(root, "zero_files")) && Directory.Exists(Path.Combine(old, "zero_files")))
            Directory.Move(Path.Combine(old, "zero_files"), Path.Combine(root, "zero_files"));

        // Zero may need a moment to end
        for (int tries = wait ? 60 : 1; tries > 0 && Directory.Exists(next); tries--)
        {
            try
            {
                if (Directory.Exists(old)) Directory.Delete(old, true);
                Directory.CreateDirectory(old);
                if (Directory.Exists(Path.Combine(next, "zero_files"))) Swap("zero_files", root, next, old);
                Swap("Zero.exe", root, next, old);
                Directory.Delete(next, true);
            }
            catch (Exception)
            {
                if (tries > 1) System.Threading.Thread.Sleep(250);
            }
        }
    }

    // Works for files as well, and for a program that is running
    static void Swap(string name, string root, string next, string old)
    {
        Directory.Move(Path.Combine(root, name), Path.Combine(old, name));
        try
        {
            Directory.Move(Path.Combine(next, name), Path.Combine(root, name));
        }
        catch (Exception)
        {
            Directory.Move(Path.Combine(old, name), Path.Combine(root, name));
            throw;
        }
    }

    // As they were typed, quotes included
    static string Arguments()
    {
        string line = Environment.CommandLine;
        int end = line.StartsWith("\"") ? line.IndexOf('"', 1) + 1 : line.IndexOf(' ');
        return end > 0 ? line.Substring(end).TrimStart() : "";
    }
}
