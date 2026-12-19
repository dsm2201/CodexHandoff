using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Management;
using System.Globalization;
using System.Text.RegularExpressions;
using System.Threading.Tasks;

internal static class MeshLauncher
{
    private static int Main(string[] args)
    {
        try { return Relay(args).GetAwaiter().GetResult(); }
        catch (Exception error)
        {
            Console.Error.WriteLine("Codex Handoff: " + error.GetBaseException().Message);
            return 1;
        }
    }

    private static string Quote(string arg)
    {
        return "\"" + Regex.Replace(arg, "(\\\\*)\"", "$1$1\\\"")
                            .Replace("\r", "\\r").Replace("\n", "\\n")
                            .TrimEnd('\\') + new string('\\', 2 * (arg.Length - arg.TrimEnd('\\').Length)) + "\"";
    }

    // VS Code can activate Codex before the account switcher has set its environment.
    // Preserve the actual extension host across the extra router and CLI processes.
    private static void PassExtensionHost(ProcessStartInfo start)
    {
        try
        {
            using (var current = Process.GetCurrentProcess())
            using (var record = new ManagementObject("Win32_Process.Handle='" + current.Id + "'"))
            using (var owner = Process.GetProcessById(Convert.ToInt32(record["ParentProcessId"])))
            {
                if (owner.SessionId != current.SessionId ||
                    !String.Equals(owner.MainModule.FileName, start.FileName, StringComparison.OrdinalIgnoreCase) ||
                    !String.Equals(owner.ProcessName, "Code", StringComparison.OrdinalIgnoreCase)) return;
                var unixMs = (long)(owner.StartTime.ToUniversalTime() - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
                start.EnvironmentVariables["CODEX_ACCOUNT_PROFILES_HOST_PID"] = owner.Id.ToString(CultureInfo.InvariantCulture);
                start.EnvironmentVariables["CODEX_ACCOUNT_PROFILES_HOST_STARTED_AT"] = unixMs.ToString(CultureInfo.InvariantCulture);
            }
        }
        catch (Exception)
        {
            // Restricted WMI access: keep any values already published by the switcher.
            Console.Error.WriteLine("Handoff: could not determine the VS Code extension host.");
        }
    }

    private static async Task<int> Relay(string[] args)
    {
        var node = File.ReadAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "runtime.path")).Trim();
        if (!Path.IsPathRooted(node) || !File.Exists(node)) throw new IOException("Reopen Handoff setup to update VS Code path.");
        var file = "run.js";
        var script = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, file);
        var start = new ProcessStartInfo(node, String.Join(" ", (new[] { script }).Concat(args).Select(Quote))) {
            UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true
        };
        start.EnvironmentVariables["ELECTRON_RUN_AS_NODE"] = "1";
        if (Array.IndexOf(args, "app-server") >= 0) PassExtensionHost(start);
        using (var child = Process.Start(start))
        {
            var input = CopyInput(child);
            var output = child.StandardOutput.BaseStream.CopyToAsync(Console.OpenStandardOutput());
            var errors = child.StandardError.BaseStream.CopyToAsync(Console.OpenStandardError());
            await Task.WhenAll(output, errors);
            child.WaitForExit();
            return child.ExitCode;
        }
    }

    private static async Task CopyInput(Process child)
    {
        using (var input = Console.OpenStandardInput())
        using (var target = child.StandardInput.BaseStream)
        {
            var buffer = new byte[16384];
            int count;
            try
            {
                while ((count = await input.ReadAsync(buffer, 0, buffer.Length)) != 0)
                {
                    await target.WriteAsync(buffer, 0, count);
                    await target.FlushAsync();
                }
            }
            catch (IOException) { }
        }
    }
}
