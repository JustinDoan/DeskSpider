import Cocoa
import WebKit

struct HabitatStore {
    let root=URL.applicationSupportDirectory.appendingPathComponent("DeskSpider-Mica",isDirectory:true)
    var main:URL { root.appendingPathComponent("habitat.json") }
    var backup:URL { root.appendingPathComponent("previous.json") }
    func valid(_ data:Data)->Bool {
        guard data.count<2_000_000,
              let object=try? JSONSerialization.jsonObject(with:data) as? [String:Any],
              object["version"] as? Int == 1 else {return false}
        guard let home=object["home"] as? [String:Any],home["version"] as? Int == 1,
              let corner=home["corner"] as? String,["tl","tr","bl","br"].contains(corner),
              let knots=home["knots"] as? Int,(0...217).contains(knots),
              home["seed"] is NSNumber, let damage=home["damage"] as? [Int],
              damage.allSatisfy({$0>=0 && $0<knots}) else {return false}
        return ["personality","companion"].allSatisfy {object[$0] is [String:Any]}
    }
    func read()->String {
        for file in [main,backup] {
            if let data=try? Data(contentsOf:file), valid(data),let value=String(data:data,encoding:.utf8){return value}
        }
        return "null"
    }
    func write(_ data:Data, reset:Bool) throws {
        guard valid(data) else {throw CocoaError(.fileWriteUnknown)}
        try FileManager.default.createDirectory(at:root,withIntermediateDirectories:true,attributes:[.posixPermissions:0o700])
        if reset {
            try data.write(to:backup,options:.atomic)
        } else if let old=try? Data(contentsOf:main),valid(old) {
            if data==old{return}
            try old.write(to:backup,options:.atomic)
        }
        try data.write(to:main,options:.atomic)
    }
}

final class SilkPanel:NSPanel {
    var cutting=false
    var stroke:((CGPoint,Bool)->Void)?
    var endCut:(()->Void)?
    override var canBecomeKey:Bool {cutting}
    override func sendEvent(_ event:NSEvent) {
        if cutting {
            let p=CGPoint(x:event.locationInWindow.x,y:frame.height-event.locationInWindow.y)
            switch event.type {
            case .leftMouseDown,.leftMouseDragged:stroke?(p,true);return
            case .leftMouseUp:stroke?(p,true);stroke?(p,false);return
            case .keyDown where event.keyCode==53:endCut?();return
            default:break
            }
        }
        super.sendEvent(event)
    }
}
