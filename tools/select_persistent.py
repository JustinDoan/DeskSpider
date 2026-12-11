"""Select on validation outcomes only. The test set plays no part in the selection."""
import json
import re
import sys
from pathlib import Path

folder = Path('runs/persistent-hunt')


def scores(path):
    reports = json.loads(path.read_text())
    return {
        'stored': sum(r['delivered'] for r in reports),
        'silk_stored': sum(r['assisted'] for r in reports),
        'occupied': sum(r['coverage'] for r in reports) / len(reports),
        'actions': [sum(r['decisions'][i] for r in reports) for i in range(4)],
    }


base = scores(folder / 'validation-baseline.json')
choices = []
for path in sorted(folder.glob('validation-*.json')):
    match = re.fullmatch(r'validation-(?:(net|available)-)?(\d+)(-sample)?', path.stem)
    if not match:
        continue
    score = scores(path)
    if (score['stored'] < base['stored'] or score['silk_stored'] < base['silk_stored']
            or score['occupied'] < .95 * base['occupied']):
        continue
    if sum(n > .01 * sum(score['actions']) for n in score['actions']) < 2:
        continue
    run, step, sample = match.groups()
    weights = (folder / (run or '') / f'actor-{step}.json').as_posix()
    choices.append(dict(weights=weights, available=run == 'available', sample=bool(sample),
                        validation=str(path), **score))
if not choices:
    sys.exit('No candidate qualified.')
chosen = max(choices, key=lambda c: (c['silk_stored'], c['stored'], c['occupied']))
(folder / 'selected.json').write_text(json.dumps(chosen, indent=2))
print(json.dumps(chosen, indent=2))


if '--export' in sys.argv:
    layers = json.loads(Path(chosen['weights']).read_text())
    data = {'layers': layers, 'available': chosen['available'], 'sample': chosen['sample']}
    Path('dist/persistent-weights.js').write_text(
        'export const foragingActor=' + json.dumps(data, separators=(',', ':')) + ';\n', encoding='utf-8')
