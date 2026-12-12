"""Optional local slice check. Writes only to a new temporary directory, never sends a job."""
import json, subprocess, tempfile, sys, pathlib, hashlib
Path = pathlib.Path
app = Path('C:/Program Files/Bambu Studio')
profiles = app / 'resources/profiles/BBL'
source = Path(sys.argv[1]).resolve(strict=True)
if source.suffix.lower() != '.stl':
    raise ValueError('Choose a local STL')

def flatten(group, name):
    if Path(name).name != name:
        raise ValueError('Expected a stock preset name')
    preset = json.loads((profiles / group / (name+'.json')).read_text(encoding='utf-8-sig'))
    parent = preset.pop('inherits', None)
    return {**(flatten(group, parent) if parent else {}), **preset}

fine = sys.argv[2:] == ['--detail']
with tempfile.TemporaryDirectory(prefix='Trenchworks-slice-') as folder:
    work = Path(folder)
    for group, title in [('machine','Bambu Lab A1 0.2 nozzle' if fine else 'Bambu Lab A1 0.4 nozzle'),
                         ('process','0.10mm Standard @BBL A1 0.2 nozzle' if fine else '0.20mm Standard @BBL A1'),
                         ('filament','Bambu PLA Basic @BBL A1 0.2 nozzle' if fine else 'Bambu PLA Basic @BBL A1')]:
        (work/(group+'.json')).write_text(json.dumps(flatten(group,title)),encoding='utf-8')
    config = json.loads((work/'process.json').read_text())
    config.update(enable_support="0", brim_type="no_brim", curr_bed_type="Textured PEI Plate")
    (work/'process.json').write_text(json.dumps(config),encoding='utf8')
    evidence=source.parent.parent/'Evidence'
    for preset in work.glob('*.json'):
        (evidence/preset.name).write_bytes(preset.read_bytes())
    cmd = [str(app/'bambu-studio.exe'), '--load-settings','machine.json;process.json',
           '--load-filaments','filament.json','--arrange','1','--slice','0',
           '--export-3mf','preview.3mf',str(source)]
    job = subprocess.run(cmd,cwd=work,timeout=240,creationflags=subprocess.CREATE_NO_WINDOW,capture_output=True)
    result = json.loads((work/'result.json').read_text())
    result['source_sha256'] = hashlib.sha256(source.read_bytes()).hexdigest()
    if job.returncode or result.get('return_code') or not (work/'preview.3mf').exists():
        print(result)
        raise SystemExit('Local slice check failed')
    import zipfile
    with zipfile.ZipFile(work/'preview.3mf') as z:
        data = z.read(next(n for n in z.namelist() if n.endswith('.gcode')))
        (evidence/(source.stem+'.settings.txt')).write_text('\n'.join(line for line in data.decode(errors='replace').splitlines() if line.startswith('; ') and (' = ' in line or 'estimated' in line or 'filament used' in line)),encoding='utf8')
        (evidence/(source.stem+'.slice.json')).write_text(json.dumps(result,indent=2))
        result['toolpath_bytes'] = len(data)
        result['preset_lines'] = [line for line in data.decode(errors='replace').splitlines()
            if line.startswith(('; printer_model =','; printer_settings_id =','; print_settings_id =','; nozzle_diameter =','; filament_settings_id =','; enable_support =','; total layer number:'))]
    print(json.dumps(result,indent=2))
