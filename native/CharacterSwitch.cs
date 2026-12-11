using System.Text.Json;

namespace DeskPip;

// The browser's Run on desktop button can select a character in the live session.
internal sealed class CharacterSwitch : IDisposable
{
    internal static readonly Dictionary<string,string> Names = ReadRoster();

    private static Dictionary<string,string> ReadRoster()
    {
        using var stream = typeof(CharacterSwitch).Assembly.GetManifestResourceStream("DeskPip.characters.json")
            ?? throw new InvalidOperationException("The desktop character roster is missing.");
        return JsonSerializer.Deserialize<Dictionary<string,string>>(stream)
            ?? throw new InvalidOperationException("The desktop character roster is invalid.");
    }

    private static string Name(string id) => @"Local\DeskHopper-Select-" + id;
    private readonly List<(EventWaitHandle Signal, RegisteredWaitHandle Wait)> listeners = [];

    internal CharacterSwitch(Action<string> select)
    {
        foreach (var id in Names.Keys)
        {
            var signal = new EventWaitHandle(false, EventResetMode.AutoReset, Name(id));
            var wait = ThreadPool.RegisterWaitForSingleObject(signal, (_, _) => select(id), null, -1, false);
            listeners.Add((signal, wait));
        }
    }

    internal static void Notify(string id)
    {
        for (int i=0; i<20; i++)
        {
            if (EventWaitHandle.TryOpenExisting(Name(id), out var signal))
            {
                using (signal) signal.Set();
                return;
            }
            Thread.Sleep(50);
        }
    }

    public void Dispose()
    {
        foreach (var (signal, wait) in listeners) { wait.Unregister(null); signal.Dispose(); }
    }
}
