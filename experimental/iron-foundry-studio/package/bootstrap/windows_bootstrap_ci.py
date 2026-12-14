"""Run the packaged .cmd exactly as shipped on disposable Actions Windows.
No artist STLs, binaries committed, app launch, install, or desktop changes.
Invoke the existing tests/windows_ci.py separately with the resulting exe.
"""
import argparse
import hashlib
import json
import os
import platform
import subprocess
import sys
from pathlib import Path
from zipfile import ZipFile
from build_bootstrap import APP, PAYLOAD_SHA, PAYLOAD_COUNT, sha

RELEASE_BOOTSTRAP = "f75cd1c409dd287de83ff059cd00a6d74c1c5f89264107fbe1fd810366577e18"

def validate(bootstrap: Path, work: Path):
    if (sys.platform != "win32" or os.environ.get("GITHUB_ACTIONS") != "true" or
        os.environ.get("GITHUB_REPOSITORY") != "SnowMandalorian/Trenchworks" or
        os.environ.get("GITHUB_REF") != "refs/heads/eva/ifs-ferrari-win-placement"):
        raise RuntimeError("Only for the isolated approved Windows Actions workflow")
    temp = Path(os.environ["RUNNER_TEMP"]).resolve()
    assert work.resolve().is_relative_to(temp) and work.resolve() != temp
    work.mkdir()
    stage = work/"Studio files with spaces & parentheses (test)"
    stage.mkdir()
    with ZipFile(bootstrap) as z:
        assert z.namelist() == ["Prepare Studio.cmd","Read me first.txt","app-payload.zip","payload-files.sha256"]
        z.extractall(stage)
    out = stage/"Iron Foundry Studio"
    exe = out/"Iron Foundry Studio.exe"
    command = [str(Path(os.environ["SystemRoot"])/"System32"/"cmd.exe"),"/D","/C","call","Prepare Studio.cmd"]
    # Separate from any profile used by the standard smoke. Disk presence tests
    # give evidence against a launch, independently of command-line review.
    profile = work/"Isolated profile"
    profile.mkdir()
    env = {**os.environ,"APPDATA":str(profile)}
    def assert_no_app_process():
        tasklist=Path(os.environ["SystemRoot"])/"System32"/"tasklist.exe"
        listed=subprocess.check_output([str(tasklist),"/FI","IMAGENAME eq Iron Foundry Studio.exe",
                                       "/FO","CSV","/NH"],timeout=15)
        assert b'"Iron Foundry Studio.exe"' not in listed, "Unexpected Studio process"
    assert_no_app_process()
    def run(expected, message, timeout=20):
        result = subprocess.run(command, cwd=stage, env=env, input=b"\r\n", stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT, timeout=timeout)
        output = result.stdout.decode(errors="replace")
        print(output, flush=True)
        assert result.returncode == expected and message in output, "Unexpected bootstrap outcome"
        assert not (profile/"IronFoundryStudio-Ferrari-v1").exists(), "Bootstrap must not launch app"
        assert_no_app_process()
        return output

    # Force two useful failures that must never fetch or stage anything.
    out.mkdir()
    sentinel = out/"unchanged.txt"
    sentinel.write_bytes(b"existing folder must not change")
    assert "Fetching" not in run(1,"Iron Foundry Studio already exists")
    assert sentinel.read_bytes() == b"existing folder must not change"
    sentinel.unlink()
    out.rmdir()
    overlay = stage/"app-payload.zip"
    good_overlay = overlay.read_bytes()
    overlay.write_bytes(good_overlay + b"!")
    assert "Fetching" not in run(1,"Unexpected bootstrap file bytes")
    assert not out.exists() and not list(stage.glob(".ifs-stage-*"))
    overlay.write_bytes(good_overlay)

    # The only positive invocation: exactly one official runtime download.
    output = run(0,"Ready:",timeout=680)
    assert output.count("Fetching the official Electron Windows x64 runtime") == 1
    assert exe.is_file() and not list(stage.glob(".ifs-stage-*"))
    assert "ZoneId=3" in Path(str(exe)+":Zone.Identifier").read_text("ascii")
    assert not (out/"resources/default_app.asar").exists()
    hashes = hashlib.sha256()
    paths = sorted(path.relative_to(out).as_posix() for path in out.rglob("*") if path.is_file())
    assert len(paths) == PAYLOAD_COUNT
    for path in paths:
        hashes.update((APP+path).encode("utf-8") + b"\x00" + bytes.fromhex(sha(out/path)))
    assert hashes.hexdigest() == PAYLOAD_SHA
    # Returning only the validated path allows the separate CDP harness to run.
    (work/"validated-exe.txt").write_text(str(exe),encoding="utf-8")
    import winreg
    with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE,r"SOFTWARE\Microsoft\Windows NT\CurrentVersion") as key:
        product = winreg.QueryValueEx(key,"ProductName")[0]
    h=sha(bootstrap)
    assert h == RELEASE_BOOTSTRAP, "Tested bootstrap carrier differs from the deliverable"
    print("BOOTSTRAP VERIFIED",json.dumps(dict(windows=product, platform=platform.platform(), bootstrap_sha256=h,
           release_container_match=h==RELEASE_BOOTSTRAP, payload_sha256=PAYLOAD_SHA,
           files=PAYLOAD_COUNT, one_official_download=True, existing_target_unchanged=True,
           tamper_refused=True, exe_internet_zone=True, app_launched=False)),flush=True)

if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--bootstrap",required=True,type=Path)
    p.add_argument("--work",required=True,type=Path)
    validate(**vars(p.parse_args()))
