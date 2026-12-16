"""Generate deterministic text-only and control screenshots for collision QA."""
import argparse
from pathlib import Path
import tempfile

from PIL import Image, ImageDraw, ImageFont
from compact_model import make_predictor


def scene(scale,dark,size,font_name):
    fg,bg=("#f1f1f1","#182031") if dark else ("#25272e","#fcfcfc")
    im=Image.new("RGB",(int(960*scale),int(540*scale)),bg)
    draw=ImageDraw.Draw(im)
    font=ImageFont.truetype(font_name,round(size*scale))
    rows=[]
    phrases=["Compare the last two changes, then open the preview.",
             "A narrow gap between columns gives a spider room to travel.",
             "There are thirteen items left in the reading list.",
             "Brightness and contrast", "Window layout", "Saved searches"]
    for i in range(12):
        text=phrases[i%6]
        x=round((110 if i<6 else 220)*scale)
        y=round((45+i*(size+6)+(32 if i>=6 else 0))*scale)
        rows.append(draw.textbbox((x,y),text,font))
        draw.text((x,y),text,fill=fg,font=font)
    # Keep actual rectangular controls distinct from the nearby glyph evidence.
    controls=[]
    for i,text in enumerate(["Save","Cancel","Next"]):
        x,y=(80+205*i)*scale,454*scale
        box=tuple(round(z) for z in (x,y,x+145*scale,y+39*scale))
        draw.rectangle(box,fill="#4475bc",outline="#325588")
        draw.text((x+18*scale,y+7*scale),text,font=font,fill="white")
        controls.append(box)
    return im,rows,controls


def score(labels,rows,controls,scale):
    floors=[r for r in labels if r["type"]=="floor"]
    solid=[r for r in labels if r.get("mode")=="solid"]
    def hit(r,row):
        x,y,right,bottom=row
        return abs(r["y1"]-y)<=4*scale and min(r["x2"],right)-max(r["x1"],x)>=.8*(right-x)
    found=sum(any(hit(r,row) for r in floors) for row in rows)
    extra=sum(not any(hit(r,row) for row in rows) for r in floors)
    phantom=sum(r["y2"]<435*scale for r in solid)
    buttons=sum(any(max(abs(r[k]-t) for k,t in zip(("x1","y1","x2","y2"),box))<=5*scale
                    for r in solid) for box in controls)
    return found,extra,phantom,buttons


if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--font",default="C:/Windows/Fonts/segoeui.ttf")
    args=p.parse_args()
    engine=make_predictor(Path("runs/compact"))("desktop")
    totals=[0]*4
    with tempfile.TemporaryDirectory() as tmp:
        f=Path(tmp)/"test.bmp"
        for scale in (1,1.5,2):
            for dark in (False,True):
                for size in (12,15,19):
                    im,rows,controls=scene(scale,dark,size,args.font)
                    im.save(f)
                    labels=engine.geometry(f,.79)["labels"]
                    metrics=score([r for r in labels if r["confidence"]>=.86],rows,controls,scale)
                    print(scale,dark,size,*metrics)
                    totals=[x+y for x,y in zip(metrics,totals)]
    print("floors/216, extra floors, phantom solids, controls/54",totals)
