using System.Diagnostics;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Text.Json;

namespace DeskPip;

internal static class Program
{
    [STAThread]
    public static void Main(string[] args)
    {
#if COMPACT_DESKTOP
        if (args.Contains("--simulation"))
        {
            using var host = new WebSimulation();
            Application.Run(host);
            return;
        }
        try { Microsoft.Web.WebView2.Core.CoreWebView2Environment.GetAvailableBrowserVersionString(); }
        catch (Microsoft.Web.WebView2.Core.WebView2RuntimeNotFoundException)
        {
#if MICA_ONLY
            MessageBox.Show("Mica needs the Microsoft Edge WebView2 Runtime. Install the runtime and open Mica again.", "Mica");
#else
            MessageBox.Show("This compact build needs Microsoft Edge WebView2 Runtime. Install WebView2 or use the standalone Desk Hopper build.","Desk Hopper");
#endif
            return;
        }
#endif
        using var singleton = new Mutex(true, "Local\\DeskPip-Overlay", out var first);
#if MICA_ONLY
        const string requested = "spider";
        if (!first)
        {
            if (EventWaitHandle.TryOpenExisting(@"Local\DeskHopper-Select-spider", out var signal))
            {
                signal.Dispose();
                MessageBox.Show("Quit Desk Hopper from the notification area, then open Mica to use her dedicated controls.", "Mica");
            }
            return;
        }
#else
        var requested = args.FirstOrDefault(s => s.StartsWith("--character=", StringComparison.Ordinal))?.Substring(12);
        if (requested is not null && !CharacterSwitch.Names.ContainsKey(requested)) requested=null;
        if (!first)
        {
            if (requested is not null) CharacterSwitch.Notify(requested);
            return;
        }
#endif
#if !NETFRAMEWORK
        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
#endif
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        var smoke = args.FirstOrDefault(argument => argument.StartsWith("--smoke=", StringComparison.Ordinal))?.Substring(8);
        using var desktop = new DesktopSession(FindProject(), smoke, requested, smoke is not null && args.Contains("--web-smoke"), smoke is not null && args.Contains("--quiet-smoke"));
        Application.Run(desktop);
    }

    private static string FindProject()
    {
        for (DirectoryInfo? folder = new(AppContext.BaseDirectory); folder is not null; folder = folder.Parent)
            if (File.Exists(Path.Combine(folder.FullName, "tools", "live_desktop.mjs")) ||
                File.Exists(Path.Combine(folder.FullName, "simulation.html"))) return folder.FullName;
        return Environment.CurrentDirectory;
    }
}

internal sealed record PixelSkin(int[] Colors, double BaseHeight);
internal sealed record Motion(double X, double Y, double W, double H, int Face, bool Ground, bool Resting, double Vx, double Vy, int Pose, string Character, PixelSkin? Skin, int[]? Silk, byte[]? Rig, int RigX, int RigY);

internal sealed class DesktopSession : ApplicationContext
{
    private readonly Sprite sprite = new();
    private readonly MapLayer mapLayer = new();
    private readonly ToolStripMenuItem showMap = new("Show collision map") { CheckOnClick = true };
    private MapLine[] mapLines = [], webLines = [];
    private readonly ToolStripMenuItem spinWeb = new("Build a prey-storage home");
    private readonly ToolStripMenuItem clearWeb = new("Clear silk");
    private int webSegmentsShown,sceneResets;
    private bool carryingPrey,hasWeb;
    private Size mapSize;
    private bool smokeMapShown, smokeMapHidden;
    private readonly CoinLayer coinLayer = new();
    private readonly FlyLayer flyLayer = new();
    private readonly ToolStripMenuItem releaseFly = new("Release a fly");
    private readonly ToolStripMenuItem learnedForaging = new("Experimental learned net foraging") { CheckOnClick=true };
    private readonly ToolStripMenuItem wildFlies = new("Occasional wild flies") { CheckOnClick=true };
    private bool smokeFlyReleased, smokeClearSent;
    private int paintsAtWebClear = -1;
    private int flyFrames,fliesCaught;
    private readonly ScannerMask scannerMask = new();
    private readonly ToolStripMenuItem clearCoins = new("Clear placed coins") { Enabled = false };
    private PointF[] coinPoints = [];
    private int coinsCollected, maxCoinsShown;
    private bool smokeCoinOverlay;
    private int coinMonitorsShown;
    private long dropAt;
#if MICA_ONLY
    private readonly string character = "spider";
    private MicaSettings? behavior;
#else
    private string character = "pip";
#endif
    private int[] ink = [];
    private double inkHeight;
    private int skinFrames,skinBytes;
    private PixelSkin? lastSkin;
    private readonly HashSet<string> paintedCharacters = new();
    private readonly HashSet<string> smokeProfiles = new();
    private readonly ToolStripMenuItem denseModel = new("High-detail scan");
#if MICA_ONLY
    private const string AppName = "Mica";
#else
    private const string AppName = "Desk Hopper";
    private readonly CharacterSwitch characterSwitch;
#endif
    private readonly HashSet<int> catPoses = new();
    private readonly NotifyIcon tray = new();
    private readonly Icon? ownIcon;
    private readonly System.Windows.Forms.Timer clock = new() { Interval = 100 };
    private readonly System.Windows.Forms.Timer silkMouse = new() { Interval = 15 };
    private Point? dragSample;
    [DllImport("user32.dll")]
    private static extern short GetAsyncKeyState(int key);
    private readonly Process companion;
#if !MICA_ONLY
    private Process? playground;
    private Uri? playgroundUri;
#endif
    private readonly FrameClock frameClock = new();
    private readonly MethodInvoker renderLatest;
    private readonly Thread outputReader;
    private readonly object inputLock = new();
    private readonly string scratch = Path.Combine(Path.GetTempPath(), "desk-pip-" + Guid.NewGuid().ToString("N") + ".bmp");
    private readonly string? smoke;
    private readonly bool testWeb,testQuiet;
    private int quietStrands;
    private JsonElement quietDiagnostics;
    private readonly Stopwatch sinceStart = Stopwatch.StartNew();
    private readonly object framesLock = new();
    private Motion? nextFrame, rendered;
    private DesktopLayout layout=DesktopLayout.Read();
    private DesktopLayout? acceptedLayout,submittedLayout;
    private string[] capturePaths=[];
    private long nextLayoutCheck;
    private Rectangle display;
    private byte[] snapshot = [];
    private Rectangle acceptedArea, submittedArea;
    private bool submittedFull;
    private int identicalScans, tinyScans, incrementalScans, reusedBoxes, cacheHits;
    private int captureBusy, maps, routes, frames, idlePolls, captures, smokeRefreshes;
    private bool paintQueued;
    private readonly List<double> captureTimes = new();
    private readonly List<double> mapTimes = new();
    private long captureAt, sentCursor, lastCapture;
    private bool forceCapture = true;
    private volatile bool disposed, retryCapture;
    private bool resourcesReleased;
    private string mode = "roam";
    private string lastProblem = "";
    private Point mouse = new(int.MinValue,int.MinValue);
    private double motionDistance;
    private double lowestFoot;

    public DesktopSession(string project, string? smokePath, string? requested, bool testWeb, bool testQuiet)
    {
        const string settings = @"HKEY_CURRENT_USER\Software\DeskHopper";
        smoke = smokePath;this.testWeb=testWeb;this.testQuiet=testQuiet;
        renderLatest=RenderLatest;
        sprite.MeasurePaint = smoke is not null;
        sprite.Text = AppName;
        var _ = sprite.Handle;
        sprite.CoinHotkey += () => DropCoinAt(Cursor.Position);
        var menu = new ContextMenuStrip();
        var roam = new ToolStripMenuItem("Roam");
        var follow = new ToolStripMenuItem("Follow cursor");
        var pause = new ToolStripMenuItem("Pause");
        var modes = new[] { roam, follow, pause };
        void SetMode(string next, ToolStripMenuItem selected)
        {
            foreach (var item in modes) item.Checked = item == selected;
            mode = next;
            frameClock.Paused = mode == "pause";
            Send(new { type = "control", mode });
            if (mode == "pause") { sprite.Hide(); flyLayer.Hide(); scannerMask.Fly(Rectangle.Empty); }
            releaseFly.Enabled=mode!="pause" && !carryingPrey;spinWeb.Enabled=mode!="pause" && !hasWeb;
            DrawMap();
            DrawCoins();
            forceCapture = mode != "pause";
        }
        roam.Checked = true;
        roam.Click += (_, _) => SetMode("roam", roam);
        follow.Click += (_, _) => SetMode("cursor", follow);
        pause.Click += (_, _) => SetMode("pause", pause);
        var models = new ToolStripMenuItem("Screenshot model");
        var appModel = new ToolStripMenuItem("Desktop and apps") { Checked = true };
        var webModel = new ToolStripMenuItem("Web pages");
        var detailModel = new ToolStripMenuItem("Detailed app controls");
        var contextModel = new ToolStripMenuItem("Context-aware UI");
        void SetProfile(string profile, bool save = true)
        {
            appModel.Checked = profile == "desktop";
            webModel.Checked = profile == "web";
            detailModel.Checked = profile == "detail";
            contextModel.Checked = profile == "context";
            denseModel.Checked = profile == "dense";
            if (save && smoke is null) Microsoft.Win32.Registry.SetValue(settings, "ScreenshotModel", profile);
            Send(new { type = "profile", profile });
            forceCapture = true;
        }
        appModel.Click += (_, _) => SetProfile("desktop");
        webModel.Click += (_, _) => SetProfile("web");
        detailModel.Click += (_, _) => SetProfile("detail");
        contextModel.Click += (_, _) => SetProfile("context");
        denseModel.Click += (_, _) => SetProfile("dense");
        models.DropDownItems.AddRange([appModel, contextModel, denseModel, webModel, detailModel]);
        var refresh = new ToolStripMenuItem("Refresh desktop map", null, (_, _) => forceCapture = true);
        var dropCoin = new ToolStripMenuItem("Place coin in 2 seconds", null, (_, _) =>
        {
            dropAt = sinceStart.ElapsedMilliseconds + 2000;
            tray.ShowBalloonTip(1500, "Place a coin", "Point at a spot on any monitor.", ToolTipIcon.None);
        });
        if (sprite.HotkeyAvailable) dropCoin.ShortcutKeyDisplayString = "Ctrl+Alt+C at pointer";
        clearCoins.Click += (_, _) => Send(new { type = "clearCoins" });
        var close = new ToolStripMenuItem("Quit " + AppName, null, (_, _) => ExitThread());
        clearWeb.Click+=(_,_)=>Send(new {type="clearWeb"});
        spinWeb.Click+=(_,_)=>{if(mode!="roam")SetMode("roam",roam);Send(new { type="spinWeb" });};
        releaseFly.Click+=(_,_)=>{if(mode!="roam")SetMode("roam",roam);Send(new { type="releaseFly" });};
        learnedForaging.Checked=testWeb || Microsoft.Win32.Registry.GetValue(settings,"LearnedForaging",0) is int learned && learned!=0;
        learnedForaging.CheckedChanged+=(_,_)=>{
            if(smoke is null)Microsoft.Win32.Registry.SetValue(settings,"LearnedForaging",learnedForaging.Checked?1:0);
            Send(new {type="learnedForaging",enabled=learnedForaging.Checked});
        };
        wildFlies.Checked=!testQuiet && Microsoft.Win32.Registry.GetValue(settings,"WildFlies",1) is int enabled && enabled!=0;
        wildFlies.CheckedChanged+=(_,_)=>{
            if(smoke is null)Microsoft.Win32.Registry.SetValue(settings,"WildFlies",wildFlies.Checked?1:0);
            Send(new {type="wildFlies",enabled=wildFlies.Checked});
        };
#if !MICA_ONLY
        var characters = new ToolStripMenuItem("Character");
        var choices = new Dictionary<string,ToolStripMenuItem>();
        void ChooseCharacter(string id, bool save)
        {
            character = choices.ContainsKey(id) ? id : "pip";
            webLines=[];carryingPrey=hasWeb=false;spinWeb.Text="Build a prey-storage home";
            releaseFly.Enabled=spinWeb.Enabled=mode!="pause";DrawMap();
            learnedForaging.Visible=releaseFly.Visible=spinWeb.Visible=clearWeb.Visible=wildFlies.Visible=character=="spider";
            if(character!="spider"){flyLayer.Hide();scannerMask.Fly(Rectangle.Empty);}
            foreach (var pair in choices) pair.Value.Checked = pair.Key == character;
            tray.Text = sprite.Text = "Desk Hopper — " + CharacterSwitch.Names[character].Split(' ')[0];
            mouse = new(int.MinValue,int.MinValue);
            Send(new { type = "character", value = character });
            if (save && smoke is null) Microsoft.Win32.Registry.SetValue(settings, "Character", character);
        }
        foreach (var choice in CharacterSwitch.Names)
        {
            var id=choice.Key;var label=choice.Value;
            var item = new ToolStripMenuItem(label);
            item.Click += (_, _) => ChooseCharacter(id, true);
            choices[id]=item;
            characters.DropDownItems.Add(item);
        }
#endif
        showMap.Checked = smoke is null && Microsoft.Win32.Registry.GetValue(settings, "ShowCollisionMap", 0) is int saved && saved != 0;
        showMap.CheckedChanged += (_, _) =>
        {
            if (smoke is null) Microsoft.Win32.Registry.SetValue(settings, "ShowCollisionMap", showMap.Checked ? 1 : 0);
            DrawMap();
            DrawCoins();
        };
#if MICA_ONLY
        var simulation = Application.ExecutablePath;
        const string simulationArgs = "--simulation";
        const bool packaged = true;
        var tune = new ToolStripMenuItem("Mica’s behavior…", null, (_, _) =>
        {
            if (behavior is null || behavior.IsDisposed)
            {
                behavior = new MicaSettings(project, UserData(), ownIcon);
                behavior.Show();
            }
            else
            {
                behavior.WindowState = FormWindowState.Normal;
                behavior.Activate();
            }
        });
        var terrain = new ToolStripMenuItem("Desktop map");
        terrain.DropDownItems.AddRange([showMap, refresh, models]);
        menu.Items.AddRange([roam, follow, pause, new ToolStripSeparator(),
            releaseFly, wildFlies, spinWeb, clearWeb, learnedForaging, new ToolStripSeparator(),
            dropCoin, clearCoins, new ToolStripSeparator(), tune, terrain, close]);
#else
#if COMPACT_DESKTOP
        var runtime=Path.Combine(project,"runtime","python","python.exe");
        string serviceArgs="-B tools/portable_server.py", simulation=Application.ExecutablePath, simulationArgs="--simulation";
        bool packaged=true;
#else
        var runtime=Path.Combine(project,"runtime","node.exe");
        bool packaged=File.Exists(runtime);
        string serviceArgs="server.mjs", simulation=packaged?runtime:"node", simulationArgs="tools/live_desktop.mjs";
#endif
        if(packaged){
            var open=new ToolStripMenuItem("Open playground and settings");
            open.Click+=async (_,_)=>{
                open.Enabled=false;
                try{
                    if(playground is null || playground.HasExited){
                        playground?.Dispose();playgroundUri=null;
                        var service=new ProcessStartInfo(runtime){WorkingDirectory=project,UseShellExecute=false,
                            CreateNoWindow=true,RedirectStandardOutput=true};
                        service.Arguments=serviceArgs;
                        service.Environment["LDG_PORT"]="0";
                        service.Environment["LDG_DATA_DIR"]=UserData();
                        playground=Process.Start(service)??throw new IOException("The playground did not start.");
                        var line=await playground.StandardOutput.ReadLineAsync().WaitAsync(TimeSpan.FromSeconds(12));
                        if(line is null || !Uri.TryCreate(line,UriKind.Absolute,out var address) ||
                            address.Host!="127.0.0.1" || address.Scheme!="http")throw new IOException("The playground did not report its address.");
                        playgroundUri=address;
                    }
                    if(playgroundUri is not null && !disposed)
                        Process.Start(new ProcessStartInfo(new Uri(playgroundUri,"play?character="+character).AbsoluteUri){UseShellExecute=true});
                }catch(Exception ex){
                    if(playground is {HasExited:false})playground.Kill(true);
                    if(!disposed)MessageBox.Show(ex.Message,"Desk Hopper playground");
                }finally{if(!disposed)open.Enabled=true;}
            };
            menu.Items.Add(open);
        }
        menu.Items.AddRange([spinWeb, clearWeb, releaseFly, wildFlies, learnedForaging, dropCoin, clearCoins, new ToolStripSeparator(), roam, follow, pause, new ToolStripSeparator(), characters, models, showMap, refresh, close]);
#endif
        ownIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        tray.Icon = ownIcon ?? SystemIcons.Information;
        tray.Text = AppName;
        tray.ContextMenuStrip = menu;
        tray.Visible = smoke is null;

        var command = new ProcessStartInfo(simulation)
        {
            WorkingDirectory = project, RedirectStandardInput = true, RedirectStandardOutput = true,
            RedirectStandardError = true, UseShellExecute = false, CreateNoWindow = true,
        };
        if(packaged)command.Environment["LDG_DATA_DIR"]=UserData();
        command.Arguments=simulationArgs;
        companion = Process.Start(command) ?? throw new InvalidOperationException("Could not start the desktop simulation.");
        companion.StandardInput.AutoFlush = true;
        outputReader=new Thread(ReadSimulation) { IsBackground=true, Name="Desk Hopper frame reader" };
        companion.ErrorDataReceived += (_, args) => { if (!string.IsNullOrEmpty(args.Data)) lastProblem = args.Data; };
        outputReader.Start();
        companion.BeginErrorReadLine();
        Send(new {type="learnedForaging",enabled=learnedForaging.Checked});
        Send(new {type="wildFlies",enabled=wildFlies.Checked});
        var savedModel = Microsoft.Win32.Registry.GetValue(settings, "ScreenshotModel", "desktop") as string;
        SetProfile(smoke is null ? (savedModel is "context" or "web" or "detail" or "dense" ? savedModel : "desktop")
            : requested == "cat" ? "context" : "desktop", false);
#if !MICA_ONLY
        ChooseCharacter(requested ?? (smoke is null ? Microsoft.Win32.Registry.GetValue(settings, "Character", "spider") as string : null) ?? "spider", false);
        characterSwitch = new CharacterSwitch(cat =>
        {
            try { if (!disposed) sprite.BeginInvoke(() => { if (!disposed) ChooseCharacter(cat, true); }); }
            catch (InvalidOperationException) when (disposed) { }
        });
#endif
        frameClock.Start(index => WriteCommand("{\"type\":\"pulse\",\"index\":" + index.ToString(System.Globalization.CultureInfo.InvariantCulture) + "}"));
        captureAt = 0;
        silkMouse.Tick += (_, _) => SampleSilkDrag();
        clock.Tick += (_, _) => Tick();
        clock.Start();
        if(packaged && smoke is null)
#if MICA_ONLY
            tray.ShowBalloonTip(4500, AppName, "Right-click Mica’s icon for controls. Drag across silk with the left mouse button to cut it.", ToolTipIcon.Info);
#else
            tray.ShowBalloonTip(4500,"Desk Hopper","Right-click the tray icon to switch animals, place a coin or open the playground.",ToolTipIcon.Info);
#endif
    }

    private static string UserData()=>Environment.GetEnvironmentVariable("LDG_DATA_DIR") ??
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Desk Hopper","data");

    private void DropCoinAt(Point point)
    {
        var area=layout.Bounds;
        if (!layout.Contains(point))
        {
            tray.ShowBalloonTip(1800, "Place a coin", "Move the pointer inside a monitor’s work area.", ToolTipIcon.Info);
            return;
        }
        var scale=layout.Scale;
        Send(new { type = "coin", x = (point.X - area.X) * scale, y = (point.Y - area.Y) * scale });
    }

    private void SampleSilkDrag()
    {
        // Poll without taking capture or consuming clicks intended for the app below.
        var point=Cursor.Position;
        Point? down=(GetAsyncKeyState((int)Keys.LButton)&0x8000)!=0 && layout.Contains(point)?point:null;
        if(dragSample==down)return;
        dragSample=down;
        if(down.HasValue)Send(new { type="silkDrag", x=point.X-display.X, y=point.Y-display.Y });
        else Send(new { type="silkDrag" });
    }

    private void DrawMap()
    {
        bool colliders=showMap.Checked && display.Size==mapSize && mapLines.Length>0;
        bool silk=character=="spider" && webLines.Length>0 && display.Size==mapSize;
        silkMouse.Enabled=silk && mode!="pause";
        if(!silkMouse.Enabled && dragSample.HasValue){
            dragSample=null;Send(new { type="silkDrag" });
        }
        if (mode=="pause" || display.IsEmpty || (!colliders && !silk))
        {
            mapLayer.Hide();
            scannerMask.Map([]);
            return;
        }
        var lines=colliders && silk ? [..mapLines,..webLines] : colliders ? mapLines : webLines;
        scannerMask.Map(mapLayer.Render(lines, display, !colliders));
        if(silk && smoke is not null)webSegmentsShown=Math.Max(webSegmentsShown,webLines.Length);
        if (smoke is not null && colliders) smokeMapShown |= mapLayer.Visible && mapLayer.InputTransparent && mapLayer.NoActivate && mapLayer.NativeTopMost;
    }

    private void DrawCoins()
    {
        if (mode == "pause" || display.IsEmpty || coinPoints.Length == 0)
        {
            coinLayer.Hide();
            scannerMask.Coins([]);
            return;
        }
        coinLayer.Render(coinPoints,display,(float)(1/layout.Scale));
        scannerMask.Coins(coinLayer.Footprints());
        maxCoinsShown = Math.Max(maxCoinsShown, coinPoints.Length);
        if (smoke is not null) coinMonitorsShown=Math.Max(coinMonitorsShown,layout.Areas.Count(a=>coinLayer.Footprints().Any(r=>a.Contains(r.Left+r.Width/2,r.Top+r.Height/2))));
        if (smoke is not null) smokeCoinOverlay = coinLayer.Visible && coinLayer.InputTransparent && coinLayer.NoActivate && coinLayer.NativeTopMost;
    }

    private void ReadSimulation()
    {
        try {
            var stream=companion.StandardOutput;
            string? line;
            while (!disposed && (line=stream.ReadLine()) is not null) Receive(line);
        } catch (IOException ex) { if (!disposed) lastProblem=ex.Message; }
        catch (ObjectDisposedException) when (disposed) { }
    }

    private void Send<T>(T message) => WriteCommand(JsonSerializer.Serialize(message));

    private void WriteCommand(string line)
    {
        if (disposed) return;
        try { lock (inputLock) companion.StandardInput.WriteLine(line); }
        catch (IOException) { }
    }

    private void Receive(string? value)
    {
        if (value is null) return;
        try
        {
            using var message = JsonDocument.Parse(value);
            var root = message.RootElement;
            switch (root.GetProperty("type").GetString())
            {
                case "palette":
                    ink=root.GetProperty("colors").EnumerateArray().Select(v=>v.GetInt32()).ToArray();
                    inkHeight=root.GetProperty("baseHeight").GetDouble();
                    scannerMask.AddSpriteColors(ink);
                    lastSkin=null;
                    break;
                case "frame":
                    var id=root.GetProperty("character").GetString() ?? "pip";
#if MICA_ONLY
                    if (id != "spider") break;
#endif
                    if (id is "cat" or "pip" or "spider") lastSkin=null;
                    else if(root.TryGetProperty("skin",out var skin))
                    {
                        var runs=skin.GetBytesFromBase64();
                        if(smoke is not null){skinFrames++;skinBytes+=runs.Length;}
                        var argb=new int[48*48];
                        int pos=0;
                        for(int i=0;i+1<runs.Length;i+=2)
                        {
                            int count=runs[i], index=runs[i+1];
                            if (pos+count>argb.Length || index>=ink.Length) break;
                            if(index!=0) argb.AsSpan(pos,count).Fill(unchecked((int)0xff000000)|ink[index]);
                            pos+=count;
                        }
                        if (pos==argb.Length) lastSkin=new PixelSkin(argb,inkHeight);
                    }
                    var frame = new Motion(root.GetProperty("x").GetDouble(), root.GetProperty("y").GetDouble(),
                        root.GetProperty("w").GetDouble(), root.GetProperty("h").GetDouble(), root.GetProperty("face").GetInt32(),
                        root.GetProperty("ground").GetBoolean(), root.GetProperty("resting").GetBoolean(), root.GetProperty("vx").GetDouble(), root.GetProperty("vy").GetDouble(), root.GetProperty("pose").GetInt32(), id,lastSkin,
                        root.TryGetProperty("silk",out var thread)?thread.EnumerateArray().Select(v=>v.GetInt32()).ToArray():null,
                        root.TryGetProperty("rig",out var mesh)?mesh.GetBytesFromBase64():null,
                        root.TryGetProperty("rigX",out var rigX)?rigX.GetInt32():0,
                        root.TryGetProperty("rigY",out var rigY)?rigY.GetInt32():0);
                    lock (framesLock)
                    {
                        nextFrame = frame;
                        if (!paintQueued && !disposed)
                        {
                            paintQueued = true;
                            sprite.BeginInvoke(renderLatest);
                        }
                    }
                    Interlocked.Increment(ref frames);
                    break;
                case "flyUnavailable":
                    if(smoke is null)sprite.BeginInvoke(()=>{if(!disposed)tray.ShowBalloonTip(1800,"Release a fly","No open space for a fly on this map.",ToolTipIcon.Info);});
                    break;
                case "fly":
                    bool visible=root.GetProperty("visible").GetBoolean();
                    var caught=root.GetProperty("caught").GetInt32();
                    double fx=0,fy=0,unit=1;
                    bool left=false;string flyInk="";
                    if(visible){
                        fx=root.GetProperty("x").GetDouble();fy=root.GetProperty("y").GetDouble();unit=root.GetProperty("unit").GetDouble();
                        left=root.GetProperty("face").GetInt32()<0;flyInk=root.GetProperty("ink").GetString()??"";
                    }
                    sprite.BeginInvoke(()=>{
                        if(disposed)return;
                        fliesCaught=caught;
                        var caption=caught>0?$"Release a fly ({caught} caught)":"Release a fly";
                        if(releaseFly.Text!=caption)releaseFly.Text=caption;
                        if(!visible || character!="spider" || mode=="pause" || display.IsEmpty){
                            flyLayer.Hide();scannerMask.Fly(Rectangle.Empty);return;
                        }
                        flyLayer.Render(display,fx,fy,unit,left,flyInk,layout.Scale);
                        scannerMask.Fly(flyLayer.Bounds);flyFrames++;
                    });
                    break;
                case "coins":
                    var points = root.GetProperty("items").EnumerateArray().Select(coin => new PointF(
                        coin.GetProperty("x").GetSingle(), coin.GetProperty("y").GetSingle())).ToArray();
                    var collected = root.GetProperty("collected").GetInt32();
                    sprite.BeginInvoke(() =>
                    {
                        if (disposed) return;
                        coinPoints = points;
                        coinsCollected = collected;
                        clearCoins.Enabled = points.Length > 0;
                        clearCoins.Text = $"Clear placed coins ({points.Length})";
                        tray.Text = $"{AppName} — {collected} collected · {points.Length} placed";
                        DrawCoins();
                    });
                    break;
                case "web":
                    var threads=root.GetProperty("lines").EnumerateArray().Select(l=>new MapLine(
                        l[0].GetInt32(),l[1].GetInt32(),l[2].GetInt32(),l[3].GetInt32(),l[4].GetInt32())).ToArray();
                    bool built=root.GetProperty("home").GetBoolean(),carrying=root.GetProperty("carrying").GetBoolean();
                    int stored=root.GetProperty("stored").GetInt32(),strands=root.GetProperty("strands").GetInt32();
                    if(smoke is not null && root.TryGetProperty("travelStrands",out var travel)) quietStrands=Math.Max(quietStrands,travel.GetInt32());
                    sprite.BeginInvoke(()=>{
                        if(disposed || character!="spider")return;
                        hasWeb=built;carryingPrey=carrying;
                        var webName=strands>3?$"Home web ({strands} strands)":"Starter web";
                        spinWeb.Text=built?(stored>0?$"{webName} · {stored} stored":webName):"Build a prey-storage home";
                        spinWeb.Enabled=mode!="pause" && !built;releaseFly.Enabled=mode!="pause" && !carrying;
                        webLines=threads;DrawMap();
                        if(testWeb && smokeClearSent && !built && threads.Length==0 && paintsAtWebClear<0)
                            paintsAtWebClear=sprite.PaintCount;
                    });
                    break;
                case "geometry":
                    var size = new Size(root.GetProperty("width").GetInt32(), root.GetProperty("height").GetInt32());
                    var lines = root.GetProperty("lines").EnumerateArray().Select(l => new MapLine(
                        (int)Math.Round(l[0].GetDouble()), (int)Math.Round(l[1].GetDouble()),
                        (int)Math.Round(l[2].GetDouble()), (int)Math.Round(l[3].GetDouble()), l[4].GetInt32())).ToArray();
                    sprite.BeginInvoke(() => { if (!disposed) { mapSize = size; mapLines = lines; DrawMap(); } });
                    break;
                case "captureDone":
                    if (root.GetProperty("success").GetBoolean())
                    {
                        var clean = scannerMask.CleanPixels;
                        if (snapshot.Length != clean.Length) snapshot = new byte[clean.Length];
                        clean.CopyTo(snapshot, 0);
                        acceptedArea = submittedArea;acceptedLayout=submittedLayout;
                    }
                    else retryCapture = true;
                    TryDelete();
                    Interlocked.Exchange(ref captureBusy, 0);
                    break;
                case "map":
                    if (smoke is not null) lock (mapTimes)
                    {
                        if(root.TryGetProperty("quiet",out var counters)) quietDiagnostics=counters.Clone();
                        if(root.TryGetProperty("sceneReset",out var reset) && reset.GetBoolean())sceneResets++;
                        smokeProfiles.Add(root.GetProperty("profile").GetString() ?? "");
                        if (root.TryGetProperty("cached",out var cached) && cached.GetBoolean()) cacheHits++;
                        else mapTimes.Add(root.GetProperty("ms").GetDouble());
                        if(root.TryGetProperty("reused",out var reused)) reusedBoxes+=reused.GetInt32();
                    }
                    Interlocked.Increment(ref maps);
                    break;
                case "route":
                    Interlocked.Increment(ref routes);
                    break;
                case "error":
                    lastProblem = root.GetProperty("message").GetString() ?? "Local inference stopped.";
                    break;
            }
        }
        catch (JsonException) { }
        catch (InvalidOperationException) when (disposed) { }
    }

    private string[] ObservedProfiles() { lock (mapTimes) return smokeProfiles.ToArray(); }

    private static double Median(List<double> values)
    {
        lock (values) return values.Count == 0 ? 0 : values.OrderBy(v=>v).ElementAt(values.Count / 2);
    }

    private void Tick()
    {
        var now = sinceStart.ElapsedMilliseconds;
        if (companion.HasExited || (smoke is not null && now >= (testQuiet ? 105000 : testWeb ? 26000 : 10500)))
        {
            if (smoke is not null)
                File.WriteAllText(smoke, JsonSerializer.Serialize(new { maps, routes, frames, motionDistance, lowestFoot,
                    paints = sprite.PaintCount, movingFps = sprite.MovingFps, movingP95Ms = sprite.MovingP95,
                    idlePaintsSkipped = sprite.IdlePaintsSkipped,
                    pulses=frameClock.Pulses, idleSlotsSkipped=frameClock.IdleSlotsSkipped, catPoses, paintedCharacters, skinFrames, skinBytes, profiles = ObservedProfiles(), smokeMapShown, smokeMapHidden, scannerMapPixels = scannerMask.MapPixels,
                    scannerSpritePixels = scannerMask.SpritePixels, scannerCoinPixels = scannerMask.CoinPixels,
                    sceneResets, spiderRigPaints=sprite.RigPaints, webSegmentsShown,quietStrands,quietDiagnostics=quietDiagnostics.ValueKind==JsonValueKind.Undefined?(JsonElement?)null:quietDiagnostics, spiderPaintsAfterWebClear=paintsAtWebClear<0?0:sprite.PaintCount-paintsAtWebClear, flyFrames, fliesCaught, coinsCollected, maxCoinsShown, monitorCount=layout.Areas.Length, coinMonitorsShown, coinOverlayVerified = smokeCoinOverlay, hotkey = sprite.HotkeyAvailable,
                    captures, identicalScans, tinyScans, incrementalScans, reusedBoxes, cacheHits, mapFullPaints=mapLayer.FullUpdates, mapDirtyPaints=mapLayer.PartialUpdates, captureMedianMs = Median(captureTimes), inferenceMedianMs = Median(mapTimes),
                    floor = display.Bottom, screenBottom = (Screen.PrimaryScreen ?? Screen.AllScreens[0]).Bounds.Bottom,
                    topmost = sprite.NativeTopMost, aboveForeground = sprite.AboveForeground(),
                    clickThrough = sprite.InputTransparent, noActivate = sprite.NoActivate, error = lastProblem }));
            ExitThread();
            return;
        }
        if (dropAt != 0 && now >= dropAt) { dropAt = 0; DropCoinAt(Cursor.Position); }
        if (mode == "pause") return;
        if (retryCapture && now >= captureAt) { retryCapture = false; forceCapture |= submittedFull; }
        if(now>=nextLayoutCheck){
            nextLayoutCheck=now+1000;
            var current=DesktopLayout.Read();
            if(!layout.Same(current)){layout=current;display=Rectangle.Empty;}
        }
        if (display.IsEmpty)
        {
            display=layout.Bounds;
            DrawMap();
            DrawCoins();
            forceCapture = true;
        }
        if(!testQuiet && smoke is not null && !smokeFlyReleased && character=="spider" && rendered is not null && now>1100){
            smokeFlyReleased=true;Send(new {type=testWeb?"spinWeb":"releaseFly"});
        }
        if(testWeb && !smokeClearSent && webLines.Length>0 && (hasWeb || now>10000)){
            smokeClearSent=true;clearWeb.PerformClick();releaseFly.PerformClick();
        }
        if (!testQuiet && smoke is not null && smokeRefreshes < 2 && now >= (smokeRefreshes + 1) * 3500)
        {
            forceCapture = true;
            smokeRefreshes++;
            showMap.PerformClick();
            if (character == "cat" && smokeRefreshes == 1) denseModel.PerformClick();
            if (smokeRefreshes == 2) smokeMapHidden = !showMap.Checked && (!mapLayer.Visible || webLines.Length>0);
            if (!testWeb && smokeRefreshes == (character=="spider"?2:1) && rendered is { } current)
            {
                foreach(var area in layout.Areas) DropCoinAt(new Point(area.Left+area.Width/2,area.Top+8));
                DropCoinAt(new Point(display.Left+(int)(current.X+current.W/2),display.Top+(int)(current.Y+current.H/2)));
            }
        }
        var dragging = (Control.MouseButtons & MouseButtons.Left) != 0 && layout.Contains(Cursor.Position);
        if (dragging) captureAt = Math.Min(captureAt, lastCapture + 200);
        if (now >= captureAt || forceCapture)
        {
            if (Interlocked.CompareExchange(ref captureBusy, 1, 0) == 0)
            {
                var forced = forceCapture;
                forceCapture = false;
                lastCapture = now;
                captureAt = now + (dragging ? 200 : idlePolls >= 3 ? 1900 : 650);
                Capture(forced);
            }
        }
        if ((mode == "cursor" || character != "pip") && now - sentCursor >= 90 && mouse != Cursor.Position)
        {
            mouse = Cursor.Position;
            if (layout.Contains(mouse)) Send(new { type = "cursor", x = mouse.X - display.X, y = mouse.Y - display.Y });
            else Send(new { type = "cursor" });
            sentCursor = now;
        }
    }

    private void RenderLatest()
    {
        Motion? frame;
        lock (framesLock) { paintQueued = false; frame = nextFrame; }
        if (disposed || mode == "pause" || display.IsEmpty) return;
        if (frame is null || ReferenceEquals(frame, rendered)) return;
        if (rendered is not null)
            motionDistance += Math.Sqrt(Math.Pow(frame.X - rendered.X, 2) + Math.Pow(frame.Y - rendered.Y, 2));
        rendered = frame;
        frameClock.Resting = frame.Resting;
        if (smoke is not null) { if(frame.Character=="cat")catPoses.Add(frame.Pose); if(frame.Skin is not null || frame.Character is "pip" or "cat" or "spider")paintedCharacters.Add(frame.Character); }
        lowestFoot = Math.Max(lowestFoot, display.Top + frame.Y + frame.H);
        sprite.Render(frame, display);
        scannerMask.Sprite(sprite.Bounds);
    }

    private static Bitmap CopyDesktop(Rectangle area)
    {
        var bitmap = new Bitmap(area.Width, area.Height, PixelFormat.Format24bppRgb);
        try
        {
            using var draw = Graphics.FromImage(bitmap);
            draw.CopyFromScreen(area.Location, Point.Empty, area.Size, CopyPixelOperation.SourceCopy);
            return bitmap;
        }
        catch { bitmap.Dispose(); throw; }
    }

    private async void Capture(bool forced)
    {
        var desktop=layout;
        var area=desktop.Bounds;
        bool full=forced || desktop!=acceptedLayout;
        var paths=desktop.Areas.Select((_,i)=>scratch+"."+i+".bmp").ToArray();
        capturePaths=paths;
        bool sent = false;
        var timer = Stopwatch.StartNew();
        try
        {
            var scan = await Task.Run(() =>
            {
                scannerMask.Begin();
                using var pixels = CopyDesktop(area);
                scannerMask.Clean(pixels, area);
                PixelDamage? damage = null;
                double changedFraction=area!=acceptedArea && !acceptedArea.IsEmpty ? 1.0 : 0.0;
                if (area==acceptedArea)
                {
                    damage = PixelDamage.Compare(snapshot, scannerMask.CleanPixels, area.Size, scannerMask.CleanStride, out var span);
                    // Clean pixels exclude the pet, prey and silk. Tiny local
                    // changes (caret, clock, hover) do not evict the home.
                    changedFraction=span<24?0:PixelDamage.SceneFraction(snapshot,scannerMask.CleanPixels,area.Size,scannerMask.CleanStride);
                    if (!full && span < 24)
                    {
                        if (span == 0) identicalScans++; else tinyScans++;
                        return (send:false,damage,changedFraction);
                    }
                }
                for(int i=0;i<paths.Length;i++)scannerMask.SaveCapture(paths[i],desktop.Local(desktop.Areas[i]));
                if (disposed) TryDelete();
                return (send:true,damage,changedFraction);

            });
            if (disposed || desktop!=layout) return;
            captures++;
            if (smoke is not null) captureTimes.Add(timer.Elapsed.TotalMilliseconds);
            if (!scan.send) { idlePolls++; return; }
            idlePolls = 0;
            submittedArea = area;submittedLayout=desktop;
            submittedFull = full;
            if (!full && scan.damage is not null) incrementalScans++;
            Send(new { type="capture",paths,layout=desktop.Describe(),damage=full?null:scan.damage,activityDamage=full?scan.damage:null,scan.changedFraction });
            sent = true;
        }
        catch (Exception error) when (error is IOException or ExternalException or ArgumentException)
        {
            lastProblem = error.Message;
            forceCapture |= full;
        }
        finally
        {
            scannerMask.End();
            if (!sent) { TryDelete(); Interlocked.Exchange(ref captureBusy, 0); }
        }
    }

    private void TryDelete()
    {
        foreach(var path in capturePaths){
            try { File.Delete(path); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
    }

    protected override void ExitThreadCore()
    {
        disposed = true;
        clock.Stop();silkMouse.Stop();
        tray.Visible = false;
        mapLayer.Close();
        coinLayer.Close();flyLayer.Close();
        sprite.Close();
        if (!companion.HasExited)
        {
            try {
                companion.StandardInput.Close();
                if (!companion.WaitForExit(750)) companion.Kill(entireProcessTree: true);
            }
            catch (InvalidOperationException) { }
        }
#if MICA_ONLY
        behavior?.Dispose();
#else
        if(playground is {HasExited:false})playground.Kill(entireProcessTree:true);
        playground?.Dispose();
#endif
        TryDelete();
        base.ExitThreadCore();
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing && !resourcesReleased)
        {
            resourcesReleased=true;
#if !MICA_ONLY
            characterSwitch.Dispose();
#endif
            frameClock.Dispose();
            clock.Dispose();silkMouse.Dispose();
            tray.ContextMenuStrip?.Dispose();
            tray.Dispose();
            ownIcon?.Dispose();
            companion.Dispose();
            outputReader.Join(1000);
            mapLayer.Dispose();
            coinLayer.Dispose();flyLayer.Dispose();
            sprite.Dispose();
        }
        base.Dispose(disposing);
    }
}

internal abstract class OverlayForm : Form
{
    private const int Layered = 0x80000, Transparent = 0x20, NoActivation = 0x08000000, ToolWindow = 0x80;
    private const int HitTest = 0x84, HitTransparent = -1;
    private const int NativeTopMostFlag = 0x8;
    private const uint NoOwnerZOrder = 0x0200, NoActivatePosition = 0x0010;
    private static readonly nint InsertAboveTopmost = -1;
    private LayerSurface? surface;
    public bool InputTransparent => (GetWindowLong(Handle, -20) & Transparent) != 0;
    public bool NoActivate => (GetWindowLong(Handle, -20) & NoActivation) != 0;
    public bool NativeTopMost => (GetWindowLong(Handle, -20) & NativeTopMostFlag) != 0;

    public bool AboveForeground()
    {
        var foreground = GetForegroundWindow();
        if (foreground == 0 || foreground == Handle) return false;
        for (var window = GetWindow(foreground, 3); window != 0; window = GetWindow(window, 3))
            if (window == Handle) return true;
        return false;
    }

    protected OverlayForm()
    {
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        TopMost = true;
        StartPosition = FormStartPosition.Manual;
        SetStyle(ControlStyles.Opaque | ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint,true);
        AutoScaleMode = AutoScaleMode.None;
    }

    protected override bool ShowWithoutActivation => true;

    protected override CreateParams CreateParams
    {
        get
        {
            var options = base.CreateParams;
            options.ExStyle |= Layered | Transparent | ToolWindow | NoActivation;
            return options;
        }
    }

    protected override void WndProc(ref Message message)
    {
        if (message.Msg == HitTest) { message.Result = (nint)HitTransparent; return; }
        base.WndProc(ref message);
    }

    protected abstract void DrawLayer(Graphics graphics,Rectangle dirty);

    protected void Present(Rectangle rect, Rectangle? dirty=null)
    {
        if(rect.Width<=0 || rect.Height<=0){Hide();return;}
        if(surface is null || surface.Size!=rect.Size){
            var next=new LayerSurface(rect.Size);
            surface?.Dispose();surface=next;dirty=null;
        }
        var client=new Rectangle(Point.Empty,rect.Size);
        var damage=dirty is null?client:Rectangle.Intersect(client,dirty.Value);
        if(damage.Width>0 && damage.Height>0)surface.Present(Handle,rect.Location,damage,DrawLayer);
        if(!Visible)Show();
        if(!NativeTopMost)SetWindowPos(Handle,InsertAboveTopmost,0,0,0,0,NoActivatePosition|NoOwnerZOrder|3);
    }

    protected override void Dispose(bool disposing)
    {
        if(disposing){surface?.Dispose();surface=null;}
        base.Dispose(disposing);
    }

    [DllImport("user32.dll")] [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetWindowPos(nint handle, nint insertAfter, int x, int y, int w, int h, uint flags);

    [DllImport("user32.dll")]
    private static extern nint GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern nint GetWindow(nint handle, uint command);

    [DllImport("user32.dll", EntryPoint = "GetWindowLongW")]
    private static extern int GetWindowLong(nint handle, int index);
}





internal sealed class Sprite : OverlayForm
{
    internal event Action? CoinHotkey;
    internal bool HotkeyAvailable { get; private set; }
    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        HotkeyAvailable = RegisterHotKey(Handle, 1, 0x4003, (uint)Keys.C); // MOD_NOREPEAT | CONTROL | ALT
    }
    protected override void OnHandleDestroyed(EventArgs e)
    {
        if (HotkeyAvailable) UnregisterHotKey(Handle, 1);
        HotkeyAvailable = false;
        base.OnHandleDestroyed(e);
    }
    protected override void WndProc(ref Message message)
    {
        if (message.Msg == 0x0312 && message.WParam == (IntPtr)1) { CoinHotkey?.Invoke(); return; }
        base.WndProc(ref message);
    }
    [DllImport("user32.dll")]
    private static extern bool RegisterHotKey(nint handle, int id, uint modifiers, uint key);
    [DllImport("user32.dll")]
    private static extern bool UnregisterHotKey(nint handle, int id);

    private Motion? motion;
    private readonly Bitmap dynamicImage=new(48,48,PixelFormat.Format32bppArgb);
    private Rectangle paintClip;
    private readonly Bitmap micaAtlas=LoadMica("mica"), mica64=LoadMica("mica-64"), mica32=LoadMica("mica-32");
    private readonly Bitmap micaRig=LoadMica("mica-rig");
    private readonly PointF[] rigQuad=new PointF[3];
    public int RigPaints {get;private set;}
    private readonly Pen dragline=new(Color.FromArgb(0x97,0xb9,0xb0));
    private static Bitmap LoadMica(string name)
    {
        using var stream=typeof(Sprite).Assembly.GetManifestResourceStream($"DeskPip.{name}.png")!;
        using var sheet=new Bitmap(stream);
        return new Bitmap(sheet);
    }
#if MICA_ONLY
    private readonly Bitmap[] pipPoses = [], catPoses = [];
#else
    private readonly Bitmap[] pipPoses = LoadPoses("pip"), catPoses = LoadPoses("cat");
#endif
    private readonly Stopwatch paintTimer = Stopwatch.StartNew();
    private Motion? measuredFrame;
    private Rectangle lastWindow;
    private double lastPaint;
    private readonly List<double> gaps = new();
    internal bool MeasurePaint;
    public int PaintCount { get; private set; }
    public int IdlePaintsSkipped { get; private set; }
    public double MovingFps => gaps.Count == 0 ? 0 : 1000 / gaps.Average();
    public double MovingP95 => gaps.Count == 0 ? 0 : gaps.OrderBy(v=>v).ElementAt((int)((gaps.Count - 1) * .95));

    private static Bitmap[] LoadPoses(string atlas)
    {
        using var stream = typeof(Sprite).Assembly.GetManifestResourceStream($"DeskPip.{atlas}.png")
            ?? throw new InvalidOperationException($"Missing sprite atlas for {atlas}.");
        using var sheet = new Bitmap(stream);
        return Enumerable.Range(0, sheet.Width / 36).Select(i =>
            sheet.Clone(new Rectangle(i * 36, 0, 36, 36), PixelFormat.Format32bppArgb)).ToArray();
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) { dynamicImage.Dispose(); micaRig.Dispose(); micaAtlas.Dispose(); mica64.Dispose(); mica32.Dispose(); dragline.Dispose(); foreach (var pose in pipPoses.Concat(catPoses)) pose.Dispose(); }
        base.Dispose(disposing);
    }
    public void Render(Motion frame, Rectangle display)
    {
        var prior = motion;
        motion = frame;
        var skin = frame.Skin;
        if(skin is not null && !ReferenceEquals(prior?.Skin,skin))
        {
            var bits=dynamicImage.LockBits(new Rectangle(0,0,48,48),ImageLockMode.WriteOnly,PixelFormat.Format32bppArgb);
            try { Marshal.Copy(skin.Colors,0,bits.Scan0,skin.Colors.Length); }
            finally { dynamicImage.UnlockBits(bits); }
        }
        var scale = frame.H / (skin?.BaseHeight ?? (frame.Character == "spider" ? 52 : frame.Character == "cat" ? 16 : 22));
        int side = frame.Character=="spider" ? 128 : skin is null ? 36 : 48;
        var width = (int)Math.Round(side * scale);
        var height = width;
        var originX=frame.X + frame.W / 2 - side * .5 * scale;
        var originY=frame.Y + frame.H - (frame.Character=="spider" ? 78 : skin is null ? 30 : 36) * scale;
        if(frame.Character=="spider"){
            int orientation=frame.Pose%8;
            if(orientation>=4){
                originX+=(orientation>=6?-1:1)*(frame.W/2-23*scale);
                originY+=13*scale-frame.H/2;
            } else if(orientation>=2)originY+=26*scale-frame.H;
        }
        originX+=frame.RigX*scale;originY+=frame.RigY*scale;
        var x = display.X + (int)Math.Round(originX);
        var y = display.Y + (int)Math.Round(originY);
        var window = new Rectangle(x, y, width, height);
        var priorClip = paintClip;
        paintClip = Rectangle.Intersect(window, display);
        paintClip.Offset(-x, -y);
        if (Visible && window == lastWindow && NativeTopMost && priorClip == paintClip &&
            frame.Silk is null && prior?.Silk is null && prior?.Pose == frame.Pose && frame.Rig.AsSpan().SequenceEqual(prior.Rig) && prior.Face == frame.Face && prior.Character == frame.Character && ReferenceEquals(prior.Skin,skin))
        {
            IdlePaintsSkipped++;
            return;
        }
        lastWindow = window;
        Present(window);
    }

    protected override void DrawLayer(Graphics g,Rectangle dirty)
    {
        if (motion is not { } frame) return;
        var client=new Rectangle(Point.Empty,lastWindow.Size);
        g.SetClip(paintClip, CombineMode.Intersect);
        if (MeasurePaint && !ReferenceEquals(measuredFrame, frame))
        {
            var now = paintTimer.Elapsed.TotalMilliseconds;
            static bool Moving(Motion m) => Math.Abs(m.Vx) > 12 || Math.Abs(m.Vy) > 12;
            if (measuredFrame is not null && Moving(measuredFrame) && Moving(frame))
                gaps.Add(now - lastPaint);
            measuredFrame = frame;
            lastPaint = now;
            PaintCount++;
        }
        g.InterpolationMode = InterpolationMode.NearestNeighbor;
        g.PixelOffsetMode = PixelOffsetMode.Half;
        if(frame.Character=="spider"){
            if(frame.Silk is {Length:4} line){
                var x=line[0];var y=line[1];var ex=line[2];var ey=line[3];
                var unit=client.Width/128f;
                dragline.Width=Math.Max(1f,1.5f*unit);
                g.DrawLine(dragline,x*unit,y*unit,ex*unit,ey*unit);
            }
            if(frame.Rig is {Length:150} rig){
                if(MeasurePaint)RigPaints++;
                var unit=client.Width/128f;
                for(int i=0;i<25;i++){
                    bool body=i==12;
                    int bone=i>12?i-1:i;
                    var source=body?new Rectangle(0,0,80,40):new Rectangle(bone%3*40,48+14*(bone/3),40,14);
                    for(int k=0;k<3;k++)rigQuad[k]=new PointF(rig[i*6+k*2]*unit,rig[i*6+k*2+1]*unit);
                    g.DrawImage(micaRig,rigQuad,source,GraphicsUnit.Pixel);
                }
                return;
            }
            var tile=frame.Pose;
            var sheet=client.Width*.78<=32 ? mica32 : client.Width*.78<=64 ? mica64 : micaAtlas;
            int size=sheet.Width/8;
            g.DrawImage(sheet,client,new Rectangle(tile%8*size,tile/8*size,size,size),GraphicsUnit.Pixel);
            return;
        }
        if (frame.Skin is null && frame.Face < 0) { g.TranslateTransform(client.Width, 0); g.ScaleTransform(-1, 1); }
        var image=frame.Skin is null ? (frame.Character=="cat"?catPoses:pipPoses)[frame.Pose] : dynamicImage;
        g.DrawImage(image, client);
    }

}
