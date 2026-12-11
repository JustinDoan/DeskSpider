"""Compare two installed offline payloads using the real, warm detector processes."""
import argparse
from contextlib import ExitStack
from hashlib import sha256
import json
import os
from pathlib import Path
import statistics
import subprocess
import time

PROFILES = {"desktop": .86, "web": .65, "context": .53, "dense": .53, "detail": .56}

def worker(root):
    env = {k:v for k,v in os.environ.items() if not k.startswith(("LDG_", "PYTHON", "NODE_"))}
    env.update(PATH=str(Path(os.environ["SystemRoot"])/"System32"), OPENBLAS_NUM_THREADS="1")
    return subprocess.Popen([root/"runtime/python/python.exe", "-B", root/"tools/compact_model.py",
                             root/"runs/compact"], cwd=root, env=env, stdin=subprocess.PIPE,
                            stdout=subprocess.PIPE, text=True)

def predict(proc, image, profile):
    request = dict(id=1, path=str(image.resolve()), profile=profile, threshold=PROFILES[profile], appearance=True)
    start = time.perf_counter()
    proc.stdin.write(json.dumps(request) + "\n")
    proc.stdin.flush()
    response = json.loads(proc.stdout.readline())
    seconds = time.perf_counter() - start
    if "error" in response:
        raise RuntimeError(f"{image}, {profile}: {response['error']}")
    result = response["result"]
    result.pop("ms")
    for label in result["labels"]:
        label.pop("id", None)
    fingerprint = sha256(json.dumps(result,sort_keys=True).encode()).hexdigest()
    return fingerprint, seconds

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("baseline", type=Path)
    parser.add_argument("candidate", type=Path)
    parser.add_argument("--rounds", type=int, default=5)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    images = sorted(Path("corpus/vision-holdout").rglob("screenshot.png"))
    images += sorted(Path("dataset").glob("*/screenshot.png"))
    images.append(Path("runs/stepped-geometry/screenshot.png"))
    cases = [(p, image) for image in images for p in PROFILES]
    totals, per_case, mismatches = [0.,0.], {}, []
    with ExitStack() as stack:
        procs = [stack.enter_context(worker(root.resolve())) for root in [args.baseline,args.candidate]]
        try:
            for proc in procs:
                for p in PROFILES:
                    predict(proc,images[-1],p)
            for r in range(args.rounds):
                for i,(p,image) in enumerate(cases):
                    values = [None,None]
                    for idx in ([0,1] if (i+r)%2==0 else [1,0]):
                        values[idx] = predict(procs[idx],image,p)
                    if values[0][0] != values[1][0]:
                        mismatches.append([r,p,str(image)])
                    samples=per_case.setdefault((p,image),[[],[]])
                    for idx,(_,seconds) in enumerate(values):
                        totals[idx] += seconds
                        samples[idx].append(seconds)
        finally:
            for proc in procs:
                proc.stdin.close()
    medians = [sum(statistics.median(pair[idx]) for pair in per_case.values()) for idx in (0,1)]
    report = dict(cases=len(cases),screens=len(images),rounds=args.rounds,mismatches=mismatches,
                  baselineSeconds=totals[0],candidateSeconds=totals[1],
                  throughputRatio=totals[0]/totals[1],pairedMedianThroughput=medians[0]/medians[1])
    args.output.write_text(json.dumps(report,indent=2))
    print(json.dumps({k:v for k,v in report.items() if k!='mismatches'}),len(mismatches),"mismatched results")

if __name__=="__main__":
    main()
