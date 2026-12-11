"""Render deterministic desktop occlusions and decorative lookalikes."""
import argparse
from collections import Counter
from functools import lru_cache
import hashlib
import json
from pathlib import Path
import random

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
FAMILIES = {
    "train": ("explorer", "editor", "chat", "dashboard"),
    "test": ("timeline", "archive"),
}
RESOLUTIONS = ((960, 540), (1280, 800), (1366, 768), (1600, 900), (1920, 1080))
# Background, foreground, border, text, accent.
PALETTES = (
    ("#293341", "#344653", "#64788a", "#e2e9ed", "#83b5e1"),
    ("#252525", "#353132", "#605858", "#ede1dc", "#da9979"),
    ("#f7f8fa", "#e4ebf5", "#b7c2cf", "#26374b", "#446ab2"),
    ("#f1ede9", "#fcfaf8", "#c3b6ad", "#56473d", "#8f684b"),
    ("#242630", "#f0eff2", "#a9a8b4", "#645e74", "#ad8fc2"),
    ("#f1f0e8", "#263036", "#75868c", "#696e62", "#75a499"),
)
WORDS = {
    "explorer": ("Documents", "Recent files", "Reference collection", "Field recordings"),
    "editor": ("Project notes", "Outline", "Release checklist", "Integration notes"),
    "chat": ("Workspace", "Messages", "Design review", "Team updates"),
    "dashboard": ("Activity monitor", "Overview", "Background jobs", "Memory usage"),
    "timeline": ("Audio arrangement", "Tracks", "Ambient take", "Room tone"),
    "archive": ("Asset catalog", "Collections", "Winter session", "Unsorted imports"),
}


@lru_cache
def font(size):
    system = Path("C:/Windows/Fonts/segoeui.ttf")
    if system.is_file():
        return ImageFont.truetype(str(system), size)
    return ImageFont.truetype("DejaVuSans.ttf", size)


def rect(draw, box, **style):
    x1, y1, x2, y2 = box
    if x1 < x2 and y1 < y2:
        draw.rectangle((x1, y1, x2 - 1, y2 - 1), **style)


def wallpaper(size, rng):
    w, h = size
    base = tuple(rng.randint(36, 117) for _ in range(3))
    im = Image.new("RGB", (128, 80), base)
    draw = ImageDraw.Draw(im)
    for _ in range(9):
        x, y = rng.randrange(128), rng.randrange(80)
        dx, dy = rng.randint(18, 65), rng.randint(10, 40)
        color = tuple(max(8, min(230, c + rng.randint(-30, 40))) for c in base)
        draw.ellipse((x - dx, y - dy, x + dx, y + dy), fill=color)
    # Blur a small wallpaper raster before upscaling to keep variation inexpensive.
    im = im.filter(ImageFilter.GaussianBlur(10)).resize((w, h), Image.Resampling.BICUBIC)
    draw = ImageDraw.Draw(im)
    bar = max(26, h // 23)
    rect(draw, (0, h - bar, w, h), fill="#22272e")
    for i, color in enumerate(("#7aa8d0", "#e5b571", "#95b89a", "#aaa0ce", "#80a7af")):
        x = w // 2 + (i - 2) * (bar * 4 // 5)
        draw.rounded_rectangle((x - 7, h - bar // 2 - 7, x + 7, h - bar // 2 + 7),
                               radius=3, fill=color)
    draw.text((w - 62, h - bar + 5), "14:27", font=font(max(10, h // 67)), fill="#dce3ed")
    return im


def chrome(box_size, family, palette, rng, front=False):
    w, h = box_size
    bg, fg, border, ink, accent = palette
    if front:
        bg = fg
        rgb = tuple(int(bg[i:i+2], 16) for i in (1, 3, 5))
        ink = "#eef1f4" if sum(rgb) < 375 else "#353a45"
    im = Image.new("RGB", box_size, bg)
    d = ImageDraw.Draw(im)
    title, section, *rows = WORDS[family]
    s = max(11, min(23, h // 15))
    f = font(s)
    bar = 2 * s + 5
    d.rectangle((0, 0, w - 1, h - 1), outline=border)
    d.line((1, bar, w - 2, bar), fill=border)
    d.text((s, bar // 4), title if not front else "Properties", font=f, fill=ink)
    for i, glyph in enumerate(("-", "+", "×")):
        d.text((w - (3 - i) * (s + 4), bar // 4), glyph, font=f, fill=ink)
    if front:
        for i, word in enumerate(("General", "Details", "Size", "Modified"), 1):
            y = bar + i * (s + 7)
            if y + s + 5 < h:
                d.text((s, y), word, font=f, fill=ink)
                d.line((s, y+s+5, w-s, y+s+5), fill=border)
        return im

    side = min(w // 3, s * 11)
    d.line((side, bar + 1, side, h - 2), fill=border)
    d.text((s // 2, bar + s), section, font=f, fill=ink)
    for i, word in enumerate(("Today", "Pinned", "History"), 2):
        d.text((s // 2, bar + i * (s + 5)), word, font=f, fill=ink)
    for i, y in enumerate(range(bar + s, h - 2 * s, 2 * s)):
        x = side + s
        d.text((x, y), rows[i % len(rows)], font=f, fill=ink)
        if family in ("dashboard", "timeline"):
            start = min(w - 2 * s, x + s * (10 if family == "timeline" else 8))
            end = rng.randint(start, w - s)
            rect(d, (start, y + s // 2, end, y + s + 3), fill=accent)
        elif family in ("explorer", "archive"):
            d.line((x, y + s + 4, w - s, y + s + 4), fill=border)
            if family == "archive":
                d.rectangle((x - s // 2, y + 3, x - 2, y + s - 3), fill=accent)
        else:
            end = min(w - s, x + rng.randint(s * 5, s * 16))
            d.line((x, y + s + 4, end, y + s + 4), fill=border)
    return im


def label(name, box, outline=None):
    result = dict(id=name, type="box", mode="solid", sides=[], **dict(zip(("x1", "y1", "x2", "y2"), box)))
    if outline:
        x1, y1, x2, y2 = box
        result["outline"] = [[round(1000 * (x - x1) / (x2 - x1)), round(1000 * (y - y1) / (y2 - y1))]
                             for x, y in outline]
    return result


def cutout(back, corner, cut_width, cut_height):
    l, t, r, b = back
    x, y = l + cut_width, t + cut_height
    # Mirror a bottom-right cutout to generate each orientation.
    reflect_x = corner.endswith("left")
    reflect_y = corner.startswith("top")

    def orient(point):
        px, py = point
        return (l+r-px if reflect_x else px, t+b-py if reflect_y else py)

    outline = list(map(orient, [(l, t), (r, t), (r, y), (x, y), (x, b), (l, b)]))
    if reflect_x != reflect_y:
        outline.reverse()
    ends = sorted((orient((x, y)), orient((r, b))))
    notch = (*ends[0], *ends[1])
    notch = (notch[0], min(notch[1], notch[3]), notch[2], max(notch[1], notch[3]))
    return notch, outline


def render(seed, family, case, corner):
    rng = random.Random(seed)
    w, h = rng.choice(RESOLUTIONS)
    palette = rng.choice(PALETTES)
    im = wallpaper((w, h), rng)
    l = rng.randint(w // 8, w // 4)
    t = rng.randint(h // 7, h // 4)
    bw = rng.randint(w * 34 // 100, w * 57 // 100)
    bh = rng.randint(h * 35 // 100, h * 65 // 100)
    back = (l, t, l + bw, t + bh)
    notch, outline = cutout(back, corner, rng.randint(bw // 3, bw * 3 // 4),
                            rng.randint(bh // 3, bh * 3 // 4))
    if case == "rect-control":
        notch, outline = None, None
    front = None
    if case in ("overlap", "overlap-close"):
        nx, ny, nr, nb = notch
        xextra = rng.randint(w // 28, w // 9)
        yextra = rng.randint(h // 22, h // 11)
        if case == "overlap-close":
            xextra = rng.randint(1, w // 35)
            yextra = rng.randint(1, h // 30)
        front = (nx - (xextra if nx == l else 0), ny - (yextra if ny == t else 0),
                 nr + (xextra if nr == back[2] else 0), nb + (yextra if nb == back[3] else 0))
        assert (max(l, front[0]), max(t, front[1]), min(back[2], front[2]), min(back[3], front[3])) == notch

    surface = chrome((bw, bh), family, palette, rng)
    mask = Image.new("L", (bw, bh), 255)
    if notch:
        rect(ImageDraw.Draw(mask), tuple(v - (l, t)[i % 2] for i, v in enumerate(notch)), fill=0)
    if case == "graphic-negative":
        # Place the same step silhouette inside an explicitly decorative artwork.
        art = Image.new("RGB", (bw + 96, bh + 72), "#191d34")
        d = ImageDraw.Draw(art)
        for _ in range(29):
            x, y = rng.randrange(art.width), rng.randrange(art.height)
            d.ellipse((x-25, y-10, x+75, y+45), outline=rng.choice(("#504162", "#595e88", "#70607d")))
        shape = Image.new("RGB", (bw, bh), palette[1])
        art.paste(shape, (48, 36), mask)
        d.text((48, 11), "ABSTRACT STUDIES / COLLECTION 04", fill="#c7bedb", font=font(14))
        im.paste(art, (l - 48, t - 36))
        labels = []
    else:
        im.paste(surface, (l, t), mask)
        labels = [label("rear-panel", back, outline)]
        if front:
            fx, fy, fr, fb = front
            im.paste(chrome((fr-fx, fb-fy), family, palette, rng, front=True), (fx, fy))
            labels.append(label("foreground-panel", front))
    metadata = dict(width=w, height=h, seed=seed, family=family, case=case,
                    source="procedural-occluded-desktop-v1", labels=labels,
                    corner=corner if notch else None, rear_bounds=back, rear_cutout=notch,
                    foreground_bounds=front)
    return im, metadata


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "runs/optimization-data/occlusion")
    args = parser.parse_args()
    cases = ("overlap", "cutout", "overlap-close", "graphic-negative", "rect-control", "overlap")
    corners = ("bottom-right", "top-right", "bottom-left", "top-left")
    counts = Counter()
    hashes = set()
    for split, families in FAMILIES.items():
        per_family = 24 if split == "train" else 16
        for family_index, family in enumerate(families):
            for index in range(per_family):
                seed = (720000 if split == "train" else 927000) + family_index * 100 + index
                case = cases[index % len(cases)]
                corner = corners[(index + index // len(cases) + family_index) % len(corners)]
                image, metadata = render(seed, family, case, corner)
                fingerprint = hashlib.sha256(image.tobytes()).hexdigest()
                assert fingerprint not in hashes, (split, family, seed)
                hashes.add(fingerprint)
                name = f"{seed}-{family}-{case}"
                directory = args.output / split / name
                directory.mkdir(parents=True, exist_ok=True)
                temporary = directory / "screenshot.part"
                image.save(temporary, format="PNG")
                temporary.replace(directory / "screenshot.png")
                metadata.update(filename=name + ".png", split=split, pixel_sha256=fingerprint)
                temporary = directory / "labels.part"
                temporary.write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf-8")
                temporary.replace(directory / "labels.json")
                counts[f"{split}/{case}"] += 1
    print(json.dumps(counts, indent=2))


if __name__ == "__main__":
    main()
