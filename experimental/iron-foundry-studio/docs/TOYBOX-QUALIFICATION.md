# Toybox qualification: separate the renderer from Windows

**Evidence boundaries.** Build Studio from the repository root with
`pnpm exec vite build --config experimental/iron-foundry-studio/vite.studio.config.ts`.
From the Studio folder, with Python Playwright installed, run
`python tests/toybox_workflow.py --chromium PATH_TO_CHROME --out TEMP_REPORT_DIR`.
This launches a clean profile on a temporary loopback origin. No private collection
or existing workspace is required. Use an empty report directory for each run.

The renderer test uses Chromium's CDP drag events with real temporary files,
including nested folders, not OS pointer gestures. It checks saved bytes, duplicates,
Shelf vs Table, category and tag edits, three references, reload, and a selected
terrain STL export. The 3,000 extra indexed models are tiny binary STL boxes with
distinct header bytes, inserted directly into IndexedDB. Numbers are wall-clock
end-to-end timings of the tested build including Playwright overhead. They are not
ingestion rates, dense-geometry throughput, native GPU results or percentile claims.
Inspect screenshots as well as result.json: a passing assertion does not prove
a pleasant composition or correct placement.

## Windows native gate (manual; not satisfied by the renderer test)

1. Use a disposable interactive Windows x64 desktop and a clean non-admin account.
   Record revision, installer SHA-256, Windows, GPU, DPI, 2560 × 1440 resolution,
   RAM, driver and app version. Do not overwrite an existing profile. Use the exact
   signed-off candidate; never publish any vendor ZIP or private model.
2. In a new directory, create the following fixtures using PowerShell from Studio:

   ```powershell
   $env:TOYBOX_TEST = Join-Path $env:TEMP ("Toybox " + [guid]::NewGuid())
   python -c "import sys,os,pathlib;sys.path.insert(0,'tests');from workflow import box;p=pathlib.Path(os.environ['TOYBOX_TEST']);q=p/'Folder'/'Nested';q.mkdir(parents=True);(p/'Corner.stl').write_bytes(box());(p/'Copy.stl').write_bytes(box());(q/'Wall.STL').write_bytes(box(3));(q.parent/'Base.stl').write_bytes(box(6));(q/'ignore.txt').write_text('skip');(p/'bad.stl').write_bytes(b'bad')"
   function FixtureHashes { Get-ChildItem $env:TOYBOX_TEST -File -Recurse | Get-FileHash | Sort-Object Path }
   $before = FixtureHashes
   explorer.exe $env:TOYBOX_TEST
   ```

3. With Explorer and the installed application at the same privilege level,
   physically drag Folder into Shelf. Observe the highlighted target; two files
   should appear, no placements. Drag Corner.stl onto the Table: one placement.
   Multi-select Copy.stl and bad.stl and drop on Shelf. Expect the malformed file
   to be identified, no duplicate asset and no Table changes. Verify the source
   path in Inspect and tag override after restart.
4. Place three scale references alongside Corner; confirm only Corner can be edited
   for manufacture. Save and reopen, export Corner outside the fixture directory,
   and verify 12 triangles at 12 × 10 × 10 mm. Run
   `Compare-Object $before (FixtureHashes) -Property Path,Hash`; no output is expected.
5. In a separate private run use copies of varied real terrain and dense meshes.
   Record source hashes before/after. Try a trench, doorway and emplacement with
   Guardsman, Space Marine and tank; inspect elevated seats and underside gaps,
   footprints, visibility, lock and undo. Cancel a long import, confirm previously
   completed files survive and progress stops, then retry. Log cold start, search,
   scroll stalls, peak memory, time to first thumbnail, dense edit/repair/join,
   Bambu profile and sliced result. Redact identifying paths and keep screenshots
   private. A profile that passes ordinary installed smoke still needs these checks.
