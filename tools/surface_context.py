"""Texture context around a candidate, sampled independently of its contents."""
from functools import lru_cache
import json
from pathlib import Path

import cv2
import numpy as np


def strip_grid(strip):
    if min(strip.shape) < 3:
        return np.zeros((12, 24), dtype=np.uint8)
    return cv2.resize(strip, (24, 12), interpolation=cv2.INTER_AREA)


def gradients(grids):
    return (abs(grids[..., 1:, 1:] - grids[..., 1:, :-1]),
            abs(grids[..., 1:, 1:] - grids[..., :-1, 1:]))


def context_features(gray, box):
    grids = np.asarray([strip_grid(strip) for strip in surrounding_strips(gray, box, 4, 22)], dtype=float)
    dx, dy = gradients(grids)
    gradient = np.maximum(dx, dy)
    values = np.column_stack(((gradient > 7).mean(axis=(1, 2)), (gradient > 21).mean(axis=(1, 2)),
                              np.minimum(1, grids.std(axis=(1, 2)) / 42)))
    # One neighboring illustration or title bar gives weak evidence on its own.
    return np.sort(values, axis=0)[1:3].flatten()

@lru_cache(maxsize=1)
def coefficients():
    return json.loads(Path(__file__).with_name('surface_context_weights.json').read_text())
def decorative(gray,box):
    weights=coefficients()
    legacy = context_features(gray, box)
    if float(legacy @ weights["weights"] + weights["bias"]) > weights["threshold"]:
        return True
    model = weights.get("preview_model")
    return model is not None and preview_score(gray, box, weights, legacy) > model["threshold"]


def surrounding_strips(gray, box, inner, outer):
    x, y, right, bottom = box
    height, width = gray.shape
    return (
        gray[max(0, y - outer):max(0, y - inner), max(0, x):min(width, right)],
        gray[min(height, bottom + inner):min(height, bottom + outer), max(0, x):min(width, right)],
        gray[max(0, y):min(height, bottom), max(0, x - outer):max(0, x - inner)],
        gray[max(0, y):min(height, bottom), min(width, right + inner):min(width, right + outer)],
    )


def expanded_features(gray, box, legacy=None):
    """Measure how broadly edges and tonal variation surround the candidate."""
    grid_batches = []
    for inner, outer in ((4, 22), (22, 58)):
        top, bottom, left, right = surrounding_strips(gray, box, inner, outer)
        grid_batches.append([strip_grid(strip) for strip in (top, bottom, left.T, right.T)])
    grids = np.asarray(grid_batches, dtype=float)
    dx, dy = gradients(grids)
    spread = grids.reshape(2, 4, 3, 4, 6, 4).std(axis=(3, 5))
    levels = np.partition(grids.reshape(2, 4, 288), (28, 29, 258, 259), axis=-1)
    low = .3 * levels[..., 28] + .7 * levels[..., 29]
    high = .7 * levels[..., 258] + .3 * levels[..., 259]
    side_features = np.stack(((np.minimum(dx, dy) > 3).mean(axis=(2, 3)),
                              (np.maximum(dx, dy) > 4).mean(axis=(2, 3)),
                              (spread > 4).mean(axis=(2, 3)),
                              np.minimum(1, (high - low) / 50)), axis=-1)
    base = context_features(gray, box) if legacy is None else legacy
    return np.concatenate((base, np.sort(side_features, axis=1)[:, :3].flatten()))

def preview_score(gray, box, weights, legacy=None):
    model = weights.get("preview_model")
    if model is None:
        return float("-inf")
    # If only one surrounding side varies, all retained per-side statistics
    # are exactly zero. Skip the resampling and gradient work in that case.
    textured_sides = 0
    for strip in surrounding_strips(gray, box, 4, 58):
        if min(strip.shape) < 3:
            continue
        low, high, _, _ = cv2.minMaxLoc(strip)
        if high > low:
            textured_sides += 1
            if textured_sides == 2:
                return float(expanded_features(gray, box, legacy) @ model["weights"] + model["bias"])
    return model["bias"]


def preview_box(gray, box):
    weights = coefficients()
    model = weights.get("preview_model")
    return model is not None and preview_score(gray, box, weights) > model["box_threshold"]
