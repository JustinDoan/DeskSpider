"""Prepare the WebView2 simulation and shared playground metadata."""
import json
from pathlib import Path
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[1]


def prepare(stage):
    tools = stage/'tools'
    tools.mkdir(exist_ok=True)
    # Windows virtual-host mappings determine MIME type from the extension.
    for name in ('desktop_simulation.js', 'stable_geometry.mjs', 'support_motion.mjs'):
        code = (ROOT/'tools'/name).read_text(encoding='utf-8')
        target = tools/Path(name).with_suffix('.js')
        target.write_text(code.replace(".mjs'", ".js'"), encoding='utf-8')
    script = """import {profileSensitivity} from './runtime.mjs';
import {standardWeights,connections} from './dist/spider-brain.js';
import {readFileSync} from 'node:fs';
import {steppedExample} from './tools/stepped_example.mjs';
import {characterNames} from './dist/creatures.js';
const characters=Object.keys(characterNames);
const example=steppedExample(JSON.parse(readFileSync('runs/stepped-geometry/replay.json','utf8')).reference);
const profiles=['desktop','web','detail','context','dense'];
const presets=Object.fromEntries(profiles.map(p=>[p,profileSensitivity(p)]));
console.log(JSON.stringify({presets,standardWeights,connections,characters,example}));"""
    data = json.loads(subprocess.check_output(['node','--input-type=module','-e',script],cwd=ROOT))
    (tools/'presets.json').write_text(json.dumps(data), encoding='utf-8')
    balanced = {p: value['balanced'] for p,value in data['presets'].items()}
    weights = json.loads((ROOT/'tools/support_motion_weights.json').read_text())['weights']
    (stage/'settings.js').write_text('export const balanced=' + json.dumps(balanced)
                                    + ', weights=' + json.dumps(weights) + ';', encoding='utf-8')
    shutil.copyfile(ROOT/'packaging/webview-host.js',stage/'webview-host.js')
    shutil.copyfile(ROOT/'packaging/portable_server.py',tools/'portable_server.py')
    (stage/'simulation.html').write_text("""<!doctype html>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; connect-src 'none'; script-src 'self' 'unsafe-inline'; object-src 'none'">
<script>
window.addEventListener("error",e=>chrome.webview.postMessage("failure "+(e.message||e.target.src)),true);
window.addEventListener("unhandledrejection",e=>chrome.webview.postMessage("failure "+e.reason));
</script>
<script type="module" src="./webview-host.js"></script>""",encoding='utf-8')



def mica_payload(stage):
    """Keep the desktop module graph and controller schema after detector checks."""
    tools = stage/'tools'
    (tools/'portable_server.py').unlink()
    for name in ('screenshot.png', 'replay.json'):
        (stage/'runs/stepped-geometry'/name).unlink()
    (stage/'runs/stepped-geometry').rmdir()
    presets = tools/'presets.json'
    data = json.loads(presets.read_text())
    presets.write_text(json.dumps({k: data[k] for k in ('standardWeights', 'connections')}))
    # Both the desktop loop and route worker resolve this same fixed registry.
    (stage/'dist/creatures.js').write_text("""import {spider} from './spider.js';
export const creatures={spider}, supportingCast=null, characterNames={spider:spider.label};
export function characterId(){return spider.id;}
""", encoding='utf-8')
    subprocess.run(['node', '--input-type=module', '-e', """
        import {startDesktop} from './tools/desktop_simulation.js';
        import {createCoinPlanner} from './dist/coin-planner.js';
        import {characterId, creatures} from './dist/creatures.js';
        if(characterId()!=='spider' || characterId('cat')!=='spider' || Object.keys(creatures).length!==1)
            throw Error('Invalid Mica registry');
    """], cwd=stage, check=True)
