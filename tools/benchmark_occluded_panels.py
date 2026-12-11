"""Compare normal detector inference with and without the occlusion fallback."""
import argparse
from collections import Counter
import json
from pathlib import Path
from statistics import median
from time import perf_counter

import shape_refinement
from occluded_panels import recover_panels
from visual_model import Engine, read_sample

ROOT = Path(__file__).resolve().parents[1]


def bounds(label):
    return tuple(label[key] for key in ("x1", "y1", "x2", "y2"))


def close(box, other, tolerance):
    return max(abs(left-right) for left, right in zip(box, other)) <= tolerance


def evaluate(engine, groups):
    report = {}
    for group, paths in groups.items():
        totals = {}
        recovery_times = []
        for path in paths:
            data = json.loads(path.read_text(encoding="utf-8-sig"))
            image_path = path.with_name("screenshot.png")
            truth = data["labels"]
            case = data.get("case", "archived")
            counts = totals.setdefault(case, Counter())
            counts["scenes"] += 1
            tolerance = max(6, round(max(data["width"], data["height"]) / 960 * 6))
            rear = [bounds(label) for label in truth if "outline" in label]
            front = [bounds(label) for label in truth if label.get("id") == "foreground-panel"]
            baseline = []
            for name, fallback in (("baseline", lambda *_: ()), ("candidate", recover_panels)):
                shape_refinement.recover_panels = fallback
                try:
                    labels = engine.geometry(image_path, .86)["labels"]
                finally:
                    shape_refinement.recover_panels = recover_panels
                outlines = [bounds(label) for label in labels if "outline" in label]
                boxes = [bounds(label) for label in labels if label["type"] == "box"]
                counts[name+"_rear_hits"] += sum(any(close(a,b,tolerance) for b in outlines) for a in rear)
                counts[name+"_front_hits"] += sum(any(close(a,b,tolerance) for b in boxes) for a in front)
                counts[name+"_unmatched_outlines"] += sum(not any(close(a,b,tolerance) for b in rear) for a in outlines)
                if name == "baseline":
                    baseline = outlines
                else:
                    counts["scenes_with_new_outlines"] += any(not any(close(a,b,tolerance) for b in baseline)
                                                               for a in outlines)
            sample, (ratio, dx, dy, _, _) = read_sample(image_path)
            accepted = [tuple(round(v * ratio + d) for v, d in zip(bounds(label), (dx,dy,dx,dy)))
                        for label in labels if label["type"] == "box" and label.get("mode") == "solid"]
            for _ in range(3):
                start = perf_counter()
                list(recover_panels(sample.image, accepted))
                recovery_times.append(1000 * (perf_counter() - start))
        ordered = sorted(recovery_times)
        report[group] = {
            "cases": totals,
            "fallback_median_ms": round(median(ordered), 3),
            "fallback_p95_ms": round(ordered[int((len(ordered)-1)*.95)], 3),
        }
        print(group, flush=True)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--corpus", type=Path, default=ROOT/"runs/optimization-data/occlusion")
    parser.add_argument("--model", type=Path, default=ROOT/"runs/geometry-v6/selector.pt")
    parser.add_argument("--output", type=Path, default=ROOT/"runs/optimization-data/occlusion/benchmark.json")
    args = parser.parse_args()
    groups = {split: sorted((args.corpus/split).glob("*/labels.json")) for split in ("train", "test")}
    archived = ("public-final/validation", "vision-holdout/validation", "robust-dense/test")
    groups["archived_controls"] = [path for split in archived
                                   for path in sorted((ROOT/"corpus"/split).glob("*/labels.json"))]
    if any(not paths for paths in groups.values()):
        parser.error("Each evaluation group needs labeled screenshots")
    report = {
        "model": args.model.resolve().relative_to(ROOT).as_posix() if args.model.resolve().is_relative_to(ROOT)
                 else str(args.model),
        "threshold": .86,
        "bounds_tolerance": "6 px minimum or 6 px per 960 native px, whichever is larger",
        "archived_control_sources": archived,
        "groups": evaluate(Engine(args.model), groups),
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
