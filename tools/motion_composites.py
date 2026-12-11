"""Replay public screenshot regions inside a moving, scrolling or overlaid window."""
import argparse
import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

FONT=ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf",14)
CLIP_W,CLIP_H=820,386


def generate(source,root):
    for split,folder in (("train",source/"public-web"/"train"),("validation",source/"public-final"/"validation")):
        for i,path in enumerate(sorted(folder.glob("*/labels.json"))):
            meta=json.loads(path.read_text(encoding="utf-8-sig"))
            image=Image.open(path.with_name("screenshot.png")).convert("RGB")
            ratio=CLIP_W/image.width
            content=image.resize((CLIP_W,round(image.height*ratio)),Image.Resampling.LANCZOS)
            kind=("scroll","menu","drag")[i%3]
            out=root/split/(kind+"-site-"+path.parent.name)
            out.mkdir(parents=True,exist_ok=True)
            frames=[]
            for n,t in enumerate((0,1,2,3,3,2,1)):
                x=34+(t*(12+i%6) if kind=="drag" else 0)
                y=54+(t*(5-i%3) if kind=="drag" else 0)
                scroll=t*(13+i%6) if kind=="scroll" else 0
                popup=(570,180,805,345) if kind=="menu" and n in (1,2,3,6) else None
                frame=Image.new("RGB",(960,540),"#314051")
                draw=ImageDraw.Draw(frame)
                draw.rectangle((x-1,y-33,x+CLIP_W,y+CLIP_H),fill="#e4e9ed")
                draw.text((x+13,y-27),path.parent.name.split("-",1)[-1]+"   /   Browser",font=FONT,fill="#293542")
                frame.paste(content.crop((0,scroll,CLIP_W,scroll+CLIP_H)),(x,y))
                labels=[]
                for j,b in enumerate(meta["labels"]):
                    x1,x2=[x+round(b[k]*ratio) for k in ("x1","x2")]
                    y1,y2=[y-scroll+round(b[k]*ratio) for k in ("y1","y2")]
                    if y1<y or y2>y+CLIP_H or x2<=x1 or y2<=y1: continue
                    if popup and x1<popup[2] and x2>popup[0] and y1<popup[3] and y2>popup[1]: continue
                    labels.append(dict(key=f"b{j}",mode=b["mode"],x1=x1,y1=y1,x2=x2,y2=y2))
                if popup:
                    draw.rectangle(popup,fill="#f1f3f6",outline="#828c93")
                    for j,title in enumerate(("Save snapshot","Share view","Print a copy")):
                        x1,y1=popup[0]+13,popup[1]+12+j*51
                        x2,y2=x1+171+j*9,y1+25
                        draw.rectangle((x1,y1,x2-1,y2-1),fill=("#b0cbdf","#c3d4bc","#e3c6ab")[j])
                        draw.text((x1+8,y1+2),title,font=FONT,fill="#263441")
                        labels.append(dict(key=f"m{j}",mode="solid",x1=x1,y1=y1,x2=x2,y2=y2))
                name=f"{n:02d}.png"
                frame.save(out/name)
                frames.append(dict(image=name,labels=labels,source=str(path.parent)))
            (out/"sequence.json").write_text(json.dumps(frames),encoding="utf-8")


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source",type=Path,default=Path("corpus"))
    parser.add_argument("--output",type=Path,default=Path("corpus/motion-v1"))
    args=parser.parse_args()
    generate(args.source,args.output)
