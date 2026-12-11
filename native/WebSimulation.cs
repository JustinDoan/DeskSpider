#if COMPACT_DESKTOP
using System.Diagnostics;
using System.Text;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;

namespace DeskPip;

// An isolated, windowless WebView runs the same ES modules and route worker as
// the development build. Only the parent overlay can submit capture paths.
internal sealed class WebSimulation : ApplicationContext
{
    private const string Host = "desk-hopper.invalid";
    private const string Page = "https://" + Host + "/simulation.html";
    private readonly Control owner = new();
    private readonly Queue<string> waiting = new();
    private readonly System.Windows.Forms.Timer poll = new() { Interval=550 };
    private readonly string root = Environment.CurrentDirectory;
    private readonly string weights = Path.Combine(Environment.GetEnvironmentVariable("LDG_DATA_DIR")!, "spider-weights.json");
    private DateTime? lastWrite;
    private CoreWebView2Controller? controller;
    private Process? detector;
    private bool ready, closing;
    private CoreWebView2 Web => controller!.CoreWebView2;

    public WebSimulation()
    {
        owner.CreateControl();
        owner.BeginInvoke(new Action(Start));
    }

    private async void Start()
    {
        try
        {
            _ = Task.Run(ReadCommands);
            var state = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                                    "Desk Hopper", "WebView");
            var options = new CoreWebView2EnvironmentOptions(
                "--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows --disk-cache-size=1048576");
            var environment = await CoreWebView2Environment.CreateAsync(null, state, options);
            controller = await environment.CreateCoreWebView2ControllerAsync(owner.Handle);
            controller.IsVisible = false;
            Web.Settings.AreDevToolsEnabled = false;
            Web.Settings.AreHostObjectsAllowed = false;
            Web.Settings.AreDefaultScriptDialogsEnabled = false;
            Web.SetVirtualHostNameToFolderMapping(Host, root, CoreWebView2HostResourceAccessKind.Deny);
            Web.NavigationStarting += (_, e) => e.Cancel = e.Uri != Page;
            Web.NewWindowRequested += (_, e) => e.Handled = true;
            Web.NavigationCompleted += (_, e) => { if (!e.IsSuccess) Fail(e.WebErrorStatus.ToString()); };
            Web.ProcessFailed += (_, e) => Fail(e.ProcessFailedKind.ToString());
            Web.WebMessageReceived += OnMessage;
            poll.Tick += (_, _) => ReadProgram();
            Web.Navigate(Page);
            await Task.Delay(15000);
            if (!ready && !closing) Fail("Desktop simulation did not initialize.");
        }
        catch (Exception ex) { Fail(ex.Message); }
    }

    private void ReadCommands()
    {
        try
        {
            string? line;
            while ((line = Console.ReadLine()) != null)
            {
                var command = line;
                owner.BeginInvoke(new Action(() => {
                    if (closing) return;
                    if (ready) Web.PostWebMessageAsJson(command);
                    else if (!command.StartsWith("{\"type\":\"pulse\"", StringComparison.Ordinal)) waiting.Enqueue(command);
                }));
            }
            owner.BeginInvoke(new Action(ExitThread));
        }
        catch (InvalidOperationException) { }
        catch (IOException) { owner.BeginInvoke(new Action(ExitThread)); }
    }

    private void ReadProgram()
    {
        try
        {
            var stamp = File.GetLastWriteTimeUtc(weights);
            if (stamp == lastWrite) return;
            using var document = JsonDocument.Parse(File.Exists(weights) ? File.ReadAllText(weights) : "null");
            Web.PostWebMessageAsJson(JsonSerializer.Serialize(new {type="weights", values=document.RootElement}));
            lastWrite = stamp;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException) { }
    }

    private void OnMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (e.Source != Page || closing) return;
        try
        {
            var line = e.TryGetWebMessageAsString();
            if (line == "ready")
            {
                ready = true;
                ReadProgram();
                poll.Start();
                while (waiting.Count > 0) Web.PostWebMessageAsJson(waiting.Dequeue());
            }
            else if (line == "reset") StopDetector();
            else if (line.StartsWith("predict ", StringComparison.Ordinal)) Predict(line.Substring(8));
            else if (line.StartsWith("failure ", StringComparison.Ordinal)) Fail(line);
            else Console.WriteLine(line);
        }
        catch (Exception ex) { Fail(ex.Message); }
    }

    private async void Predict(string request)
    {
        Process? child = null;
        try
        {
            if (detector is null || detector.HasExited)
            {
                StopDetector();
                var info = new ProcessStartInfo(Path.Combine(root, "runtime", "python", "python.exe"),
                    "-X utf8 -B tools/compact_model.py runs/compact --cache") {
                    WorkingDirectory=root, UseShellExecute=false, CreateNoWindow=true,
                    RedirectStandardInput=true, RedirectStandardOutput=true, StandardOutputEncoding=Encoding.UTF8
                };
                info.EnvironmentVariables["OPENBLAS_NUM_THREADS"]="1";
                detector=Process.Start(info) ?? throw new IOException("Cannot start the local detector.");
            }
            child=detector;
            // The scanner awaits captureDone before starting the next frame.
            // Framework StreamWriter inherits the console code page, which loses
            // non-ASCII capture paths on machines with a different system locale.
            var bytes=Encoding.UTF8.GetBytes(request+"\n");
            await child.StandardInput.BaseStream.WriteAsync(bytes,0,bytes.Length);
            await child.StandardInput.BaseStream.FlushAsync();
            string? reply=await child.StandardOutput.ReadLineAsync();
            if (child!=detector || closing) return;
            if (reply is null) throw new IOException("The local detector stopped.");
            Web.PostWebMessageAsJson("{\"type\":\"prediction\",\"answer\":"+reply+"}");
        }
        catch (Exception ex)
        {
            if (closing || child!=detector) return;
            StopDetector();
            using var doc=JsonDocument.Parse(request);
            var id=doc.RootElement.GetProperty("id").GetInt32();
            Web.PostWebMessageAsJson(JsonSerializer.Serialize(new {type="prediction",answer=new {id,error=ex.Message}}));
        }
    }

    private void StopDetector()
    {
        using var child=detector;
        detector=null;
        if (child is {HasExited:false}) child.Kill();
    }

    private void Fail(string message)
    {
        if (closing) return;
        Console.Error.WriteLine(message);
        Environment.ExitCode=1;
        ExitThread();
    }

    protected override void ExitThreadCore()
    {
        closing=true;
        poll.Dispose();
        StopDetector();
        controller?.Close();
        owner.Dispose();
        base.ExitThreadCore();
    }
}
#endif
