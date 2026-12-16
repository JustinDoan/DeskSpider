"""Build the offline Mac app from Desk Hopper's playground."""
import base64, os, plistlib, shutil, subprocess, json
from argparse import ArgumentParser
from pathlib import Path
from tempfile import TemporaryDirectory

parser = ArgumentParser(description='Build and ad hoc sign Mica.app.')
parser.add_argument('--universal', action='store_true', help='Build for Apple Silicon and Intel Macs.')
args = parser.parse_args()

os.chdir(Path(__file__).resolve().parents[1])
app = Path('Mica.app/Contents')
res = app/'Resources'
res.mkdir(parents=True, exist_ok=True)
(app/'MacOS').mkdir(exist_ok=True)
(app/'Info.plist').write_bytes(plistlib.dumps(dict(
    CFBundleExecutable='Mica', CFBundleIdentifier='local.deskspider.Mica',
    CFBundleName='Mica', CFBundlePackageType='APPL', LSUIElement=True,
    LSMinimumSystemVersion='14.0', NSFocusStatusUsageDescription='Mica can rest near her hammock when you turn on Focus.',
    CFBundleURLTypes=[dict(CFBundleURLName='Mica Quiet Companion',CFBundleURLSchemes=['deskspidermica'])])))
for path in [Path('NOTICE'), Path('LICENSE'), Path('macos/journal.html'), Path('dist/mica-64.png')]:
    shutil.copy(path,res)
def bundle(source):
    return subprocess.check_output([os.getenv('ESBUILD','esbuild'),'--bundle','--minify',
        '--format=iife','--target=safari17'],cwd='dist',input=source,text=True)
worker=bundle(Path('dist/route-worker.js').read_text())
js=Path('dist/play.js').read_text()
js,sep,_=js.partition("\nsceneMenu.value=")
assert sep
def replace(old,new):
    global js
    assert old in js,old
    js=js.replace(old,new)
replace("new Worker('/route-worker.js',{type:'module'})",
        "new Worker(URL.createObjectURL(new Blob(["+json.dumps(worker)+"],{type:'text/javascript'})))")
replace("api('/api/spider-weights').then", "Promise.resolve(null).then")
images = {"/"+p.name: "data:image/png;base64,"+base64.b64encode(p.read_bytes()).decode()
          for p in Path("dist").glob("*.png")}
js = "const sprites="+json.dumps(images)+";\n"+js
for name in ["pipArt","catArt","micaRigImage","image"]:
    import re
    js=re.sub(r"\b"+name+r"\.src\s*=\s*([^;]+);",name+r".src=sprites[\1];",js)
replace("view.y=(view.h-world.height*view.scale)/2;", "view.y=(view.h-world.height*view.scale)/2; alignDesktop();")
replace("context.drawImage(display.image,0,0,world.width,world.height);","")
replace("accumulated+=delta;", "if(!window.paused)accumulated+=delta;")
replace("    movement(now);", "    if(!macMovement(now))movement(now);")
# Only accelerate the wild prey clock, never flight or chase physics.
replace("&& !coins.items.length,web);",
        "&& !coins.items.length && !macQuiet && !personality.sleeping,web,2.5);")
replace("const explicit=(coin?", "const explicit=habitat.reach() ?? (coin?")
replace("flies=createFlyHabitat()", "flies=createPreyGroup()")
replace("release.disabled=!!flies.fly", "release.disabled=flies.full")
replace("if(character==='spider' && !web.carrying)flies.advance", "if(character==='spider')flies.advance")
replace("sampleMica(world,body,tile,now,web.contactNodes)", "personality.rig(tile,now)")
replace("micaPose(body,now)", "personality.pose(body,now)")
replace("drawMicaRig(context,micaRigImage,rig)", "drawMicaRig(context,companion.art(micaRigImage),rig)")
replace("context.drawImage(image,(tile%8)", "context.drawImage(companion.art(image),(tile%8)")
replace("if(character==='spider' && flies.fly){",
        "if(character==='spider' && !macQuiet && !personality.sleeping && !companion.drawTreat() && flies.fly){")
replace("    drawPip(now);", """    if(macStarted){
      context.save(); habitat.draw(now); context.restore();
      drawPip(now);
      context.save(); habitat.foreground(now); context.restore();
      context.save(); personality.draw(now); context.restore();
      context.save(); companion.draw(now); context.restore();
    }""")
parts=[Path('macos',name+'.js').read_text() for name in ('overlay','prey','weave','home','personality','companion','check')]
(res/'overlay.js').write_text(bundle('\n'.join([js,*parts,"postMica('ready');"])))
html=Path('dist/play.html').read_text().replace('<link rel="stylesheet" href="/play.css">','''
<style>body{margin:0}body *{visibility:hidden}
#viewport,#game{visibility:visible;position:fixed;inset:0;width:100%;height:100%}
body{overflow:hidden}</style>''').replace('type="module" src="/play.js"','defer src="overlay.js"')
(res/'index.html').write_text(html)
def compile_mica(arch, output):
    subprocess.run(
        ['swiftc', '-swift-version', '6', '-O', '-target', f'{arch}-apple-macosx14.0',
         *sorted(Path('macos').glob('*.swift')), '-o', output],
        check=True,
    )

binary = app/'MacOS/Mica'
if args.universal:
    with TemporaryDirectory() as directory:
        slices = []
        for arch in ('arm64', 'x86_64'):
            output = Path(directory)/arch
            compile_mica(arch, output)
            slices.append(output)
        subprocess.run(['lipo', '-create', *slices, '-output', binary], check=True)
else:
    compile_mica(os.uname().machine, binary)
subprocess.run(['codesign','--force','--sign','-',app.parent],check=True)
