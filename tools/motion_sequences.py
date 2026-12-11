"""Render repeatable Edge clips with persistent object identities across map changes."""
import argparse
import json
from pathlib import Path
from random import Random
from playwright.sync_api import sync_playwright

NAMES = ("Field guide","Inbox","Recent drafts","Shared files","Audio library","Workspace","Print queue","Research notes")
DETAILS = ("Updated yesterday","Ready for review","Local changes","Pinned this week","Last opened Monday")


def scene(seed, kind):
    rng = Random(seed)
    dark = seed % 2
    bg, panel, ink, edge = ("#22283a","#30384a","#ecf2ff","#5e6982") if dark else ("#dfe6eb","#fbfbff","#1f3043","#abb9c7")
    colors = ("#b7ccdb","#d5bb9e","#abd0bc","#e3d8a7","#c6bedb")
    rows = []
    for i in range(12):
        w = (208 if seed%3==2 and i%3 else rng.randint(145,285))
        rows.append(f'<button data-id="r{i}" style="width:{w}px;background:{rng.choice(colors)}">{rng.choice(NAMES)} · {i+1}</button>')
    window_x,window_y = rng.randint(75,155),rng.randint(55,95)
    popup = ''.join(f'<button data-id="m{i}" style="width:{120+i*13}px;background:{colors[i]}">{word}</button>' for i,word in enumerate(("Export PDF","Save a copy","Print preview")))
    return f"""<!doctype html><style>*{{box-sizing:border-box}}body{{margin:0;background:{bg};color:{ink};
    font:16px 'Segoe UI';overflow:hidden}}header,footer{{background:{panel};border:1px solid {edge};
    padding:8px 20px}}footer{{position:absolute;bottom:0;width:100%}}#window{{position:absolute;left:{window_x}px;top:{window_y}px;
    background:{panel};border:1px solid {edge};width:560px;height:378px;box-shadow:3px 5px 10px #18202a55}}
    h3{{margin:0;padding:8px 12px;background:{edge}}}#scroll{{overflow:hidden;height:325px;padding:28px 22px}}button{{display:block;height:29px;
    color:#20303b;border:1px solid #758a98;border-radius:4px;margin:0 0 {rng.choice((9,32,38)) if seed < 70 else (31 if seed % 2 else 35)}px;text-align:left;padding:3px 11px;font:600 14px 'Segoe UI'}}
    #menu{{position:absolute;left:{window_x+86 if kind=="menu" and seed%2==0 else 687}px;top:188px;padding:14px;background:{panel};border:1px solid {edge}}}
    aside{{position:absolute;left:710px;top:80px}} </style><header>Studio　/　Collections　/　{rng.choice(NAMES)}</header>
    <div id="window"><h3>{rng.choice(NAMES)}</h3><div id="scroll">{''.join(rows)}</div></div>
    <aside>{rng.choice(DETAILS)}</aside><div id="menu">{popup}</div><footer>Workspace　·　All changes saved</footer>"""


def generate(output):
    with sync_playwright() as api:
        browser = api.chromium.launch(channel="msedge")
        page = browser.new_page(viewport={"width":960,"height":540})
        for split, seeds in (("train",range(18,27)),("validation",range(71,77))):
            for i,seed in enumerate(seeds):
                kind = ("drag","scroll","menu")[i%3]
                folder = output/split/f"{kind}-{seed}"
                folder.mkdir(parents=True,exist_ok=True)
                page.set_content(scene(seed,kind))
                sequence=[]
                for n in range(7):
                    t=(0,1,2,3,3,2,1)[n]
                    args=dict(dx=t*(11+seed%7) if kind=="drag" else 0,
                              dy=t*(4-seed%9) if kind=="drag" else 0,
                              scroll=t*(11+seed%13) if kind=="scroll" else 0,
                              menu=kind=="menu" and n in (1,2,3,6))
                    labels=page.evaluate("""args=>{
                      const win=document.querySelector('#window'), list=document.querySelector('#scroll');
                      win.style.transform='translate('+args.dx+'px,'+args.dy+'px)';
                      list.scrollTop=args.scroll;
                      document.querySelector('#menu').hidden=!args.menu;
                      const clip=list.getBoundingClientRect(), popup=document.querySelector('#menu').getBoundingClientRect();
                      return [...document.querySelectorAll('[data-id]')].flatMap(el=>{
                        const r=el.getBoundingClientRect();
                        if(!r.width||el.parentElement===list&&(r.top<clip.top||r.bottom>clip.bottom))return [];
                        if(el.parentElement===list && args.menu && r.left<popup.right && r.right>popup.left && r.top<popup.bottom && r.bottom>popup.top)return [];
                        return [{key:el.dataset.id,x1:r.left,y1:r.top,x2:r.right,y2:r.bottom,mode:'solid'}];
                      });
                    }""",args)
                    name=f"{n:02d}.png"
                    page.screenshot(path=folder/name)
                    sequence.append(dict(image=name,labels=labels))
                (folder/'sequence.json').write_text(json.dumps(sequence),encoding='utf-8')
        browser.close()


if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output',type=Path,default=Path('corpus/motion-v1'))
    generate(parser.parse_args().output)
