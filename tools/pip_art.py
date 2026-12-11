"""Draw Pip's small indexed-color animation atlas. Coordinates are authored at sprite resolution."""
from PIL import Image, ImageDraw
from pathlib import Path

OUT = Path(__file__).resolve().parents[1]/"dist"/"pip.png"
INK, SHADE, LIME, LIGHT = "#203238", "#538260", "#a3d76d", "#dcf69e"
VISOR, GLASS, EYE = "#224452", "#426a76", "#c9fff3"
RUST, CORAL, GOLD = "#9e514e", "#f18760", "#ffc580"
# Feet are anchored at y=30. Collision body spans x=10..24, y=8..30.
POSES = ("idle", "blink", "breathe", "run0", "run1", "run2", "run3",
         "rise", "fall", "cling", "climb", "land")


def sprite(pose):
    im = Image.new("RGBA",(36,36))
    d = ImageDraw.Draw(im)
    def poly(points,fill,outline=None):
        d.polygon(points,fill,outline)
    def rect(box,fill):
        d.rectangle(box,fill)
    running = pose.startswith("run")
    phase = int(pose[-1]) if running else 0
    wall = pose in ("cling","climb")
    offsets = {"land":3,"rise":-1,"fall":-1,"climb":-1,"breathe":1}
    dy = offsets.get(pose,1 if running and phase%2 else 0)
    lean = 1 if wall or running else 0
    def shell(points,fill,outline=None):
        poly([(x+lean,y+dy) for x,y in points],fill,outline)
    # Scarf ends point along the motion, with a separate folded, darker tail.
    tip = (2,17+phase%2) if running else (5,23)
    if pose=="fall": tip=(6,12)
    if pose=="rise": tip=(5,27)
    if wall: tip=(5,16)
    poly([(13,17+dy),tip,(tip[0]+1,tip[1]+3),(11,23+dy),(15,21+dy)],RUST,INK)
    poly([(12,18+dy),tip,(tip[0]+2,tip[1]+2),(13,21+dy)],CORAL)
    # Rear and lead boots use distinct positions so feet read at 1x.
    boots = [(13,29),(21,29)]
    if running: boots=[[(10,27),(23,29)],[(14,29),(21,27)],[(18,29),(11,26)],[(21,26),(13,29)]][phase]
    elif pose=="rise": boots=[(11,24),(21,27)]
    elif pose=="fall": boots=[(12,28),(22,26)]
    elif wall: boots=[(16,26),(24,23 if pose=="climb" else 27)]
    for i,(x,y) in enumerate(boots):
        poly([(x-1,22+dy),(x+3,22+dy),(x+2,y-2),(x+4,y-1),(x+4,y),(x-2,y),(x-2,y-2)],SHADE if i==0 else LIME,INK)
        rect((x,y-1,x+2,y-1),LIGHT if i else SHADE)
    shell([(12,15),(20,15),(23,20),(22,25),(13,25),(10,22)],SHADE,INK)
    shell([(14,18),(21,18),(21,23),(15,23)],LIME)
    # Asymmetric helmet, copper aerial, rim highlight and face window.
    shell([(14,9),(12,5),(13,4),(16,8)],INK)
    shell([(11,4),(12,2),(14,2),(15,4),(13,6)],CORAL,INK)
    shell([(12,8),(20,7),(23,9),(24,12),(24,17),(21,19),(12,19),(9,16),(9,11)],LIME,INK)
    shell([(10,11),(13,9),(20,8),(21,9),(14,10),(11,13)],LIGHT)
    shell([(10,14),(12,17),(15,18),(12,18),(10,16)],SHADE)
    shell([(15,11),(22,10),(24,12),(24,16),(21,17),(15,16),(14,13)],VISOR,INK)
    shell([(16,12),(21,11),(19,13),(16,14)],GLASS)
    eye_y=14 if pose in ("fall","land","blink") else 12
    shell([(21,eye_y),(22,eye_y),(22,eye_y+(0 if pose in ("blink","land") else 2)),(21,eye_y+(0 if pose in ("blink","land") else 2))],EYE)
    shell([(10,18),(15,19),(21,18),(21,20),(14,21),(10,20)],CORAL,INK)
    shell([(12,19),(15,20),(18,19)],GOLD)
    hand=(25,13 if pose=="climb" else 17) if wall else (22,22 if pose!="rise" else 19)
    shell([(19,20),(21,19),hand,(hand[0]+1,hand[1]+2),(21,23),(19,22)],LIGHT,INK)
    return im


if __name__ == "__main__":
    atlas = Image.new("RGBA",(36*len(POSES),36))
    for index,pose in enumerate(POSES):
        atlas.paste(sprite(pose),(index*36,0))
    atlas.save(OUT)
