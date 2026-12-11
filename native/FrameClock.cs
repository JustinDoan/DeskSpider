using System.Diagnostics;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

namespace DeskPip;

// A waitable timer provides sub-10ms wakeups without changing the system timer period.
internal sealed class FrameClock : IDisposable
{
    [DllImport("kernel32.dll", EntryPoint = "CreateWaitableTimerExW", SetLastError = true)]
    private static extern SafeWaitHandle CreateTimer(nint attributes, nint name, uint flags, uint access);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetWaitableTimer(SafeWaitHandle timer, ref long due, int period,
        nint callback, nint arg, bool resume);

    private readonly SafeWaitHandle timer = CreateTimer(0, 0, 2, 0x100002);
    private readonly ManualResetEvent stop = new(false);
    private Thread? thread;
    public volatile bool Paused, Resting;
    public long Pulses { get; private set; }
    public long IdleSlotsSkipped { get; private set; }
    public void Start(Action<long> pulse)
    {
        if (timer.IsInvalid) return;
        thread = new Thread(() => Run(pulse)) { IsBackground = true, Name = "Pip frame clock" };
        thread.Start();
    }
    private void Run(Action<long> pulse)
    {
        using var ready = new AutoResetEvent(false);
        ready.SafeWaitHandle = new SafeWaitHandle(timer.DangerousGetHandle(), false);
        WaitHandle[] handles = [stop, ready];
        var clock = Stopwatch.StartNew();
        const double period = 1000.0 / 144;
        long index = 1;
        while (!stop.WaitOne(0))
        {
            if (Paused)
            {
                if (stop.WaitOne(100)) break;
                index = (long)(clock.Elapsed.TotalMilliseconds / period) + 1;
                continue;
            }
            var due = -Math.Max(1L, (long)((index * period - clock.Elapsed.TotalMilliseconds) * 10000));
            if (!SetWaitableTimer(timer, ref due, 0, 0, 0, false) || WaitHandle.WaitAny(handles) == 0) break;
            index = Math.Max(index, (long)(clock.Elapsed.TotalMilliseconds / period));
            pulse(index);
            Pulses++;
            // Keep logical indices at 144 Hz so the simulator advances every tick.
            // A quiet grounded character only needs to wake for art and new goals.
            var stride = Resting ? 4 : 1;
            IdleSlotsSkipped += stride-1;
            index += stride;
        }
    }
    public void Dispose()
    {
        stop.Set();
        thread?.Join();
        timer.Dispose();
        stop.Dispose();
    }
}
