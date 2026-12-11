"""Train and evaluate a small screenshot-to-box detector on reviewed annotations."""

import argparse
from geometry_core import Sample, iou
import json
from pathlib import Path
from time import perf_counter

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont
import torch
from torch import nn
import torch.nn.functional as F


SIZE = (640, 400)
STRIDES = (4, 16)
MODES = ("solid", "enterable")
HOLDOUT = ("Synthetic 04", "Synthetic 10")


def dataset(root):
    samples = []
    for annotation in sorted(root.glob("*/labels.json")):
        data = json.loads(annotation.read_text(encoding="utf-8"))
        if not data["reviewed"]:
            continue
        with Image.open(annotation.with_name("screenshot.png")) as image:
            rgb = np.asarray(image.convert("RGB").resize(SIZE, Image.Resampling.BILINEAR))
        sx, sy = SIZE[0] / data["width"], SIZE[1] / data["height"]
        boxes = np.array([
            (box["x1"] * sx, box["y1"] * sy, box["x2"] * sx, box["y2"] * sy, MODES.index(box["mode"]))
            for box in data["labels"] if box["type"] == "box"
        ], dtype=np.float32).reshape(-1, 5)
        samples.append(Sample(data["filename"], rgb, boxes))
    return sorted(samples, key=lambda sample: sample.name)


def conv(channels_in, channels_out, stride=1, dilation=1):
    return nn.Sequential(
        nn.Conv2d(channels_in, channels_out, 3, stride, dilation, dilation=dilation, bias=False),
        nn.BatchNorm2d(channels_out),
        nn.SiLU(),
    )


class BoxNet(nn.Module):
    def __init__(self):
        super().__init__()
        self.first = conv(3, 16, 2)
        self.quarter = nn.Sequential(conv(16, 24, 2), conv(24, 24))
        self.eighth = nn.Sequential(conv(24, 40, 2), conv(40, 40))
        self.sixteenth = nn.Sequential(conv(40, 56, 2), conv(56, 56))
        self.context = nn.Sequential(conv(56, 80, 2), conv(80, 80, dilation=2), conv(80, 56, dilation=2))
        self.fuse_large = conv(112, 48)
        self.fuse_small = conv(72, 32)
        self.small_head = nn.Conv2d(32, 10, 1)
        self.large_head = nn.Conv2d(48, 10, 1)
        for head in (self.small_head, self.large_head):
            nn.init.normal_(head.weight, std=0.01)
            nn.init.zeros_(head.bias)
            with torch.no_grad():
                head.bias[[0, 5]] = -3
                head.bias[[3, 4, 8, 9]] = -0.7

    @staticmethod
    def join(detail, context):
        large = F.interpolate(context, size=detail.shape[-2:], mode="nearest")
        return torch.cat((detail, large), 1)

    def forward(self, image):
        fine = self.quarter(self.first(image))
        coarse = self.sixteenth(self.eighth(fine))
        large = self.fuse_large(self.join(coarse, self.context(coarse)))
        small = self.fuse_small(self.join(fine, large))
        return self.small_head(small), self.large_head(large)


def batch_item(sample, rng=None):
    image, boxes = sample.image, sample.boxes.copy()
    if rng is not None:
        scale = rng.uniform(0.84, 1.16)
        shift_x = (1 - scale) * SIZE[0] / 2 + rng.uniform(-23, 23)
        shift_y = (1 - scale) * SIZE[1] / 2 + rng.uniform(-15, 15)
        transform = np.array([[scale, 0, shift_x], [0, scale, shift_y]], dtype=np.float32)
        image = cv2.warpAffine(image, transform, SIZE, borderMode=cv2.BORDER_REPLICATE)
        boxes[:, [0, 2]] = (boxes[:, [0, 2]] * scale + shift_x).clip(0, SIZE[0])
        boxes[:, [1, 3]] = (boxes[:, [1, 3]] * scale + shift_y).clip(0, SIZE[1])
        boxes = boxes[(boxes[:, 2] - boxes[:, 0] >= 2) & (boxes[:, 3] - boxes[:, 1] >= 2)]
        gain = rng.uniform(0.83, 1.16, 3)
        offset = rng.uniform(-15, 15, 3)
        image = np.clip(image * gain + offset, 0, 255).astype(np.uint8)
    return np.ascontiguousarray(image.transpose(2, 0, 1)), boxes


def targets(boxes_batch):
    width, height = SIZE
    result = []
    for level, stride in enumerate(STRIDES):
        sx, sy = width // stride, height // stride
        truth = np.zeros((len(boxes_batch), 2, 5, sy, sx), dtype=np.float32)
        for index, boxes in enumerate(boxes_batch):
            for x1, y1, x2, y2, mode in boxes:
                if int(max((x2 - x1) / width, (y2 - y1) / height) > .40) != level:
                    continue
                w, h = (x2 - x1) / stride, (y2 - y1) / stride
                cx, cy = (x1 + x2) / (2 * stride), (y1 + y2) / (2 * stride)
                x, y = min(int(cx), sx - 1), min(int(cy), sy - 1)
                target = truth[index, int(mode)]
                radius = max(1, min(4, int(min(w, h) / 3)))
                x_span = slice(max(0, x - radius), min(sx, x + radius + 1))
                y_span = slice(max(0, y - radius), min(sy, y + radius + 1))
                yy, xx = np.ogrid[y_span.start:y_span.stop, x_span.start:x_span.stop]
                hill = np.exp(-((xx - x) ** 2 + (yy - y) ** 2) / (2 * (radius / 2) ** 2))
                target[0, y_span, x_span] = np.maximum(target[0, y_span, x_span], hill)
                target[1:, y, x] = [cx - x, cy - y, np.log(w / 12), np.log(h / 12)]
        result.append(truth)
    return result


def loss_for(pred, truth):
    pred = pred.reshape_as(truth)
    center = truth[:, :, 0]
    positive = center.eq(1)
    logit = pred[:, :, 0]
    probability = logit.sigmoid()
    focal = torch.where(
        positive,
        (1 - probability).square() * F.softplus(-logit),
        (1 - center).pow(4) * probability.square() * F.softplus(logit),
    )
    count = positive.sum().clamp(min=1)
    geometry = torch.cat((pred[:, :, 1:3].sigmoid(), pred[:, :, 3:]), 2)
    error = F.smooth_l1_loss(geometry, truth[:, :, 1:], beta=.25, reduction="none")
    return (focal.sum() + 1.3 * (error * positive.unsqueeze(2)).sum()) / count


def prune(candidates, overlap=.84, limit=160):
    selected = []
    rest = candidates[np.argsort(-candidates[:, 5], kind="stable")]
    while len(rest) and len(selected) < limit:
        best = rest[0]
        selected.append(best)
        rest = rest[1:]
        rest = rest[iou(best, rest) <= overlap]
    return np.array(selected, dtype=np.float32).reshape(-1, 6)


@torch.inference_mode()
def predict(model, sample, device):
    image, _ = batch_item(sample)
    tensor = torch.from_numpy(image).to(device=device).unsqueeze(0).float() / 255
    predictions = []
    for output, stride in zip(model(tensor), STRIDES):
        channels = output[0].reshape(2, 5, *output.shape[-2:])
        confidence = channels[:, 0].sigmoid()
        peaks = confidence == F.max_pool2d(confidence.unsqueeze(0), 3, 1, 1)[0]
        score, index = (confidence * peaks).flatten().topk(140)
        height, width = confidence.shape[1:]
        mode = index // (height * width)
        y, x = (index // width) % height, index % width
        params = channels[mode, :, y, x]
        offsets = params[:, 1:3].sigmoid()
        center = (torch.stack((x, y), dim=1) + offsets) * stride
        extent = params[:, 3:].clamp(-4.5, 4).exp() * (12 * stride / 2)
        detections = torch.cat((center - extent, center + extent, mode[:, None], score[:, None]), dim=1)
        predictions.append(detections.cpu().numpy())
    boxes = np.concatenate(predictions)
    boxes[:, [0, 2]] = boxes[:, [0, 2]].clip(0, SIZE[0])
    boxes[:, [1, 3]] = boxes[:, [1, 3]].clip(0, SIZE[1])
    return prune(boxes[(boxes[:, 5] >= .015) & (boxes[:, 2] - boxes[:, 0] >= 2) & (boxes[:, 3] - boxes[:, 1] >= 2)])


def contours(sample):
    gray = cv2.cvtColor(sample.image, cv2.COLOR_RGB2GRAY)
    proposals = []
    horizontal = cv2.getStructuringElement(cv2.MORPH_RECT, (5, 1))
    vertical = cv2.getStructuringElement(cv2.MORPH_RECT, (1, 5))
    for lower, upper in ((20, 52), (45, 115), (80, 180)):
        edge = cv2.Canny(gray, lower, upper, L2gradient=True)
        closed = cv2.morphologyEx(edge, cv2.MORPH_CLOSE, horizontal)
        closed = cv2.morphologyEx(closed, cv2.MORPH_CLOSE, vertical)
        found, _ = cv2.findContours(closed, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
        for outline in found:
            x, y, w, h = cv2.boundingRect(outline)
            if w < 8 or h < 5 or w * h < 60:
                continue
            perimeter = 2 * (w + h)
            support = (np.count_nonzero(closed[y:y + h, x]) + np.count_nonzero(closed[y:y + h, x + w - 1])
                       + np.count_nonzero(closed[y, x:x + w]) + np.count_nonzero(closed[y + h - 1, x:x + w]))
            rectangularity = min(1, cv2.contourArea(outline) / (w * h))
            score = .5 * support / perimeter + .42 * rectangularity + .08 * min(1, np.sqrt(w * h) / 55)
            proposals.append((x, y, x + w, y + h, 0, score))
    return prune(np.asarray(proposals, dtype=np.float32).reshape(-1, 6), limit=160)


def match(samples, predictions, overlap=.5, mode=None):
    ranking = sorted(
        ((box[5], i, box) for i, boxes in enumerate(predictions) for box in boxes if mode is None or box[4] == mode),
        key=lambda entry: -entry[0],
    )
    truth = [sample.boxes if mode is None else sample.boxes[sample.boxes[:, 4] == mode] for sample in samples]
    available = [np.ones(len(boxes), bool) for boxes in truth]
    matches = np.zeros(len(ranking))
    correct_modes = 0
    for k, (_, i, pred) in enumerate(ranking):
        if len(truth[i]) == 0:
            continue
        affinities = np.where(available[i], iou(pred, truth[i]), -1)
        j = int(affinities.argmax())
        if affinities[j] >= overlap:
            available[i][j] = False
            matches[k] = 1
            correct_modes += int(pred[4] == truth[i][j, 4])
    number = sum(len(boxes) for boxes in truth)
    return np.asarray([row[0] for row in ranking]), matches, number, correct_modes


def average_precision(samples, predictions, overlap=.5, mode=None):
    _, matched, total, _ = match(samples, predictions, overlap, mode)
    if not total or not len(matched):
        return 0.0
    precision = matched.cumsum() / np.arange(1, len(matched) + 1)
    precision = np.maximum.accumulate(precision[::-1])[::-1]
    return float((precision * matched).sum() / total)


def choose_threshold(samples, predictions):
    scores, matched, total, _ = match(samples, predictions)
    if not len(scores):
        return 1.0
    f1 = 2 * matched.cumsum() / (np.arange(1, len(scores) + 1) + total)
    endpoints = np.r_[scores[:-1] != scores[1:], True]
    return float(scores[np.argmax(np.where(endpoints, f1, -1))])


def evaluate(samples, predictions, threshold):
    selected = [boxes[boxes[:, 5] >= threshold] for boxes in predictions]
    scores, matched, total, correct_modes = match(samples, selected)
    true_positives = int(matched.sum())
    return {
        "ap50": average_precision(samples, predictions),
        "ap75": average_precision(samples, predictions, overlap=.75),
        "solid_ap50": average_precision(samples, predictions, mode=0),
        "enterable_ap50": average_precision(samples, predictions, mode=1),
        "threshold": threshold,
        "predictions": len(scores),
        "targets": total,
        "precision50": true_positives / max(1, len(scores)),
        "recall50": true_positives / max(1, total),
        "mode_accuracy_on_matches": correct_modes / max(1, true_positives),
    }


def make_overlay(sample, network, baseline, model_threshold, baseline_threshold, path):
    width = SIZE[0]
    picture = Image.new("RGB", (3 * width, SIZE[1] + 44), "#151c28")
    font = ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf", 17)
    for i, (title, boxes) in enumerate((
        ("Human labels", sample.boxes),
        ("Tiny detector", network[network[:, 5] >= model_threshold]),
        ("Canny contours", baseline[baseline[:, 5] >= baseline_threshold]),
    )):
        picture.paste(Image.fromarray(sample.image), (i * width, 44))
        draw = ImageDraw.Draw(picture)
        draw.text((i * width + 14, 11), f"{title}  ({len(boxes)})", "#e7edf7", font=font)
        for x1, y1, x2, y2, mode, *_ in boxes:
            color = "#ffb878" if mode == 0 else "#62e9e6"
            draw.rectangle((i * width + x1, 44 + y1, i * width + x2, 44 + y2), outline=color, width=2)
    picture.save(path)


def latency(call, samples, iterations=30):
    times = []
    for i in range(iterations + 5):
        begin = perf_counter()
        call(samples[i % len(samples)])
        if i >= 5:
            times.append((perf_counter() - begin) * 1000)
    return {name: float(np.percentile(times, p)) for name, p in (("median", 50), ("p95", 95))}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=Path("dataset"))
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--steps", type=int, default=600)
    parser.add_argument("--seed", type=int, default=240)
    parser.add_argument("--holdout", nargs="+", default=HOLDOUT, help="Prefixes of entire screenshots to hold out.")
    parser.add_argument("--device", choices=("cuda", "cpu"), default="cuda" if torch.cuda.is_available() else "cpu")
    args = parser.parse_args()
    samples = dataset(args.data)
    train = [sample for sample in samples if not sample.name.startswith(tuple(args.holdout))]
    test = [sample for sample in samples if sample.name.startswith(tuple(args.holdout))]
    if not train or not test:
        parser.error("Both training and held-out splits need reviewed screenshots.")
    args.output.mkdir(parents=True, exist_ok=False)
    torch.manual_seed(args.seed)
    torch.set_num_threads(4)
    cv2.setNumThreads(1)
    rng = np.random.default_rng(args.seed)
    model = BoxNet().to(args.device)
    parameter_count = sum(param.numel() for param in model.parameters())
    optimizer = torch.optim.AdamW(model.parameters(), lr=.002, weight_decay=.0002)
    schedule = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, args.steps, eta_min=.00018)
    started = perf_counter()
    for step in range(1, args.steps + 1):
        batch = [batch_item(train[i], rng) for i in rng.integers(len(train), size=4)]
        input_data = torch.from_numpy(np.stack([image for image, _ in batch])).to(args.device).float() / 255
        truth = [torch.from_numpy(layer).to(args.device) for layer in targets([boxes for _, boxes in batch])]
        optimizer.zero_grad(set_to_none=True)
        loss = sum(loss_for(layer, target) for layer, target in zip(model(input_data), truth))
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 20)
        optimizer.step()
        schedule.step()
        if step == 1 or step % 100 == 0 or step == args.steps:
            print(f"Step {step:4} / {args.steps}   loss {loss.item():.3f}", flush=True)
    training_seconds = perf_counter() - started
    model.eval()
    detect = lambda sample: predict(model, sample, args.device)
    learned_train, learned_test = [list(map(detect, split)) for split in (train, test)]
    classic_train, classic_test = [list(map(contours, split)) for split in (train, test)]
    learned_threshold = choose_threshold(train, learned_train)
    classic_threshold = choose_threshold(train, classic_train)
    stats = {
        "parameters": parameter_count, "resolution": list(SIZE), "seed": args.seed, "steps": args.steps,
        "training_seconds": training_seconds, "training_device": args.device,
        "gpu": torch.cuda.get_device_name() if args.device == "cuda" else None,
        "train_screenshots": [sample.name for sample in train],
        "held_out_screenshots": [sample.name for sample in test],
        "learned_train": evaluate(train, learned_train, learned_threshold),
        "learned_holdout": evaluate(test, learned_test, learned_threshold),
        "canny_train": evaluate(train, classic_train, classic_threshold),
        "canny_holdout": evaluate(test, classic_test, classic_threshold),
        "learned_end_to_end_ms": latency(detect, test),
        "canny_end_to_end_ms": latency(contours, test),
    }
    torch.save(model.state_dict(), args.output / "model.pt")
    if args.device != "cpu":
        model.to("cpu")
        stats["learned_cpu_end_to_end_ms"] = latency(lambda sample: predict(model, sample, "cpu"), test)
    for i, (sample, learned, classic) in enumerate(zip(test, learned_test, classic_test), 1):
        make_overlay(sample, learned, classic, learned_threshold, classic_threshold, args.output / f"holdout-{i}.png")
    (args.output / "metrics.json").write_text(json.dumps(stats, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(stats, indent=2), flush=True)


if __name__ == "__main__":
    main()
