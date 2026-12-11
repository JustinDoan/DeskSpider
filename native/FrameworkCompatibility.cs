#if NETFRAMEWORK
using System.Diagnostics;

namespace System.Runtime.CompilerServices
{
    internal static class IsExternalInit { }
}

namespace DeskPip
{
    internal static class FrameworkCompatibility
    {
        public static int CommonPrefixLength(this Span<byte> left, Span<byte> right)
        {
            if (left.SequenceEqual(right)) return left.Length;
            int i = 0;
            while (left[i] == right[i]) i++;
            return i;
        }

        public static async Task<T> WaitAsync<T>(this Task<T> task, TimeSpan timeout)
        {
            using var cancel = new CancellationTokenSource();
            if (await Task.WhenAny(task, Task.Delay(timeout, cancel.Token)) != task)
                throw new TimeoutException();
            cancel.Cancel();
            return await task;
        }

        public static void Kill(this Process process, bool entireProcessTree)
        {
            if (!entireProcessTree) { process.Kill(); return; }
            var taskkill = Path.Combine(Environment.SystemDirectory, "taskkill.exe");
            using var stop = Process.Start(new ProcessStartInfo(taskkill, "/t /f /pid " + process.Id)
                { UseShellExecute = false, CreateNoWindow = true });
            stop.WaitForExit();
            if (stop.ExitCode != 0 && !process.HasExited) process.Kill();
        }
    }
}
#endif
