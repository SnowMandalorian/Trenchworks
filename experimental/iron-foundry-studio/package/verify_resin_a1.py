"""Reproduce the stock derived A1 config and/or verify native slicing in Bambu Studio.

This invokes an official, caller-supplied slicer in a fresh scratch folder. It
never connects to a printer or exports a file to a printer. Linux CLI only.
"""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
VERSION = '02.09.02.65'
KEY = 'Metadata/project_settings.config'
STATE = {
    'printer_model': 'Bambu Lab A1',
    'printer_variant': '0.4',
    'printer_settings_id': 'Bambu Lab A1 0.4 nozzle',
    'nozzle_diameter': ['0.4'],
    'print_settings_id': '0.20mm Standard @BBL A1',
    'filament_settings_id': ['Generic PLA @BBL A1'],
    'filament_type': ['PLA'],
    'layer_height': '0.2',
    'curr_bed_type': 'Textured PEI Plate',
    'printable_area': ['0x0', '256x0', '256x256', '0x256'],
    'printable_height': '256',
    'nozzle_temperature': ['220'],
    'textured_plate_temp': ['65'],
    'fan_min_speed': ['60'],
    'fan_max_speed': ['80'],
    'enable_support': '1',
    'support_type': 'tree(auto)',
    'support_style': 'tree_organic',
    'support_on_build_plate_only': '1',
}


def check_state(settings):
    for key, value in STATE.items():
        if settings.get(key) != value:
            raise ValueError(f'Settings mismatch: {key}: {settings.get(key)!r} != {value!r}')


def profile(path):
    with ZipFile(path) as z:
        return json.loads(z.read(KEY))


def slice_it(exe, out, home, source, overrides=()):
    out.mkdir()
    cmd = [exe, '--debug', '2', '--slice', '0', '--outputdir', out, '--export-3mf', 'output.3mf',
           *overrides, source]
    with (out / 'slicer.log').open('w') as f:
        subprocess.run(cmd, stdout=f, stderr=subprocess.STDOUT, check=True, timeout=90,
                       env=dict(os.environ, HOME=str(home), XDG_CONFIG_HOME=str(home / 'config')))
    report = json.loads((out / 'result.json').read_text())
    if report['return_code'] != 0:
        raise RuntimeError(report['error_string'])
    return report


def expand(root, group, name, seen=frozenset()):
    if name in seen:
        raise ValueError(f'Cyclic profile inheritance: {name}')
    seen = seen | {name}
    src = json.loads((root / group / (name + '.json')).read_text())
    parent = src.get('inherits')
    result = expand(root, group, parent, seen) if parent else {}
    for include in src.get('include', ()):
        result.update(expand(root, group, include, seen))
    return result | src


def regen(exe, stock, body, out, home):
    src = {}
    for group, name in [('machine', STATE['printer_settings_id']),
                        ('process', STATE['print_settings_id']),
                        ('filament', STATE['filament_settings_id'][0])]:
        src[group] = expand(stock, group, name)
        src[group].pop('include', None)
        src[group].pop('inherits', None)
    src['process'].update({k: STATE[k] for k in ('enable_support', 'support_type',
                                                  'support_style', 'support_on_build_plate_only')})
    volume = out.parent
    for group, data in src.items():
        (volume / (group + '.json')).write_text(json.dumps(data), encoding='utf-8')
    slice_it(exe, out, home, body, [
        '--arrange', '1', '--curr-bed-type', STATE['curr_bed_type'],
        '--load-settings', str(volume / 'machine.json') + ';' + str(volume / 'process.json'),
        '--load-filaments', str(volume / 'filament.json')])
    cfg = profile(out / 'output.3mf')
    check_state(cfg)
    if cfg['version'] != VERSION:
        raise ValueError('Use the exact Bambu release; recipe/version compatibility is not assumed')
    for data in src.values():
        for key, val in data.items():
            if 'gcode' in key and val and key in cfg and cfg[key] != val:
                raise ValueError('Unexpected change to stock G-code template ' + key)
    return cfg


def check_export(exe, project, out, home):
    for p in (project, ):
        with ZipFile(p) as z:
            if set(z.namelist()) != {'[Content_Types].xml', '_rels/.rels', '3D/3dmodel.model',
                                     KEY, 'Metadata/model_settings.config'}:
                raise ValueError('Unexpected ZIP members; unsliced export must have no toolpaths')
    original = profile(project)
    check_state(original)
    result = slice_it(exe, out, home, project, ['--arrange', '0', '--orient', '0'])
    check_state(profile(out / 'output.3mf'))
    timings = result['sliced_plates'][0]['feature_type_times']
    gcode = (out / 'plate_1.gcode').read_text()
    support_blocks = len(re.findall(r'^; FEATURE: Support$', gcode, re.M))
    interface_blocks = len(re.findall(r'^; FEATURE: Support interface$', gcode, re.M))
    if not support_blocks or not interface_blocks or timings['Outer wall'] <= 0:
        raise ValueError('Failed to generate real model and native supports')
    print('PASS settings survived a native Bambu slice without any external presets')
    print('PASS native support/interface feature blocks:', support_blocks, interface_blocks)
    print('SHA256 project:', sha256(project.read_bytes()).hexdigest())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('executable', type=Path)
    parser.add_argument('--stock-profiles', type=Path, help='Bambu upstream resources/profiles/BBL folder')
    parser.add_argument('--regenerate-to', type=Path, help='Write regenerated profile to a new path')
    opts = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix='ifs-a1-probe-') as name:
        p = Path(name)
        home = p / 'home'
        home.mkdir()
        exe = opts.executable.resolve()
        body, project = (p / 'fixture.stl', p / 'project.3mf')
        subprocess.run(['node', '--import', 'tsx', HERE.parent / 'tests/resinA1Fixture.ts', body, project],
                       cwd=REPO, check=True)
        if opts.stock_profiles:
            regenerated = regen(exe, opts.stock_profiles.resolve(), body, p / 'stock', home)
            if regenerated != profile(project):
                raise ValueError('Pinned project settings differ from freshly regenerated stock profile')
            print('PASS all embedded profile values match regenerated stock + four support overrides')
            if opts.regenerate_to:
                with opts.regenerate_to.open('x', encoding='utf-8') as f:
                    f.write('// SPDX-License-Identifier: AGPL-3.0-only\n'
                            '// Generated configuration data derived from the Bambu Studio v02.09.02.65\n'
                            '// stock A1 0.4 / Generic PLA / Standard process settings. See RESIN-A1-PROVENANCE.md.\n'
                            'export const A1_PROFILE = ' +
                            json.dumps(regenerated, sort_keys=True, indent=2, ensure_ascii=True) + ';\n')
        elif opts.regenerate_to:
            parser.error('--regenerate-to requires --stock-profiles')
        check_export(exe, project, p / 'project-sliced', home)


if __name__ == '__main__':
    main()
