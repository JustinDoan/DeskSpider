"""Render the actual native spider atlas over recorded physics for visual evaluation."""
import json
from pathlib import Path
import sys
from PIL import Image, ImageDraw, ImageFont

record=json.loads(Path(sys.argv[1]).read_text())
out=Path("runs/mica-weave")
frames=record["frames"]
atlas=Image.open("dist/mica.png").convert("RGBA")
points=[p for span in frames[-1]["paths"] for p in span["pts"]]
x0=min(p[0] for p in points)-24
y0=min(p[1] for p in points)-25
scale=2.5
width=round((max(p[0] for p in points)-x0+24)*scale)
height=round((max(p[1] for p in points)-y0+19)*scale)

def xy(x,y):
    return (round((x-x0)*scale),round((y-y0)*scale))

def render(frame):
    im=Image.new("RGB",(width,height),(24,27,33))
    draw=ImageDraw.Draw(im)
    for l,t,r,b in record["solids"]:
        draw.rectangle([xy(l,t),xy(r,b)],fill=(41,46,55),outline=(64,72,83),width=2)
    for strand in frame["paths"]:
        color=(127,157,170) if strand.get("kind")==8 else (235,208,173) if strand["live"] else (214,223,227)
        draw.line([xy(x,y) for x,y in strand["pts"]],fill=color,width=2)
    spider=frame["sprite"]
    index=spider["tile"]
    cx=index%8*128
    cy=index//8*128
    size=round(128*spider["unit"]*scale)
    sprite=atlas.crop((cx,cy,cx+128,cy+128)).resize((size,size),Image.Resampling.LANCZOS)
    im.paste(sprite,xy(spider["x"],spider["y"]),sprite)
    return im

final_title="After three deliveries" if record.get("delivered",3) else "Finished without prey"
strip=Image.new("RGB",(width*3,height+35),(24,27,33))
draw=ImageDraw.Draw(strip)
font=ImageFont.truetype("segoeui.ttf",16)
for i,(count,title) in enumerate([(4,"Four anchor spans"),(9,"First five interior strands"),(24,final_title)]):
    frame=next(f for f in reversed(frames) if len(f["paths"])==count and all(not s["live"] for s in f["paths"]))
    strip.paste(render(frame),(i*width,0))
    draw.text((i*width+14,height+5),title,fill=(240,240,240),font=font)
strip.save(out/"progress.png")
movie=[render(f) for f in frames[::3]]
movie[0].save(out/"construction.gif",save_all=True,append_images=movie[1:],duration=[75]*(len(movie)-1)+[1700],loop=0)
