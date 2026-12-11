"""Loopback-only playground for the Windows build that uses the system JS engine."""
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
import json
import os
from pathlib import Path
import re
import shutil
import struct
import subprocess
from threading import Lock
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[1]
DATA = Path(os.environ["LDG_DATA_DIR"])
PRESETS = json.loads((ROOT/"tools/presets.json").read_text())
SAMPLE = ROOT/"runs/stepped-geometry/screenshot.png"
IDS = re.compile(r"[a-f0-9-]{36}")
SIDES = ["top", "right", "bottom", "left"]
write_lock = Lock()
detector_lock = Lock()
predictor = None
os.environ["OPENBLAS_NUM_THREADS"] = "1"


class Problem(Exception):
    def __init__(self, status, message):
        self.status = status
        super().__init__(message)


def now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def read(file):
    if not file.is_file():
        raise Problem(404, "Screenshot not found.")
    return json.loads(file.read_text(encoding="utf-8-sig"))


def save(file, value):
    temp = file.with_name(uuid4().hex+".tmp")
    try:
        temp.write_text(json.dumps(value, allow_nan=False), encoding="utf-8")
        temp.replace(file)
    finally:
        temp.unlink(missing_ok=True)


def upload(image, name):
    if len(image) < 33 or image[:8] != b"\x89PNG\r\n\x1a\n" or image[12:16] != b"IHDR":
        raise Problem(400, "Could not read the screenshot.")
    width, height = struct.unpack(">II", image[16:24])
    if not width or not height or max(width, height)>10000 or width*height>36_000_000:
        raise Problem(400, "Image dimensions exceed the supported size.")
    uid, stamp = str(uuid4()), now()
    item = dict(schemaVersion=1, id=uid, filename=(name or "Screenshot.png")[:180],
                width=width, height=height, app="", reviewed=False, revision=0,
                createdAt=stamp, updatedAt=stamp, labels=[])
    temp = DATA/("."+uid)
    temp.mkdir()
    try:
        (temp/"screenshot.png").write_bytes(image)
        save(temp/"labels.json", item)
        temp.rename(DATA/uid)
    finally:
        if temp.exists():
            shutil.rmtree(temp)
    return item


def valid_outline(points):
    if not isinstance(points, list) or not 4 <= len(points) <= 64:
        return False
    if any(not isinstance(p, list) or len(p)!=2 or any(type(x)!=int or not 0<=x<=1000 for x in p)
           for p in points):
        return False
    if any(min(axis)!=0 or max(axis)!=1000 for axis in zip(*points)):
        return False
    edges = [(min(x,a), min(y,b), max(x,a), max(y,b)) for (x,y),(a,b)
             in zip(points, points[1:]+points[:1])]
    for i,(l,t,r,b) in enumerate(edges):
        prev = edges[i-1]
        if (l==r)==(t==b) or (l==r)==(prev[0]==prev[2]):
            return False
        for j in range(i+2, len(edges)):
            if i==0 and j==len(edges)-1:
                continue
            x,y,u,v = edges[j]
            if l<=u and x<=r and t<=v and y<=b:
                return False
    return True


def labels(items, width, height):
    if not isinstance(items,list) or len(items)>3000:
        raise Problem(400, "Invalid labels.")
    seen, result = set(), []
    for item in items:
        if not isinstance(item,dict):
            raise Problem(400, "Invalid label.")
        uid,kind = item.get("id"),item.get("type")
        if not isinstance(uid,str) or not IDS.fullmatch(uid) or uid in seen or kind not in ("box","floor","wall"):
            raise Problem(400, "Invalid label.")
        seen.add(uid)
        x,y,u,v = (item.get(key) for key in ("x1","y1","x2","y2"))
        if (not all(type(n) is int for n in (x,y,u,v)) or not 0<=x<=u<width or not 0<=y<=v<height
                or (x==u)!=(kind=="wall") or (y==v)!=(kind=="floor")):
            raise Problem(400, "Invalid coordinates.")
        out = dict(id=uid,type=kind,x1=x,y1=y,x2=u,y2=v)
        if kind=="box":
            mode, sides = item.get("mode"), item.get("sides")
            if mode not in ("solid","enterable") or not isinstance(sides,list) or any(s not in SIDES for s in sides):
                raise Problem(400, "Invalid box behavior.")
            out.update(mode=mode,sides=[s for s in SIDES if s in sides])
            if "outline" in item:
                if mode!="solid" or not valid_outline(item["outline"]):
                    raise Problem(400, "Invalid stepped outline.")
                out["outline"]=item["outline"]
        result.append(out)
    return result


def program(value):
    if isinstance(value,dict):
        for key in ("curiosity","attention","lead"):
            value.setdefault(key,PRESETS["standardWeights"][key])
        if value.keys()==PRESETS["standardWeights"].keys() and all(
            type(value[c["id"]]) in (int,float) and c["min"]<=value[c["id"]]<=c["max"]
            for c in PRESETS["connections"]):
            return value
    raise Problem(400, "Invalid Mica weights.")


def predict(path, profile, sensitivity):
    global predictor
    with detector_lock:
        if predictor is None:
            from compact_model import make_predictor
            predictor = make_predictor(ROOT/"runs/compact")
        preset=PRESETS["presets"].get(profile,PRESETS["presets"]["desktop"])
        return predictor(profile).geometry(path,preset.get(sensitivity,preset["balanced"]),False)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send(self, value, status=200, mime="application/json; charset=utf-8"):
        data=value if isinstance(value,bytes) else json.dumps(value,allow_nan=False).encode()
        self.send_response(status)
        self.send_header("Content-Type",mime)
        self.send_header("Content-Length",str(len(data)))
        self.send_header("Cache-Control","no-store")
        self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("Content-Security-Policy","default-src 'self'; img-src 'self' blob:; frame-ancestors 'none'; object-src 'none'")
        self.end_headers()
        self.wfile.write(data)

    def body(self,limit):
        length = self.headers.get("Content-Length","")
        if not length.isdecimal() or int(length)>limit:
            raise Problem(413,"Request is too large.")
        return self.rfile.read(int(length))

    def route(self):
        host=f"127.0.0.1:{self.server.server_port}"
        if self.headers.get("Host")!=host or self.headers.get("Origin","http://"+host)!="http://"+host:
            raise Problem(403,"Use the local playground address.")
        method=self.command
        url=urlsplit(self.path)
        path=url.path
        params={k:v[0] for k,v in parse_qs(url.query).items()}
        if method=="GET":
            if path=="/health":
                return self.send({"app":"desktop-geometry"})
            name={"/":"index.html","/play":"play.html"}.get(path,path[1:])
            if re.fullmatch(r"[\w-]+\.(js|html|css|png)",name) and (ROOT/"dist"/name).is_file():
                mime={"js":"text/javascript","html":"text/html","css":"text/css","png":"image/png"}[name.split(".")[-1]]
                return self.send((ROOT/"dist"/name).read_bytes(),200,mime)
            if path=="/api/examples":
                return self.send([PRESETS["example"]])
            if path=="/api/screenshots":
                entries=[read(p/"labels.json") for p in DATA.iterdir() if p.is_dir() and IDS.fullmatch(p.name)]
                return self.send(sorted(entries,key=lambda e:e["createdAt"],reverse=True))
        if path=="/api/spider-weights":
            file=DATA/"spider-weights.json"
            if method=="GET":
                try:
                    return self.send(program(read(file)))
                except (Problem,ValueError):
                    return self.send(PRESETS["standardWeights"])
            if method=="PUT":
                value=program(json.loads(self.body(1024)))
                save(file,value)
                return self.send(value)
        if method=="POST":
            if path=="/api/overlay":
                character=params.get("character","pip")
                if character not in PRESETS["characters"]:
                    character="pip"
                subprocess.Popen([ROOT/"desktop/DeskPip.exe","--character="+character],cwd=ROOT)
                return self.send({"started":True})
            if path=="/api/capture":
                from PIL import ImageGrab
                stream=BytesIO()
                ImageGrab.grab().save(stream,format="PNG")
                return self.send(upload(stream.getvalue(),"Desktop "+now()[:19].replace("T"," ")+".png"),201)
            if path=="/api/screenshots":
                if self.headers.get("Content-Type")!="image/png":
                    raise Problem(415,"Expected a PNG screenshot.")
                return self.send(upload(self.body(48*1024*1024),params.get("name")),201)
        match=re.fullmatch(r"/api/(examples|screenshots)/([a-z0-9-]+)(?:/(predict|image))?",path)
        if match:
            library,uid,op=match.groups()
            example=library=="examples"
            if example and uid==PRESETS["example"]["id"]:
                image=SAMPLE
            elif not example and IDS.fullmatch(uid):
                file=DATA/uid/"labels.json"
                image=DATA/uid/"screenshot.png"
                if method=="PUT" and op is None and self.headers.get("Content-Type")=="application/json":
                    changes=json.loads(self.body(1024*1024))
                    with write_lock:
                        item=read(file)
                        if not isinstance(changes,dict) or changes.get("revision")!=item["revision"]:
                            raise Problem(409,"This screenshot changed in another tab. Reload to get its latest labels.")
                        if not isinstance(changes.get("app"),str) or not isinstance(changes.get("reviewed"),bool):
                            raise Problem(400,"Invalid screenshot metadata.")
                        item.update(app=changes["app"].strip()[:120],reviewed=changes["reviewed"],
                            labels=labels(changes.get("labels"),item["width"],item["height"]),
                            revision=item["revision"]+1,updatedAt=now())
                        save(file,item)
                    return self.send(item)
                if method=="GET" and op is None:
                    return self.send(read(file))
            else:
                raise Problem(404,"Unknown screenshot.")
            if not image.is_file():
                raise Problem(404,"Unknown screenshot.")
            if method=="GET" and op=="image":
                return self.send(image.read_bytes(),200,"image/png")
            if method=="POST" and op=="predict":
                profile=params.get("profile","context" if example else "desktop")
                return self.send(predict(image,profile,params.get("sensitivity")))
        raise Problem(404,"Page not found.")

    def handle_request(self):
        try:
            self.route()
        except Problem as error:
            self.send({"error":str(error)},error.status)
        except (ValueError,UnicodeError):
            self.send({"error":"Invalid request."},400)
        except (BrokenPipeError,ConnectionResetError):
            pass
        except Exception:
            self.send({"error":"Could not complete the local request."},503)

    do_GET=do_PUT=do_POST=handle_request


if __name__=="__main__":
    DATA.mkdir(parents=True,exist_ok=True)
    with ThreadingHTTPServer(("127.0.0.1",int(os.environ.get("LDG_PORT","0"))),Handler) as server:
        print("http://127.0.0.1:"+str(server.server_port),flush=True)
        server.serve_forever()
