; Per-user installation. The only input is a freshly verified portable payload;
; no profile, imported models, test drivers or network bootstrapper.
[Setup]
AppId=IronFoundryStudio.x64
AppName=Iron Foundry Studio
AppVersion=0.2.1
AppPublisher=Iron Foundry Studio
VersionInfoVersion=0.2.1.0
VersionInfoDescription=Iron Foundry Studio Setup (x64)
DefaultDirName={localappdata}\Programs\Iron Foundry Studio
UsePreviousAppDir=no
DisableDirPage=yes
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputBaseFilename=Iron-Foundry-Studio-Setup-x64
WizardStyle=modern
Compression=lzma2/fast
SolidCompression=yes
UninstallDisplayName=Iron Foundry Studio
UninstallDisplayIcon={app}\Iron Foundry Studio.exe
CloseApplications=no
RestartApplications=no

[Tasks]
Name: "desktopicon"; Description: "Create a &desktop shortcut"; GroupDescription: "Shortcuts:"

[Files]
Source: "{#Payload}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs

[Icons]
Name: "{userprograms}\Iron Foundry Studio"; Filename: "{app}\Iron Foundry Studio.exe"; WorkingDir: "{app}"
Name: "{userdesktop}\Iron Foundry Studio"; Filename: "{app}\Iron Foundry Studio.exe"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\Iron Foundry Studio.exe"; WorkingDir: "{app}"; Description: "Open Iron Foundry Studio"; Flags: nowait postinstall skipifsilent

[Code]
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Target: String;
begin
  Target := ExpandConstant('{localappdata}\Programs\Iron Foundry Studio');
  Result := '';
  if CompareText(ExpandConstant('{app}'), Target) <> 0 then
    Result := 'This setup uses a fixed per-user directory.'
  else if DirExists(Target) or FileExists(Target) then
    Result := 'Iron Foundry Studio already has a folder here. Uninstall the previous Studio installation or move the existing folder first. No files were replaced.'
  else if FileExists(ExpandConstant('{userprograms}\Iron Foundry Studio.lnk')) or
          (WizardIsTaskSelected('desktopicon') and FileExists(ExpandConstant('{userdesktop}\Iron Foundry Studio.lnk'))) then
    Result := 'An Iron Foundry Studio shortcut already exists. Rename the previous shortcut before continuing, or clear the desktop shortcut option if applicable.';
end;
