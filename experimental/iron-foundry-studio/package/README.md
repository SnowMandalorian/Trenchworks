# Standalone Windows x64 preview

**Use:** Extract the whole ZIP to a new folder and open **Iron Foundry Studio.exe**. Keep its sibling files together. No setup, server, browser, Node, Python, Blender or network is required to launch. A WebGL2-capable graphics driver is needed for the 3D table. The app is an unsigned development preview. Do not disable Windows protections.

**Persistence:** This is a portable executable folder, not a portable project. The local workspace lives under `%APPDATA%\IronFoundryStudio-Standalone-v1`, shared across runs of this preview for the same Windows user. No installed Trenchworks, Iron Foundry or browser profile is used. Retain original files and exported results.

## Build from a clean Studio dist

Use Python 3.10+ (standard library only). From the experiment directory after the dedicated Studio Vite build:

```sh
curl -fL https://github.com/electron/electron/releases/download/v45.7.0/electron-v45.7.0-win32-x64.zip -o electron-v45.7.0-win32-x64.zip
python3 package/portable.py --dist dist --runtime electron-v45.7.0-win32-x64.zip --out Iron-Foundry-Studio-win-x64.zip
```

Keep both ZIPs outside version control. The builder checks the runtime against [Electron's official checksum](https://github.com/electron/electron/releases/download/v45.7.0/SHASUMS256.txt), replaces the default app, retains Electron and Chromium license files, uses an unchanged renamed executable, checks ZIP CRC, x64 PE signature and static file digests, and refuses to overwrite an existing ZIP. Only use a reviewed static build without private files. No desktop integration or update channel is installed.

The secure `ifs://studio/` scheme serves only packaged files listed in the generated manifest. SHA-256 checks detect accidental changes; they do not authenticate unsigned code. No general Node access. A narrow, isolated preload exposes only the support-conversion protocol; the unqualified provider is disabled. Browser networking, additional windows and navigations are blocked. Only the separate geometry worker receives the CSP exception needed by Manifold 3.5.1's generated Embind invokers; UI scripts and the import worker cannot evaluate strings.

## Developer smoke test

Extract the candidate ZIP to a fresh directory. With the [matching official Linux runtime](https://github.com/electron/electron/releases/download/v45.7.0/electron-v45.7.0-linux-x64.zip) (SHA-256 `12d485d751fd7b301898d7186704f8826e639d9d246be12edc7f3bb0090e768d`), run:

```sh
/path/to/electron --ozone-platform=headless --use-angle=swiftshader package/smoke.cjs "/path/to/Iron Foundry Studio/resources/app/main.cjs"
```

The test uses a fresh temporary profile, imports a synthetic tetrahedron via the file input, checks WebGL, local save, a 5 mm cut and an STL download event (intercepted before save). The harness is not shipped. This exercises the extracted code, not the Windows binary. Separately verify on Windows x64: launch by double click, import and place, close/reopen to check persistence, cut and save a copy through the native dialog, reopen in a slicer. Verify a second launch focuses the existing window. No physical print result is implied.

## Consolidation: packaged Windows regression gate

`.github/workflows/ifs-windows-gate.yml` runs only on pushes to
`eva/ifs-consolidated-1215`. A disposable GitHub-hosted Windows runner builds Studio,
checks the pinned runtime and Windows ZIP, and launches the **extracted executable**.
No install or artifact upload. The checksum and individual checkpoints appear in the
job log. This is an ordinary safety check only, never a release verdict.

The external `candidate_smoke.py` driver attaches Playwright to an ephemeral loopback
debugging port, with browser defaults preserved. It refuses to use a pre-existing
Studio profile. Two synthetic boxes (10 × 10 × 10 and 8 × 8 × 7 mm) overlap by 2 mm
on X. The script checks Join at 1× and 20×; at 20× the 320 mm assembly must fail
ordinary A1 export, with a separate oversized working-copy action. Each Windows case
must cancel a real Save As and then save through the same dialog, scoped to Studio's
own process. The independent binary reader verifies record length, finite geometry,
directed edge pairing, connectivity, expected bounds and signed volume. It then
reloads the workspace and reimports the saved STL through the app's file input.
No test bridge or automation code ships in the package. Missing UI, missing file or
an unavailable native dialog fails the job; it never falls back to a simulated Save As.

For the Linux control, unpack the matching Linux Electron ZIP into a new temporary
directory. Move its `resources/default_app.asar` outside the directory and copy the
Windows ZIP's entire `resources/app` folder to its `resources/app`. With Python 3.12
and Playwright 1.62.0 installed, run
`python -u package/candidate_smoke.py /path/to/temporary/electron --ordinary-only`.
This Linux-only control uses CDP to save the file and **does not** verify a native
Windows dialog. Neither test proves performance on dense terrain, verifies a private
model, validates a physical print, or qualifies the owner's installed build.

## Installed ordinary checks versus release

After building the pinned setup in a fresh output folder on the **disposable
GitHub-hosted Windows runner only**, the installer workflow runs:

    python -u package/installer/qualify.py "$env:RUNNER_TEMP/ifs" --ordinary-only

This checks setup, links, hashes, native Save As cancellation and save, reimport,
the disabled bridge, cold process relaunch and uninstall/profile preservation.
The flag is confined to test code. It cannot enable conversion, sign or publish.
The mandatory separate release step runs **after uninstall**, before any
encryption or upload. For the combined gate in one command omit that flag:

    python -u package/installer/qualify.py "$env:RUNNER_TEMP/ifs"

Expect HOLD, even if every ordinary check succeeded. A positive gate is not
available until the private prerequisites in [ADVANCED-WRAP-IPC.md](ADVANCED-WRAP-IPC.md)
are met. Never pass provider archives or private STLs into hosted CI. On an
independently approved private, offline disposable Windows host, the eventual
positive test must bind the exact same installer digest to the native worker,
local owner-supplied provider, real model and output proofs, cancellation,
native save/reopen and cold A1 slice. Do not simulate readiness with a flag,
mock or green safety log. Do not use an existing installation as a test target.

To exercise the dirty-close veto, use a separate **stock** matching Linux
Electron (with its original default_app.asar) and the extracted app folder:

    /path/to/stock/electron --ozone-platform=headless --use-angle=swiftshader package/dirty_close_smoke.cjs "/path/to/Iron Foundry Studio/resources/app/main.cjs"

The harness supplies a synthetic beforeunload condition and substitutes the
dialog responses. It tests Electron's real close lifecycle, not Windows buttons.
