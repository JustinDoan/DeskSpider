using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Windows.Forms;

#if MICA_ONLY
[assembly: AssemblyTitle("Mica")]
[assembly: AssemblyProduct("Mica")]
[assembly: AssemblyDescription("Mica the desktop jumping spider")]
#else
[assembly: AssemblyTitle("Desk Hopper")]
[assembly: AssemblyProduct("Desk Hopper")]
[assembly: AssemblyDescription("Desktop creatures and local screenshot geometry")]
#endif
internal static class Launcher
{
#if MICA_ONLY
    private const string Name = "Mica";
    private const string Preparing = "Preparing Mica and her desktop map…";
#else
    private const string Name = "Desk Hopper";
    private const string Preparing = "Preparing the animals and local models...";
#endif
    // Replaced by the builder with the payload hash, so a new release gets its own cache.
    private const string Build = "__PAYLOAD_ID__";
    [STAThread]
    private static int Main(string[] args)
    {
        Application.EnableVisualStyles();
        var parent = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Desk Hopper", "versions");
        var home = Path.Combine(parent, Build);
        try {
            using (var gate = new Mutex(false, @"Local\DeskHopper.Unpack." + Build)) {
                try { gate.WaitOne(); } catch (AbandonedMutexException) { }
                try {
                    if (!File.Exists(Path.Combine(home, "desktop", "DeskPip.exe"))) {
                        Directory.CreateDirectory(parent);
                        Extract(parent, home);
                    }
                } finally { gate.ReleaseMutex(); }
            }
            var arguments = new StringBuilder();
            foreach (var arg in args) arguments.Append(Quote(arg)).Append(' ');
            using (var pet = Process.Start(new ProcessStartInfo(Path.Combine(home,"desktop","DeskPip.exe"), arguments.ToString()) {
                WorkingDirectory = home, UseShellExecute = false
            })) {
                if (Array.Exists(args, a => a.StartsWith("--smoke=",StringComparison.Ordinal))) {
                    pet.WaitForExit(); return pet.ExitCode;
                }
            }
            return 0;
        } catch (Exception ex) {
            MessageBox.Show(ex.Message, Name + " could not start", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
    private static string Quote(string arg)
    {
        var result=new StringBuilder("\""); int slashes=0;
        foreach(char c in arg) {
            if(c=='\\') { slashes++; continue; }
            if(c=='"') result.Append('\\',slashes*2+1).Append(c);
            else result.Append('\\',slashes).Append(c);
            slashes=0;
        }
        return result.Append('\\',slashes*2).Append('"').ToString();
    }
    private static void CopyResource(string name, string target)
    {
        using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
        using (var source = name.EndsWith(".gz",StringComparison.Ordinal)
            ? (Stream)new GZipStream(stream, CompressionMode.Decompress) : stream)
        using (var output = new FileStream(target, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            source.CopyTo(output);
    }
    private static void Extract(string parent,string home)
    {
        var stage = Path.Combine(parent, "tmp-" + Guid.NewGuid().ToString("N").Substring(0,12));
        Directory.CreateDirectory(stage);
        try {
            using (var dialog = new Form { Text=Name, ClientSize=new Size(345,84),
                StartPosition=FormStartPosition.CenterScreen, FormBorderStyle=FormBorderStyle.FixedDialog,
                MaximizeBox=false, MinimizeBox=false, ControlBox=false })
            {
                var label=new Label { Left=16, Top=15, AutoSize=true, Text=Preparing };
                var bar=new ProgressBar { Left=16, Top=44, Width=312, Style=ProgressBarStyle.Marquee };
                dialog.Controls.Add(label); dialog.Controls.Add(bar); dialog.Show(); dialog.Refresh();
                var decoder = Path.Combine(stage, "unpack.exe");
                var payload = Path.Combine(stage, "desktop.7z");
                CopyResource("unpack.gz", decoder);
                CopyResource("desktop.7z", payload);
                using (var unpack = Process.Start(new ProcessStartInfo(decoder, "x -y -bd -bso0 -bsp0 desktop.7z") {
                    WorkingDirectory = stage, UseShellExecute = false, CreateNoWindow = true
                })) {
                    while (!unpack.WaitForExit(40)) Application.DoEvents();
                    if (unpack.ExitCode != 0) throw new InvalidDataException("The embedded package could not be extracted.");
                }
                File.Delete(payload);
                File.Delete(decoder);
            }
            Directory.Move(stage,home);
        } finally { if(Directory.Exists(stage)) Directory.Delete(stage,true); }
    }
}
