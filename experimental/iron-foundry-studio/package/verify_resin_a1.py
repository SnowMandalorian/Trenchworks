"""Reproduce the stock derived A1 config and/or verify native slicing in Bambu Studio.

This invokes an official, caller-supplied slicer in a fresh scratch folder. It
never connects to a printer or exports a file to a printer. Linux CLI only.
"""
import argparse
from hashlib import sha256
from itertools import product
import json
import math
from xml.etree import ElementTree as XML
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
LEGACY_STATE = {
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


STATE = LEGACY_STATE | {
    'version': VERSION,
    'layer_height': '0.12',
    'initial_layer_print_height': '0.2',
    'enable_support': '0',
    'independent_support_layer_height': '0',
}


def check_state(settings, *, legacy=False):
    for key, value in (LEGACY_STATE if legacy else STATE).items():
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
    for group, name in [('machine', LEGACY_STATE['printer_settings_id']),
                        ('process', LEGACY_STATE['print_settings_id']),
                        ('filament', LEGACY_STATE['filament_settings_id'][0])]:
        src[group] = expand(stock, group, name)
        src[group].pop('include', None)
        src[group].pop('inherits', None)
    src['process'].update({k: LEGACY_STATE[k] for k in ('enable_support', 'support_type',
                                                  'support_style', 'support_on_build_plate_only')})
    volume = out.parent
    for group, data in src.items():
        (volume / (group + '.json')).write_text(json.dumps(data), encoding='utf-8')
    slice_it(exe, out, home, body, [
        '--arrange', '1', '--curr-bed-type', LEGACY_STATE['curr_bed_type'],
        '--load-settings', str(volume / 'machine.json') + ';' + str(volume / 'process.json'),
        '--load-filaments', str(volume / 'filament.json')])
    cfg = profile(out / 'output.3mf')
    check_state(cfg, legacy=True)
    if cfg['version'] != VERSION:
        raise ValueError('Use the exact Bambu release; recipe/version compatibility is not assumed')
    for data in src.values():
        for key, val in data.items():
            if 'gcode' in key and val and key in cfg and cfg[key] != val:
                raise ValueError('Unexpected change to stock G-code template ' + key)
    return cfg


def check_legacy_export(exe, project, out, home):
    for p in (project, ):
        with ZipFile(p) as z:
            if set(z.namelist()) != {'[Content_Types].xml', '_rels/.rels', '3D/3dmodel.model',
                                     KEY, 'Metadata/model_settings.config'}:
                raise ValueError('Unexpected ZIP members; unsliced export must have no toolpaths')
    original = profile(project)
    check_state(original, legacy=True)
    result = slice_it(exe, out, home, project, ['--arrange', '0', '--orient', '0'])
    check_state(profile(out / 'output.3mf'), legacy=True)
    timings = result['sliced_plates'][0]['feature_type_times']
    gcode = (out / 'plate_1.gcode').read_text()
    support_blocks = len(re.findall(r'^; FEATURE: Support$', gcode, re.M))
    interface_blocks = len(re.findall(r'^; FEATURE: Support interface$', gcode, re.M))
    if not support_blocks or not interface_blocks or timings['Outer wall'] <= 0:
        raise ValueError('Failed to generate real model and native supports')
    print('PASS historical auto-tree control only: settings survived a native Bambu slice without any external presets')
    print('PASS native support/interface feature blocks:', support_blocks, interface_blocks)
    print('SHA256 project:', sha256(project.read_bytes()).hexdigest())


# This control is deliberately finite: only the generated asymmetric 11 × 3 ×
# 12 mm two-block fixture, not a generic parser for arbitrary external projects.
_CORE = '{http://schemas.microsoft.com/3dmanufacturing/core/2015/02}'
_PATH = '{http://schemas.microsoft.com/3dmanufacturing/production/2015/06}path'
_MODEL = '3D/3dmodel.model'
_CONFIG = 'Metadata/model_settings.config'
_MEMBERS = {'[Content_Types].xml', '_rels/.rels', _MODEL, KEY, _CONFIG}


def _translation(element):
    a = [float(v) for v in element.attrib['transform'].split()]
    if len(a) != 12 or a[:9] != [1,0,0,0,1,0,0,0,1] or not all(map(math.isfinite, a)):
        raise ValueError('Expected translation only')
    return a[9:]


def _part(z, model, component, shift):
    # Bambu rewrites the same parts to an internal .model and recenters
    # vertices. Compare oriented triangles in the resulting plate frame.
    src = component.get(_PATH)
    if src is not None:
        if src != '/3D/Objects/object_1.model':
            raise ValueError('Unexpected part file')
        model = XML.fromstring(z.read(src[1:]))
    if model.get('unit') != 'millimeter':
        raise ValueError('Not millimeters')
    objects = model.findall('./{*}resources/{*}object')
    part, = [p for p in objects if p.get('id') == component.attrib['objectid']]
    offset = [x+y for x,y in zip(shift, _translation(component))]
    nodes = part.findall('./{*}mesh/{*}vertices/{*}vertex')
    points = [tuple(float(v.attrib[axis])+t for axis,t in zip('xyz',offset)) for v in nodes]
    faces = []
    for tri in part.findall('./{*}mesh/{*}triangles/{*}triangle'):
        indices = tuple(int(tri.attrib[k]) for k in ('v1','v2','v3'))
        if any(i < 0 or i >= len(points) for i in indices) or len(set(indices)) != 3:
            raise ValueError('Invalid triangle')
        f = tuple(points[i] for i in indices)
        faces.append(min(f, f[1:]+f[:1], f[2:]+f[:2]))
    if len(points) != 8 or len(faces) != 12 or len(set(faces)) != 12:
        raise ValueError('Unexpected mesh in the two-block control')
    return sorted(faces)


def authored_parts(project, *, sliced=False):
    check_state(profile(project))
    with ZipFile(project) as z:
        names = z.namelist()
        if len(set(names)) != len(names) or not sliced and set(names) != _MEMBERS:
            raise ValueError('Expected an unsliced project with five unique members')
        model = XML.fromstring(z.read(_MODEL))
        if model.tag != _CORE+'model' or model.get('unit') != 'millimeter':
            raise ValueError('Wrong model units')
        item, = model.findall('./{*}build/{*}item')
        if item.get('objectid') != '3' or item.get('printable') != '1':
            raise ValueError('Expected one printable compound item')
        resources = model.findall('./{*}resources/{*}object')
        parent, = [p for p in resources if p.get('id') == '3']
        parts = parent.findall('./{*}components/{*}component')
        cfg = XML.fromstring(z.read(_CONFIG))
        obj, = cfg.findall('object')
        meta = obj.findall('part')
        ids = ['1','2']
        if (obj.get('id') != '3' or [p.get('objectid') for p in parts] != ids or
                [p.get('id') for p in meta] != ids):
            raise ValueError('Expected two aligned editable parts')
        frames = []
        for part, data, title, limits in zip(parts, meta, ('Miniature','Authored supports'), [
                [(123.5,133.5), (126.5,129.25), (8,12)],
                [(122.5,133.5), (126.5,129.5), (0,8)]]):
            info = {a.get('key'):a.get('value') for a in data.findall('metadata')}
            if data.get('subtype') != 'normal_part' or info.get('name') != title:
                raise ValueError('Incorrect part name or role')
            if title == 'Authored supports' and any(info.get(k) != v for k,v in
                    [('wall_loops','2'),('outer_wall_speed','50'),('inner_wall_speed','50')]):
                raise ValueError('Lost support overrides')
            faces = _part(z, model, part, _translation(item))
            if {v for tri in faces for v in tri} != set(product(*limits)):
                raise ValueError('Part shifted, scaled or distorted')
            frames.append(faces)
        return frames


def check_toolpaths(report, gcode):
    plate, = report['sliced_plates']
    times = plate['feature_type_times']
    if (plate.get('warning_message') != '' or plate['triangle_count'] != 24 or
            not math.isclose(report['layer_height'], .12, abs_tol=1e-6) or
            not times.get('Outer wall', 0) > 0 or
            any(k.startswith('Support') and v != 0 for k,v in times.items()) or
            re.search(r'^; FEATURE: (Support|Floating)', gcode, re.M)):
        raise ValueError('Expected both model parts with no generated supports or floating warnings')
    layers = re.split(r'^; Z_HEIGHT: ', gcode, flags=re.M)[1:]
    if len(layers) != 99:
        raise ValueError('Unexpected layer count')
    for i, layer in enumerate(layers):
        z, height, *_ = layer.splitlines()
        if (not math.isclose(float(z), .2+i*.12, abs_tol=2e-5) or
                not height.startswith('; LAYER_HEIGHT: ') or
                not math.isclose(float(height.split(':')[1]), .12 if i else .2, abs_tol=2e-5)):
            raise ValueError('Unexpected layer progression')
        # This fixed fixture uses straight walls. Check actual positive XY
        # extrusion below and above the part boundary, not just ZIP settings.
        wall = re.search(r'^; FEATURE: Outer wall\n(.*?)(?=^; (?:FEATURE:|WIPE_START)|\Z)', layer, re.M|re.S)
        pts = [(float(x), float(y)) for x, y, e in re.findall(
            r'^G1 X([.\d]+) Y([.\d]+) E([.\d]+)', wall[1] if wall else '', re.M) if float(e)>0]
        if not pts:
            raise ValueError('Missing wall path')
        if i in (32, 82):
            expected = (122.71,133.29,126.71,129.29) if i == 32 else (123.71,133.29,126.71,129.04)
            ends = [v for axis in zip(*pts) for v in (min(axis),max(axis))]
            if len(ends)!=4 or any(abs(x-y)>.01 for x,y in zip(ends,expected)):
                raise ValueError('Unexpected cap or stand toolpath footprint')


def check_export(exe, project, out, home):
    frames = authored_parts(project)
    result = slice_it(exe, out, home, project, ['--arrange', '0', '--orient', '0'])
    reopened = out / 'output.3mf'
    if authored_parts(reopened, sliced=True) != frames:
        raise ValueError('Native save changed the oriented plate-space triangles')
    gcode = (out / 'plate_1.gcode').read_bytes()
    with ZipFile(reopened) as z:
        if z.read('Metadata/plate_1.gcode') != gcode:
            raise ValueError('Toolpaths and reopened project disagree')
    check_toolpaths(result, gcode.decode('utf-8'))
    print('PASS synthetic authored control: 2 aligned parts, 24 oriented faces, '
          '99 layers (0.20 first, 0.12 process), no generated support or floating markers')
    print('SHA256 project:', sha256(project.read_bytes()).hexdigest())
    print('Not native Windows, real conversion, private model, or print qualification.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('executable', type=Path)
    parser.add_argument('--legacy-control', action='store_true',
                        help='Run only the historical one-part auto-tree diagnostic; not current evidence')
    parser.add_argument('--stock-profiles', type=Path, help='Bambu upstream resources/profiles/BBL folder')
    parser.add_argument('--regenerate-to', type=Path, help='Write regenerated profile to a new path')
    opts = parser.parse_args()
    if (opts.stock_profiles or opts.regenerate_to) and not opts.legacy_control:
        parser.error('Stock profile regeneration requires the explicit --legacy-control mode')
    with tempfile.TemporaryDirectory(prefix='ifs-a1-probe-') as name:
        p = Path(name)
        home = p / 'home'
        home.mkdir()
        exe = opts.executable.resolve()
        body, project = (p / 'fixture.stl', p / 'project.3mf')
        if not opts.legacy_control:
            subprocess.run(['node', '--import', 'tsx', HERE.parent / 'tests/authoredA1Fixture.ts', project],
                           cwd=REPO, check=True)
            check_export(exe, project, p / 'project-sliced', home)
            return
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
        check_legacy_export(exe, project, p / 'project-sliced', home)


if __name__ == '__main__':
    main()
