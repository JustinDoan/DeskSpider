import Cocoa
import WebKit
import Intents
import ApplicationServices

@MainActor
final class Host: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate {
    let item=NSStatusBar.system.statusItem(withLength:NSStatusItem.variableLength)
    var panel:SilkPanel!
    var view:WKWebView!
    var journal:WKWebView?
    var notebook:NSWindow?
    var lastMap=""
    var tick=0
    let checking=CommandLine.arguments.contains("--check")
    var fixture:NSWindow?
    var isolated=false
    let terrain=Terrain()
    let store=HabitatStore()
    let defaults=UserDefaults.standard
    var buttons=[String:NSMenuItem]()
    var quiet=false, automatic=false, persistentCut=false, ready=false, quitting=false
    var lastFocus:Bool?
    var focusSignal:Bool?
    var icons=[[Int]]()
    var scanPending=false
    var saveError=false
    var timer:Timer?

    func button(_ menu:NSMenu,_ title:String,_ id:String){
        let entry=menu.addItem(withTitle:title,action:#selector(command(_:)),keyEquivalent:"")
        entry.target=self;entry.representedObject=id;buttons[id]=entry
    }
    func section(_ menu:NSMenu,_ name:String)->NSMenu{
        let entry=menu.addItem(withTitle:name,action:nil,keyEquivalent:"")
        let sub=NSMenu(title:name);entry.submenu=sub;return sub
    }
    func configureMenu(){
        let menu=NSMenu()
        button(menu,"Mica’s Journal…","journal")
        button(menu,"Roam","roam")
        button(menu,"Follow Cursor","cursor")
        button(menu,"Quiet Companion","quiet")
        button(menu,"Follow macOS Focus","automatic")
        button(menu,"Pause","pause")
        menu.addItem(.separator())
        let food=section(menu,"Offer a Treat")
        for insect in ["Fly","Gnat","Moth","Cricket"] {
            button(food,insect,insect=="Fly" ? "release-fly":"pet-"+insect.lowercased())
        }
        button(menu,"Build a Home","spin-web")
        button(menu,"Repair Home","repair")
        let corners=section(menu,"Relocate Home")
        for (name,id) in [("Choose Automatically","auto"),("Top Left","tl"),("Top Right","tr"),("Bottom Left","bl"),("Bottom Right","br")]{
            button(corners,name,"corner-"+id)
        }
        button(menu,"Cut Silk   ·   Esc to Finish","cut")
        button(menu,"Fade Web Over Windows","fade-web")
        button(menu,"Clear Travel Silk","clear-web")
        button(menu,"Reset Home…","reset-home")
        menu.addItem(.separator())
        let settings=section(menu,"Desktop Awareness")
        button(settings,"Icon Positions via Accessibility","ax")
        button(settings,"Local Screen Analysis","vision")
        button(settings,"Show Climbable Edges","show-geometry")
        button(menu,"Return Mica to Start","respawn")
        menu.addItem(.separator())
        menu.addItem(withTitle:"Quit Mica",action:#selector(NSApplication.terminate(_:)),keyEquivalent:"q")
        item.menu=menu
        buttons["roam"]?.state = .on
        syncMenu()
    }
    func syncMenu(){
        item.button?.title = panel?.cutting == true ? "✂️" : "🕷️"
        buttons["fade-web"]?.state=defaults.bool(forKey:"fadeWeb") ? .on:.off
        buttons["cut"]?.state=persistentCut ? .on:.off
        buttons["quiet"]?.state=quiet ? .on:.off
        buttons["automatic"]?.state=automatic ? .on:.off
        buttons["vision"]?.state=terrain.enabled ? .on:.off
        buttons["ax"]?.state=defaults.bool(forKey:"icons") && AXIsProcessTrusted() ? .on:.off
        buttons["automatic"]?.title=automatic && lastFocus==nil ? "Follow macOS Focus · Waiting for Status":"Follow macOS Focus"
        buttons["journal"]?.title=saveError ? "Mica’s Journal · Save Failed":"Mica’s Journal…"
    }
    func makeView(_ name:String,frame:NSRect)->WKWebView {
        let config=WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController.add(self,name:"mica")
        if checking {
            config.userContentController.addUserScript(WKUserScript(source:"window.onerror=(m,s,l,c)=>webkit.messageHandlers.mica.postMessage('FAIL '+String(m)+' '+l+' '+c)",injectionTime:.atDocumentStart,forMainFrameOnly:true))
        }
        let web=WKWebView(frame:frame,configuration:config)
        let root=Bundle.main.resourceURL!
        web.navigationDelegate=self
        web.loadFileURL(root.appendingPathComponent(name),allowingReadAccessTo:root)
        return web
    }
    func applicationDidFinishLaunching(_ notification:Notification){
        if !checking {
            quiet=defaults.bool(forKey:"quiet")
            automatic=defaults.bool(forKey:"automatic")
            lastFocus=defaults.object(forKey:"focus") as? Bool
            terrain.enabled=defaults.bool(forKey:"vision") && CGPreflightScreenCaptureAccess()
        }
        configureMenu()
        let f=NSScreen.screens[0].frame
        panel=SilkPanel(contentRect:f,styleMask:[.borderless,.nonactivatingPanel],backing:.buffered,defer:false)
        panel.isOpaque=false;panel.backgroundColor = .clear;panel.hasShadow=false
        panel.hidesOnDeactivate=false;panel.ignoresMouseEvents=true
        panel.level = NSWindow.Level(rawValue:NSWindow.Level.statusBar.rawValue+1)
        panel.collectionBehavior=[.canJoinAllSpaces,.fullScreenAuxiliary,.ignoresCycle,.stationary]
        panel.setFrame(f,display:false)
        view=makeView("index.html",frame:NSRect(origin:.zero,size:f.size))
        view.setValue(false,forKey:"drawsBackground")
        panel.contentView=view
        panel.stroke={ [weak self] p,down in self?.view.evaluateJavaScript("desktop.cut(\(p.x),\(p.y),\(down))") }
        panel.endCut={ [weak self] in self?.setCut(false) }
        panel.orderFrontRegardless()
        if checking {DispatchQueue.main.asyncAfter(deadline:.now()+30){exit(2)}}
    }
    func openJournal(){
        if notebook==nil {
            let f=NSRect(x:0,y:0,width:620,height:680)
            let window=NSWindow(contentRect:f,styleMask:[.titled,.closable,.resizable,.miniaturizable],backing:.buffered,defer:false)
            window.isReleasedWhenClosed=false
            window.title="Mica’s Journal"
            window.minSize=NSSize(width:440,height:540)
            journal=makeView("journal.html",frame:f)
            window.contentView=journal;window.center()
            notebook=window
        }
        NSApp.activate(ignoringOtherApps:true)
        notebook?.makeKeyAndOrderFront(nil)
        view.evaluateJavaScript("desktop.journal()")
    }
    func webView(_ webView:WKWebView,didFinish navigation:WKNavigation!){
        if webView===journal {view.evaluateJavaScript("desktop.journal()")}
    }
    func setCut(_ on:Bool){
        persistentCut=on
        changeCapture(on)
        if on {panel.makeKey()}
        else if panel.isKeyWindow {panel.resignKey()}
        syncMenu()
    }
    func changeCapture(_ on:Bool){
        guard panel.cutting != on else {return}
        panel.cutting=on;panel.ignoresMouseEvents = !on
        if !on {panel.stroke?(.zero,false);NSCursor.arrow.set()}
        else {NSCursor.crosshair.set()}
        syncMenu()
    }
    func setQuiet(_ value:Bool){
        quiet=value
        if !checking {defaults.set(value,forKey:"quiet")}
        view?.evaluateJavaScript("desktop.quiet(\(value))")
        if value {buttons["cursor"]?.state = .off;buttons["roam"]?.state = .on}
        syncMenu()
    }
    func focusChanged(_ value:Bool){
        guard automatic,lastFocus != value else {return}
        lastFocus=value;defaults.set(value,forKey:"focus");setQuiet(value)
    }
    func application(_ application:NSApplication, open urls:[URL]){
        for url in urls where url.scheme=="deskspidermica" {
            if url.host=="focus-on" || url.host=="focus-off" {
                focusSignal=url.host=="focus-on"
                if ready {focusChanged(url.host=="focus-on")}
            }
        }
    }
    func pollFocus(){
        guard automatic,!checking else {return}
        let center=INFocusStatusCenter.default
        if center.authorizationStatus == .authorized, let value=center.focusStatus.isFocused {focusChanged(value)}
    }
    func confirm(_ title:String,_ info:String,_ accept:String)->Bool{
        let alert=NSAlert();alert.messageText=title;alert.informativeText=info
        alert.addButton(withTitle:accept);alert.addButton(withTitle:"Cancel")
        NSApp.activate(ignoringOtherApps:true)
        return alert.runModal() == .alertFirstButtonReturn
    }
    @objc func command(_ entry:NSMenuItem){
        guard let id=entry.representedObject as? String else {return}
        switch id {
        case "journal":setCut(false);openJournal();return
        case "fade-web":
            let fade = !defaults.bool(forKey:"fadeWeb")
            defaults.set(fade,forKey:"fadeWeb")
            view.evaluateJavaScript("desktop.fadeWeb(\(fade))")
            syncMenu();return
        case "cut":setCut(!persistentCut);return
        case "quiet":setQuiet(!quiet);return
        case "automatic":
            automatic.toggle();defaults.set(automatic,forKey:"automatic")
            lastFocus=nil;defaults.removeObject(forKey:"focus")
            if automatic {
                let center=INFocusStatusCenter.default
                if center.authorizationStatus == .notDetermined {center.requestAuthorization{ _ in }}
                pollFocus()
            }
            syncMenu();return
        case "vision":
            if terrain.enabled {terrain.enabled=false;terrain.clear()}
            else {
                guard confirm("Use local screen analysis?","Mica looks for edges and movement on your primary display. Images stay in memory and are never saved or uploaded. macOS may ask for Screen Recording access.","Enable") else {return}
                terrain.enabled=CGPreflightScreenCaptureAccess() || CGRequestScreenCaptureAccess()
            }
            defaults.set(terrain.enabled,forKey:"vision");syncMenu();return
        case "ax":
            let on = !defaults.bool(forKey:"icons") || !AXIsProcessTrusted()
            if on && !AXIsProcessTrusted() {
                _ = AXIsProcessTrustedWithOptions(["AXTrustedCheckOptionPrompt":true] as CFDictionary)
            }
            defaults.set(on,forKey:"icons");icons=[];syncMenu();return
        case "reset-home":
            guard confirm("Reset Mica’s home?","This clears the hammock, saved food, and construction progress, including the backup. Her trust and Journal stay intact.","Reset Home") else {return}
        case "roam","cursor":
            if id=="cursor" && quiet {setQuiet(false)}
            buttons["roam"]?.state=id=="roam" ? .on:.off
            buttons["cursor"]?.state=id=="cursor" ? .on:.off
        case "pause","show-geometry":
            entry.state=entry.state == .on ? .off:.on
            if id=="pause" {entry.title=entry.state == .on ? "Resume":"Pause"}
        default:break
        }
        action(id)
    }
    func action(_ id:String){
        guard id.allSatisfy({$0.isLetter || $0.isNumber || $0=="-"}) else {return}
        view.evaluateJavaScript("desktop.action('\(id)')")
        if notebook?.isVisible==true {view.evaluateJavaScript("desktop.journal()")}
    }
    func applicationShouldTerminate(_ sender:NSApplication)->NSApplication.TerminateReply{
        guard ready,!checking,!quitting else {return .terminateNow}
        quitting=true
        timer?.invalidate()
        view.evaluateJavaScript("desktop.persist()"){_,_ in sender.reply(toApplicationShouldTerminate:true)}
        return .terminateLater
    }
    func userContentController(_ controller:WKUserContentController,didReceive message:WKScriptMessage){
        guard let event=message.body as? String,message.frameInfo.isMainFrame else {return}
        if message.webView===journal {
            if checking && event.hasPrefix("FAIL") {NSLog("%@",event);exit(1)}
            if event.hasPrefix("action:pet-") {action(String(event.dropFirst(7)))}
            return
        }
        if event.hasPrefix("journal:"){
            let json=String(event.dropFirst(8))
            if let data=json.data(using:.utf8),let value=try? JSONSerialization.jsonObject(with:data) {
                journal?.callAsyncJavaScript("window.updateJournal(data)",arguments:["data":value],in:nil,in:.page)
            }
            return
        }
        if !checking && (event.hasPrefix("save:") || event.hasPrefix("resetSave:")){
            let reset=event.hasPrefix("resetSave:")
            do {try store.write(Data(event.dropFirst(reset ? 10:5).utf8),reset:reset);saveError=false}
            catch {saveError=true}
            if let home=try? JSONSerialization.jsonObject(with:Data(event.dropFirst(reset ? 10:5).utf8)) as? [String:Any],
                let saved=home["home"] as? [String:Any] {
                let selected=(saved["pinned"] as? Bool == true) ? saved["corner"] as? String : "auto"
                for c in ["auto","tl","tr","bl","br"] {buttons["corner-"+c]?.state=c==selected ? .on:.off}
            }
            syncMenu()
            return
        }
        if event=="ready" {
            if let focusSignal {focusChanged(focusSignal)}
            let save=checking ? "null":store.read()
            let fade = !checking && defaults.bool(forKey:"fadeWeb")
            view.evaluateJavaScript("desktop.init(\(save),\(checking),\(quiet),\(fade))")
            ready=true;lastMap="";tick=0
        }
        if checking {NSLog("Mica %@",event)}
        if checking {
            switch event {
            case "ready":
                guard panel.ignoresMouseEvents && !panel.isOpaque else { exit(1) }
                let frame = panel.frame
                let w = NSWindow(contentRect:NSRect(x:frame.midX-120,y:frame.midY,width:240,height:120),
                                 styleMask:.borderless,backing:.buffered,defer:false)
                w.isReleasedWhenClosed = false
                w.orderFrontRegardless()
                fixture = w
                view.evaluateJavaScript("void checkMica(\(w.windowNumber))")
            case "move":
                if let w = fixture { w.setFrameOrigin(NSPoint(x:w.frame.minX+100,y:w.frame.minY)) }
            case "close": fixture?.close()
            case "isolate": isolated = true
            case "done":
                journal=makeView("journal.html",frame:NSRect(x:0,y:0,width:620,height:680))
                DispatchQueue.main.asyncAfter(deadline:.now()+1) {
                    self.journal?.evaluateJavaScript("document.querySelector('#coats button')!=null && document.querySelector('#status').textContent==='Quiet companion'") { value, _ in
                        guard value as? Bool == true else {NSLog("Journal failed");exit(1)}
                        NSLog("Mica PASS Journal bridge")
                        exit(0)
                    }
                }
            default:
                if let entry=buttons[event], let menu=entry.menu, let index=menu.items.firstIndex(of:entry) {
                    menu.performActionForItem(at:index)
                } else if !event.hasPrefix("PASS ") { exit(1) }
            }
        }
        guard event=="ready" else {return}
        update()
        timer?.invalidate()
        timer=Timer.scheduledTimer(timeInterval:0.05,target:self,selector:#selector(update),userInfo:nil,repeats:true)
    }
    private var trackedScreen:CGDirectDisplayID?
    private var screenKey="primary"
    func scan(_ screen:NSScreen){
        let id=CGMainDisplayID()
        if trackedScreen != id {
            trackedScreen=id
            terrain.clear()
            icons=[]
            screenKey=CGDisplayCreateUUIDFromDisplayID(id).map { CFUUIDCreateString(nil,$0.takeRetainedValue()) as String } ?? String(id)
        }
        let f=screen.frame,v=screen.visibleFrame
        if panel.frame != f {panel.setFrame(f,display:true);terrain.clear();icons=[]}
        let insets=[f.maxY-v.maxY,v.minY-f.minY,v.minX-f.minX,f.maxX-v.maxX].map{Int($0)}
        let rows=CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements],kCGNullWindowID) as? [[String:Any]] ?? []
        var boxes=[[Int]](),visible=[CGRect]()
        let bounds=CGRect(origin:.zero,size:f.size)
        for row in rows {
            guard row[kCGWindowLayer as String] as? Int==0,
                  let id=row[kCGWindowNumber as String] as? Int,
                  let rect=row[kCGWindowBounds as String] as? NSDictionary,
                  let r=CGRect(dictionaryRepresentation:rect) else {continue}
            let b=r.intersection(bounds)
            if b.width>90 && b.height>60 && !visible.contains(where:{$0.contains(b)}) {
                visible.append(b)
                boxes.append([id,Int(b.minX),Int(b.minY),Int(b.maxX),Int(b.maxY)])
            }
        }
        if !checking {
            if insets[0]>0 {boxes.append([-1,0,0,Int(f.width),insets[0],2])}
            if let left=screen.auxiliaryTopLeftArea, let right=screen.auxiliaryTopRightArea {
                boxes.append([-2,Int(left.maxX),0,Int(right.minX),Int(left.height),2])
            }
            if defaults.bool(forKey:"icons") && AXIsProcessTrusted(){
                if !scanPending && tick%30==0 {
                    scanPending=true
                    let size=f.size,desktop = !visible.contains(where:{$0.width>f.width*0.97 && $0.height>f.height*0.85})
                    Task {
                        let result=await Task.detached(priority:.utility){iconGeometry(size,desktopVisible:desktop)}.value
                        icons=result;scanPending=false
                    }
                }
                boxes.append(contentsOf:icons.filter { icon in
                    let center=CGPoint(x:(icon[1]+icon[3])/2,y:(icon[2]+icon[4])/2)
                    return !visible.contains(where:{$0.contains(center)})
                })
            } else {icons=[]}
            boxes.append(contentsOf:terrain.ledges)
        }
        let map="desktop.map(\(f.width),\(f.height),\(boxes),\(insets),'\(screenKey)')"
        if map != lastMap {
            lastMap=map
            view.evaluateJavaScript(map){[weak self] _,err in
                if err != nil {self?.lastMap=""; if self?.checking==true {NSLog("Map failed %@",String(describing:err))}}
            }
        }
    }
    @objc func update(){
        guard !isolated,let screen=NSScreen.screens.first else {return}
        let idle=CGEventSource.secondsSinceLastEventType(.combinedSessionState,eventType:CGEventType(rawValue:0xffffffff) ?? .mouseMoved)
        if tick%40==0 {
            pollFocus();syncMenu()
            if terrain.enabled && !CGPreflightScreenCaptureAccess(){terrain.enabled=false;terrain.clear()}
        }
        if tick%5==0 && terrain.enabled && !quiet && idle<300 && buttons["pause"]?.state != .on {terrain.capture(screen)}
        // Follow dragged windows at the input cadence. Keep idle scans inexpensive.
        if tick%10==0 || NSEvent.pressedMouseButtons & 1 != 0 {scan(screen)}
        if tick%20==0 && notebook?.isVisible==true {view.evaluateJavaScript("desktop.journal()")}
        let f=screen.frame,p=NSEvent.mouseLocation
        let flags=NSEvent.modifierFlags.intersection([.control,.option,.command,.shift])
        let shortcut=flags == [.control,.option] && f.contains(p)
        if persistentCut && CGEventSource.keyState(.combinedSessionState,key:53){setCut(false)}
        if !persistentCut {changeCapture(shortcut)}
        let motion=terrain.motion,light=terrain.light
        let dragging=NSEvent.pressedMouseButtons & 1 != 0
        let scrolling=CGEventSource.secondsSinceLastEventType(.combinedSessionState,eventType:.scrollWheel)<0.12
        view.evaluateJavaScript("desktop.point(\(p.x-f.minX),\(f.maxY-p.y),\(idle.isFinite ? idle:0),\(panel.cutting),\(motion?.x ?? -1),\(motion?.y ?? -1),\(light?.x ?? -1),\(light?.y ?? -1),\(dragging),\(scrolling))")
        tick+=1
    }
}
let app=NSApplication.shared
let host=Host()
app.delegate=host
app.run()
