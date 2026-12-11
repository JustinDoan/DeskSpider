"""Compile Mica's right-facing pose strip for color-keyed and canvas renderers."""
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import binary_erosion, label

ROOT = Path(__file__).resolve().parents[1]
LUMA = np.array([.2126, .7152, .0722])
QUANTILES = [0, 10, 35, 60, 85, 97, 100]


def finish_pose(tile, reference):
    rgb = tile[:, :, :3].astype(float)
    mask = tile[:, :, 3] > 0
    islands, count = label(mask, structure=np.ones((3, 3)))
    if count > 1:
        mask = islands == np.bincount(islands[mask]).argmax()
    inner = binary_erosion(mask)
    edge = mask & ~inner
    light = rgb @ LUMA
    # Match the opaque body and silhouette independently; the source action
    # sheet had a pale matte while walk and resting poses had a dark matte.
    for region, ramp in zip((inner, edge), reference):
        gray = light[region]
        target = np.interp(gray, np.percentile(gray, QUANTILES), ramp)
        rgb[region] *= (target / np.maximum(1, gray))[:, None]
    rgb = np.uint8(np.clip(rgb, 0, 255))
    return Image.fromarray(np.dstack((rgb, mask.astype('uint8') * 255)))


def oriented_tiles(pose):
    a = np.asarray(pose)
    y, x = np.nonzero(a[:, :, 3])
    u, v = x - 64, y - 77
    for direction in range(8):
        if direction < 4:
            nx = 64 + (u if direction % 2 == 0 else -u)
            ny = 77 + v if direction < 2 else 52 - v
        else:
            nx = 64 + (1 if direction < 6 else -1) * (22 + v)
            ny = 65 + (1 if direction % 2 else -1) * u
        pixels = np.zeros_like(a)
        pixels[ny, nx] = a[y, x]
        yield Image.fromarray(pixels)


def main():
    master = Image.open(ROOT / 'tools/art/mica-source.png').convert('RGBA')
    poses = [np.asarray(master.crop((0, y, 128, y+128))) for y in range(0, master.height, 128)]
    # The eight walking frames share the same exposure and rim color.
    references = [[], []]
    for tile in poses[:8]:
        light = tile[:, :, :3] @ LUMA
        mask = tile[:, :, 3] > 0
        inner = binary_erosion(mask)
        for ref, region in zip(references, (inner, mask & ~inner)):
            ref.extend(light[region])
    ramps = [np.percentile(ref, QUANTILES) for ref in references]
    finished = [finish_pose(tile, ramps) for tile in poses]
    samples = np.concatenate([np.asarray(f)[:, :, :3][np.asarray(f)[:, :, 3] > 0] for f in finished])
    colors = Image.fromarray(samples.reshape(1, -1, 3)).quantize(96).getpalette()[:288]
    colors += [4,44,42, 9,79,68, 22,116,100, 49,152,124, 84,175,145, 167,222,194, 248,246,226]
    palette = Image.new('P', (1, 1))
    palette.putpalette((colors + colors[:3] * 256)[:768])
    for size, filename in [(128, 'mica.png'), (64, 'mica-64.png'), (32, 'mica-32.png')]:
        atlas = Image.new('P', (size * 8, size * len(poses)))
        atlas.putpalette(([0,0,0] + colors + [0,0,0]*256)[:768])
        for row, frame in enumerate(finished):
            for col, tile in enumerate(oriented_tiles(frame)):
                # Average premultiplied color and coverage once, during packing.
                # Binary coverage prevents magenta fringe in the Windows overlay.
                small = tile.convert('RGBa').resize((size,size), Image.Resampling.BOX).convert('RGBA')
                indices = np.asarray(small.convert('RGB').quantize(palette=palette, dither=Image.Dither.NONE))
                data = np.where(np.asarray(small)[:,:,3] >= 110, indices.astype(int)+1, 0).astype('uint8')
                atlas.paste(Image.fromarray(data).convert('P'), (col*size,row*size))
        atlas.save(ROOT / 'dist' / filename, transparency=0, optimize=True)


if __name__ == '__main__':
    main()
