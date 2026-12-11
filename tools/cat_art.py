"""Build Clover's fixed-palette 36 px atlas. Each frame has the same paw anchor."""
from pathlib import Path
from PIL import Image, ImageDraw

INK = "#3c3544"
COAT, MILK, SHADE = "#f5dcb5", "#fff0cf", "#c3a997"
GINGER, RUST, SOOT = "#e79c60", "#b97353", "#655864"
PINK, EYE = "#db9290", "#9dd7aa"
POSES = ["stand", "stand-blink", "sit", "sit-blink", "walk0", "walk1", "walk2",
         "walk3", "spring", "fall", "cling", "land", "watch", "reach", "swat",
         "loaf", "sleep", "breathe", "sit-tail"]


def sprite(pose):
    im = Image.new("RGBA", (36, 36))
    d = ImageDraw.Draw(im)
    def shape(points, fill, outline=INK):
        d.polygon(points, fill, outline)
    def stroke(points, fill, width=1):
        d.line(points, fill, width, joint="curve")
    def tail(points):
        stroke(points, INK, 5)
        stroke(points, GINGER, 3)
        stroke(points[-2:], SOOT, 3)
        d.point(points[-1], MILK)
    def head(x, y, front=False, closed=False):
        def pts(p):
            return [(x+a,y+b) for a,b in p]
        shape(pts([(0,1),(0,-4),(4,-2),(8,-2),(12,-5),(12,1),(14,4),(13,7),
                   (10,9),(5,10),(1,8),(-1,5)]), COAT)
        shape(pts([(0,-3),(3,-1),(1,1)]),PINK,None)
        shape(pts([(9,-1),(12,-4),(11,1)]),PINK,None)
        shape(pts([(1,1),(4,-1),(6,0),(5,4),(1,5)]),GINGER,None)
        shape(pts([(8,-1),(11,-2),(12,1),(11,4),(8,3)]),SOOT,None)
        shape(pts([(3,6),(6,5),(8,6),(10,5),(13,5),(12,7),(9,9),(5,9)]),MILK,None)
        for a in ([3,10] if front else [6,11]):
            stroke(pts([(a-1,4),(a+1,4)]),INK)
            if not closed:
                d.point((x+a,y+3),INK)
                d.point((x+a-1,y+3),EYE)
        d.point((x+(7 if front else 10),y+6),RUST)
        stroke(pts([(-2,6),(1,6)]),SHADE)
        stroke(pts([(12,7),(15,6)]),SHADE)
    if pose in ("loaf","sleep","breathe"):
        dy = int(pose=="breathe")
        d.ellipse((4,18+dy,26,29),fill=GINGER,outline=INK)
        d.ellipse((7,19+dy,18,25),fill=SOOT)
        head(17,18+dy,closed=pose!="loaf")
        tail([(17,27),(10,27),(6,26),(4,25),(5,23)])
        stroke([(23,29),(28,29)],MILK,2)
    elif pose in ("sit","sit-blink","sit-tail","watch","reach","swat"):
        tip = 17 if pose=="sit-tail" else 20
        tail([(14,27),(9,28),(5,26),(3,23),(4,tip)])
        shape([(9,26),(10,21),(15,17),(16,13),(23,12),(26,17),(24,23),
               (25,28),(26,29),(11,29)],GINGER)
        shape([(16,19),(18,14),(23,14),(24,20),(22,25),(23,28),(19,28)],MILK,None)
        d.ellipse((10,21,18,28),fill=SOOT)
        stroke([(17,27),(17,29),(21,29)],INK)
        d.point((18,28),MILK)
        head(14,10,front=pose.startswith("sit"),closed=pose=="sit-blink")
        if pose in ("watch","reach","swat"):
            paw = {"watch":(25,22),"reach":(29,16),"swat":(32,12)}[pose]
            stroke([(22,22),paw],INK,5);stroke([(22,22),paw],MILK,3)
            if pose=="swat": d.point((33,11),PINK)
    else:
        walk=pose.startswith("walk")
        gait=int(pose[-1]) if walk else 0
        offset={"spring":-2,"fall":-1,"land":2,"cling":-2}.get(pose,gait%2)
        def pt(coords):
            return [(x,y+offset) for x,y in coords]
        tail(pt([(12,21),(8,20),(5,16),(5,12),(7,10)] if pose not in ("spring","fall")
                else [(12,21),(8,22),(5,24),(2,24)]))
        feet=[(11,29),(22,29)]
        if walk: feet=[[(9,29),(25,27)],[(12,29),(22,29)],[(14,27),(19,29)],[(11,28),(22,29)]][gait]
        if pose=="spring": feet=[(7,27),(28,19)]
        if pose=="fall": feet=[(12,26),(25,29)]
        if pose=="cling": feet=[(18,27),(27,16)]
        for (sx,sy),(x,y) in zip([(12,22),(22,21)],feet):
            stroke([(sx,sy+offset),(x-1,y-2),(x+1,y-1)],INK,4)
            stroke([(sx,sy+offset),(x-1,y-2),(x+1,y-1)],MILK,2)
        shape(pt([(8,21),(10,17),(15,16),(19,16),(22,14),(25,15),(26,20),
                  (23,24),(14,25),(10,24)]),COAT)
        shape(pt([(10,20),(11,18),(15,17),(17,18),(16,22),(13,23)]),GINGER,None)
        shape(pt([(16,17),(19,17),(21,19),(19,21),(17,20)]),SOOT,None)
        head(18,13+offset,closed=pose in ("stand-blink","land"))
    return im


if __name__ == "__main__":
    atlas=Image.new("RGBA",(36*len(POSES),36))
    for i,name in enumerate(POSES):
        atlas.paste(sprite(name),(i*36,0))
    atlas.save(Path(__file__).resolve().parents[1]/"dist"/"cat.png")
