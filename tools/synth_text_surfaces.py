"""Render split-by-template desktop screenshots with raster-derived text ledges."""
import argparse
from collections import Counter
from functools import lru_cache
from pathlib import Path
from random import Random
import json
import math
import os
import textwrap

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
FONT_ROOT = Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts"
SPLITS = {
    "train": {"chat": 24, "document": 24, "ticket": 20, "feed": 20},
    "test": {"mail": 14, "notebook": 14},
}
SCALES = (.85, 1, 1.15, 1.25, 1.5)
RESOLUTIONS = ((960, 600), (1024, 640), (1160, 680), (1280, 720))
FONTS = ("segoeui.ttf", "arial.ttf", "tahoma.ttf", "calibri.ttf", "verdana.ttf")
TITLES = ("North archive", "Release review", "Signal notes", "Field notebook", "Weekly handoff")
PEOPLE = ("Mina Chen", "Sofia Ellis", "Ian Park", "Rowan Hart", "Avery Singh")
SHORT = ("Queued", "Try again", "At noon.", "Draft 2", "All set.", "No", "Yep", "6 min")
SENTENCES = (
    "The afternoon handoff includes the revised inventory and a fresh copy of the measurements.",
    "Most of the recordings are ready for review, including the ones from the second pass.",
    "Keep the earlier draft in the shared folder until the review meeting wraps up on Friday.",
    "I can send the missing reference after lunch if the archive is back online by then.",
    "The first estimate covers the instrument check, the shipment, and the room booking.",
    "There are three new questions in the margin and a shorter outline at the end of the document.",
    "Please move the remaining samples into the cabinet by the entrance before the next group arrives.",
    "The notes from Tuesday describe a second option that takes slightly longer to assemble.",
    "We will leave the export open until the overnight process finishes and the checks come back.",
    "All five readings are close to the expected range, though the last group looks a little noisy.",
)


def mix(a, b, ratio):
    return tuple(round(x + (y - x) * ratio) for x, y in zip(a, b))


def coords(rect):
    return dict(zip(("x1", "y1", "x2", "y2"), rect))


@lru_cache
def font(name, size):
    return ImageFont.truetype(str(FONT_ROOT / name), size)


class Scene:
    def __init__(self, seed, family, index):
        self.rng = Random(seed)
        self.family = family
        self.dpi = SCALES[index % len(SCALES)]
        self.width, self.height = self.rng.choice(RESOLUTIONS)
        self.typeface = self.rng.choice(FONTS)
        dark = index % 4 in (1, 2)
        hue = tuple(self.rng.randint(30, 205) for _ in range(3))
        backdrop = (21, 23, 29) if dark else (223, 228, 237)
        surface = (31, 34, 41) if dark else (252, 251, 250)
        self.bg = mix(backdrop, hue, .14)
        self.surface = mix(surface, hue, .065)
        self.accent = mix((83, 139, 189), hue, .38)
        self.fg = (223, 229, 237) if dark else (28, 34, 45)
        self.border = mix(self.surface, self.fg, self.rng.uniform(.12, .30))
        self.image = Image.new("RGB", (self.width, self.height), self.bg)
        self.draw = ImageDraw.Draw(self.image)
        self.labels = []
        self.rows = []
        self.negatives = []
        self.title = self.rng.choice(TITLES)

    def px(self, value):
        return round(self.dpi * value)

    def rect(self, rect, color):
        x, y, end_x, end_y = rect
        self.draw.rectangle((x, y, end_x - 1, end_y - 1), fill=color)

    def add(self, shape, rect, **fields):
        label_id = f"{shape}-{len(self.labels):03d}"
        self.labels.append(dict(id=label_id, type=shape, **coords(rect), **fields))
        return label_id

    def panel(self, rect, mode="enterable", color=None):
        self.rect(rect, self.border)
        x, y, r, b = rect
        self.rect((x + 1, y + 1, r - 1, b - 1), color or self.surface)
        self.add("box", rect, mode=mode, sides=[])

    def platform(self, x, y, end_x):
        self.rect((x, y, end_x, y + max(1, self.px(1))), self.border)
        self.add("floor", (x, y, end_x, y), kind="platform")

    def text(self, x, y, value, *, size=14, strength=1, kind="ui", background=None, face=None):
        face = font(face or self.typeface, self.px(size))
        left, top, right, bottom = face.getbbox(value)
        mask = Image.new("L", (right-left, bottom-top))
        ImageDraw.Draw(mask).text((-left, -top), value, font=face, fill=255)
        background = background or self.surface
        color = mix(background, self.fg, strength)
        delta = max(abs(fg-bg) for fg, bg in zip(color,background))
        actual = mask.point(lambda value: 255 if value*delta >= 128 else 0).getbbox()
        origin = (x + left, y)
        box = (origin[0] + actual[0], y + actual[1], origin[0] + actual[2], y + actual[3])
        assert 0 <= box[0] < box[2] <= self.width and 0 <= box[1] < box[3] <= self.height
        self.image.paste(color, origin, mask)
        if kind == "media_text":
            self.negatives.append(dict(kind=kind, **coords(box)))
        else:
            a, t, b, _ = box
            label_id = self.add("floor", (a, t, b, t), kind="text")
            contrast = abs(sum(w * (p - q) for w, p, q in zip((.2126, .7152, .0722), background, color)))
            self.rows.append(dict(id=label_id, **coords(box), contrast=round(contrast, 2), role=kind))
        return box

    def paragraph(self, x, y, width, count=3, *, size=14, strength=None, face=None):
        ink_font = font(face or self.typeface, self.px(size))
        strength = strength or self.rng.choice((.28, .4, .56, .77, .95))
        for _ in range(count):
            sentence = self.rng.choice(SENTENCES)
            words = sentence.split()
            while ink_font.getlength(" ".join(words)) > width:
                words.pop()
            self.text(x, y, " ".join(words), size=size, strength=strength, face=face, kind="body")
            y += self.px(size + 7)
        self.text(x, y, self.rng.choice(SHORT), size=size, strength=strength, face=face, kind="body")
        return y + self.px(size + 7)

    def media(self, rect):
        """Locally rendered illustrated banner with a text overlay and ruled details."""
        x, y, r, b = rect
        width, height = r-x, b-y
        paper = tuple(self.rng.randrange(35, 155) for _ in range(3))
        art = Image.new("RGB", (width, height), paper)
        draw = ImageDraw.Draw(art)
        for index in range(4):
            color = mix(paper, self.accent, (index+1)/5)
            phase = self.rng.uniform(0, 6)
            field = [(u, round(height*(.34+.13*index+.16*math.sin(u/(width/5)+phase)))) for u in range(width)]
            draw.polygon(field + [(width, height), (0, height)], fill=color)
        for _ in range(60):
            u, v = self.rng.randrange(width), self.rng.randrange(height)
            spot = mix(art.getpixel((u, v)), self.fg, self.rng.uniform(.13, .38))
            draw.line((u, v, min(width-1,u+self.rng.randrange(3,19)), v), fill=spot)
        self.image.paste(art, (x, y))
        self.add("box", rect, mode="solid", sides=[], kind="media")
        sub = (x+9, y+8, r-9, min(b-9, y+self.px(49)))
        self.rect(sub, paper)
        first = self.rng.choice(("Field survey / North", "Travel light", "Winter catalogue", "Night Session"))
        self.text(x+15, y+12, first, size=18, kind="media_text", background=paper)
        self.text(x+15, y+self.px(33), "FROM THE ARCHIVE", size=9, strength=.7, kind="media_text", background=paper)
        self.negatives.append(dict(kind="media_texture", **coords((x+8, sub[3]+3, r-8, b-5))))

    def layout(self):
        p = self.px
        r = self.rng
        x, y = r.randint(24, 66), r.randint(23, 58)
        end_x, end_y = self.width-r.randint(24, 61), self.height-r.randint(24, 45)
        self.panel((x, y, end_x, end_y))
        header = y + p(48)
        self.text(x+p(18), y+p(13), self.title, size=19, kind="heading")
        self.platform(x+1, header, end_x-1)
        top = header + p(19)
        left, right = x+p(23), end_x-p(18)
        if self.family in ("chat", "ticket"):
            rail = x + p(r.randint(129, 166))
            self.rect((rail, header+1, rail+1, end_y-1), self.border)
            for i in range(6):
                self.text(left, top+i*p(29), r.choice(TITLES+SHORT), size=12, strength=.52, kind="sidebar")
            left = rail+p(19)
        gap = p(20)
        width = right-left
        if self.family == "chat":
            for row in range(2 if self.dpi > 1.25 else 3):
                offset = p(r.choice((0, 30, 48)))
                self.draw.ellipse((left+offset, top, left+offset+p(16), top+p(16)), fill=self.accent)
                start = left+offset+p(25)
                self.text(start, top, PEOPLE[row], size=13, kind="heading")
                top = self.paragraph(start, top+p(23), right-start, 2) + gap
            self.platform(left, end_y-p(34), right)
            self.text(left+p(6), end_y-p(25), "Write a reply", size=11, strength=.4)
        elif self.family == "document":
            left += p(28)
            width = right-left-p(38)
            face = r.choice(("georgia.ttf", "cambria.ttc", self.typeface))
            self.text(left, top, "An update from the field", size=24, face=face, kind="heading")
            for row in range(2):
                top = self.paragraph(left, top+p(35), width, 3, size=15, face=face)
            self.platform(left, top+p(4), left+width//2)
        elif self.family == "ticket":
            self.text(left, top, "Verification checklist", size=20, kind="heading")
            for i in range(6):
                top += p(27)
                self.rect((left, top, left+p(10), top+p(10)), self.accent if i%2 else self.border)
                self.text(left+p(20), top, textwrap.shorten(SENTENCES[i], 58), size=12, strength=r.choice((.36,.67,.89)))
            self.platform(left, top+p(22), right)
            self.media((left, top+p(30), min(left+p(302), right), min(end_y-7, top+p(127))))
        elif self.family == "feed":
            split = left + width//2
            self.media((left, top, split-p(12), top+p(110)))
            self.media((split+p(10), top, right, top+p(110)))
            top += p(125)
            for start, end in ((left, split-p(12)), (split+p(10), right)):
                self.text(start, top, r.choice(TITLES), size=16, kind="heading")
                after = self.paragraph(start, top+p(26), end-start, 3)
                self.platform(start, after+p(5), end)
        elif self.family == "mail":
            self.text(left, top, "Re: Thursday handoff", size=22, kind="heading")
            self.text(left, top+p(35), r.choice(PEOPLE) + "  •  10:24 AM", size=12, strength=.4)
            self.platform(left, top+p(58), right)
            preview = right-p(220)
            self.media((preview, top+p(79), right, top+p(176)))
            after = self.paragraph(left, top+p(79), preview-left-p(12), 3)
            self.paragraph(left+p(8), after+p(19), width-p(20), 3, strength=.34)
        else:
            for i in range(3):
                self.text(left+p(5), top, f"In [{i+4}]", size=12, strength=.66, face="consola.ttf")
                start = left+p(68)
                self.text(start, top, r.choice(("samples = summarize(window)", "print(status, elapsed)", "result = load_session(path)")),
                          size=14, face="consola.ttf", kind="code")
                top += p(24)
                if i == 1:
                    self.media((start, top, min(start+p(275), right), top+p(84)))
                    top += p(92)
                else:
                    self.text(start, top, r.choice(SHORT), size=12, strength=.4, face="consola.ttf", kind="output")
                    top += p(24)
                self.platform(start, top, right)
                top += p(16)


def validate(scene):
    ids = {label["id"]: label for label in scene.labels}
    assert len(ids) == len(scene.labels)
    for box in [*scene.labels, *scene.rows, *scene.negatives]:
        x, y, r, b = (box[key] for key in ("x1", "y1", "x2", "y2"))
        assert 0 <= x < r <= scene.width and 0 <= y <= b <= scene.height
        assert (y == b) == (box.get("type") == "floor")
    for row in scene.rows:
        floor = ids[row["id"]]
        assert all(floor[key] == row[key] for key in ("x1", "x2", "y1"))
        for edge in ("x1", "x2", "y1", "y2"):
            a, t, r, b = (row[key] for key in ("x1", "y1", "x2", "y2"))
            strips = dict(x1=(a,t,a+1,b), x2=(r-1,t,r,b), y1=(a,t,r,t+1), y2=(a,b-1,r,b))
            assert any(pixel != scene.surface for pixel in scene.image.crop(strips[edge]).getdata())
    for negative in scene.negatives:
        assert not any(max(row["x1"], negative["x1"]) < min(row["x2"], negative["x2"])
                       and max(row["y1"], negative["y1"]) < min(row["y2"], negative["y2"]) for row in scene.rows)


def generate(root):
    totals = {}
    for split, families in SPLITS.items():
        counts = Counter()
        for family, count in families.items():
            for index in range(count):
                case = f"{family}-{index:03d}"
                scene = Scene(f"text-layout-v1/{split}/{case}", family, index)
                scene.layout()
                try:
                    validate(scene)
                except AssertionError as error:
                    raise AssertionError(case) from error
                dest = root / split / case
                dest.mkdir(parents=True, exist_ok=True)
                scene.image.save(dest / "screenshot.png", optimize=True)
                payload = dict(filename="screenshot.png", source="synthetic-text-layout-v1", family=family,
                               width=scene.width, height=scene.height, dpi_scale=scene.dpi, labels=scene.labels,
                               text_rows=scene.rows, hard_negative_patches=scene.negatives)
                (dest / "labels.json").write_text(json.dumps(payload, indent=2)+"\n", encoding="utf-8")
                counts.update(cases=1, rows=len(scene.rows), media_negatives=len(scene.negatives),
                              platforms=sum(label.get("kind") == "platform" for label in scene.labels),
                              boxes=sum(label["type"] == "box" for label in scene.labels))
        totals[split] = dict(counts)
    print(json.dumps(totals))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=ROOT / "runs/optimization-data/text")
    generate(parser.parse_args().out)
