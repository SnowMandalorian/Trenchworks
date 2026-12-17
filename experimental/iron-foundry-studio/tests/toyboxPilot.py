"""Private local pilot. Run from Studio with Node + tsx installed; never extract models."""
import csv
import io
import json
import subprocess
import sys
import zipfile

with zipfile.ZipFile(sys.argv[1]) as archive:
    records = list(csv.DictReader(io.TextIOWrapper(archive.open('Baseline tags.csv'), encoding='utf-8-sig')))
    assert len(records) == 30 and all(r['file'] in archive.namelist() for r in records)

# No human labels, archive name, author, hash, or folder hints as classifier inputs.
inputs = [dict(name=r['file'].split('/')[-1], triangles=int(r['faces']),
               bounds=dict(min=[0]*3, max=[float(r['raw_'+axis]) for axis in 'xyz']))
          for r in records]
js = """
import {classifyAsset} from './toyboxIntelligence.ts'
import {readFileSync} from 'node:fs'
console.log(JSON.stringify(JSON.parse(readFileSync(0,'utf8')).map(classifyAsset)))
"""
results = json.loads(subprocess.check_output(
    ['node', '--import', 'tsx', '--input-type=module', '-e', js],
    input=json.dumps(inputs), text=True))
for r, item in zip(records, results):
    print(r['id'],r['primary_type'],item['category'],item['reason'],sep=' | ')
print('Abstained:',sum(item['uncertain'] for item in results))
