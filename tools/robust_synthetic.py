"""Render locally authored, deterministically labeled application scenes in Chromium.

The renderer marks meaningful containers, text runs and controls. Grid lines, chart
samples, wallpaper details, and texture inside artwork have no independent collider.
"""
import argparse
import asyncio
from collections import Counter
import colorsys
from html import escape
import json
import math
from pathlib import Path
from random import Random
from urllib.parse import quote

from playwright.async_api import async_playwright


FAMILIES = ("sequencer", "inventory", "atlas", "diagram", "gallery", "preferences", "monitor")
RESOLUTIONS = ((960, 600), (1024, 768), (1152, 648), (1280, 720), (1366, 768), (1440, 900))
NOUNS = ("Amber", "North", "Indigo", "Ribbon", "Salt", "Fog", "Mercury", "Grove", "Ochre",
         "Archive", "Field", "Tidal", "Slate", "Drift", "Pulse", "Woven", "Flint", "Delta", "Orion")
ITEMS = ("sessions", "library", "sources", "drafts", "collection", "signals", "projects",
         "views", "routes", "clips", "layers", "branches", "markers", "samples")
ACTIONS = ("Save", "Add", "Locate", "Render", "Import", "Share", "Pin", "Filter", "Inspect", "Group")
CAPTIONS = ("Recently edited", "Last opened this morning", "Available on this device", "Private collection",
            "Waiting for review", "Needs another pass", "Automatically synchronized", "No changes detected")
GLYPHS = ("+", "–", "◈", "⌖", "↗", "✓", "⊙", "«", "↺", "≡", "⇆", "◫", "×", "⌕", "▤")


def tag(body, cls="", mode=None, element="div", attrs=""):
    marker = f' data-box="{mode}"' if mode else ""
    return f'<{element} class="{cls}"{marker} {attrs}>{body}</{element}>'


def line(value, cls=""):
    return tag(escape(value), "run "+cls, "text", "span")


def button(value, style=""):
    return tag(escape(value), "btn "+style, "solid", "button")


def pane(body, cls=""):
    return tag(body, "pane "+cls, "enterable")


def hsl(h, s, l):
    r, g, b = colorsys.hls_to_rgb(h % 1, l, s)
    return "#" + "".join(f"{round(v*255):02x}" for v in (r, g, b))


class Scene:
    def __init__(self, seed, family):
        self.rng = Random(seed)
        self.family = family
        r = self.rng
        self.dark = r.random() < .49
        hue = r.random()
        self.bg = hsl(hue, r.uniform(.05,.26), r.uniform(.07,.18) if self.dark else r.uniform(.86,.96))
        self.panel = hsl(hue,r.uniform(.04,.30),r.uniform(.13,.24) if self.dark else r.uniform(.92,.995))
        self.ink = hsl(hue,r.uniform(.06,.30),r.uniform(.79,.96) if self.dark else r.uniform(.09,.24))
        self.accent = hsl(hue+r.uniform(.12,.8),r.uniform(.42,.83),r.uniform(.38,.65))
        self.scale = r.choice((.78,.86,.95,1,1.08,1.16,1.29,1.41))
        self.chrome = r.choice(("flat","outlined","soft"))
        self.typeface = r.choice(("Segoe UI","Arial","Trebuchet MS","Verdana","Georgia","Tahoma","Calibri"))
        self.negative_types = set()

    def name(self):
        return self.rng.choice(NOUNS)+" "+self.rng.choice(ITEMS)

    def icon(self):
        return button(self.rng.choice(GLYPHS),"ico")

    def paint(self, kind, w=550, h=320):
        """All primitives in this visual field are non-colliding content detail."""
        r = self.rng
        self.negative_types.add(kind)
        a,b,c=[hsl(r.random(),r.uniform(.15,.64),r.uniform(.23,.72)) for _ in range(3)]
        pieces=[f'<rect width="{w}" height="{h}" fill="{a}"/>']
        if kind=="wallpaper" or kind=="art":
            for _ in range(r.randrange(4,10)):
                x,y=r.randrange(w),r.randrange(h)
                pieces.append(f'<ellipse cx="{x}" cy="{y}" rx="{r.randint(22,w//2)}" ry="{r.randint(10,h//2)}" fill="{r.choice([b,c])}" opacity="{r.uniform(.09,.41):.2f}"/>')
            for i in range(r.randrange(2,6)):
                pts=" ".join(f"{x},{int(h*(.45+i*.12)+math.sin(x/68+i)*h*.13+r.uniform(-8,8))}" for x in range(-10,w+25,25))
                pieces.append(f'<polygon points="0,{h} {pts} {w},{h}" fill="{r.choice([a,b,c])}" opacity=".76"/>')
        elif kind in ("map","links"):
            for _ in range(r.randint(16,48)):
                x,y=r.randint(-20,w),r.randint(-20,h)
                pieces.append(f'<rect x="{x}" y="{y}" width="{r.randint(10,75)}" height="{r.randint(5,50)}" rx="3" fill="{b}" opacity=".40"/>')
            for i in range(12):
                pts=" ".join(f"{x},{int(h*(i/10)+math.sin(x/70+i)*h*.20)}" for x in range(-20,w+31,30))
                pieces.append(f'<polyline points="{pts}" fill="none" stroke="{c}" stroke-width="{1+i%3}"/>')
        elif kind in ("grid","wave"):
            pieces[0]='<rect width="100%" height="100%" fill="transparent"/>'
            for x in range(0,w,24):
                pieces.append(f'<path d="M{x} 0v{h}" stroke="{b}" opacity=".28"/>')
            for y in range(0,h,18):
                pieces.append(f'<path d="M0 {y}h{w}" stroke="{b}" opacity=".28"/>')
            for j in range(r.randrange(2,4)):
                pts=" ".join(f"{x},{int(h*(.28+j*.20)+math.sin(x/44+j)*h*.11+r.uniform(-.06,.06)*h)}" for x in range(0,w,4))
                pieces.append(f'<polyline points="{pts}" stroke="{[a,b,c][j]}" fill="none" stroke-width="2"/>')
        xml=f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" preserveAspectRatio="none">{"".join(pieces)}</svg>'
        return "url('data:image/svg+xml,"+quote(xml,safe="") +"')"

    def visual(self, kind, cls=""):
        return f'<div class="visual {cls}" data-negative="{kind}" style="background-image:{self.paint(kind)}"></div>'

    def ribbon(self):
        r=self.rng
        controls=button(r.choice(("New session","Find items","Open view","New layer")),"accent")+''.join(self.icon() for _ in range(r.randint(2,5)))
        if r.random()<.8:
            controls+=button(r.choice(("100%  ▾","Grid  ▾","Recent  ▾","Actions  ▾")))
        return pane(line(self.name(),"title")+tag(controls,"tools"),"ribbon")

    def inventory(self):
        r=self.rng
        head=''.join(line(s,"col") for s in ("Name","State","Edited","Size"))
        rows=[tag(head,"table-row table-head","solid")]
        for i in range(r.randint(8,20)):
            cells=(self.name(),r.choice(("Draft","Ready","Review","Hold")),f"{r.choice(('Mon','Tue','Sun'))} {r.randint(8,16)}:{r.randrange(10,60)}",f"{r.randrange(5,800)} KB")
            rows.append(tag(''.join(line(v,"col") for v in cells),"table-row"))
        return pane("".join(rows),"table")

    def sequencer(self):
        r=self.rng
        tracks=[]
        for i in range(r.randint(4,8)):
            strip=[]
            for j in range(r.randint(2,4)):
                span=r.randint(14,29)
                strip.append(tag(escape(r.choice(NOUNS)), "clip", "solid", attrs=f'style="width:{span}%;background:hsl({r.randint(0,360)} 30% 55%)"'))
            tracks.append(tag(tag(line(r.choice(("Kick","Bass","Return","Print","Lead","Strings","Room")))+self.icon(),"track-name")+"<div class='track'>"+''.join(strip)+"</div>","track-row"))
        return pane(tag(line("Arrangement","title")+button("1 / 16  ▾"),"row")+''.join(tracks),"tracks")+pane(self.visual("wave","wave"),"wave-panel")

    def atlas(self):
        r=self.rng
        pins="".join(tag(escape(r.choice(NOUNS)),"pin","solid",attrs=f'style="left:{r.randrange(i*20+2,i*20+11)}%;top:{r.randrange(19,79)}%"') for i in range(4))
        return pane(self.visual("map","fill")+pins+tag(self.icon()+self.icon(),"maptools"),"mapboard")

    def diagram(self):
        r=self.rng
        nodes=[]
        for row in range(2):
            for col in range(3):
                x=1+col*32+r.randrange(4)
                y=5+row*44+r.randrange(12)
                nodes.append(tag(line(self.name(),"node-title")+line(r.choice(("Input → Output","Send downstream","Queue / local","Connect source")),"sub"),"node","enterable",attrs=f'style="left:{x}%;top:{y}%"'))
        return pane(self.visual("links","fill")+''.join(nodes),"mapboard")

    def gallery(self):
        r=self.rng
        cards=[]
        for _ in range(r.randint(6,12)):
            picture=tag(self.visual("art","thumb"),"media","solid")
            cards.append(pane(picture+line(self.name(),"card-name")+line(r.choice(CAPTIONS),"sub"),"card"))
        return tag("".join(cards),"gallery",attrs=f'style="--cols:{r.choice((2,3,4))}"')

    def preferences(self):
        r=self.rng
        groups=[]
        for group in ("Workspace","Appearance","Playback","Notifications"):
            controls=[]
            for _ in range(r.randint(2,5)):
                widget=r.choice((button("On","accent"),button("Automatic ▾"),tag("","switch","solid"),button("Choose…"),button("Default ▾")))
                controls.append(tag(line(r.choice(("Snap to guides","Display grid","Preview changes","Active channel","Theme","Accent color","Scroll speed","Audio output")))+widget,"row settings-row"))
            groups.append(pane(line(group,"card-name")+''.join(controls),"setting-box"))
        return "".join(groups)

    def monitor(self):
        r=self.rng
        mix=[]
        for _ in range(3):
            mix.append(pane(line(r.choice(("Events","Latency","Requests","Rate")),"sub")+line(f"{r.randrange(12,800)}"+r.choice((" ms","%"," / min")),"number"),"metric"))
        charts=pane(line("Activity history","card-name")+self.visual("grid","chart"),"chart-panel")
        return tag(''.join(mix),"metrics")+charts+self.inventory()

    def html(self, negative):
        r=self.rng
        def paint_style():
            return f'background-image:{self.paint("wallpaper")}'
        if negative:
            return f'<!doctype html><html><body style="margin:0"><div data-negative="wallpaper" style="height:100vh;background-size:cover;{paint_style()}"></div></body></html>'
        inset=r.choice((0,0,0,2,4,6))
        frame_class="windowed" if inset else "maximized"
        ops=getattr(self,self.family)()
        nav_items=r.sample(list(ITEMS),r.randint(4,10))
        rail=pane(line(r.choice(("Navigator","Collections","Workspace","Library")),"navtitle")+''.join(tag(self.icon()+line(n.title()),"navrow") for n in nav_items),"rail")
        if r.random()<.24: rail=""
        header=pane(tag(self.icon()+line(self.name().title(),"title"),"tools")+tag(''.join(button(n,"flat") for n in r.sample(["File","Edit","View","Tools","Window","Help"],3)),"tools menu")+tag(self.icon()+self.icon(),"tools"),"top")
        footer=pane(line(r.choice(("Ready","All changes saved","Connected","Rendering complete")))+line(f"{r.randrange(35,195)}%   ·   {r.choice(('Local','Draft','Offline'))}"),"status")
        inspector=""
        if self.family not in ("preferences","gallery") and r.random()<.40:
            inspector=pane(line("Inspector","navtitle")+''.join(tag(line(self.name(),"sub")+button(r.choice(("Normal ▾","Custom ▾","Enable","Auto"))),"ins-row") for _ in range(r.randint(3,6))),"inspector")
        inner=pane(self.ribbon()+tag(ops,"scroll-body"),"content")
        app=tag(header+tag(rail+inner+inspector,"columns")+footer,"app "+frame_class,"enterable" if inset else None)
        rounding={"flat":2,"outlined":0,"soft":8}[self.chrome]
        style=(f':root{{--bg:{self.bg};--panel:{self.panel};--ink:{self.ink};--accent:{self.accent};'
               f'--border:color-mix(in srgb,var(--ink) {r.randrange(12,41)}%,var(--panel));'
               f'--round:{rounding}px;--inset:{inset}%;--rail:{r.randint(12,22)}%;--ins:{r.randint(15,23)}%;'
               f'font:{round(15*self.scale,2)}px "{self.typeface}",sans-serif}}')
        return f'<!doctype html><meta charset="utf-8"><style>{style}{CSS}</style><body style="{paint_style()}">{app}</body>'


CSS = """
*{box-sizing:border-box} body{margin:0;height:100vh;background-size:100% 100%;color:var(--ink)}
button{font:inherit;color:inherit}.app{background:var(--bg);display:flex;flex-direction:column;overflow:hidden}
.maximized{height:100vh}.windowed{position:absolute;inset:var(--inset);border:1px solid var(--border);
border-radius:var(--round);box-shadow:0 7px 18px #0006}
.pane{background:var(--panel);border:1px solid var(--border);overflow:hidden}.top,.status,.ribbon,.row,.tools,.navrow,.track-name,.metrics{
display:flex;align-items:center}.top,.status,.ribbon,.row{justify-content:space-between}.top{height:3rem;padding:0 .65rem;flex:none}
.tools{gap:.38rem}.title,.card-name,.navtitle,.node-title{font-weight:bold}.title{font-size:1.12rem}
.btn{height:1.9rem;border:1px solid var(--border);border-radius:var(--round);padding:.15rem .58rem;background:var(--bg);
white-space:nowrap;font-size:.92rem}.flat{background:transparent;border:0}.ico{height:1.6rem;width:1.6rem;padding:0;line-height:1;flex-shrink:0;font-family:"Segoe UI Symbol",sans-serif}
.accent{background:var(--accent);color:#101318}.columns{min-height:0;flex:1;display:flex}.content{flex:1;min-width:0;display:flex;flex-direction:column;background:var(--bg)}
.rail{width:var(--rail);padding:.8rem .55rem;flex:none}.inspector{width:var(--ins);padding:.8rem .65rem}
.navrow,.ins-row{padding:.24rem 0;gap:.45rem}.ins-row .sub{padding:.4rem 0}.navtitle{display:inline-block;margin-bottom:.7rem}
.run{white-space:nowrap}.ribbon{min-height:3.05rem;padding:.4rem .8rem;flex:none;gap:.4rem}.ribbon .title{overflow:hidden}
.status{font-size:.75rem;min-height:1.65rem;padding:.15rem .65rem;flex:none}
.scroll-body{padding:.8rem;flex:1;overflow:hidden;min-height:0;position:relative}
.table-row{display:grid;grid-template-columns:2.1fr 1fr 1fr 1fr;align-items:center;gap:.25rem;min-height:2.1rem;
padding:0 .55rem;border-bottom:1px solid var(--border)}.table-row:nth-child(2n){background:color-mix(in srgb,var(--bg) 45%,var(--panel))}
.col{overflow:hidden}.table-head{font-weight:bold;background:var(--bg)}.track-row{display:flex;border-top:1px solid var(--border);height:3.6rem}
.track-name{justify-content:space-between;width:22%;padding:.5rem;border-right:1px solid var(--border)}.track{display:flex;align-items:center;gap:2%;width:78%;padding:0 2%}
.clip{padding:.4rem;line-height:1.1rem;white-space:nowrap;overflow:hidden;border-radius:var(--round);color:#111;border:1px solid #0003}
.tracks .row,.chart-panel>.card-name{padding:.5rem}.wave-panel,.chart-panel{margin:.5rem 0}.visual{background-size:100% 100%}.wave{height:7rem}.chart{height:11rem}
.mapboard{position:relative;width:100%;height:100%;min-height:12rem}.fill{position:absolute;inset:0}.pin,.node,.maptools{position:absolute}
.pin{padding:.2rem .4rem;background:var(--panel);border:1px solid var(--border);border-radius:.35rem}.maptools{top:.45rem;right:.45rem;display:flex;gap:.25rem}
.node{width:29%;background:var(--panel);border:1px solid var(--ink);border-radius:var(--round);padding:.7rem .5rem;overflow:hidden;box-shadow:2px 3px 1px #0004}
.sub,.node-title,.card-name,.number{display:block;width:max-content;max-width:100%;overflow:hidden}.sub{font-size:.82rem;opacity:.78}
.gallery{display:grid;gap:.7rem;grid-template-columns:repeat(var(--cols),minmax(0,1fr));align-content:start}.card{padding:.45rem;border-radius:var(--round)}
.thumb{height:6.5rem}.card-name{font-size:1.05rem;padding-top:.25rem}.setting-box{padding:.75rem 1rem;margin-bottom:.6rem;border-radius:var(--round)}
.settings-row{min-height:2.3rem;border-bottom:1px solid var(--border);gap:.5rem}.switch{width:2rem;height:1.05rem;border-radius:1rem;background:var(--accent);border:1px solid var(--border)}
.switch:after{content:"";display:block;width:.85rem;height:.85rem;margin:.02rem .1rem .02rem auto;border-radius:50%;background:var(--panel)}
.metrics{gap:.6rem}.metric{flex:1;padding:.65rem;border-radius:var(--round)}.number{font-size:1.6rem;font-weight:bold}
"""


EXTRACT = """() => {
  const W = innerWidth, H = innerHeight, canvas = document.createElement('canvas').getContext('2d');
  const rect = b => [b.left,b.top,b.right,b.bottom];
  function crop(box, node) {
    let [l,t,r,b] = box;
    for (let el=node; el; el=el.parentElement) {
      const s=getComputedStyle(el), a=el.getBoundingClientRect();
      if (s.overflowX !== 'visible') {l=Math.max(l,a.left);r=Math.min(r,a.right)}
      if (s.overflowY !== 'visible') {t=Math.max(t,a.top);b=Math.min(b,a.bottom)}
    }
    return [Math.max(0,Math.floor(l)),Math.max(0,Math.floor(t)),Math.min(W,Math.ceil(r)),Math.min(H,Math.ceil(b))];
  }
  const labels=[], seen=new Set();
  for (const el of document.querySelectorAll('[data-box]')) {
    const kind=el.dataset.box;
    if (el.parentElement?.closest('[data-box="solid"]')) continue;
    let raw=rect(el.getBoundingClientRect());
    if (kind==='text') {
      const range=document.createRange();range.selectNodeContents(el);
      const textBox=range.getBoundingClientRect(), text=el.textContent;
      if (!text.trim()) continue;
      const s=getComputedStyle(el);
      canvas.font=s.fontStyle+' '+s.fontWeight+' '+s.fontSize+' '+s.fontFamily;
      const m=canvas.measureText(text);
      const baseline=textBox.top + (textBox.height-m.fontBoundingBoxAscent-m.fontBoundingBoxDescent)/2 + m.fontBoundingBoxAscent;
      raw=[textBox.left-m.actualBoundingBoxLeft,baseline-m.actualBoundingBoxAscent,
           textBox.left+m.actualBoundingBoxRight,baseline+m.actualBoundingBoxDescent];
    } else if (kind==='solid' && getComputedStyle(el).borderTopStyle==='none' &&
               getComputedStyle(el).backgroundColor==='rgba(0, 0, 0, 0)' && el.textContent.trim()) {
      const range=document.createRange();range.selectNodeContents(el);raw=rect(range.getBoundingClientRect());
    }
    const [x1,y1,x2,y2] = crop(raw,el);
    const mode=kind==='enterable' ? kind : 'solid', key=[x1,y1,x2,y2].join(',');
    if(x2-x1 < 4 || y2-y1 < 4 || seen.has(key)) continue;
    seen.add(key);labels.push({type:'box',mode,x1,y1,x2,y2,sides:[]});
  }
  const hard_negative_patches=[];
  for (const region of document.querySelectorAll('[data-negative]')) {
    const [x1,y1,x2,y2]=crop(rect(region.getBoundingClientRect()),region);
    for(let y=y1+12;y+19<y2;y+=61) for(let x=x1+12;x+25<x2;x+=83) {
      if (hard_negative_patches.length>=32) break;
      if (!labels.some(b=>b.mode==='solid' ? b.x1<x+25 && b.x2>x && b.y1<y+19 && b.y2>y :
        (b.x1<x+25 && b.x2>x && (Math.abs(b.y1-y-9)<11 || Math.abs(b.y2-y-9)<11)) ||
        (b.y1<y+19 && b.y2>y && (Math.abs(b.x1-x-12)<15 || Math.abs(b.x2-x-12)<15)))) {
        hard_negative_patches.push({kind:region.dataset.negative,x1:x,y1:y,x2:x+25,y2:y+19});
      }
    }
  }
  return {labels,hard_negative_patches};
}"""


async def render(args):
    jobs = asyncio.Queue()
    for split, count, base in (("train",args.train,319300),("validation",args.validation,561900)):
        for i in range(count):
            family=FAMILIES[i%len(FAMILIES)]
            jobs.put_nowait((split,i,base+i,family))
    totals = Counter()
    async with async_playwright() as api:
        browser=await api.chromium.launch(channel=args.channel)
        async def worker():
            page=await browser.new_page(device_scale_factor=1)
            while not jobs.empty():
                split,index,seed,family=jobs.get_nowait()
                scene=Scene(seed,family)
                width,height=scene.rng.choice(RESOLUTIONS)
                negative=index%31==20
                if negative: family="wallpaper-only"
                name=f"{index:05d}-{family}"
                dest=args.output/split/name
                dest.mkdir(parents=True,exist_ok=True)
                await page.set_viewport_size(dict(width=width,height=height))
                await page.set_content(scene.html(negative),wait_until="load")
                await page.evaluate("document.fonts.ready")
                extracted=await page.evaluate(EXTRACT)
                labels=extracted["labels"]
                assert all(0<=q["x1"]<q["x2"]<=width and 0<=q["y1"]<q["y2"]<=height for q in labels)
                assert (negative and not labels) or (not negative and labels)
                await page.screenshot(path=dest/"screenshot.png",animations="disabled")
                data=dict(filename=name+".png",width=width,height=height,source="procedural-edge-robust-v1",
                          seed=seed,family=family,style=scene.chrome,palette="dark" if scene.dark else "light",
                          ui_scale=scene.scale,font=scene.typeface,negative_content=sorted(scene.negative_types),**extracted)
                # Publish metadata last so globbing consumers never see a half-written scene.
                temp=dest/"labels.part"
                temp.write_text(json.dumps(data),encoding="utf-8")
                temp.replace(dest/"labels.json")
                totals[split]+=1
                totals[split+"_boxes"]+=len(labels)
                if totals[split]%40==0: print(f"{split}: {totals[split]} rendered",flush=True)
            await page.close()
        await asyncio.gather(*(worker() for _ in range(args.workers)))
        await browser.close()
    print(json.dumps(totals),flush=True)


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output",type=Path,default=Path("corpus/robust-synthetic"))
    parser.add_argument("--train",type=int,default=336)
    parser.add_argument("--validation",type=int,default=48)
    parser.add_argument("--workers",type=int,default=4)
    parser.add_argument("--channel",default="msedge")
    asyncio.run(render(parser.parse_args()))
