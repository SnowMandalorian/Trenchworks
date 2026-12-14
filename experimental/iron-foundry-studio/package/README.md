# Standalone Windows x64 preview

**Use:** Extract the whole ZIP to a new folder and open **Iron Foundry Studio.exe**. Keep its sibling files together. No setup, server, browser, Node, Python, Blender or network is required to launch. A WebGL2-capable graphics driver is needed for the 3D table. The app is an unsigned development preview. Do not disable Windows protections.

**Persistence:** This is a portable executable folder, not a portable project. The local workspace lives under `%APPDATA%\IronFoundryStudio-Ferrari-v1`, shared across runs of this preview for the same Windows user. No installed Trenchworks, Iron Foundry or browser profile is used. Earlier previews use separate data. Retain your previous folder along with original files and exported results.

## Build from a clean Studio dist

Use Python 3.10+ (standard library only). From the experiment directory after the dedicated Studio Vite build:

```sh
curl -fL https://github.com/electron/electron/releases/download/v45.7.0/electron-v45.7.0-win32-x64.zip -o electron-v45.7.0-win32-x64.zip
python3 package/portable.py --dist dist --runtime electron-v45.7.0-win32-x64.zip --out Iron-Foundry-Studio-win-x64.zip
```

Keep both ZIPs outside version control. The builder checks the runtime against [Electron's official checksum](https://github.com/electron/electron/releases/download/v45.7.0/SHASUMS256.txt), replaces the default app, retains Electron and Chromium license files, uses an unchanged renamed executable, checks ZIP CRC, x64 PE signature and static file digests, and refuses to overwrite an existing ZIP. Only use a reviewed static build without private files. No desktop integration or update channel is installed.

The secure `ifs://studio/` scheme serves only packaged files listed in the generated manifest. SHA-256 checks detect accidental changes; they do not authenticate unsigned code. No renderer Node bridge. Browser networking, additional windows and navigations are blocked. Only the separate geometry worker receives the CSP exception needed by Manifold 3.5.1's generated Embind invokers; UI scripts and the import worker cannot evaluate strings.

## Developer smoke test

Extract the candidate ZIP to a fresh directory. With the [matching official Linux runtime](https://github.com/electron/electron/releases/download/v45.7.0/electron-v45.7.0-linux-x64.zip) (SHA-256 `12d485d751fd7b301898d7186704f8826e639d9d246be12edc7f3bb0090e768d`), run:

```sh
/path/to/electron --ozone-platform=headless --use-angle=swiftshader package/smoke.cjs "/path/to/Iron Foundry Studio/resources/app/main.cjs"
```

The test uses a fresh temporary profile, imports a synthetic tetrahedron via the file input, checks WebGL, local save, a 5 mm cut and an STL download event (intercepted before save). The harness is not shipped. This exercises the extracted code, not the Windows binary. Separately verify on Windows x64: launch by double click, import and place, close/reopen to check persistence, cut and save a copy through the native dialog, reopen in a slicer. Verify a second launch focuses the existing window. No physical print result is implied.

## Reproduce the small Windows preparation ZIP

The complete portable ZIP and the small preparation ZIP contain the same application. The latter downloads the pinned runtime once and checks every payload path and SHA-256, then creates a new folder. It does not run the EXE or replace an existing folder. The named layouts are local references, not backups of the original files.

Using Python 3.12, from this directory after the portable build:

```sh
python package/bootstrap/build_bootstrap.py --candidate Iron-Foundry-Studio-win-x64.zip --runtime electron-v45.7.0-win32-x64.zip --out Studio-Prepare.zip
```

Hashes are intentionally pinned to the reviewed build. A source change requires a separate reviewed receipt. The branch-specific Windows job checks the carrier and its extracted payload, rejects tampering and an occupied destination, then runs the actual packaged EXE on a disposable Windows runner with synthetic fixtures. The native file picker is replaced by an automated download destination; no actual slicer, printer or user profile is involved.
