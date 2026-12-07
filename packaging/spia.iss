; Inno Setup script: installs the PyInstaller folder dist\SPIA for the current user.
; Build with scripts/build-installer.ps1 (needs Inno Setup 6: winget install JRSoftware.InnoSetup).
#define AppVersion GetEnv("SPIA_VERSION")
#if AppVersion == ""
  #define AppVersion "0.1.0"
#endif

[Setup]
AppId={{6AC43CAD-A906-4368-9D1C-126775A2AA9F}
AppName=SPIA
AppVersion={#AppVersion}
AppPublisher=Indoitu Iulian (UTM)
DefaultDirName={localappdata}\Programs\SPIA
DefaultGroupName=SPIA
PrivilegesRequired=lowest
OutputDir=..\dist\installer
OutputBaseFilename=SPIA-{#AppVersion}-setup
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
UninstallDisplayName=SPIA

[Languages]
Name: "ro"; MessagesFile: "compiler:Languages\Romanian.isl"
Name: "en"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "..\dist\SPIA\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion

[Icons]
Name: "{group}\SPIA"; Filename: "{app}\SPIA.exe"
Name: "{group}\{cm:UninstallProgram,SPIA}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\SPIA"; Filename: "{app}\SPIA.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\SPIA.exe"; Description: "{cm:LaunchProgram,SPIA}"; Flags: nowait postinstall skipifsilent

; The user's data (%LOCALAPPDATA%\SPIA: history, audit log, policies, S2 model) is kept on
; uninstall on purpose: the audit log is evidence (RNF13) and must not vanish silently.
