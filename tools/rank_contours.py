"""Learn to rank and classify conventional rectangle proposals."""

import argparse
import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont
import torch
from torch import nn
import torch.nn.functional as F

from train_boxes import HOLDOUT, SIZE, choose_threshold, contours, dataset, evaluate, iou, latency


def integral_mean(integral, x1, y1, x2, y2):
    area = max(1, (x2 - x1) * (y2 - y1))
    return (integral[y2, x2] - integral[y1, x2] - integral[y2, x1] + integral[y1, x1]) / area


def edge_profile(rgb, x1, y1, x2, y2, axis):
    coords = slice(x1, x2) if axis == 0 else slice(y1, y2)
    along = y1 if axis == 0 else x1
    if axis == 0:
        inside = rgb[min(along + 1, rgb.shape[0] - 1), coords]
        outside = rgb[max(0, along - 2), coords]
    else:
        inside = rgb[coords, min(along + 1, rgb.shape[1] - 1)]
        outside = rgb[coords, max(0, along - 2)]
    difference = np.abs(inside - outside).mean(axis=1)
    return (difference.mean(), difference.std(), np.count_nonzero(difference > .05) / len(difference))


def features(sample, proposals):
    width, height = SIZE
    rgb = sample.image.astype(np.float32) / 255
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    dx = cv2.Sobel(gray, cv2.CV_32F, 1, 0)
    dy = cv2.Sobel(gray, cv2.CV_32F, 0, 1)
    change = np.abs(dx) + np.abs(dy)
    contrast = cv2.integral(change, sdepth=cv2.CV_64F)
    ink = cv2.integral((change > .22).astype(np.float32), sdepth=cv2.CV_64F)
    color = cv2.integral(rgb, sdepth=cv2.CV_64F)
    color_sq = cv2.integral(rgb * rgb, sdepth=cv2.CV_64F)
    values = []
    for box in proposals:
        x1, y1, x2, y2 = box[:4].astype(int)
        w, h = x2 - x1, y2 - y1
        area = w * h
        inset = (x1 + 2, y1 + 2, x2 - 2, y2 - 2)
        around = (max(0, x1 - 6), max(0, y1 - 6), min(width, x2 + 6), min(height, y2 + 6))
        mean = integral_mean(color, *inset)
        stddev = np.sqrt(np.maximum(0, integral_mean(color_sq, *inset) - mean ** 2))
        interior_ink = integral_mean(ink, *inset)
        surrounding_ink = integral_mean(ink, *around)
        outer_profile = [
            *edge_profile(rgb, x1, y1, x2, y2, 0),
            *edge_profile(rgb, x1, y2 - 1, x2, y2, 0),
            *edge_profile(rgb, x1, y1, x2, y2, 1),
            *edge_profile(rgb, x2 - 1, y1, x2, y2, 1),
        ]
        starts = np.maximum(box[:2], proposals[:, :2])
        ends = np.minimum(box[2:4], proposals[:, 2:4])
        intersects = np.maximum(0, ends - starts).prod(axis=1)
        other_area = (proposals[:, 2:4] - proposals[:, :2]).prod(axis=1)
        containers = np.count_nonzero((intersects >= .90 * area) & (other_area > 1.3 * area))
        children = np.count_nonzero((intersects >= .90 * other_area) & (area > 1.3 * other_area))
        values.append((
            box[5], np.log(w / width), np.log(h / height), np.log(w / h),
            np.log1p(children), np.log1p(containers),
            *mean, *stddev, interior_ink, surrounding_ink, integral_mean(contrast, *inset),
            *outer_profile,
        ))
    return np.asarray(values, dtype=np.float32).reshape(-1, 27)


def proposal_labels(sample, proposals):
    labels = np.zeros(len(proposals), dtype=np.int64)
    if not len(sample.boxes):
        return labels
    for i, candidate in enumerate(proposals):
        overlaps = iou(candidate, sample.boxes)
        index = int(overlaps.argmax())
        if overlaps[index] >= .5:
            labels[i] = int(sample.boxes[index, 4]) + 1
    return labels


def oracle_recall(samples, predictions):
    total, hits = 0, 0
    for sample, proposals in zip(samples, predictions):
        candidates = [list(np.flatnonzero(iou(box, proposals) >= .5)) for box in sample.boxes]
        assigned = {}
        def find(index, visited):
            for option in candidates[index]:
                if option in visited:
                    continue
                visited.add(option)
                if option not in assigned or find(assigned[option], visited):
                    assigned[option] = index
                    return True
            return False
        hits += sum(find(index, set()) for index in range(len(candidates)))
        total += len(candidates)
    return hits / max(1, total)


def fit_model(train, proposals):
    x = torch.from_numpy(np.concatenate([features(sample, boxes) for sample, boxes in zip(train, proposals)]))
    y = torch.from_numpy(np.concatenate([proposal_labels(sample, boxes) for sample, boxes in zip(train, proposals)]))
    mean, std = x.mean(0), x.std(0).clamp_min(.001)
    x = ((x - mean) / std).clamp(-6, 6)
    model = nn.Linear(x.shape[1], 3)
    optimizer = torch.optim.LBFGS(model.parameters(), max_iter=90, line_search_fn="strong_wolfe")
    counts = torch.bincount(y, minlength=3).clamp_min(1).float()
    weights = (counts.max() / counts).pow(.4)
    def objective():
        optimizer.zero_grad(set_to_none=True)
        loss = F.cross_entropy(model(x), y, weight=weights) + .025 * model.weight.square().sum()
        loss.backward()
        return loss
    optimizer.step(objective)
    return model, mean, std


@torch.inference_mode()
def rank(sample, proposals, model, mean, std):
    x = torch.from_numpy(features(sample, proposals))
    output = model(((x - mean) / std).clamp(-6, 6)).softmax(1).numpy()
    ranked = proposals.copy()
    ranked[:, 4] = output[:, 1:].argmax(1)
    ranked[:, 5] = 1 - output[:, 0]
    return ranked[np.argsort(-ranked[:, 5], kind="stable")]


def comparison(sample, predicted, threshold, output):
    width, height = SIZE
    font = ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf", 17)
    canvas = Image.new("RGB", (2 * width, height + 42), "#151c28")
    for i, (title, boxes) in enumerate((("Human labels", sample.boxes), ("Learned contour filter", predicted[predicted[:, 5] >= threshold]))):
        canvas.paste(Image.fromarray(sample.image), (i * width, 42))
        draw = ImageDraw.Draw(canvas)
        draw.text((i * width + 14, 11), f"{title}  ({len(boxes)})", "#e7edf7", font=font)
        for x1, y1, x2, y2, mode, *_ in boxes:
            draw.rectangle((i * width + x1, 42 + y1, i * width + x2, 42 + y2),
                           outline="#fbbd7d" if mode == 0 else "#64e6de", width=2)
    canvas.save(output)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=Path("dataset"))
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--holdout", nargs="+", default=HOLDOUT)
    args = parser.parse_args()
    samples = dataset(args.data)
    train = [sample for sample in samples if not sample.name.startswith(tuple(args.holdout))]
    test = [sample for sample in samples if sample.name.startswith(tuple(args.holdout))]
    if not train or not test:
        parser.error("Both splits need reviewed screenshots.")
    args.output.mkdir(parents=True, exist_ok=False)
    torch.set_num_threads(1)
    torch.manual_seed(240)
    cv2.setNumThreads(1)
    train_proposals, test_proposals = [list(map(contours, split)) for split in (train, test)]
    model, mean, std = fit_model(train, train_proposals)
    train_predictions = [rank(sample, boxes, model, mean, std) for sample, boxes in zip(train, train_proposals)]
    test_predictions = [rank(sample, boxes, model, mean, std) for sample, boxes in zip(test, test_proposals)]
    threshold = choose_threshold(train, train_predictions)
    stats = {
        "parameters": sum(param.numel() for param in model.parameters()),
        "proposal_oracle_recall50_holdout": oracle_recall(test, test_proposals),
        "train_screenshots": [sample.name for sample in train],
        "held_out_screenshots": [sample.name for sample in test],
        "ranked_train": evaluate(train, train_predictions, threshold),
        "ranked_holdout": evaluate(test, test_predictions, threshold),
        "canny_holdout": evaluate(test, test_proposals, choose_threshold(train, train_proposals)),
        "ranked_pipeline_from_resized_rgb_ms": latency(lambda sample: rank(sample, contours(sample), model, mean, std), test),
        "canny_pipeline_from_resized_rgb_ms": latency(contours, test),
    }
    torch.save({"model": model.state_dict(), "mean": mean, "std": std}, args.output / "ranking.pt")
    for i, (sample, predicted) in enumerate(zip(test, test_predictions), 1):
        comparison(sample, predicted, threshold, args.output / f"holdout-{i}.png")
    (args.output / "metrics.json").write_text(json.dumps(stats, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(stats, indent=2))


if __name__ == "__main__":
    main()
