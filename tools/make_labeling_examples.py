"""Render synthetic desktop screenshots and queue them for human labeling."""

import argparse
from functools import lru_cache
from io import BytesIO
import json
import os
from pathlib import Path
from random import Random
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from PIL import Image, ImageDraw, ImageFont


WIDTH, HEIGHT = 1440, 900
FONTS = Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts"


@lru_cache
def font(size, face):
    name = {"regular": "segoeui.ttf", "bold": "segoeuib.ttf", "mono": "consola.ttf"}[face]
    return ImageFont.truetype(str(FONTS / name), size)


def rect(draw, x, y, w, h, fill, outline=None, radius=0):
    draw.rounded_rectangle((x, y, x + w - 1, y + h - 1), radius=radius, fill=fill, outline=outline)


def text(draw, x, y, message, color, size=15, face="regular"):
    draw.text((x, y), message, color, font(size, face), anchor="lt")


def line(draw, x, y, end_x, end_y, color, width=1):
    draw.line((x, y, end_x, end_y), color, width)


def desktop(light=False, hue=0):
    schemes = [
        ((22, 35, 60), (60, 81, 119)),
        ((40, 29, 52), (101, 70, 109)),
        ((22, 48, 53), (53, 101, 108)),
        ((56, 44, 37), (117, 91, 70)),
    ]
    a, b = schemes[hue % len(schemes)]
    image = Image.new("RGB", (WIDTH, HEIGHT))
    draw = ImageDraw.Draw(image)
    for y in range(HEIGHT):
        v = y / HEIGHT
        draw.line((0, y, WIDTH, y), tuple(round(c * (1 - v) + d * v) for c, d in zip(a, b)))
    draw.polygon([(780, 0), (1310, 0), (1440, 375), (950, 590), (595, 410)], fill=tuple(c + 10 for c in a))
    draw.polygon([(930, 900), (1440, 900), (1440, 322), (1190, 470)], fill=tuple(c - 2 for c in a))
    taskbar = "#e9edf4" if light else "#191d27"
    ink = "#2b3545" if light else "#dce4ef"
    rect(draw, 0, 853, WIDTH, 47, taskbar)
    for index, color in enumerate(("#5798f7", "#795de1", "#efbf61", "#41a99b", "#5a72c7")):
        rect(draw, 607 + index * 46, 866, 22, 22, color, radius=5)
    text(draw, 1329, 869, "10:24 AM", ink, 14)
    return image, draw


def window(draw, x, y, w, h, title, body, chrome, ink, radius=10):
    rect(draw, x + 8, y + 11, w, h, "#111722", radius=radius)
    rect(draw, x, y, w, h, body, radius=radius)
    rect(draw, x, y, w, 33, chrome, radius=radius)
    rect(draw, x, y + 19, w, 18, chrome)
    text(draw, x + 14, y + 11, title, ink, 14)
    for i, glyph in enumerate(("–", "□", "×")):
        text(draw, x + w - 99 + 35 * i, y + 9, glyph, ink, 15)


def rows(draw, x, y, entries, color, step=31, size=15):
    for i, entry in enumerate(entries):
        text(draw, x, y + i * step, entry, color, size)


def folder_icon(draw, x, y):
    rect(draw, x, y + 2, 10, 6, "#df9d2d", radius=2)
    rect(draw, x, y + 5, 19, 13, "#f1bd51", radius=2)


def files():
    image, d = desktop(True)
    body, ink, muted = "#f9fafc", "#222e3d", "#52617a"
    window(d, 84, 54, 1170, 713, "Home  •  Files", body, "#eaf0f7", ink)
    rect(d, 84, 90, 1170, 52, "#ffffff")
    text(d, 109, 109, "‹      ›      ↑", muted, 17)
    rect(d, 235, 100, 686, 33, "#edf1f7", radius=5)
    text(d, 251, 109, "Home   ›   Projects   ›   Field recordings", ink)
    rect(d, 937, 100, 290, 33, "#edf1f7", radius=5)
    text(d, 952, 109, "Search Field recordings", muted)
    rect(d, 84, 142, 1170, 45, "#fafbfe")
    text(d, 109, 155, "+  New     ⌘  Copy     Rename     Sort     View", ink)
    line(d, 84, 186, 1253, 186, "#d3dceb")
    rect(d, 84, 187, 212, 538, "#edf2f8")
    rect(d, 93, 342, 189, 28, "#d4e5fa", radius=4)
    rows(d, 109, 217, ["Home", "Gallery", "Desktop", "Downloads", "Documents", "Projects", "Network"], ink)
    x_values = [324, 726, 939, 1124]
    for x, name in zip(x_values, ["Name", "Date modified", "Type", "Size"]):
        text(d, x, 205, name, muted, 13)
    data = ["Sources", "Field notes", "Iterations", "Reference audio", "Exports", "session-04.wav",
            "session-05.wav", "wind-test.wav", "notes.txt", "room-tone.wav", "sort plan.txt"]
    for i, label in enumerate(data):
        y = 236 + i * 42
        if i == 2:
            rect(d, 313, y - 8, 895, 36, "#e0efff")
        folder_icon(d, 323, y) if i < 5 else rect(d, 327, y + 1, 13, 17, "#dbe9fb", "#8caed6", radius=2)
        text(d, 352, y, label, ink)
        text(d, 726, y, "12/" + str(4 + i % 4) + "/2026  9:35 AM", muted, 13)
        text(d, 939, y, "File folder" if i < 5 else "Audio or text", muted, 13)
    line(d, 84, 726, 1253, 726, "#d4ddeb")
    text(d, 107, 740, "11 items", muted, 13)
    return image


def editor():
    image, d = desktop(False, 1)
    ink, muted = "#d8deeb", "#8795ae"
    window(d, 65, 43, 1300, 754, "Vector Lab  —  route-planner", "#191d27", "#252935", ink, 7)
    rect(d, 65, 79, 55, 717, "#252935")
    rows(d, 82, 102, ["▤", "⌕", "⑂", "▷", "▦"], "#9daac1", 55, 23)
    rect(d, 120, 79, 243, 717, "#202430")
    text(d, 139, 103, "EXPLORER", muted, 13, "bold")
    rows(d, 142, 146, ["⌄  ROUTE-PLANNER", "⌄  src", "    world.ts", "    collision.ts", "    forecast.ts",
                      "⌄  fixtures", "    trial-08.json", "    turn-test.json", "     README.md"], ink, 31, 14)
    rect(d, 125, 225, 227, 28, "#353e56")
    text(d, 141, 231, "    collision.ts", "#eef3ff", 14)
    rect(d, 363, 79, 1002, 44, "#212631")
    rect(d, 363, 79, 169, 44, "#191d27")
    text(d, 385, 96, "collision.ts    ×", ink)
    text(d, 555, 96, "world.ts", muted)
    source = [
        "export function landingSurface(actor: Actor, map: World) {",
        "    const active = map.surfaces.filter(surface => surface.enabled);",
        "    const contacts = sweepBody(actor.bounds, actor.velocity, active);",
        "",
        "    for (const contact of contacts) {",
        "        if (contact.normal.y < 0 && actor.velocity.y >= 0) {",
        "            return contact.surface;",
        "        }",
        "    }",
        "",
        "    return undefined;",
        "}",
        "",
        "export const key = (cell: Cell) => cell.row + ':' + cell.column;",
    ]
    for i, content in enumerate(source):
        y = 155 + i * 28
        text(d, 383, y, str(i + 1).rjust(2), "#7685a0", 15, "mono")
        text(d, 430, y, content, ["#c6daff", "#b5dac0", "#e4bcf1"][i % 3], 16, "mono")
    for i in range(44):
        rect(d, 1262, 150 + i * 5, 14 + (i * 31) % 66, 2, "#394258")
    line(d, 363, 574, 1364, 574, "#44536f")
    text(d, 391, 590, "PROBLEMS      OUTPUT      DEBUG CONSOLE      TERMINAL", muted, 13)
    rows(d, 386, 628, ["> npm run check", "  Type check passed.", "  4 modules loaded", "> _"], "#c1e0c2", 29, 15)
    return image


def terrain(width, height, tint, seed):
    rng = Random(seed)
    image = Image.new("RGB", (width, height))
    d = ImageDraw.Draw(image)
    for y in range(height):
        amount = y / max(1, height - 1)
        color = tuple(round(channel * (1 - .25 * amount) + 20 * amount) for channel in tint)
        line(d, 0, y, width, y, color)
    light = tuple(min(255, c + 40) for c in tint)
    d.ellipse((width * .65, height * .17, width * .73, height * .28), fill=light)
    for i, color in enumerate(("#737d99", "#4c6177", "#324b5b", "#254147", "#172e32")):
        base = height * (.48 + i * .105)
        points = [(0, height), (0, base)]
        for x in range(8, width, max(15, width // 23)):
            points.append((x, base + rng.uniform(-height * .2, height * .08)))
        points.extend(((width, base + height * .06), (width, height)))
        d.polygon(points, fill=color)
    return image


def browser():
    image, d = desktop(True, 2)
    w, h = WIDTH, 853
    rect(d, 0, 0, w, h, "#f9fafa")
    rect(d, 0, 0, w, 42, "#dfe7f0")
    rect(d, 16, 7, 269, 40, "#ffffff", radius=11)
    text(d, 34, 17, "Field Atlas   ×", "#2e4960")
    text(d, 310, 16, "+", "#2e4960", 18)
    rect(d, 0, 42, w, 48, "#ffffff")
    text(d, 21, 57, "‹      ›      ⟳", "#43576c", 19)
    rect(d, 136, 49, 1133, 32, "#eaf0f5", radius=15)
    text(d, 153, 57, "atlas.local / collections / ridge-walk", "#3a5168", 14)
    rect(d, 0, 90, w, 65, "#edf4f1")
    text(d, 73, 111, "Field Atlas", "#1e453b", 22, "bold")
    text(d, 967, 116, "Collections       Field notes       Map       About", "#315b50")
    text(d, 72, 181, "Ridge walk collection", "#1e3e39", 32, "bold")
    text(d, 72, 229, "A photo survey from the west trail", "#4f6664", 16)
    for i, (title, minor, tint) in enumerate([
        ("Approach", "07:19  •  Mile 1.2", (175, 181, 211)),
        ("Blue saddle", "08:45  •  Mile 3.4", (104, 160, 195)),
        ("Old station", "09:32  •  Mile 5.1", (193, 160, 149)),
        ("South face", "10:10  •  Mile 6.0", (117, 176, 174)),
        ("Switchbacks", "10:58  •  Mile 7.8", (207, 186, 164)),
        ("Return", "12:00  •  Mile 9.7", (145, 154, 211)),
    ]):
        x, y = 72 + i % 3 * 354, 279 + i // 3 * 239
        rect(d, x, y, 326, 221, "#e8f0ed", "#d1dfd9", radius=8)
        image.paste(terrain(304, 147, tint, i), (x + 11, y + 11))
        text(d, x + 15, y + 174, title, "#213933", 17, "bold")
        text(d, x + 15, y + 197, minor, "#516762", 13)
    rect(d, 1141, 278, 232, 461, "#e9f1ed", "#d5e2dd", radius=8)
    text(d, 1159, 302, "Trail notes", "#26453e", 18, "bold")
    rows(d, 1159, 348, ["Steep near the saddle", "Water below the station", "Exposed after mile 5", "Dry creek crossing"], "#3e665c", 35)
    return image


def spreadsheet():
    image, d = desktop(True, 3)
    ink = "#2a3d37"
    window(d, 35, 40, 1370, 797, "Harvest log  —  Ledger", "#f7fbf8", "#d7ecdf", ink, 4)
    rect(d, 35, 76, 1370, 128, "#eef6f0")
    text(d, 55, 91, "File       Home       Insert       Layout       Data       Review        View", "#24563f", 15)
    for i, label in enumerate(["Paste", "Calibri   11", "Bold     Italic", "Align", "Number", "Fill color", "Sort / Filter"]):
        x = 52 + i * 139
        rect(d, x, 124, 124, 43, "#fbfdfc", "#d7e4db", radius=3)
        text(d, x + 11, 139, label, ink, 13)
    rect(d, 47, 177, 103, 25, "#ffffff", "#d4e2d8", radius=2)
    text(d, 58, 181, "D8", ink, 14)
    rect(d, 156, 177, 1230, 25, "#ffffff", "#d4e2d8", radius=2)
    text(d, 170, 181, "ƒx      =SUM(D4:D7)", "#345d45", 14)
    x0, y0, cw, ch = 88, 235, 109, 28
    rect(d, 35, 205, 1370, 585, "#ffffff")
    rect(d, 35, 205, 1370, 30, "#e5eee7")
    rect(d, 35, 235, 53, 555, "#e5eee7")
    for c in range(13):
        x = x0 + c * cw
        line(d, x, 206, x, 789, "#c9d5ce")
        if c < 12:
            text(d, x + 51, 213, chr(65 + c), ink, 13)
    produce = ("Basil", "Tomatoes", "Rosemary", "Beans", "Peppers", "Marigold", "Kale", "Dill")
    rng = Random(204)
    for r in range(20):
        y = y0 + r * ch
        line(d, 36, y, 1403, y, "#ccd9d0")
        text(d, 50, y + 6, str(r + 1), ink, 13)
        for c in range(6):
            if not r:
                rect(d, x0 + c * cw + 1, y + 1, cw - 1, ch - 1, "#c2e3cc")
                value = ("Crop", "Plot", "Unit", "Picked", "Sold", "Date")[c]
            elif r <= 12:
                value = (produce[r % len(produce)], "Block " + str(r % 4 + 1), "Box", str(rng.randint(10, 60)), str(rng.randint(4, 30)), "12/0" + str(r % 8 + 1))[c]
            else:
                continue
            text(d, x0 + c * cw + 8, y + 5, value, ink, 14)
    d.rectangle((x0 + 3 * cw, y0 + 7 * ch, x0 + 4 * cw, y0 + 8 * ch), outline="#1b8a58", width=3)
    rect(d, 35, 789, 1370, 45, "#e6f1e9")
    text(d, 63, 802, "+       Harvest        Inventory        Notes", ink, 15)
    rect(d, 878, 324, 294, 206, "#748a7d", radius=5)
    rect(d, 874, 319, 294, 206, "#fbfefb", "#a9baaf", radius=5)
    text(d, 889, 337, "Filter by value", ink, 15, "bold")
    rect(d, 891, 366, 258, 29, "#f0f5f2", "#d2dfd6", radius=3)
    text(d, 899, 373, "Search...", "#597369", 14)
    rows(d, 895, 406, ["☑ Select all", "☐ Basil", "☑ Tomatoes", "☑ Rosemary"], ink, 25, 14)
    return image


def chat():
    image, d = desktop(False, 1)
    ink, subdued = "#ece7f4", "#a9a0b9"
    window(d, 135, 62, 1113, 723, "Workshop chat", "#252130", "#1c1925", ink)
    rect(d, 135, 98, 62, 686, "#1b1724")
    for i, color in enumerate(("#8763bc", "#488d95", "#9e676f", "#47668f", "#868a5d")):
        rect(d, 151, 121 + i * 59, 30, 30, color, radius=10)
    rect(d, 197, 98, 246, 686, "#2b2538")
    text(d, 217, 120, "Workbench", ink, 19, "bold")
    rows(d, 216, 180, ["GETTING STARTED", "  announcements", "  introductions", "", "STUDIO",
                     "  general", "  captures", "  tooling", "  experiments", "", "VOICE", "  lounge"], subdued, 35)
    rect(d, 207, 382, 222, 35, "#423751", radius=6)
    text(d, 221, 390, "# captures", ink)
    rect(d, 443, 98, 805, 55, "#31293f")
    text(d, 462, 119, "# captures", ink, 17, "bold")
    rect(d, 1013, 108, 212, 32, "#1f1a2b", radius=6)
    text(d, 1028, 117, "Search messages", subdued, 13)
    messages = [
        (169, "Sam   9:10 AM", "Found the old scene notes. I've dropped the latest capture below."),
        (267, "Jules   9:11 AM", "The preview finally has the same crop as the timeline."),
        (348, "Sam   9:14 AM", "Here's the reference. Check the upper edge after the cut."),
        (603, "Morgan   9:17 AM", "That works for me. I'll check it again after lunch."),
    ]
    for index, (y, who, body) in enumerate(messages):
        rect(d, 465, y + 5, 36, 36, ["#986a9a", "#5b80aa", "#986a9a", "#416f63"][index], radius=18)
        text(d, 517, y + 2, who, "#d3b6eb", 15, "bold")
        text(d, 517, y + 28, body, ink)
    rect(d, 517, 403, 411, 174, "#191523", "#514460", radius=7)
    image.paste(terrain(386, 131, (125, 143, 189), 14), (529, 414))
    text(d, 530, 554, "west-ridge-reference.png", subdued, 13)
    rect(d, 462, 716, 766, 51, "#373044", radius=10)
    text(d, 485, 732, "+     Message #captures", subdued)
    rect(d, 1021, 159, 205, 118, "#41354f", "#574660", radius=9)
    rows(d, 1041, 177, ["Pin message", "Copy reference", "Mute thread"], ink)
    return image


def audio():
    image, d = desktop(False, 3)
    ink, muted = "#eee9e1", "#b4aeb3"
    window(d, 25, 35, 1390, 790, "Drift  —  audio arrangement", "#242429", "#343039", ink)
    rect(d, 25, 71, 1390, 88, "#3b363e")
    text(d, 68, 87, "File      Edit      Track      Clip      Transport      View", muted)
    rect(d, 595, 111, 248, 34, "#17171c", radius=4)
    text(d, 617, 119, "▷   ■    00:01:43.55", "#ecdcba", 17, "mono")
    rect(d, 25, 159, 267, 602, "#302d36")
    rect(d, 292, 159, 1123, 33, "#48434d")
    lane_names = ("Field recording", "Bass line", "Keys", "Found rhythm", "Room reflections", "Master")
    rng = Random(32)
    for i, title in enumerate(lane_names):
        y = 192 + i * 91
        rect(d, 292, y, 1123, 90, "#2a272f" if i % 2 else "#312d37")
        line(d, 25, y, 1414, y, "#4e4755")
        text(d, 46, y + 17, title, ink, 16, "bold")
        text(d, 49, y + 45, "M     S     − 12.0 dB", muted, 14, "mono")
        for c in range(11):
            line(d, 296 + c * 105, y, 296 + c * 105, y + 90, "#45404a")
            if i == 0:
                text(d, 300 + c * 105, 167, str(1 + c * 4), ink, 13)
        for j in range(1 + i % 3):
            x = 314 + 177 * j + 71 * (i % 4)
            duration = 306 - 30 * (i % 3) - 9 * j
            palette = ["#6f566c", "#41696b", "#55658a", "#8c654a", "#616b50", "#5e6374"]
            rect(d, x, y + 11, duration, 66, palette[i], "#bcabc7", radius=4)
            clip = ("ridge-take", "bass-glide", "soft-keys", "brush-kit", "room-tone", "mixdown")[i]
            text(d, x + 7, y + 16, clip + "-" + str(j + 1), ink, 12)
            for s in range(7, duration - 7, 3):
                signal = rng.randrange(2, 18)
                line(d, x + s, y + 51 - signal, x + s, y + 51 + signal, "#ded7e5")
    line(d, 829, 162, 829, 740, "#f1bb6d", 2)
    window(d, 1016, 424, 340, 303, "Compressor", "#424049", "#56505b", ink, 5)
    for i, title in enumerate(("Threshold", "Ratio", "Attack", "Release")):
        y = 477 + i * 47
        text(d, 1034, y + 4, title, ink, 14)
        rect(d, 1144, y + 9, 173, 7, "#242127", radius=3)
        rect(d, 1164 + i * 21, y + 3, 13, 18, "#c9a67f", radius=4)
    text(d, 48, 786, "48 kHz       Stereo       Snap enabled", muted, 14)
    return image


def settings():
    image, d = desktop(True, 2)
    ink, muted = "#2b3743", "#536275"
    window(d, 206, 53, 978, 753, "System preferences", "#f4f7fa", "#edf2f6", ink)
    rect(d, 206, 90, 247, 715, "#eaf0f6")
    rect(d, 222, 106, 214, 36, "#fafdff", "#dfe6ef", radius=7)
    text(d, 234, 116, "Find a setting", muted, 14)
    for i, item in enumerate(["Home", "System", "Display", "Sound", "Personalization", "Privacy", "Updates", "Accessibility"]):
        y = 163 + i * 47
        if item == "Accessibility":
            rect(d, 219, y - 8, 221, 40, "#dce7f1", radius=6)
            rect(d, 220, y + 2, 3, 19, "#3c70a1", radius=1)
        rect(d, 232, y + 1, 17, 17, "#a0bacd" if i % 2 else "#b0c4d4", radius=4)
        text(d, 262, y, item, ink, 16)
    text(d, 482, 124, "Accessibility", ink, 32, "bold")
    text(d, 483, 172, "Vision", muted, 18, "bold")
    for i, (heading, summary) in enumerate([
        ("Text size", "Make text throughout the system easier to read"),
        ("Visual effects", "Transparency, animations and scrollbars"),
        ("Mouse pointer", "Pointer style, color and size"),
        ("Magnifier", "Zoom in on part of the screen"),
        ("Color filters", "Change how the display renders colors"),
        ("Contrast themes", "Choose a palette with clearer boundaries"),
    ]):
        y = 208 + 89 * i
        rect(d, 482, y, 676, 72, "#f7f9fb", "#e8eef2", radius=9)
        rect(d, 502, y + 24, 26, 25, "#d5e3ec", radius=6)
        text(d, 548, y + 16, heading, ink, 17, "bold")
        text(d, 548, y + 42, summary, muted, 14)
        text(d, 1126, y + 27, "›", muted, 16)
    rect(d, 985, 691, 361, 112, "#dbe2eb", radius=12)
    rect(d, 980, 685, 361, 112, "#f6f8fb", "#e0e6ee", radius=12)
    text(d, 997, 702, "Display profiles", ink, 16, "bold")
    text(d, 997, 735, "Changes apply to the active display.", muted, 14)
    return image


def dashboard():
    image, d = desktop(True)
    ink, muted = "#20364c", "#557088"
    window(d, 79, 56, 1258, 747, "Northstar  —  Activity overview", "#f1f5fa", "#e4eaf3", ink)
    rect(d, 79, 92, 198, 710, "#15314a")
    text(d, 100, 114, "NORTHSTAR", "#a8d0eb", 17, "bold")
    rows(d, 104, 198, ["Overview", "Sessions", "Traffic", "Pages", "Exports", "", "Settings"], "#d0e4f5", 49)
    rect(d, 286, 102, 1040, 69, "#f8fbff", radius=5)
    text(d, 310, 122, "Activity overview", ink, 25, "bold")
    rect(d, 1083, 121, 221, 32, "#edf4fc", "#d7e4f3", radius=4)
    text(d, 1096, 130, "Last 30 days", muted, 13)
    for i, (number, category) in enumerate([("18,429", "Visits"), ("9,215", "Unique readers"), ("2m 43s", "Avg. session"), ("44%", "Return visits")]):
        x = 302 + i * 253
        rect(d, x, 189, 233, 117, "#ffffff", "#dee7f2", radius=8)
        text(d, x + 17, 208, category, muted, 14)
        text(d, x + 17, 239, number, ink, 32, "bold")
    rect(d, 302, 328, 643, 345, "#ffffff", "#dee7f2", radius=9)
    text(d, 322, 351, "Sessions by day", ink, 17, "bold")
    for y in [394, 445, 496, 547, 598, 649]:
        line(d, 331, y, 919, y, "#e3ebf4")
    points = [(339 + i * 30, 584 - i * 6 + ((i * 47) % 81)) for i in range(20)]
    d.polygon(points + [(909, 646), (339, 646)], fill="#e5f1fd")
    d.line(points, fill="#2b7dca", width=4)
    rect(d, 964, 328, 347, 345, "#ffffff", "#dee7f2", radius=9)
    text(d, 983, 351, "Top sections", ink, 17, "bold")
    for i, (label, value) in enumerate([("Guides", 258), ("Examples", 184), ("Home", 143), ("Archive", 110), ("Other", 54)]):
        y = 395 + i * 49
        text(d, 986, y, label, muted)
        rect(d, 985, y + 23, value, 8, "#7bb6e3", radius=4)
    rect(d, 318, 701, 968, 77, "#e8f1fd", "#d4e5f9", radius=8)
    text(d, 338, 720, "Weekly digest", ink, 16, "bold")
    text(d, 338, 749, "Summary of activity for the previous week", muted, 14)
    return image


def image_editor():
    image, d = desktop(False, 2)
    ink, muted = "#dfebee", "#a2b3bc"
    window(d, 52, 59, 1334, 731, "Canvas Studio  —  west-ridge.xcf", "#242c33", "#2f3b43", ink, 4)
    rect(d, 52, 96, 1334, 50, "#38464e")
    text(d, 73, 109, "File       Edit       View       Image       Layer       Colors       Tools       Filters", ink, 15)
    rect(d, 52, 146, 70, 644, "#303a43")
    for i, icon in enumerate(("+", "✥", "□", "⌖", "◇", "A", "⌕")):
        rect(d, 68, 167 + i * 52, 34, 34, "#465866", radius=4)
        text(d, 78, 173 + i * 52, icon, ink, 20)
    rect(d, 122, 146, 992, 37, "#1e2830")
    text(d, 145, 155, "west-ridge.xcf   67%       7 layers", muted, 14)
    rect(d, 122, 183, 992, 577, "#1b242a")
    image.paste(terrain(815, 483, (183, 155, 171), 20), (211, 232))
    d.rectangle((290, 287, 968, 646), outline="#f0e8e4", width=1)
    rect(d, 1114, 146, 272, 644, "#33414a")
    text(d, 1132, 167, "Color", ink, 16, "bold")
    for i, color in enumerate(("#bfa5ad", "#53637e", "#3a555d", "#263f49", "#243949", "#d6bca1")):
        rect(d, 1134 + (i % 3) * 59, 205 + i // 3 * 56, 48, 44, color, radius=4)
    line(d, 1114, 333, 1385, 333, "#586873")
    text(d, 1132, 350, "Layers", ink, 16, "bold")
    for i, title in enumerate(("Highlights", "Dust", "Ridge near", "Ridge middle", "Ridge far", "Sun", "Sky")):
        y = 392 + i * 45
        if i == 2:
            rect(d, 1123, y - 4, 251, 39, "#455967", radius=4)
        rect(d, 1135, y, 27, 25, "#779291", radius=2)
        text(d, 1174, y + 4, title, ink, 14)
    window(d, 884, 559, 353, 191, "Brush settings", "#31424d", "#475b66", ink, 7)
    rows(d, 903, 617, ["Size", "Hardness", "Spacing"], ink, 32)
    for i in range(3):
        rect(d, 1040, 616 + i * 32, 163, 11, "#16262e", radius=5)
        rect(d, 1063 + i * 36, 612 + i * 32, 12, 19, "#88acbb", radius=3)
    return image


def terminal():
    image, d = desktop(False, 1)
    ink, muted = "#d6eadf", "#90aaa0"
    window(d, 98, 59, 984, 654, "Terminal  —  sync status", "#101d22", "#22343b", ink, 5)
    rect(d, 98, 95, 984, 39, "#19292f")
    text(d, 122, 106, " main · powershell    ×     +", muted, 14, "mono")
    rows(d, 120, 152, ["PS C:\\Workspace> .\\inventory.ps1",
                       "Checking recorded assets...", "SOURCE                      FILES      STATUS",
                       "clips/initial                  38      indexed", "clips/working                  92      indexed",
                       "references/source              16      pending", "notes                            9      indexed", "",
                       "Archive checksum: 2c14b0", "Folder summary written", "",
                       "PS C:\\Workspace> _"], ink, 31, 17)
    window(d, 649, 255, 679, 471, "Process monitor", "#f4f8fa", "#dce8ed", "#2b4654", 6)
    rect(d, 649, 291, 679, 52, "#eaf2f5")
    text(d, 671, 311, "Processes         Performance         Startup", "#45616d")
    table = ["Name                       CPU           Memory", "Inventory service         2.4%          169 MB",
             "Session host              1.0%          345 MB", "Audio transport           0.3%           82 MB",
             "Index cache               0.3%          120 MB", "Display composition       0.2%           91 MB",
             "Desktop widgets           0.0%           16 MB", "System clock              0.0%            5 MB"]
    for i, value in enumerate(table):
        y = 365 + i * 39
        if i % 2:
            rect(d, 660, y - 7, 657, 33, "#e7f0f3")
        text(d, 672, y, value, "#294453", 16, "mono")
    rect(d, 1043, 741, 345, 78, "#253943", "#49616e", radius=10)
    text(d, 1061, 758, "Inventory finished", ink, 16, "bold")
    text(d, 1061, 784, "155 files checked", muted, 14)
    return image


SCENES = [
    ("Files", "File manager", files, (1440, 900)),
    ("Code and terminal", "Code editor", editor, (1600, 1000)),
    ("Browser gallery", "Browser", browser, (1440, 900)),
    ("Grid and filter menu", "Spreadsheet", spreadsheet, (1280, 800)),
    ("Chat and floating menu", "Chat", chat, (1440, 900)),
    ("Tracks and effect panel", "Audio editor", audio, (1600, 1000)),
    ("Low-contrast settings", "System settings", settings, (1440, 900)),
    ("Charts and cards", "Dashboard", dashboard, (1280, 800)),
    ("Canvas and floating palette", "Image editor", image_editor, (1600, 1000)),
    ("Overlapping utility windows", "Utilities", terminal, (1440, 900)),
]


def api(base, path, method="GET", data=None, content_type=None):
    headers = {"Content-Type": content_type} if content_type else {}
    with urlopen(Request(base + path, data=data, headers=headers, method=method), timeout=15) as response:
        return json.load(response)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:4372")
    args = parser.parse_args()
    base = args.url.rstrip("/")
    if api(base, "/health")["app"] != "desktop-geometry":
        raise RuntimeError("Expected a running Desktop Geometry labeler.")
    collection = "/api/screenshots"
    existing = {item["filename"]: item for item in api(base, collection)}
    for i, (title, family, draw, size) in enumerate(SCENES, 1):
        filename = f"Synthetic {i:02d} - {title}.png"
        tag = "Synthetic / " + family
        item = existing.get(filename)
        if item is None:
            image = draw()
            if image.size != size:
                image = image.resize(size, Image.Resampling.LANCZOS)
            with BytesIO() as buffer:
                image.save(buffer, format="PNG")
                item = api(base, collection + "?" + urlencode({"name": filename}), "POST", buffer.getvalue(), "image/png")
            print(f"Added {filename}")
        else:
            print(f"Already queued: {filename}")
        if not item["app"] and not item["reviewed"] and not item["labels"]:
            metadata = {"revision": item["revision"], "app": tag, "reviewed": False, "labels": []}
            api(base, collection + "/" + item["id"], "PUT", json.dumps(metadata).encode(), "application/json")


if __name__ == "__main__":
    main()
