"""Fit a media-context veto using grouped, train-only threshold selection."""
import argparse
from collections import Counter
import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import GroupKFold
from sklearn.preprocessing import StandardScaler

from evaluate_stepped import render
from geometry_core import read_sample
from surface_context import expanded_features

ROOT = Path(__file__).resolve().parents[1]
WEIGHTS = Path(__file__).with_name("surface_context_weights.json")
MEDIA = ROOT / "runs/optimization-data/media"


def rows_for_probes(gray, probes, family, jitter):
    for box, decorative in probes:
        for variation in ((0, 0, 0, 0), (2, -2, -2, 2), (-3, 2, 2, -2))[:3 if jitter else 1]:
            bounds = tuple(value + offset for value, offset in zip(box, variation))
            if bounds[2] - bounds[0] < 9 or bounds[3] - bounds[1] < 6:
                continue
            yield expanded_features(gray, bounds), int(decorative), family


def gray_image(image):
    return cv2.cvtColor(np.asarray(image.convert("RGB")), cv2.COLOR_RGB2GRAY)


def media_rows(split):
    for path in sorted((MEDIA / split).glob("*/labels.json")):
        metadata = json.loads(path.read_text())
        with Image.open(path.with_name("screenshot.png")) as image:
            gray = gray_image(image)
        probes = [(item["box"], item["decorative"]) for item in metadata["probes"]]
        yield from rows_for_probes(gray, probes, metadata["family"], split == "train")


def stepped_rows(seeds, jitter):
    for seed in seeds:
        for decorative in (False, True):
            image, ref = render(seed, decorative)
            yield from rows_for_probes(gray_image(image), [(box, decorative) for box in (ref["panel"], ref["paragraph"])],
                                       f"stepped-{seed % 4}", jitter)


def control_rows():
    for name in ("browser-v1", "v3"):
        for path in sorted((ROOT / "corpus" / name / "train").glob("*/labels.json")):
            metadata = json.loads(path.read_text(encoding="utf-8"))
            sample, _ = read_sample(path.with_name("screenshot.png"), metadata)
            gray = cv2.cvtColor(sample.image, cv2.COLOR_RGB2GRAY)
            probes = [(box[:4].round().astype(int), False) for box in sample.boxes]
            yield from rows_for_probes(gray, probes, f"{name}-controls", False)


def arrays(rows):
    features, targets, groups = zip(*rows)
    return np.asarray(features), np.asarray(targets), np.asarray(groups)


def model_for(features, targets):
    scale = StandardScaler().fit(features)
    model = LogisticRegression(C=.025, max_iter=500, class_weight="balanced")
    model.fit(scale.transform(features), targets)
    weights = model.coef_[0] / scale.scale_
    bias = model.intercept_[0] - scale.mean_ @ weights
    return weights, bias


def same_rates(predicted, targets, groups):
    out = {}
    for key in sorted(set(groups)) + ["overall"]:
        selected = (groups == key) if key != "overall" else np.ones(len(groups), bool)
        tp = np.count_nonzero(predicted & (targets == 1) & selected)
        fp = np.count_nonzero(predicted & (targets == 0) & selected)
        out[key] = {"decorative_vetoed": tp, "decorative_total": np.count_nonzero((targets == 1) & selected),
                    "ui_vetoed": fp, "ui_total": np.count_nonzero((targets == 0) & selected)}
    return out


def fit(baseline):
    train = arrays([*media_rows("train"), *stepped_rows(range(96), True), *control_rows()])
    x, y, g = train
    oof = np.zeros(len(y))
    for train_idx, validate_idx in GroupKFold(n_splits=7).split(x, y, g):
        fold_weights, fold_bias = model_for(x[train_idx], y[train_idx])
        oof[validate_idx] = x[validate_idx] @ fold_weights + fold_bias
    # Sparse annotated control outliers can be embedded artwork. Budget at
    # most 0.1% against the legacy controls and zero against matched UI.
    matched = (y == 0) & np.asarray([not group.endswith("-controls") for group in g])
    controls = (y == 0) & ~matched

    def safe_threshold(scores):
        return max(float(np.max(scores[matched])), float(np.quantile(scores[controls], .999))) + .15

    threshold = safe_threshold(oof)
    weights, bias = model_for(x, y)
    threshold = max(threshold, safe_threshold(x @ weights + bias))
    updated = {
        **{key: baseline[key] for key in ("weights", "bias", "threshold")},
        "preview_model": {"weights": weights.tolist(), "bias": float(bias), "threshold": threshold,
                          "box_threshold": threshold + .25},
    }
    validation = {"rows": len(y), "groups": dict(Counter(g)),
                  "out_of_fold": same_rates(oof > threshold, y, g)}
    return updated, validation


def evaluate(config):
    x, y, g = arrays([*media_rows("test"), *stepped_rows(range(192, 216), False)])
    base = x[:, :6] @ config["weights"] + config["bias"] > config["threshold"]
    model = config["preview_model"]
    score = x @ model["weights"] + model["bias"]
    return {"baseline": same_rates(base, y, g),
            "extended": same_rates(base | (score > model["threshold"]), y, g),
            "plain_box_gate": same_rates(score > model["box_threshold"], y, g)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=WEIGHTS)
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    fitted, validation = fit(json.loads(WEIGHTS.read_text()))
    args.out.write_text(json.dumps(fitted, indent=2) + "\n")
    report = {"validation": validation, "test": evaluate(fitted)}
    if args.report:
        args.report.write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({section: rates["overall"] for section, rates in report["test"].items()}))
