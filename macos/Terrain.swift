import Cocoa
import ScreenCaptureKit
import ApplicationServices

// Retain only quantized edge positions between samples. All pixels die with the call.
struct EdgeSampler {
    private(set) var light:CGPoint?
    private var previous = Set<Int>()
    private var previousLines = Set<[Int]>()
    private var previousWalls = Set<[Int]>()
    private var lastMotion: CGPoint?
    private var repeats = 0
    private var lastEvent = Date.distantPast
    mutating func sample(_ image:CGImage, size:CGSize) -> ([[Int]], CGPoint?) {
        let width = 400, height = max(60,Int(size.height / size.width * 400))
        var pixels = [UInt8](repeating:0,count:width*height)
        pixels.withUnsafeMutableBytes { ptr in
            guard let ctx = CGContext(data:ptr.baseAddress,width:width,height:height,bitsPerComponent:8,
                                      bytesPerRow:width,space:CGColorSpaceCreateDeviceGray(),bitmapInfo:0) else {return}
            ctx.interpolationQuality = .low
            ctx.draw(image,in:CGRect(x:0,y:0,width:width,height:height))
        }
        let scale = size.width / CGFloat(width)
        // Average small patches so isolated white pixels cannot attract moths.
        // Prefer the last bright patch when a document has many ties.
        var best=170
        var candidate:CGPoint?
        for y in stride(from:10,to:height-9,by:12) {
            for x in stride(from:10,to:width-9,by:12) {
                var sum=0
                for dy in stride(from:-6,through:6,by:3) {
                    for dx in stride(from:-6,through:6,by:3) {
                        sum+=Int(pixels[(y+dy)*width+x+dx])
                    }
                }
                let pt=CGPoint(x:CGFloat(x)*scale,y:CGFloat(y)*scale)
                let prior=light ?? CGPoint(x:size.width/2,y:size.height/2)
                let score=sum/25-Int(hypot(prior.x-pt.x,prior.y-pt.y)/scale/10)
                if score>best { best=score; candidate=pt }
            }
        }
        light=candidate
        var edges = Set<Int>(), lines = Set<[Int]>()
        for y in 2..<(height-2) {
            var start = -1, last = -1
            for x in 2..<(width-1) {
                let i = y*width+x
                let h = abs(Int(pixels[i])-Int(pixels[i-width])) > 33
                if h || abs(Int(pixels[i])-Int(pixels[i-1])) > 33 {edges.insert(i)}
                if h {
                    if start < 0 {start = x}
                    last = x
                }
                if start >= 0 && (x-last > 1 || x == width-2) {
                    if last-start >= 11 && last-start < 360 { lines.insert([start,y,last]) }
                    start = -1
                }
            }
        }
        // Require two observations. A transient animation is not a platform.
        let stable = lines.intersection(previousLines)
        previousLines = lines
        let ranked = stable.sorted { a,b in
            let d = (a[2]-a[0]) - (b[2]-b[0])
            return d != 0 ? d>0 : (a[1]*width+a[0] < b[1]*width+b[0])
        }
        var ledges = [[Int]]()
        for l in ranked.prefix(120) {
            let x = Int(CGFloat(l[0])*scale), y = Int(CGFloat(l[1])*scale), end = Int(CGFloat(l[2])*scale)
            if ledges.contains(where:{abs($0[2]-y)<32 && $0[1]<end+8 && $0[3]>x-8}) {continue}
            ledges.append([-1000000-l[1]*width-l[0],x,y,end,y,1])
            if ledges.count==18 {break}
        }
        // Thin upright contours can be climbed, without turning image interiors
        // into solid rectangles. Keep the strongest few to bound the planner.
        var walls=Set<[Int]>()
        for x in 2..<(width-2) {
            var start = -1
            for y in 2..<(height-1) {
                let i=y*width+x
                if abs(Int(pixels[i])-Int(pixels[i-1]))>36 && y<height-2 {
                    if start<0 {start=y}
                } else if start>=0 {
                    if y-start>=16 {walls.insert([x,start,y])}
                    start = -1
                }
            }
        }
        let upright=walls.intersection(previousWalls).sorted { a,b in
            let d=(a[2]-a[1])-(b[2]-b[1])
            return d != 0 ? d>0 : a[0]*height+a[1] < b[0]*height+b[1]
        }
        previousWalls=walls
        for wall in upright.prefix(8) {
            let x=Int(CGFloat(wall[0])*scale)
            ledges.append([-2000000-wall[0]*height-wall[1],x,Int(CGFloat(wall[1])*scale),x,Int(CGFloat(wall[2])*scale),3])
        }
        let delta = edges.symmetricDifference(previous)
        previous = edges
        var target: CGPoint?
        if (8...260).contains(delta.count) {
            var left=width,right=0,top=height,bottom=0
            for p in delta {
                left=min(left,p%width);right=max(right,p%width)
                top=min(top,p/width);bottom=max(bottom,p/width)
            }
            if right-left<30 && bottom-top<22 {
                let c=CGPoint(x:CGFloat(left+right)*scale/2,y:CGFloat(top+bottom)*scale/2)
                if let old=lastMotion, hypot(c.x-old.x,c.y-old.y)<50 {repeats+=1} else {repeats=0}
                lastMotion=c
                if repeats<4 && Date().timeIntervalSince(lastEvent)>7 {
                    target=c
                    lastEvent=Date()
                }
            }
        } else if delta.isEmpty {repeats=0}
        return (ledges,target)
    }
}

@MainActor
final class Terrain {
    var enabled=false
    private var sampler=EdgeSampler()
    private var filter:SCContentFilter?
    private var filterTime=Date.distantPast
    private var active=false
    private var generation=0
    private(set) var ledges=[[Int]]()
    private var target:CGPoint?
    private var until=Date.distantPast
    var light:CGPoint? {enabled ? sampler.light : nil}
    var motion:CGPoint? {Date()<until ? target : nil}
    func clear(){
        generation+=1; filter=nil; ledges=[]; target=nil; sampler=EdgeSampler()
    }
    func capture(_ screen:NSScreen) {
        guard enabled, !active, let id=screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? UInt32 else {return}
        active=true
        let g=generation, size=screen.frame.size
        Task {
            defer {active=false}
            do {
                if filter == nil || Date().timeIntervalSince(filterTime)>30 {
                    let content=try await SCShareableContent.excludingDesktopWindows(false,onScreenWindowsOnly:true)
                    guard generation==g, let display=content.displays.first(where:{$0.displayID==id}),
                        let own=content.applications.first(where:{$0.processID==ProcessInfo.processInfo.processIdentifier}) else {return}
                    filter=SCContentFilter(display:display,excludingApplications:[own],exceptingWindows:[])
                    filterTime=Date()
                }
                guard let filter else {return}
                let config=SCStreamConfiguration()
                config.width=400;config.height=max(60,Int(400*size.height/size.width))
                config.showsCursor=false
                let image=try await SCScreenshotManager.captureImage(contentFilter:filter,configuration:config)
                guard generation==g,enabled else {return}
                let result=sampler.sample(image,size:size)
                ledges=result.0
                if let p=result.1 {target=p;until=Date().addingTimeInterval(1.8)}
            } catch {if generation==g {clear();enabled=false}}
        }
    }
}

// Read geometry and role only. No labels, paths, or values are requested.
func iconGeometry(_ size:CGSize, desktopVisible:Bool) -> [[Int]] {
    guard AXIsProcessTrusted() else {return []}
    func read(_ item:AXUIElement,_ name:String)->CFTypeRef? {
        var value:CFTypeRef?
        AXUIElementCopyAttributeValue(item,name as CFString,&value)
        return value
    }
    var boxes=[[Int]]()
    for bundle in (desktopVisible ? ["com.apple.dock","com.apple.finder"] : ["com.apple.dock"]) {
        guard let pid=NSRunningApplication.runningApplications(withBundleIdentifier:bundle).first?.processIdentifier else {continue}
        let root=AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(root,0.05)
        var queue=[root],index=0
        while index<queue.count && index<160 && boxes.count<60 {
            let el=queue[index];index+=1
            let role=read(el,kAXRoleAttribute) as? String ?? ""
            if role=="AXDockItem" || role=="AXImage" || role=="AXButton" || role=="AXIcon" {
                guard let a=read(el,kAXPositionAttribute), let b=read(el,kAXSizeAttribute),
                      CFGetTypeID(a)==AXValueGetTypeID(),CFGetTypeID(b)==AXValueGetTypeID() else {continue}
                var p=CGPoint.zero,s=CGSize.zero
                guard AXValueGetValue(a as! AXValue,.cgPoint,&p), AXValueGetValue(b as! AXValue,.cgSize,&s),
                      s.width>=20 && s.width<180 && s.height>=20 && s.height<180,
                      p.x>=0 && p.y>=0 && p.x+s.width<=size.width+1 && p.y+s.height<=size.height+1 else {continue}
                boxes.append([-2000-boxes.count,Int(p.x),Int(p.y),Int(p.x+s.width),Int(p.y+s.height),2])
            } else if role != "AXMenuBar" && role != "AXMenu" && queue.count<160 {
                if let children=read(el,kAXChildrenAttribute) as? [AXUIElement] {queue.append(contentsOf:children.prefix(160-queue.count))}
            }
        }
    }
    return boxes
}
