"""Paired test metrics for the selected persistent-hunt actor."""
import json
import random
from pathlib import Path
from statistics import mean

folder = Path('runs/persistent-hunt')


def read(name):
    return json.loads((folder / name).read_text())


def summarize(rows):
    return {
        'sessions': len(rows),
        'flies_released': sum(r['issued'] for r in rows),
        'snagged': sum(r['snagged'] for r in rows),
        'stored': sum(r['delivered'] for r in rows),
        'silk_stored': sum(r['assisted'] for r in rows),
        'mean_grid_occupancy': mean(r['coverage'] for r in rows),
        'mean_finished_silk': mean(r['length'] for r in rows),
        'actions': [sum(r['decisions'][i] for r in rows) for i in range(4)],
    }


runs = {name: read(f'test-{name}.json') for name in ('baseline', 'candidate', 'expand')}
base = runs['baseline']
assert all([r['seed'] for r in rows] == [r['seed'] for r in base] for rows in runs.values())
report = {'overall': {k: summarize(v) for k, v in runs.items()}, 'scenes': {}}
for family, label in enumerate(('open', 'panels', 'scattered boxes', 'sidebar')):
    report['scenes'][label] = {k: summarize([r for r in v if r['family'] == family]) for k, v in runs.items()}

# Resample within each layout family to preserve the same mix of desktops.
rng = random.Random(71973)
bounds = {}
for metric in ('delivered', 'assisted', 'coverage'):
    groups = [[new[metric]-old[metric] for old, new in zip(base, runs['candidate'])
               if old['family'] == f] for f in range(4)]
    draws = sorted(mean(n for group in groups for n in rng.choices(group, k=len(group))) for _ in range(5000))
    bounds[metric] = [draws[125], draws[4874]]
report['paired_95pct_bootstrap_change_per_session'] = bounds
report['windows_clock_comparison'] = {k: summarize(read(f'desktop-{k}.json')) for k in ('baseline', 'clock', 'candidate')}
(folder / 'results.json').write_text(json.dumps(report, indent=2))
print(json.dumps(report['overall'], indent=2))
