"""Cut a torso and sample articulated limb textures from Mica's painted neutral pose."""
from pathlib import Path
from PIL import Image, ImageDraw
import math

root = Path(__file__).resolve().parents[1]
tile = Image.open(root/'dist/mica.png').convert('RGBA').crop((0, 8*128, 128, 9*128))
mask = Image.new('L', tile.size)
# Lower abdomen, cheeks and palps overlap the proximal leg sockets in side view.
ImageDraw.Draw(mask).polygon([(13,22),(92,22),(90,45),(94,48),(93,53),(91,57),
    (88,59),(85,56),(84,49),(81,49),(81,54),(79,60),(75,60),(72,55),
    (68,50),(60,49),(56,51),(49,51),(45,54),(38,54),(33,55),(27,58),
    (22,59),(17,57),(13,54)],fill=255)
sheet = Image.new('RGBA',(128,160))
body = Image.new('RGBA',tile.size)
body.paste(tile,(0,0),mask)
sheet.paste(body.crop((14,24,94,64)),(0,0))
# Texture samples run along the actual striped femur, tibia and tarsus.
joints=[(66,51),(72,64),(74,71),(76,76)]
for leg in range(8):
    for bone,((x,y),(ex,ey)) in enumerate(zip(joints,joints[1:])):
        dx,dy=ex-x,ey-y; length=math.hypot(dx,dy)
        for i in range(40):
            t=i/39
            radius=(.24+.76*math.sin(math.pi*(.09+.82*t))**.55) * (1-.16*t)
            for j in range(14):
                across=(j-6.5)/6.5
                if abs(across)>radius:continue
                offset=across*[3.7,2.5,1.8][bone]
                xx=round(x+t*dx-offset*dy/length); yy=round(y+t*dy+offset*dx/length)
                color=tile.getpixel((xx,yy))
                if not color[3]:color=tile.getpixel((round(x+t*dx),round(y+t*dy)))
                if not color[3]:color=(91,66,48,255)
                shade=(.69 if leg<4 else 1)*(.98 if leg%4==0 else 1)
                sheet.putpixel((40*bone+i,48+14*leg+j),tuple(round(c*shade) for c in color[:3])+(255,))
sheet.save(root/'dist/mica-rig.png',optimize=True)
