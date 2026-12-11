"""Render a procedural desktop-geometry corpus with collision semantics."""

import argparse
from concurrent.futures import ProcessPoolExecutor
from dataclasses import asdict, dataclass, replace
from functools import lru_cache
import json
import math
from pathlib import Path
from random import Random

from PIL import Image, ImageDraw

from make_labeling_examples import font, terrain


WIDTH, HEIGHT = 960, 540
FAMILIES = ("workbench", "conversation", "stream", "library", "catalog", "dashboard", "preferences", "grid", "web-feed", "web-tools", "web-reading")
TERMS = (
    "Field notes", "Cycle log", "Reference photos", "Overview", "Inventory", "Preview",
    "Lookout station", "Inventory export", "Recent revisions", "Studio", "Timeline", "Diagnostics",
    "Review queue", "Compare samples", "Quiet hours", "Research", "New message", "Reading list",
    "Color profile", "Workspace", "Projects", "Snapshots", "Library", "Accounts", "Forecast",
    "Shortcuts", "Open sessions", "Source files", "Track order", "Preferences",
)
SENTENCES = (
    "The route follows the upper trail around the ridge.",
    "Reopened the first nine files after the scan finished.",
    "New settings apply the next time you open a window.",
    "This panel shows the active session and its history.",
    "The previews have been updated with the latest crop.",
    "Sorted by local time. Select a row to see details.",
    "Friday's clip is ready for another round of review.",
    "Use the workspace menu to switch between collections.",
    "These notes are available from the secondary panel.",
    "Choose an item to see related entries and dates.",
    "Pinned results appear here throughout this session.",
)
DARK = ((20, 23, 32), (34, 42, 53), (44, 55, 68), (83, 103, 121), (222, 230, 237))
LIGHT = ((239, 243, 251), (221, 230, 244), (250, 252, 255), (170, 188, 209), (32, 47, 66))
SIDES = ("top", "right", "bottom", "left")


def mix(a, b, fraction):
    return tuple(round(start + (end - start) * fraction) for start, end in zip(a, b))


@dataclass
class Box:
    x1: int
    y1: int
    x2: int
    y2: int
    mode: str = "solid"
    sides: tuple = ()
    type: str = "box"

    @property
    def area(self):
        return max(0, self.x2 - self.x1) * max(0, self.y2 - self.y1)


class Desktop:
    def __init__(self, seed, family):
        self.rng = Random(seed)
        self.family = family
        self.image = Image.new("RGB", (WIDTH, HEIGHT))
        self.draw = ImageDraw.Draw(self.image)
        self.boxes = []
        self.dark = self.rng.random() < .53
        palette = DARK if self.dark else LIGHT
        tint = tuple(self.rng.randint(40, 205) for _ in range(3))
        self.bg, self.pane, self.card, self.border, self.ink = (
            mix(color, tint, self.rng.uniform(.01, .15)) for color in palette
        )
        self.accent = mix(tint, (88, 156, 246), .55)
        self.secondary = mix(self.ink, self.bg, .30)
        self.font_scale = self.rng.uniform(.82, 1.14)

    def box(self, x, y, w, h, mode="solid", sides=()):
        bounds = Box(max(0, x), max(0, y), min(WIDTH, x + w), min(HEIGHT, y + h), mode, sides)
        if bounds.x2 - bounds.x1 >= 3 and bounds.y2 - bounds.y1 >= 3:
            self.boxes.append(bounds)

    def rect(self, x, y, w, h, color, radius=0, outline=None):
        if w > 0 and h > 0:
            self.draw.rounded_rectangle((x, y, x + w - 1, y + h - 1), radius, color, outline)

    def region(self, x, y, w, h, color, *, mode="solid", radius=0, outline=None, sides=()):
        self.rect(x, y, w, h, color, radius, outline)
        self.box(x, y, w, h, mode, sides)

    def lettering(self, x, y, value, size=13, *, ink=None, face="regular", label=True):
        style = font(max(8, round(size * self.font_scale)), face)
        ink = ink or self.ink
        self.draw.text((x, y), value, ink, font=style, anchor="lt")
        x1,y1,x2,y2 = self.draw.textbbox((x,y), value, font=style, anchor="lt")
        if label:
            self.box(x1, y1, x2 - x1, y2 - y1)
        return x2

    def rule(self, x1, y1, x2, y2, color=None, width=1):
        self.draw.line((x1, y1, x2, y2), color or self.border, width)

    def clip_under(self, x, y, w, h):
        next_boxes = []
        for box in self.boxes:
            left, right = max(x, box.x1), min(x + w, box.x2)
            top, bottom = max(y, box.y1), min(y + h, box.y2)
            if left >= right or top >= bottom:
                next_boxes.append(box)
                continue
            visible = (
                replace(box, y2=top), replace(box, y1=bottom),
                replace(box, y1=top, y2=bottom, x2=left), replace(box, y1=top, y2=bottom, x1=right),
            )
            largest = max(visible, key=lambda q: q.area)
            if largest.area >= .40 * box.area and largest.x2 - largest.x1 >= 3 and largest.y2 - largest.y1 >= 3:
                next_boxes.append(replace(largest, sides=()))
        self.boxes = next_boxes

    def panel(self, x, y, w, h, title, *, covered=False):
        if covered:
            self.clip_under(x, y, w, h)
        self.rect(x + 4, y + 7, w, h, mix(self.bg, (11, 17, 26), .75), 11)
        radius = self.rng.choice((2, 6, 10))
        self.region(x, y, w, h, self.bg, mode="enterable", outline=self.border, radius=radius)
        bar = self.rng.randint(25, 35)
        self.region(x, y, w, bar, self.pane, radius=radius)
        self.rect(x, y + bar - 8, w, 8, self.pane)
        self.lettering(x + 11, y + 7, title, 13, label=False)
        self.lettering(x + w - 65, y + 7, "–     □     ×", 13, label=False)
        return y + bar, h - bar

    def button(self, x, y, w, h, title, loud=False):
        bg = self.accent if loud else self.pane
        fg = (8, 20, 29) if loud else self.ink
        self.region(x, y, w, h, bg, radius=self.rng.choice((3, 7, 12)), outline=None if loud else self.border)
        self.lettering(x + 9, y + 6, title, 11, ink=fg, label=False)

    def nav_item(self, x, y, width, name, selected=False):
        if selected:
            self.rect(x - 6, y - 4, width, 23, self.card, 5)
        color = self.accent if selected else self.secondary
        kind = self.rng.randrange(4)
        if kind == 0:
            self.draw.ellipse((x, y + 1, x + 11, y + 12), outline=color, width=2)
        elif kind == 1:
            self.rect(x, y + 2, 12, 10, color, 2)
        elif kind == 2:
            self.draw.polygon([(x, y + 11),(x+6,y),(x+12,y+11)], outline=color, width=2)
        else:
            self.draw.arc((x,y,x+12,y+13), 20, 285, fill=color, width=2)
        end = self.lettering(x + 20, y + 1, name, self.rng.choice((11,12,13)), label=False)
        self.box(x, y, end - x, 14)

    def nav(self, x, y, w, h, *, outlined=True):
        self.rect(x, y, w, h, self.pane if outlined else self.bg)
        if outlined:
            self.box(x, y, w, h, "enterable")
        first = y + self.rng.randint(15, 28)
        step = self.rng.randint(23, 33)
        for i in range(max(3, min(10, (h - first + y) // step))):
            self.nav_item(x + 12, first + i * step, w - 15, self.rng.choice(TERMS), i == 2)

    def thumbnail(self, x, y, w, h):
        seed = self.rng.randrange(1 << 20)
        tint = tuple(self.rng.randint(75, 222) for _ in range(3))
        mode = self.rng.random()
        if mode < .48:
            self.image.paste(terrain(w, h, tint, seed), (x, y))
        else:
            self.rect(x, y, w, h, mix(tint,self.bg,.35), 2)
            for i in range(7):
                px = x + self.rng.randrange(max(1, w - 8))
                py = y + self.rng.randrange(max(1, h - 6))
                self.rect(px, py, min(w+x-px,self.rng.randint(4,w//2+5)),
                          min(h+y-py,self.rng.randint(3,h//2+5)), mix(tint,self.accent,.12*i), 4)

    def table(self, x, y, w, h, grid=False):
        self.region(x, y, w, h, self.bg, mode="enterable", outline=self.border)
        header = 26
        self.rect(x, y, w, header, self.pane)
        fractions = (0, .36, .62, .84)
        for i, value in enumerate(("Name", "Updated", "Status", "Size")):
            self.lettering(x + round(w*fractions[i]) + 7, y + 8, value, 11)
        unit = self.rng.randint(22, 29)
        for r in range((h-header-2)//unit):
            yy = y + header + r*unit
            if r == 2:
                self.rect(x + 1, yy, w - 2, unit, mix(self.card,self.accent,.24))
            if grid:
                self.rule(x, yy, x+w-1, yy, mix(self.border,self.bg,.45))
                for part in fractions[1:]:
                    self.rule(x+round(w*part), yy, x+round(w*part), yy+unit, mix(self.border,self.bg,.6))
            self.nav_item(x+7, yy+4, round(w*.26), self.rng.choice(TERMS)[:19])
            for i, value in enumerate(("12/" + str(self.rng.randrange(1,28)) + "/26",
                                      self.rng.choice(("Active","Ready","Queued","Audio file","Recording")),
                                      str(self.rng.randrange(3,100)) + " KB"),1):
                self.lettering(x+round(w*fractions[i])+7, yy+6, value, 11, ink=self.secondary)

    def utility(self, x, y, w, h):
        y, h = self.panel(x,y,w,h,self.rng.choice(TERMS),covered=True)
        if h < 78:
            return
        if self.rng.random() < .54:
            self.lettering(x+12,y+14,self.rng.choice(SENTENCES)[:max(12,w//7)],12)
            self.button(x+w-100,y+h-36,86,25,"Done",True)
        else:
            self.table(x+7,y+9,w-14,h-14,grid=True)

    def viewer(self, x, y, w, h):
        self.region(x,y,w,h,self.pane,mode="enterable",outline=self.border)
        pad = 15
        self.thumbnail(x+pad,y+pad,w-2*pad,h-2*pad-17)
        self.box(x+pad,y+pad,w-2*pad,h-2*pad-17)
        self.lettering(x+pad,y+h-22,self.rng.choice(TERMS),11)

    def list_cards(self, x, y, w, h, photo=False):
        cols = 3 if w >= 570 else 2
        gap = self.rng.randint(8, 17)
        card_w = (w - gap*(cols+1)) // cols
        card_h = min(round(h*.47), self.rng.randint(104,147))
        for i in range(cols*min(3, (h-gap)//(card_h+gap))):
            xx = x+gap+(i%cols)*(card_w+gap)
            yy = y+gap+(i//cols)*(card_h+gap)
            self.region(xx,yy,card_w,card_h,self.card,radius=self.rng.choice((4,8,13)),outline=self.border)
            if photo:
                self.thumbnail(xx+7,yy+8,card_w-14,card_h-43)
            else:
                for j in range(8):
                    volume = self.rng.randint(7,max(8,card_h-64))
                    self.rect(xx+9+j*(card_w-17)//8, yy+card_h-43-volume, max(3,(card_w-24)//9), volume, self.accent,2)
            self.lettering(xx+9, yy+card_h-31, self.rng.choice(TERMS), 12, face="bold", label=False)

    def text_panel(self, x, y, w, h, form=False):
        self.region(x,y,w,h,self.bg,mode="enterable",radius=9,outline=self.border)
        self.lettering(x+13,y+12,self.rng.choice(TERMS),15,face="bold")
        cursor = y+41
        while cursor < y+h-24:
            title = self.rng.choice(TERMS)
            summary = self.rng.choice(SENTENCES)[:max(12,(w-48)//7)]
            if form:
                self.region(x+10,cursor,w-20,45,self.card,radius=6,outline=mix(self.bg,self.border,.42))
                self.lettering(x+24,cursor+6,title,12,label=False)
                self.lettering(x+24,cursor+25,summary,10,ink=self.secondary,label=False)
                cursor += 55
            else:
                end = self.lettering(x+13,cursor,title,12,face="bold",label=False)
                end = max(end,self.lettering(x+13,cursor+18,summary,11,ink=self.secondary,label=False))
                self.box(x+13,cursor,end-x-13,30)
                cursor += 45

    def conversation(self, x, y, w, h, stream=False):
        pane = min(232, max(148, round(w*.29))) if stream and w>=580 else 0
        if pane:
            self.text_panel(x+w-pane+9,y+7,pane-14,h-14)
        content_w = w-pane
        self.region(x,y,content_w,h,self.bg,mode="enterable",outline=self.border)
        line_x = x+10
        if stream:
            for i, title in enumerate(("Overview","Following","Updates")):
                self.lettering(line_x+round(i*content_w/3),y+10,title,12,face="bold")
        else:
            self.lettering(line_x,y+9,self.rng.choice(TERMS),14,face="bold")
        row = y+33
        self.rule(x,row-2,x+content_w,row-2)
        while row+52 <= y+h:
            has_media = self.rng.random() < .31 and row+128 <= y+h
            block_h = self.rng.randint(122,145) if has_media else self.rng.randint(57,81)
            if row+block_h > y+h:
                block_h = y+h-row
                has_media = False
            self.box(x,row,content_w,block_h,"enterable")
            self.region(line_x,row+8,25,25,self.accent,radius=self.rng.choice((6,12)))
            tx = line_x+35
            self.lettering(tx,row+8,self.rng.choice(TERMS) + " · 4 min",12,face="bold")
            self.lettering(tx,row+27,self.rng.choice(SENTENCES)[:max(15,(content_w-58)//7)],11)
            if has_media:
                thumb_w = min(content_w-58,self.rng.randint(155,288))
                self.thumbnail(tx,row+47,thumb_w,block_h-55)
                self.box(tx,row+47,thumb_w,block_h-55)
            else:
                self.lettering(tx,row+44,"♡  12      ↗      …",11,ink=self.secondary,label=False)
            row += block_h
            self.rule(x,row-1,x+content_w,row-1,mix(self.bg,self.border,.62))

    def code_view(self, x, y, w, h):
        self.region(x,y,w,h,self.bg,mode="enterable",outline=self.border)
        self.rect(x,y,w,27,self.pane)
        for i,name in enumerate(("layout.ts","routes.ts","style.css")):
            self.lettering(x+13+i*98,y+8,name,11)
        snippets = ["  const limit = route.speed;", "  return active.items.filter(visible);",
                    "  let elapsed = frame * 0.016;", "export { inspect, collect };",
                    "    draw.rect(bounds.x, bounds.y);", "  if (candidate.valid) {",
                    "    result.push(next);", "  }", "  // review after resize"]
        spacing = self.rng.randint(16, 22)
        for i in range((h-32)//spacing):
            yy = y+35+i*spacing
            if i == 4:
                self.rect(x+1,yy-3,w-2,spacing,self.pane)
            self.lettering(x+8,yy,str(i+1).rjust(2),11,ink=self.secondary,face="mono",label=False)
            value = self.rng.choice(snippets)
            self.lettering(x+32,yy,value,12,ink=mix(self.ink,self.accent,(i%4)*.13),face="mono")

    def web_scene(self):
        rng = self.rng
        footer = rng.randint(21, 31)
        bar = rng.randint(26, 46)
        rail = rng.choice((0, 0, 21, 31, 39))
        height = HEIGHT - footer
        alt = mix(self.border, self.bg, rng.uniform(.41, .83))
        self.rect(0, 0, WIDTH, HEIGHT, self.bg)
        self.box(rail, bar, WIDTH-rail, height-bar, "enterable")
        if rail:
            self.region(0,0,rail,height,self.pane)
            for index in range(6):
                self.rect(rail//2-5,17+index*23,10,10,mix(self.accent,self.card,.12*index),3)
        self.region(rail,0,WIDTH-rail,bar,self.pane)
        if bar>=39:
            for i in range(rng.randint(2,4)):
                self.rect(rail+14+i*157,1,142,17,mix(self.bg,self.card,(i+1)*.17),4)
                self.lettering(rail+21+i*157,5,rng.choice(TERMS),8,label=False)
        self.lettering(rail+10,bar-17,"‹     ›     ⟳",12,label=False)
        self.rect(rail+86,bar-21,round(WIDTH*.59),16,self.bg,8)
        self.lettering(rail+100,bar-18,"Workspace  /  Projects  /  Activity",10,label=False)
        for i in range(8):
            self.rect(WIDTH-163+i*16,bar-17,8,8,mix(self.accent,self.secondary,i/9),2)
        self.region(0,height,WIDTH,footer,self.pane)
        for i in range(7):
            self.rect(360+32*i,height+4,13,13,mix(self.accent,self.ink,.10*i),4)
        core_w = rng.randint(301,442)
        right_w = rng.randint(158,211)
        left_start = rng.randint(112,216) if WIDTH-core_w-right_w>306 else rng.randint(67,117)
        core_x = min(WIDTH-right_w-core_w-25,left_start+rng.randint(111,186))
        right_x = core_x+core_w+rng.randint(9,19)
        for i in range(rng.randint(6,11)):
            self.nav_item(left_start,bar+35+i*rng.choice((26,27)),core_x-left_start-14,rng.choice(TERMS)[:17],i==0)
        self.button(left_start, min(height-90,bar+337), max(72,min(118,core_x-left_start-14)),27,"Create",True)
        self.rule(core_x,bar,core_x,height,alt)
        self.rule(core_x+core_w,bar,core_x+core_w,height,alt)
        self.box(core_x,bar+28,core_w,height-bar-28,"enterable")
        for i in range(rng.randint(3,4)):
            self.lettering(core_x+15+i*round(core_w/4),bar+10,rng.choice(TERMS).split()[0],10,face="bold")
        self.rule(core_x,bar+27,core_x+core_w,bar+27,alt)
        composer_h = rng.randint(52,83)
        cy=bar+28
        self.box(core_x,cy,core_w,composer_h,"enterable")
        self.region(core_x+9,cy+9,20,20,self.accent,radius=10)
        self.lettering(core_x+36,cy+14,rng.choice(("Write a note","Add an update","Share a screenshot")),12,ink=self.secondary)
        controls_y=cy+composer_h-18
        for i in range(rng.randint(5,8)):
            self.rect(core_x+36+i*14,controls_y,7,7,None,2,self.border)
        self.box(core_x+34,controls_y-1,93,10)
        self.button(core_x+core_w-54,cy+composer_h-25,48,22,"Post",True)
        self.rule(core_x,cy+composer_h,core_x+core_w,cy+composer_h,alt)
        y=cy+composer_h+3
        for row in range(5):
            if y+55>height: break
            card_h=min(height-y,rng.randint(62,109) if row else rng.randint(153,256))
            self.box(core_x,y,core_w,card_h,"enterable")
            self.region(core_x+8,y+7,19,19,mix(self.accent,self.ink,.08*row),radius=9)
            tx=core_x+33
            self.lettering(tx,y+7,rng.choice(TERMS)+"    ·    now",11,face="bold")
            self.lettering(tx,y+23,rng.choice(SENTENCES)[:max(20,(core_w-45)//7)],11)
            if card_h>=106:
                media_w=min(core_w-43,rng.randint(173,382))
                media_h=card_h-62
                if self.family=="web-feed" and rng.random()<.62:
                    self.region(tx,y+42,media_w,media_h,mix(self.card,(241,244,250),.92),radius=8)
                    for j in range((media_h-12)//13):
                        self.lettering(tx+8,y+49+j*13,rng.choice(SENTENCES)[:max(10,(media_w-17)//7)],9,
                                       label=False,ink=(31,42,54))
                else:
                    self.thumbnail(tx,y+42,media_w,media_h)
                    self.box(tx,y+42,media_w,media_h)
            self.lettering(tx,y+card_h-13,"♡   22     ↗    …",9,ink=self.secondary,label=False)
            y+=card_h
            self.rule(core_x,y-1,core_x+core_w,y-1,alt)
        self.region(right_x,bar+6,right_w,23,self.bg,radius=11,outline=alt)
        self.lettering(right_x+10,bar+12,"Search",10,label=False)
        sy=bar+35
        for card in range(4):
            if sy+38>height: break
            hh=min(height-sy-3,rng.randint(70,123))
            self.region(right_x,sy,right_w,hh,self.bg,mode="enterable",radius=9,outline=alt)
            self.lettering(right_x+9,sy+8,rng.choice(TERMS),13,face="bold")
            if card==0:
                description=rng.choice(SENTENCES)
                first,second=description[:29],description[29:]
                ex1=self.lettering(right_x+9,sy+27,first,10,label=False)
                ex2=self.lettering(right_x+9,sy+39,second[:30],10,label=False)
                self.box(right_x+9,sy+26,max(ex1,ex2)-right_x-9,23)
                if hh>=79:self.button(right_x+9,sy+hh-27,69,23,"Open",True)
            else:
                count=max(0,(hh-29)//32)
                for entry in range(count):
                    yy=sy+27+entry*32
                    title=rng.choice(SENTENCES)
                    ex1=self.lettering(right_x+9,yy,title[:29],10,face="bold",label=False)
                    self.rect(right_x+9,yy+13,11,11,mix(self.accent,self.card,.2*entry),radius=6)
                    ex2=self.lettering(right_x+24,yy+14,rng.choice(("1h ago · 40 replies","9:30 AM · Notes","Edited · Public")),9,
                                       ink=self.secondary,label=False)
                    self.box(right_x+9,yy,max(ex1,ex2)-right_x-9,25)
            sy+=hh+rng.randint(6,11)
        if self.family=="web-tools" and rng.random() < .5:
            self.utility(WIDTH-254,height-143,227,117)
        return self.image,self.boxes

    def scene(self):
        if self.family.startswith('web-'):
            return self.web_scene()
        rng = self.rng
        a,b = mix(self.bg,self.accent,.59),mix(self.bg,(12,15,21),.6)
        for y in range(HEIGHT):
            self.rule(0,y,WIDTH-1,y,mix(a,b,y/HEIGHT))
        self.draw.polygon(((0,HEIGHT),(WIDTH,HEIGHT),(WIDTH,108),(round(WIDTH*.41),282)),fill=mix(a,b,.60))
        if rng.random() < .47:
            for i in range(4):
                self.region(16,29+57*i,24,23,mix(self.accent,self.card,.12*i),radius=4)
                self.lettering(8,55+57*i,self.rng.choice(TERMS)[:11],8,ink=(237,240,248))
        bar = rng.choice((24,29,32))
        self.region(0,HEIGHT-bar,WIDTH,bar,self.pane)
        for i in range(rng.randint(5,8)):
            self.rect(396+i*34,HEIGHT-bar+6,17,17,mix(self.accent,self.ink,i*.095),4)
        self.lettering(WIDTH-87,HEIGHT-bar+8,"10:42 AM",10,label=False)
        maxed = rng.random() < .31
        x = 0 if maxed else rng.randint(27,123)
        y = 0 if maxed else rng.randint(13,58)
        w = WIDTH if maxed else rng.randint(665,WIDTH-x-8)
        h = HEIGHT-bar if maxed else rng.randint(HEIGHT-y-bar-89,HEIGHT-y-bar-6)
        if not maxed and rng.random() < .26:
            self.utility(rng.randint(97,166),rng.randint(42,77),rng.randint(360,548),rng.randint(211,306))
        y0,h0 = self.panel(x,y,w,h,rng.choice(TERMS),covered=True)
        toolbar = rng.randint(28,39)
        self.region(x,y0,w,toolbar,self.card)
        if rng.random() < .44:
            for j,name in enumerate(("Overview","Records","Activity")):
                self.lettering(x+14+84*j,y0+9,name,11,label=False)
        else:
            self.button(x+12,y0+3,72,min(26,toolbar-4),"Create",True)
            self.lettering(x+102,y0+8,"Compare    Filters    View",12,label=False)
        if w>710:
            self.button(x+w-158,y0+3,145,min(26,toolbar-4),"Search items")
        body_y, body_h = y0+toolbar,h0-toolbar
        nav_w = rng.randint(143,174) if self.family not in ("grid","dashboard") or rng.random()<.35 else 0
        if nav_w:
            self.nav(x,body_y,nav_w,body_h,outlined=self.family!="stream")
        bx,bw = x+nav_w,w-nav_w
        if self.family in ("grid","library"):
            self.table(bx,body_y,bw,body_h,self.family=="grid")
        elif self.family in ("conversation","stream"):
            self.conversation(bx,body_y,bw,body_h,self.family=="stream")
        elif self.family == "workbench":
            self.code_view(bx,body_y,bw,body_h)
        elif self.family == "preferences":
            self.text_panel(bx+10,body_y+11,bw-20,body_h-21,form=True)
        elif self.family == "catalog" and rng.random() < .25:
            self.viewer(bx,body_y,bw,body_h)
        else:
            self.list_cards(bx,body_y,bw,body_h,photo=self.family=="catalog")
        if rng.random() < .27:
            ww, hh = rng.randint(239,352),rng.randint(105,195)
            self.utility(rng.randint(w//2,WIDTH-ww-9),rng.randint(81,HEIGHT-hh-bar-7),ww,hh)
        if rng.random() < .24:
            tx,ty = rng.randint(WIDTH-260,WIDTH-217),HEIGHT-bar-rng.randint(64,82)
            self.clip_under(tx,ty,204,47)
            self.region(tx,ty,204,47,self.card,radius=7,outline=self.border)
            self.lettering(tx+10,ty+8,"Task finished",12,face="bold",label=False)
            self.lettering(tx+10,ty+26,"Review the updated session",10,label=False)
        return self.image, self.boxes


def generate_job(args):
    output,seed,family,partition = args
    image,boxes = Desktop(seed,family).scene()
    name = f"{partition}-{seed:06d}-{family}"
    root = output / partition / name
    root.mkdir(parents=True, exist_ok=True)
    image.save(root/"screenshot.png", compress_level=2)
    info = {"source":"procedural", "seed":seed, "family":family, "filename":name+".png",
            "width":WIDTH, "height":HEIGHT, "labels":[asdict(box) for box in boxes]}
    (root/"labels.json").write_text(json.dumps(info),encoding="utf-8")
    return len(boxes)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output",type=Path,required=True)
    parser.add_argument("--train",type=int,default=360)
    parser.add_argument("--validation",type=int,default=48)
    parser.add_argument("--workers",type=int,default=5)
    parser.add_argument("--web-train",type=int,default=0)
    args = parser.parse_args()
    jobs = [(args.output,10000+i,FAMILIES[i%len(FAMILIES)],"train") for i in range(args.train)]
    jobs += [(args.output,20000+i,FAMILIES[-3+i%3],"train") for i in range(args.web_train)]
    jobs += [(args.output,50000+i,FAMILIES[(i+3)%len(FAMILIES)],"validation") for i in range(args.validation)]
    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        total = sum(pool.map(generate_job,jobs,chunksize=4))
    print(f"Rendered {len(jobs)} screenshots and {total} boxes to {args.output}")


if __name__ == "__main__":
    main()
