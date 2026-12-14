"""Stage only the disposable Windows synthetic live Studio qualification."""
import argparse
import hashlib
import importlib.util
import json
import shutil
from pathlib import Path

HERE = Path(__file__).resolve().parent
WIN_LAB = HERE.parent
STUDIO = HERE.parents[3]

def replace(text, needle, alternate):
    if text.count(needle) != 1:
        raise ValueError(f"Isolation baseline marker changed: {needle!r}")
    return text.replace(needle, alternate)

def overlay(work):
    work.mkdir()
    for name in ("tsconfig.json", "main.ts", "index.html", "vite.studio.config.ts"):
        shutil.copy2(STUDIO / name, work / name)
    for suffix in ("*.ts", "*.css"):
        for file in STUDIO.glob(suffix):
            shutil.copy2(file, work / file.name)
    shutil.copytree(STUDIO / "dense-kernel", work / "dense-kernel")
    # Preserve existing relative imports to src (workspace under experimental/).
    if work.parent != STUDIO.parent:
        raise ValueError("Build outside normal app paths, under experimental")
    shutil.copyfile(HERE / "studio-ui.ts", work / "studio-ui.ts")
    main = work / "main.ts"
    ui = "import {mountWindowsFixture} from './studio-ui';\n" + main.read_text(encoding="utf8")
    ui = replace(ui, " modes();\n}", " modes();windowsFixture();\n}")
    ui = replace(ui, "function friendly(", """
const windowsFixture=mountWindowsFixture(by('job'),()=>{
 const primary=selectedPiece(),other=scene.pieces.find(p=>p.id===select('other').value);
 const parts:[Piece,Piece]|null=select('kind').value==='join'&&primary&&other&&primary.id!==other.id?[primary,other]:null;
 return {revision,parts,busy:Boolean(active||applying||importAbort)};
});
function friendly(""")
    main.write_text(ui, encoding="utf8", newline="\n")

def entry(dest, dist):
    if not dest.parent.name.startswith("ifs-win-live-"):
        raise ValueError("Use a fresh isolated test root")
    spec = importlib.util.spec_from_file_location("unmodified_portable", STUDIO / "package" / "portable.py")
    portable = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(portable)
    originals = portable.assets(dist)
    base = (STUDIO / "package" / "main.cjs").read_text(encoding="utf8")
    if hashlib.sha256(base.encode()).hexdigest() != "3f1428383a8ab2c249acab45716fcf3298b0a5cb8512ce86e7906ccf7f461811":
        raise ValueError("Expected exact upstream shell")
    shell = replace(base, "let studio", """
const liveFixture = globalThis.__ifsWinStudioFixtureHarness
if (!liveFixture || process.platform !== 'win32' || process.arch !== 'x64')
  throw Error('Isolated Windows test harness required')
let studio""")
    shell = replace(shell, "webviewTag: false, spellcheck:", """
      preload: path.join(__dirname, 'native-test', 'studio-preload.cjs'),
      webviewTag: false, spellcheck:""")
    shell = replace(shell, "  await studio.loadURL(entry)", """
  liveFixture.adapter = require('./native-test/live-host.cjs').attach({
    stage:liveFixture.stage,window:studio,ipcMain:require('electron').ipcMain,entry,
    observeTransport:liveFixture.observe,
    choose:() => dialog.showSaveDialog(studio,{
      title:'Save fixed synthetic working copy', defaultPath:liveFixture.destination,
      filters:[{name:'STL',extensions:['stl']}],
    }),
  })
  liveFixture.destination=liveFixture.adapter.destination
  await studio.loadURL(entry)""")
    dest.mkdir()
    lab = dest / "native-test"
    lab.mkdir()
    shutil.copytree(dist,dest / "dist")
    (dest / "manifest.json").write_text(json.dumps(originals),encoding="utf8")
    (dest / "main.cjs").write_text(shell,encoding="utf8",newline="\n")
    for file in ("studio-preload.cjs","live-host.cjs","exercise.cjs"):
        shutil.copyfile(HERE / file,lab / file)
    for file in ("host-result.cjs","synthetic_pair.cjs","guarded_ntfs_commit.py","ntfs_handle_test_backend.py"):
        shutil.copyfile(WIN_LAB / file,lab / file)
    source = (WIN_LAB / "launch.cjs").read_text(encoding="utf8")
    header = "function run(stage) {\n"
    if source.count(header) != 1 or source.count("  app.on('before-quit',event=>{") != 1:
        raise ValueError("Unexpected native control anchors")
    engine = source.split(header,1)[1].split("  app.on('before-quit',event=>{",1)[0]
    first = engine.index("  app.setPath('userData',profile)")
    last = engine.index("  let child, state='ready'")
    engine = engine[:first] + engine[last:]
    (lab / "engine.cjs").write_text("""'use strict'
const {auditOpen}=require('./host-result.cjs')
module.exports=function make(stage,entry){
""" + engine + """
  return {activeJob,expected,
    destination:path.join(saveOut,'Synthetic working copy.stl'),
    guards:[job,saveGuard,saveOut],
    async run(bound){
      gate=bound;
      bridge.start()
      for(const [slot,{bytes}] of approved)bridge.append(slot,0,bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength))
      return bridge.execute()
    },
    async save(wc,frame){
      return gate.consume((receipt,check)=>commitAuditedCopy(wc,frame,receipt,check))
    },
    stop:bridge.stop,close,
    timing(){return {guardPeakCommitBytes:peak}}
  }
}
""", encoding="utf8", newline="\n")

if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("op",choices=("overlay","stage"))
    p.add_argument("destination",type=Path)
    p.add_argument("dist",nargs="?",type=Path)
    a=p.parse_args()
    if a.op=="overlay":
        overlay(a.destination.resolve())
    else:
        entry(a.destination.resolve(),a.dist.resolve())
