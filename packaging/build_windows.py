"""Build the offline x64 Windows download with Python 3.12, Node, .NET 10 and the VS C++ redistributables."""
import argparse
import gzip
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import urllib.request
from compact_host import mica_payload, prepare as prepare_compact
from native_features import compile_features
from slim_opencv import build_opencv
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
HERE = ROOT / "packaging"
CACHE = Path(os.environ["LOCALAPPDATA"]) / "DeskHopperBuild"
RELEASE = ROOT / "releases" / "DeskHopper-Windows-x64.exe"
COMPACT_RELEASE = ROOT / "releases" / "DeskHopper-Compact-Windows-x64.exe"
MICA_RELEASE = ROOT / "releases" / "Mica-Windows-x64.exe"
EMBED = "python-3.12.10-embed-amd64.zip"
PY_HASH = "4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3"
SEVEN_VERSION = "26.06"
SEVEN_HASH = "e80db2dad715a6c5adabe292d31ed54e11f4e9b99ca349827b50573b175891bc"

def seven_zip():
    tool = CACHE / ("7zr-" + SEVEN_VERSION + ".exe")
    if not tool.exists():
        urllib.request.urlretrieve(
            f"https://github.com/ip7z/7zip/releases/download/{SEVEN_VERSION}/7zr.exe", tool)
    if digest(tool) != SEVEN_HASH:
        raise ValueError("7zr failed its checksum")
    return tool

def runtime_member(name):
    parts = Path(name).parts
    return not (name.startswith(("numpy/_core/include/", "numpy/f2py/",
                                 "PIL/_imagingft.", "PIL/_imagingtk.", "PIL/_imagingcms."))
                or "tests" in parts or name.endswith((".pyi", ".h", ".hpp", ".lib")))

NODE_TOOLS = """live_desktop.mjs desktop_simulation.js stable_geometry.mjs support_motion.mjs support_motion_weights.json stepped_example.mjs""".split()
TOOLS = """
compact_model.py geometry_accel.py geometry_core.py context_geometry.py tiled_selector.py shape_refinement.py
occluded_panels.py surface_context.py surface_context_weights.json""".split()
MODELS = """compact/desktop.npz compact/web.npz compact/detail.npz compact/context.npz context-selector/dense/selection.json
stepped-geometry/replay.json stepped-geometry/screenshot.png""".split()

def digest(file):
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()

def copy(source, dest):
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, dest)

def python_payload(stage):
    target = stage / "runtime/python"
    target.mkdir(parents=True)
    embed = CACHE / EMBED
    if not embed.exists():
        urllib.request.urlretrieve("https://www.python.org/ftp/python/3.12.10/" + EMBED, embed)
    if digest(embed) != PY_HASH:
        raise ValueError("Embedded Python archive failed its checksum")
    with ZipFile(embed) as z:
        for item in z.infolist():
            # Network, TLS and screenshot hashing run outside the Python worker.
            if item.filename not in {"pythonw.exe", "python.cat", "_sqlite3.pyd", "sqlite3.dll", "winsound.pyd",
                                     "_ssl.pyd", "_hashlib.pyd", "libssl-3.dll", "libcrypto-3.dll"}:
                z.extract(item, target)
    (target/"python312._pth").write_text("python312.zip\n.\npackages\n../../tools\nimport site\n")
    for line in (HERE/"wheels.lock").read_text().splitlines():
        filename, expected = line.split()
        wheel = CACHE/"wheels"/filename
        wheel.parent.mkdir(exist_ok=True)
        if not wheel.exists():
            name, version = filename.split("-")[:2]
            url = "https://download.pytorch.org/whl/cpu" if name=="torch" else "https://pypi.org/simple"
            subprocess.run([sys.executable,"-m","pip","download","--no-deps","--only-binary=:all:",
                            "--index-url",url,"-d",str(wheel.parent),name+"=="+version],check=True)
        if digest(wheel) != expected:
            raise ValueError("Wheel failed its checksum: "+filename)
        with ZipFile(wheel) as z:
            for item in z.infolist():
                # The project builds the image-processing module below. Preserve the wheel notices.
                if runtime_member(item.filename) and not item.filename.startswith("cv2/"):
                    z.extract(item,target/"packages")
    cv=build_opencv(CACHE,[ROOT/"tools"/t for t in TOOLS if t.endswith(".py")],stage/"notices/OpenCV")
    copy(cv,target/"packages"/cv.name)
    redist = list(Path(os.environ["ProgramFiles(x86)"],"Microsoft Visual Studio").glob(
        "*/*/VC/Redist/MSVC/*/x64/Microsoft.VC143.CRT"))
    if not redist:
        raise RuntimeError("Install the Visual Studio x64 VC143 redistributable files on the build machine")
    newest=max(redist,key=lambda p:tuple(map(int,p.parents[1].name.split("."))))
    for dll in newest.glob("*.dll"):
        copy(dll,target/dll.name)

def build(stage,work,release,compact=False,mica=False):
    compact = compact or mica
    manifest=json.loads((ROOT/"runs/compact/manifest.json").read_text())
    for name,entry in manifest.items():
        checkpoint = ROOT/"runs"/entry["checkpoint"]
        export = ROOT/"runs/compact"/(name+".npz")
        if not export.is_file() or digest(export) != entry["export_sha256"]:
            raise ValueError(f"Missing or modified detector export: {export}")
        if checkpoint.is_file() and digest(checkpoint) != entry["source_sha256"]:
            raise ValueError("Re-export the changed checkpoint with tools/export_selector.py before packaging")
    desktop=stage/"desktop"
    subprocess.run(["dotnet","publish",str(ROOT/"native/DeskPip.csproj"),"-c","Release",
                    "-p:DesktopPackage=true",f"-p:MicaOnly={str(mica).lower()}",f"-p:CompactDesktop={str(compact).lower()}","-p:PlatformTarget=x64","-p:DebugSymbols=false","-p:DebugType=None",
                    "-o",str(desktop)],check=True)
    node=Path(shutil.which("node"))
    if compact:
        (desktop/"Microsoft.Web.WebView2.Core.xml").unlink(missing_ok=True)
        prepare_compact(stage)
    else:
        copy(node,stage/"runtime/node.exe")
        copy(node.parent/"LICENSE",stage/"notices/Node.txt")
    nuget=Path(os.environ.get("NUGET_PACKAGES",Path.home()/".nuget/packages"))
    assets=json.loads((ROOT/"native/obj/project.assets.json").read_text(encoding="utf-8-sig"))
    for name,entry in assets["libraries"].items():
        if entry["type"]!="package":
            continue
        package=nuget/entry["path"]
        for notice in package.iterdir():
            if notice.is_file() and notice.name.upper().startswith(("LICENSE","THIRD-PARTY","THIRD_PARTY")):
                copy(notice,stage/"notices"/name/notice.name)
    copy(ROOT/"LICENSE",stage/"LICENSE")
    copy(ROOT/"NOTICE",stage/"NOTICE")
    copy(HERE/"7zip-license.txt",stage/"notices/7-Zip-license.txt")
    (stage/"notices/7-Zip.txt").write_text(
        "Unmodified 7zr from the 7-Zip "+SEVEN_VERSION+" release"+". Source and license: https://github.com/ip7z/7zip/tree/26.06\n")
    python_payload(stage)
    compile_features(stage/"tools/geometry_features.dll")
    for item in TOOLS + ([] if compact else NODE_TOOLS):
        copy(ROOT/"tools"/item,stage/"tools"/item)
    for item in MODELS:
        copy(ROOT/"runs"/item,stage/"runs"/item)
    for item in ([] if compact else ["server.mjs","runtime.mjs"]):
        copy(ROOT/item,stage/item)
    if mica:
        # The Windows sprite renderer embeds the atlases directly.
        cast = subprocess.check_output(["node", "--input-type=module", "-e",
            "import {characterNames} from './dist/creatures.js'; console.log(Object.keys(characterNames).join(' '));"],
            cwd=ROOT, text=True).split()
        excluded = {f"{name}.js" for name in cast if name != "spider"}
        excluded.update({"app.js", "play.js", "playground.js", "window-seat.js", "pip-pose.js", "pixels.js"})
        for file in (ROOT/"dist").glob("*.js"):
            if file.name not in excluded:
                copy(file,stage/"dist"/file.name)
    else:
        for asset in ("mica-rig.png","mica.png","mica-64.png","mica-32.png","pip.png","cat.png"):
            copy(ROOT/"dist"/asset,stage/"dist"/asset)
        for pattern in ["*.js","*.css","*.html"]:
            for file in (ROOT/"dist").glob(pattern):
                copy(file,stage/"dist"/file.name)
    # Exercise every detector against a known playable scene using only the bundled runtimes.
    check = """import {predictor,profileSensitivity} from './runtime.mjs';
const predict=predictor(process.cwd());
for(const profile of ['desktop','web','context','dense','detail']){
 const r=await predict('runs/stepped-geometry/screenshot.png',profileSensitivity(profile).balanced,profile);
 if(!r.labels.some(b=>b.outline) || !r.labels.some(b=>b.type==='floor'))throw Error(profile+' lost stepped geometry');
 console.log(profile,r.labels.length);
}
process.exit(0);"""
    env={k:v for k,v in os.environ.items() if not k.startswith(("LDG_","PYTHON","NODE_","DOTNET_"))}
    env.update(PATH=str(Path(os.environ["SystemRoot"])/"System32"),USERPROFILE=str(work/"clean user"))
    if compact:
        service_command=[str(stage/"runtime/python/python.exe"),"-B","tools/portable_server.py"]
    else:
        service_command=[str(stage/"runtime/node.exe"),"server.mjs"]
        subprocess.run([str(stage/"runtime/node.exe"),"--input-type=module","-e",check],
                       cwd=stage,env=env,check=True,timeout=135)
    service_env={**env,"LDG_DATA_DIR":str(work/"empty dataset"),"LDG_PORT":"0"}
    service=subprocess.Popen(service_command,cwd=stage,env=service_env,
                             stdout=subprocess.PIPE,text=True)
    try:
        url=service.stdout.readline().strip()
        if not url.startswith("http://127.0.0.1:"):
            raise RuntimeError("Packaged playground did not report a loopback address")
        with urllib.request.urlopen(url+"/api/screenshots",timeout=8) as response:
            if json.load(response)!=[]:
                raise RuntimeError("Fresh player dataset is not empty")
        if compact:
            for profile in ("desktop","web","context","dense","detail"):
                request=urllib.request.Request(url+"/api/examples/stepped-workspace/predict?profile="+profile,method="POST")
                with urllib.request.urlopen(request,timeout=35) as response:
                    labels=json.load(response)["labels"]
                    if not any("outline" in b for b in labels) or not any(b["type"]=="floor" for b in labels):
                        raise ValueError(profile+" lost stepped geometry")
                    print(profile,len(labels))
    finally:
        service.terminate()
        service.wait()
    if mica:
        mica_payload(stage)
    archive=work/"desktop.7z"
    archiver=seven_zip()
    print("Compressing the offline payload",flush=True)
    subprocess.run([str(archiver),"a","-t7z","-mx=9","-md=64m","-mmt=2","-ms=on","-mqs=on",
                    "-mtm=off","-xr!__pycache__","-bd","-bso0",str(archive),"."],cwd=stage,check=True)
    key=digest(archive)[:20]
    decoder=work/"unpack.gz"
    decoder.write_bytes(gzip.compress(archiver.read_bytes(),compresslevel=9,mtime=0))
    launcher=work/"Launcher.cs"
    launcher.write_text((HERE/"Launcher.cs").read_text(encoding="utf-8-sig").replace("__PAYLOAD_ID__",key))
    compiler=Path(os.environ["SystemRoot"],"Microsoft.NET/Framework64/v4.0.30319/csc.exe")
    exe=work/("Mica.exe" if mica else "DeskHopper.exe")
    icon=ROOT/"native"/("mica.ico" if mica else "pip.ico")
    subprocess.run([str(compiler),"/define:MICA_ONLY" if mica else "/define:FULL_DESKTOP","/nologo","/target:winexe","/platform:x64","/optimize+",
                    "/r:System.Windows.Forms.dll","/r:System.Drawing.dll","/win32icon:"+str(icon),
                    "/resource:"+str(decoder)+",unpack.gz","/resource:"+str(archive)+",desktop.7z","/out:"+str(exe),str(launcher)],check=True)
    if compact and exe.stat().st_size>=20_000_000:
        raise ValueError(f"Compact package is over budget at {exe.stat().st_size:,} bytes")
    release.parent.mkdir(exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=release.parent,suffix=".tmp",delete=False) as out:
        tmp=Path(out.name)
    try:
        copy(exe,tmp)
        os.replace(tmp,release)
    finally:
        tmp.unlink(missing_ok=True)
    print(f"{release} ({release.stat().st_size:,} bytes), cache {key}",flush=True)

if __name__=="__main__":
    if sys.version_info[:2]!=(3,12) or sys.maxsize<2**32:
        raise SystemExit("Build with 64-bit Python 3.12")
    CACHE.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="dh-",dir=CACHE) as temp:
        parser=argparse.ArgumentParser()
        variant=parser.add_mutually_exclusive_group()
        variant.add_argument("--compact",action="store_true",help="Build all six creatures with WebView2")
        variant.add_argument("--full",action="store_true",help="Build all six creatures with bundled Node.js")
        variant.add_argument("--mica",action="store_true",help="Build Mica with native behavior controls and WebView2 (default)")
        parser.add_argument("--output",type=Path)
        args=parser.parse_args()
        args.mica=not (args.compact or args.full)
        release=args.output or (MICA_RELEASE if args.mica else COMPACT_RELEASE if args.compact else RELEASE)
        build(Path(temp)/"app",Path(temp),release.resolve(),args.compact,args.mica)
