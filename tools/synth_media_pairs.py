"""Generate paired UI and decorative-media screens with identical probe pixels.

Each probe box uses Pillow/OpenCV slicing coordinates (exclusive right/bottom).
The preview reproduces the same UI fragment inside illustrated media, while
the host page and its window chrome retain their ordinary UI.
"""
import argparse
from dataclasses import dataclass
from functools import lru_cache
import json
from pathlib import Path
from random import Random

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
SIZE = (960, 540)


@dataclass(frozen=True)
class Family:
    name: str
    app: str
    controls: tuple[str, ...]
    browser: bool
    art: str
    colors: tuple[str, ...]


TRAIN = (
    Family("file_manager", "Files", ("Home", "Projects", "View"), False, "map", ("#4284ed", "#dd6a58", "#549971")),
    Family("settings", "Workspace Settings", ("General", "Display", "Shortcuts"), False, "hills", ("#746ae4", "#d98173", "#548fa1")),
    Family("issue_board", "Sprint Board", ("Backlog", "In Progress", "Done"), True, "diagram", ("#346eae", "#c95054", "#5c9b83")),
    Family("document_editor", "Notebook", ("File", "Edit", "Insert"), False, "poster", ("#597ab1", "#ba537f", "#3d968a")),
    Family("asset_catalog", "Asset Library", ("Collections", "Favorites", "Recent"), True, "map", ("#7b68ad", "#e17d4c", "#4982a4")),
    Family("calendar", "Team Calendar", ("Today", "Week", "Month"), True, "hills", ("#5687be", "#c35c69", "#489670")),
    Family("message_center", "Messages", ("Inbox", "Starred", "Sent"), False, "diagram", ("#9567bd", "#c97747", "#4a98ad")),
    Family("component_docs", "Component Reference", ("Overview", "Examples", "API"), True, "poster", ("#347eb3", "#c45972", "#739950")),
)
TEST = (
    Family("audio_mixer", "Session Mixer", ("Tracks", "Routing", "Effects"), False, "studio", ("#5178bf", "#ca697d", "#67995d")),
    Family("observability", "Service Monitor", ("Services", "Latency", "Alerts"), True, "transit", ("#4786b9", "#ca7559", "#648eb2")),
    Family("layout_editor", "Page Composer", ("Pages", "Layers", "Styles"), False, "magazine", ("#7967c5", "#bf5979", "#458987")),
    Family("recipe_planner", "Meal Planner", ("Recipes", "Planner", "Groceries"), True, "tiles", ("#518978", "#be6554", "#7a77bd")),
)
CAPTIONS = ("Release overview", "Weekend plans", "Current selection", "Shared resources",
            "Workspace summary", "Saved collection", "Monthly activity", "Project updates")
EXCERPTS = ("Review the latest changes", "Share with the group", "Continue from last time",
            "Browse saved items", "Open the next section", "View the full selection")


@lru_cache
def font(size):
    path = Path("C:/Windows/Fonts/segoeui.ttf")
    return ImageFont.truetype(str(path), size) if path.exists() else ImageFont.load_default(size=size)


def label(draw, xy, value, fill, size=14):
    draw.text(xy, value, fill=fill, font=font(size), anchor="lt")


def mix(left, right, ratio):
    return tuple(round(a + (b - a) * ratio) for a, b in zip(left, right))


def rgb(color):
    return tuple(bytes.fromhex(color.removeprefix("#")))


def rect(box):
    x, y, right, bottom = box
    return x, y, right - 1, bottom - 1


def artwork(bounds, theme, art, accents, rng):
    """Draw a small mock illustration with a different latent scene structure per family."""
    width, height = bounds
    base, ink, line = theme
    quiet = rng.random() < 0.20
    strength = rng.uniform(0.32, 0.85) * (0.46 if quiet else 1)
    colors = [mix(base, col, strength) for col in accents]
    image = Image.new("RGB", bounds, mix(base, colors[0], 0.30))
    draw = ImageDraw.Draw(image)
    if art in ("hills", "poster", "magazine"):
        for idx, color in enumerate(colors):
            y = height * (0.40 + idx * 0.16)
            crest = [(x, y + rng.randint(-68, 52)) for x in range(-40, width + 81, 65)]
            draw.polygon(crest + [(width, height), (0, height)], fill=color)
        for _ in range(45 if art != "hills" else 30):
            x, y = rng.randrange(width), rng.randrange(height)
            span = rng.randint(12, 100)
            color = rng.choice(colors)
            draw.line((x, y, x + span, y + rng.randint(-24, 24)), fill=mix(color, ink, .37), width=rng.randint(2, 8))
    elif art in ("map", "transit", "diagram"):
        for _ in range(36):
            x, y = rng.randrange(width), rng.randrange(height)
            path = [(x, y), (x + 30, y + 30), (x + rng.randrange(60, 170), y + 30)]
            draw.line(path, fill=mix(rng.choice(colors), ink, .25),
                      width=rng.randint(2, 6))
            if art in ("transit", "diagram"):
                for px, py in path:
                    draw.ellipse((px - 4, py - 4, px + 4, py + 4), fill=rng.choice(colors))
        for _ in range(22):
            x, y = rng.randrange(width), rng.randrange(height)
            draw.rounded_rectangle((x, y, x + rng.randrange(12, 55), y + rng.randrange(8, 28)),
                                   radius=4, outline=mix(rng.choice(colors), ink, .35), width=2)
    else:
        for y in range(-10, height, 27 if art == "studio" else 48):
            for x in range(-20, width, 38):
                offset = rng.randrange(10)
                color = mix(rng.choice(colors), ink, rng.uniform(0, 0.36))
                draw.rounded_rectangle((x + offset, y, x + 33, y + rng.randint(10, 26)),
                                       radius=3, fill=color)
                draw.line((x + 8, y + 5, x + 24, y + 9), fill=mix(color, base, .5), width=2)
    return image


def shell(image, family, theme, dark, index):
    base, ink, line = theme
    draw = ImageDraw.Draw(image)
    bar = mix(base, ink, 0.07)
    draw.rectangle((0, 0, 959, 35), fill=bar)
    label(draw, (19, 13), family.app, ink, 12)
    for x, caption in ((865, "–"), (903, "□"), (934, "×")):
        label(draw, (x, 11), caption, ink, 13)
    if family.browser:
        draw.rectangle((0, 36, 959, 62), fill=mix(base, ink, .12))
        label(draw, (19, 44), "‹   ›   ↻", ink, 13)
        draw.rounded_rectangle((103, 39, 729, 59), radius=10, fill=base)
        label(draw, (119, 44), f"workspace.local / {family.name.replace('_', '-')}", ink, 11)
    else:
        for x, title in ((19, "File"), (66, "View"), (116, "Window"), (189, "Help")):
            label(draw, (x, 45), title, ink, 12)
    draw.line((0, 66, 959, 66), fill=line)
    sidebar_right = 140
    if index % 4 == 0:
        sidebar_right = 65
    draw.rectangle((0, 67, sidebar_right, 519), fill=bar)
    draw.line((sidebar_right, 67, sidebar_right, 519), fill=line)
    for i, title in enumerate(family.controls):
        y = 104 + i * 42
        if i == index % len(family.controls):
            draw.rounded_rectangle((11, y - 8, sidebar_right - 11, y + 22), radius=5, fill=line)
        label(draw, (24, y), title if sidebar_right > 65 else title[0], ink, 12)
    draw.rectangle((0, 520, 959, 539), fill=bar)
    label(draw, (18, 525), "Ready" if index % 2 else "All changes saved", ink, 10)
    label(draw, (852, 525), "100%" if dark else "Fit to window", ink, 10)
    return sidebar_right


def candidate_patches(theme, accents, rng, left):
    base, ink, line = theme
    x = left + rng.randint(57, 102)
    y = rng.randint(168, 205)
    panel_width, panel_height = rng.randint(194, 269), rng.randint(86, 135)
    panel = Image.new("RGB", (panel_width, panel_height), rng.choice(accents))
    draw = ImageDraw.Draw(panel)
    title = rng.choice(CAPTIONS)
    card_ink = max(((20, 21, 22), (248, 249, 250)), key=lambda color: abs(sum(color) - sum(panel.getpixel((0, 0)))))
    if rng.random() < .50:
        corner = rng.randint(28, 58)
        draw.rectangle((panel_width - corner, panel_height - 23, panel_width - 1, panel_height - 1), fill=base)
    label(draw, (17, 16), title, card_ink, 18)
    label(draw, (18, 43), rng.choice(EXCERPTS), card_ink, 12)
    draw.line((18, panel_height - 19, panel_width - 64, panel_height - 19), fill=card_ink, width=2)

    other_x = x + panel_width + rng.randint(77, 114)
    other_y = y + rng.randint(-12, 32)
    box = Image.new("RGB", (rng.randint(119, 179), rng.randint(58, 105)), base)
    draw = ImageDraw.Draw(box)
    draw.rectangle((0, 0, box.width - 1, box.height - 1), outline=rng.choice(accents), width=rng.choice((1, 2, 3)))
    label(draw, (12, 13), rng.choice(("Summary", "Details", "Activity", "Open items")), ink, 14)
    draw.line((12, 39, box.width - 17, 39), fill=line, width=2)

    row = Image.new("RGB", (rng.randint(222, 305), 26), base)
    draw = ImageDraw.Draw(row)
    draw.rounded_rectangle((0, 0, row.width - 1, 25), radius=3, fill=mix(base, ink, rng.uniform(.13, .24)))
    label(draw, (10, 6), rng.choice(EXCERPTS), ink, 13)
    label(draw, (row.width - 18, 6), "›", ink, 14)
    return (
        ("platform", panel, (x, y)),
        ("box", box, (other_x, other_y)),
        ("row", row, (x + rng.randint(-8, 14), y + panel_height + rng.randint(41, 69))),
    )


def make_pair(family, index, seed):
    rng = Random(seed)
    dark = (index + seed // 100) % 2 == 1
    base = rng.choice(((27, 29, 35), (32, 39, 43), (42, 39, 45))) if dark else rng.choice(
        ((247, 248, 251), (232, 237, 239), (250, 244, 238)))
    ink = (233, 236, 244) if dark else (32, 36, 42)
    line = mix(base, ink, .16)
    theme = base, ink, line
    accents = [mix(base, rgb(color), rng.uniform(.72, .98)) for color in family.colors]
    host = Image.new("RGB", SIZE, base)
    left = shell(host, family, theme, dark, index)
    preview = host.copy()
    draw = ImageDraw.Draw(host)
    label(draw, (left + 23, 90), family.controls[index % len(family.controls)], ink, 23)
    label(draw, (left + 24, 124), rng.choice(EXCERPTS), ink, 13)
    draw.line((left + 22, 148, 921, 148), fill=line)
    # A dense sidebar within the main workspace creates a few textured UI neighbors.
    if index % 3 == 0:
        for n in range(7):
            y = 174 + n * 46
            draw.rounded_rectangle((850, y, 923, y + 32), radius=4, outline=line)
            label(draw, (859, y + 10), f"Item {n + 1}", ink, 11)

    draw = ImageDraw.Draw(preview)
    label(draw, (left + 23, 87), rng.choice(("Design preview", "Reference image", "Attachment", "Media viewer")), ink, 21)
    frame = (left + 21, 116, 929, 483)
    draw.rounded_rectangle((frame[0] - 3, frame[1] - 3, frame[2] + 2, frame[3] + 2),
                           radius=5, outline=line, width=2)
    picture = artwork((frame[2] - frame[0], frame[3] - frame[1]), theme, family.art, accents, rng)
    preview.paste(picture, frame[:2])
    label(draw, (frame[0], 495), rng.choice(("1 of 3  ·  PNG", "Original size  ·  Preview", "‹   2 of 6   ›", "Preview  ·  Fit image")), ink, 12)
    patches = candidate_patches(theme, accents, rng, left)
    boxes = []
    for identifier, patch, (x, y) in patches:
        right, bottom = x + patch.width, y + patch.height
        padding = rng.randint(2, 10)
        draw.rectangle(rect((x - padding, y - padding, right + padding, bottom + padding)), fill=base)
        for image in (host, preview):
            image.paste(patch, (x, y))
        box = (x, y, right, bottom)
        if not (frame[0] <= x < right <= frame[2] and frame[1] <= y < bottom <= frame[3]):
            raise ValueError(f"{family.name} probe outside the media frame: {box}")
        if host.crop(box).tobytes() != preview.crop(box).tobytes():
            raise ValueError(f"{family.name} changes probe pixels: {box}")
        boxes.append((identifier, box))

    if host.tobytes() == preview.tobytes():
        raise ValueError(f"{family.name} pair has identical contexts")
    return host, preview, boxes, frame


def generate(root, seed):
    for split, families, count, base_seed in (("train", TRAIN, 8, seed), ("test", TEST, 5, seed + 10000)):
        for family_index, family in enumerate(families):
            for index in range(count):
                pair = f"{family.name}-{index:03d}"
                sample_seed = base_seed + family_index * 100 + index
                ui, preview, boxes, frame = make_pair(family, index, sample_seed)
                for variant, image in (("ui", ui), ("preview", preview)):
                    folder = root / split / f"{pair}-{variant}"
                    folder.mkdir(parents=True, exist_ok=True)
                    decorative = variant == "preview"
                    metadata = {
                        "pair_id": pair,
                        "family": family.name,
                        "variant": variant,
                        "seed": sample_seed,
                        "preview_bounds": frame if decorative else None,
                        "probes": [
                            {"id": identifier, "box": box, "decorative": decorative, "collider": not decorative}
                            for identifier, box in boxes
                        ],
                    }
                    image.save(folder / "screenshot.png")
                    (folder / "labels.json").write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf-8")
        print(f"{split}: {len(families) * count} pairs across {len(families)} families")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=ROOT / "runs/optimization-data/media")
    parser.add_argument("--seed", type=int, default=8140)
    args = parser.parse_args()
    generate(args.out, args.seed)
