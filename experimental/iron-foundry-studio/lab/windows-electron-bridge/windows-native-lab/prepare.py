"""Copy the already-qualified Windows synthetic tool sources with two narrow
transport hooks. No real assets, action triggers, or project edits."""
import argparse
import hashlib
from pathlib import Path

PINS = {
    'contact.cpp':'12e4a49b48e81d3ee2913f84cf151cb0acdcf7a6c741bca9be757138b9631e0c',
    'indexed.cpp':'a45fa0568166ee0d80a0130de325731da343b9690ffb910540cba2cbe86ce72d',
    'guard.cpp':'e43331c83c0ed9663e344dd0e0d9e34a4317c8d54e663916acfe38a1387552e7',
    'coverage.py':'9a8f8bc96acbf084717b07f66e4986ca6a01458e3596205d9e06f47fd60ced18',
    'solve.py':'faa88be3552c262b8f5ea51d8c6dc38ac59dc5e77b82bd22d2108d38fb0a2594',
    'synthetic.py':'7587f77233d116afba380a2ca943a58a8f9bd8a237c66b43ab5c0583ae5a7965',
    'win-controls.ps1':'7a3c81392b17a2e1d61c3cf9e2959ae5fb149c13870cc2a124cd36b6fd24b11c',
}


def replace_once(text, old, new):
    if text.count(old) != 1:
        raise ValueError("Unsupported fixture revision")
    return text.replace(old, new, 1)


def prepare(source, target):
    target.mkdir(exist_ok=False)
    for name, sha in PINS.items():
        data = (source/name).read_bytes()
        if hashlib.sha256(data).hexdigest() != sha:
            raise ValueError('Wrong pinned source: '+name)
        if name == 'synthetic.py':
            script = data.decode('utf-8')
            script = replace_once(script, '    save(a,A+C);save(b,B)\n', '''    def take_approved(working, slot):
        source = HERE / ('comparable_' + slot + '.stl')
        if source.is_symlink() or not source.is_file():
            raise ValueError('Missing approved synthetic source')
        reference = working.read_bytes()
        if source.stat().st_size != len(reference) or source.read_bytes() != reference:
            raise ValueError('Synthetic original mismatch')
        working.write_bytes(source.read_bytes())
    save(a,A+C);save(b,B)
    take_approved(a,'A')
    take_approved(b,'B')
''')
            # The first independently repeated, fully audited result stays in
            # memory until all tests succeed. Temp control meshes are discarded.
            script = replace_once(script, '                proof=proof,mask=first,triangulation=meta)\n',
                                  '                proof=proof,mask=first,triangulation=meta),data\n')
            script = replace_once(script, '        data=run(HERE,Path(temp))',
                                  '        data,working=run(HERE,Path(temp))')
            script = replace_once(script, '        print(json.dumps(data,indent=2))', '''        with (HERE/'working-review.stl').open('xb') as f:f.write(working)
        print(json.dumps(data,indent=2))
''')
            data = script.encode('utf-8')
        if name == 'win-controls.ps1':
            script = 'param([Parameter(Mandatory=$true)][string]$StagePath)\n' + data.decode('utf-8')
            script = replace_once(script, "$run = Join-Path ([IO.Path]::GetTempPath()) ('ifs-synthetic-' + [guid]::NewGuid().ToString('N'))",
                                  "$run = [IO.Path]::GetFullPath($StagePath)\nif (Test-Path -LiteralPath $run) { throw 'Stage path already exists' }")
            # Preserve the verified compiler, download and SHA checks. The app
            # launches guard.exe for the one real test, not PowerShell.
            script = script.split('# The child gets no tokens,', 1)[0]
            if 'python314._pth' not in script:
                raise ValueError('Staging contract changed')
            data = script.encode('utf-8')
        (target/name).write_bytes(data)


if __name__ == '__main__':
    p=argparse.ArgumentParser()
    p.add_argument('tool_source',type=Path)
    p.add_argument('new_stage_source',type=Path)
    a=p.parse_args()
    prepare(a.tool_source,a.new_stage_source)
