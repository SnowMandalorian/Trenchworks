"""Mount hash-named originals only. Never accept a filesystem path from the browser."""
import csv
import json
from pathlib import Path
import re
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools/licence_gate'))
from licence_gate import decide


def load(path, fallback):
    return json.loads(path.read_text(encoding='utf-8-sig')) if path.is_file() else fallback


def mount(root, library):
    files, rows, held = {}, {}, set()
    rights = load(library/'rights.json', {})
    additions = sorted((library/'Incoming').glob('*/shelf.json'))
    for folder in [root, library, *(p.parent for p in additions)]:
        for card in load(folder/'shelf.json', []):
            key = card['hash']
            if not re.fullmatch('[a-f0-9]{64}', key):
                raise ValueError('Invalid shelf key')
            if key in rows:
                continue
            models = folder/'models' if folder != root or card.get('thumb') else root.parent/'Warhammer'/'meshes'
            model = models/(key+'.stl')
            thumb = folder/'thumb'/(key+'.png')
            row = {**card, **rights.get(key, {})}
            if not (isinstance(row.get('mm'), list) and len(row['mm']) == 3
                    and all(isinstance(x, (int, float)) and 0 <= x < 1e8 for x in row['mm'])
                    and all(isinstance(row.get(k), str) for k in ('title', 'category', 'file'))
                    and isinstance(row.get('size'), int)):
                raise ValueError('Malformed local card')
            row.setdefault('tags', [])
            decision = decide(row, 'derivative_export')
            row.update(allowed=decision.allowed, reason=decision.reason, obligations=decision.obligations)
            if not decision.allowed:
                held.add(key)
            rows[key] = row
            files[f'/field-source/{key}.stl'] = (model, 'application/octet-stream')
            files[f'/field-thumb/{key}.png'] = (thumb, 'image/png')
    files['/field-example.field'] = (root/'Trench network.field', 'application/octet-stream')
    listings = []
    archive = library/'black-archive-free-download-list.csv'
    if archive.is_file():
        with archive.open(encoding='utf-8-sig', newline='') as stream:
            for r in csv.DictReader(stream):
                listings.append({k: r.get(k) or '' for k in (
                    'id', 'collection', 'name', 'creator', 'url', 'licence', 'sha256',
                    'format', 'price', 'download_status', 'kitbash_use')})
    files['/field-archive.json'] = (json.dumps(listings).encode(), 'application/json')
    for i in range(4):
        files[f'/field-scene-{i}.png'] = (library/f'scene-{i}.png', 'image/png')
    for path, data in [('/field-shelf.json', list(rows.values())),
                       ('/field-scenes.json', load(library/'scenes.json', []))]:
        files[path] = (json.dumps(data, separators=(',', ':')).encode(), 'application/json')
    return files, held
