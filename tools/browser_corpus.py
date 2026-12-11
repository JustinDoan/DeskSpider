"""Render local HTML in Edge and export visible CSS boxes with collision labels."""
import argparse
import json
from pathlib import Path
from random import Random

from playwright.sync_api import sync_playwright

TRAIN = ("inbox", "board", "settings")
HOLDOUT = ("calendar", "reader")
NAMES = ("Juniper", "Lighthouse", "Field notes", "Studio", "Cloud atlas", "Paper trail",
         "Observatory", "Night shift", "Current drafts", "Library", "Orchard", "Research")
ACTIONS = ("Archive", "Open", "Publish", "New entry", "Inspect", "Filter", "Preview")
LINES = ("The next review is on Friday.", "Saved to the shared collection.",
         "Waiting for the final version.", "Three files were updated this morning.",
         "A field guide to the north coast.", "The lighthouse keeper signed the register.")


def page_source(rng, family):
    def pick(items):
        return rng.choice(items)
    def text(value):
        return f'<span data-kind="solid">{value}</span>'
    def button():
        return f'<button data-kind="solid">{pick(ACTIONS)}</button>'
    def card(contents):
        return f'<article data-kind="enterable">{contents}</article>'
    title = lambda: text(pick(NAMES))
    line = lambda: text(pick(LINES))
    if family == "board":
        content = '<div class="columns">' + ''.join(card('<h3>'+title()+'</h3>'+''.join(
            '<section data-kind="solid">'+pick(LINES)+'</section>' for _ in range(rng.randint(2,6))))
            for _ in range(3)) + '</div>'
    elif family == "settings":
        content = ''.join(card('<h3>'+title()+'</h3>'+''.join('<p>'+line()+' '+button()+'</p>'
                          for _ in range(2))) for _ in range(4))
    elif family == "calendar":
        content = '<div class="week">'+''.join(card('<b>'+text(day)+'</b>'+''.join(
            '<section data-kind="solid">'+pick(NAMES)+'</section>' for _ in range(rng.randint(1,5))))
            for day in ("Monday","Tuesday","Wednesday","Thursday","Friday"))+'</div>'
    elif family == "reader":
        content = card(''.join('<h3>'+title()+'</h3><p>'+line()+'</p><p>'+line()+'</p>'
                               for _ in range(4)))
    else:
        content = ''.join(card('<b>'+title()+'</b><p>'+line()+'</p>'+button()) for _ in range(7))
    dark = rng.choice([True, False])
    bg, panel, ink, border = pick(
        [('#15181b','#22282b','#e0e2df','#39454a'),('#0d1120','#161c2c','#e5e8fb','#2d3447')]
        if dark else [('#f5f3ef','#fffdfa','#252b28','#d4d6cc'),('#eff3fa','#fff','#273244','#c5cede')])
    accent = pick(('#90b39d','#bcc7de','#e6bc9f','#b6bbdf'))
    css = f"""
    *{{box-sizing:border-box}}body{{margin:0;background:{bg};color:{ink};font:{rng.randint(13,18)}px
    '{pick(("Segoe UI","Arial","Georgia","Consolas"))}';height:100vh;overflow:hidden}}
    header,aside,article,button{{background:{panel};border:1px solid {border}}}
    header{{height:48px;display:flex;align-items:center;justify-content:space-between;padding:0 20px}}
    aside{{position:absolute;top:48px;bottom:0;width:21%;padding:14px}}
    main{{position:absolute;top:48px;bottom:0;left:21%;right:0;overflow:hidden;padding:0 2.4%}}
    section,button{{border-radius:5px;background:{accent};color:#253041;padding:5px 13px}}
    button{{font:inherit}}section{{margin:12px 0}}article{{padding:10px 15px;margin:8px 0;
    border-radius:{rng.randrange(0,12)}px}}p{{margin:10px 0}}h3{{margin:3px 0}}
    .columns,.week{{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;align-items:start}}
    .week{{grid-template-columns:repeat(5,minmax(0,1fr))}}
    .texture{{height:29px;background:repeating-linear-gradient(115deg,transparent,transparent 5px,{border} 6px)}}
    """
    nav = ''.join('<p>'+title()+'</p>' for _ in range(rng.randint(6,14)))
    return (f'<!doctype html><meta charset="utf-8"><style>{css}</style>'
            f'<header data-kind="solid">{pick(NAMES)}　 /　 {pick(NAMES)}　 ·　 Workspace</header>'
            f'<aside data-kind="enterable">{nav}{button()}</aside><main data-kind="enterable">'
            f'<h2>{title()}</h2><div class="texture"></div>{content}</main>')


def generate(output, train, validation):
    with sync_playwright() as api:
        browser = api.chromium.launch(channel="msedge")
        page = browser.new_page()
        for split, count, families, base in (("train", train, TRAIN, 71000),
                                              ("validation", validation, HOLDOUT, 81000)):
            for i in range(count):
                seed = base+i
                rng = Random(seed)
                width,height = rng.choice(((960,540),(1280,800),(1440,900),(1600,900)))
                page.set_viewport_size(dict(width=width,height=height))
                family = families[i % len(families)]
                page.set_content(page_source(rng,family))
                labels = page.evaluate("""() => [...document.querySelectorAll('[data-kind]')].flatMap(el => {
                  const b = el.getBoundingClientRect();
                  const clip = el.closest('main')?.getBoundingClientRect();
                  const x1=Math.max(0,Math.round(b.left),Math.round(clip?.left||0));
                  const y1=Math.max(0,Math.round(b.top),Math.round(clip?.top||0));
                  const x2=Math.min(innerWidth,Math.round(b.right),Math.round(clip?.right??innerWidth));
                  const y2=Math.min(innerHeight,Math.round(b.bottom),Math.round(clip?.bottom??innerHeight));
                  return x2-x1>=5 && y2-y1>=5 ? [{type:'box',mode:el.dataset.kind,x1,y1,x2,y2,sides:[]}] : [];
                })""")
                name = f"{family}-{seed}"
                folder = output/split/name
                folder.mkdir(parents=True,exist_ok=True)
                page.screenshot(path=folder/"screenshot.png", animations="disabled")
                metadata = dict(source="local-edge-dom",family=family,seed=seed,filename=name+".png",
                                width=width,height=height,labels=labels)
                (folder/"labels.json").write_text(json.dumps(metadata),encoding="utf-8")
        browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output",type=Path,required=True)
    parser.add_argument("--train",type=int,default=120)
    parser.add_argument("--validation",type=int,default=32)
    args = parser.parse_args()
    generate(args.output,args.train,args.validation)
