Iron Foundry Studio | Surface placement preview | Windows x64

Extract all four files to a new local NTFS folder (e.g. Downloads).
Open "Prepare Studio.cmd". It downloads the official 151 MiB Electron
runtime from GitHub, checks every file, then creates "Iron Foundry Studio"
beside this file. Once it says "Ready", open "Iron Foundry Studio.exe"
inside that folder when you want to use it. Keep its files together.

Requires Windows 10/11 x64, internet for preparation, and 600 MiB free.
Does not launch the app, modify an existing installation, create
shortcuts, or change security settings. If Windows blocks it, stop;
do not disable protections. The preview is not signed as a release.
The app works offline after preparation. The local workspace lives under
%APPDATA%\IronFoundryStudio-Ferrari-v1 and is not included.

Separate preview: your earlier Shelf and Table stay in the earlier app.
Start in this new one by importing STL files. Drag one from the Shelf and
drop onto a flat base to set it on top, without joining the two solids.
Keep your earlier folder and originals. This build does not update them.
Dense joins are not enabled. Check every new file in your slicer.

Build receipt: @@PAYLOAD_COUNT@@ files, canonical payload SHA-256
@@PAYLOAD_SHA@@
