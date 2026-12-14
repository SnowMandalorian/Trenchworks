Iron Foundry Studio | Workbench preview | Windows x64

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
Keep your earlier folder and original files. This build does not update them.

FIRST ASSEMBLY
  1. Import two STL files. Use "Place on Table" for the flat base.
  2. Drag the second piece from its Shelf card onto the top surface.
     The base and the new piece are still independent.
  3. Drag a piece across the model or off it to settle on a new surface.
     Hold Alt during a move to keep the height. Undo reverses a move.
  4. Drag empty space to orbit, or use "Flip view" to see underneath.
     The workbench and optional grid are visual aids, never STL geometry.
  5. Select the piece in the list, press F2 to name it, then Enter.
     Find the piece by name with the list filter.
  6. Projects > Save version keeps this arrangement on this computer.
     Saved versions refer to local Shelf models. They are not backups.

Inspect contact from multiple angles. A surface pick is not a full collision
test, especially on uneven or very detailed models. Dense joins are not
enabled. Check every new file in your slicer.

Build receipt: @@PAYLOAD_COUNT@@ files, canonical payload SHA-256
@@PAYLOAD_SHA@@
