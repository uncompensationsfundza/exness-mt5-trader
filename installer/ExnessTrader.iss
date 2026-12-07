; Exness MT5 Trader - Windows x64 Standalone Installer (Inno Setup 6)
#define MyAppName "Exness MT5 Trader"
#define MyAppVersion "1.0.0"
#define MyAppPublisher "Exness MT5 Trader"
#define MyAppExeName "scripts\start-trader.bat"

[Setup]
AppId={{8F9C3F1E-2C4B-4E19-9D7D-5B68C148A101}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={autopf}\Exness MT5 Trader
DefaultGroupName={#MyAppName}
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
DisableProgramGroupPage=yes
OutputDir=..\dist-installer
OutputBaseFilename=ExnessTrader-Setup-1.0.0
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
PrivilegesRequired=admin
UninstallDisplayName={#MyAppName}

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
; Packaged Python MT5 Bridge executable
Source: "..\bridge\dist\ExnessMT5Bridge.exe"; DestDir: "{app}\bridge"; Flags: ignoreversion
; Built Dashboard frontend assets
Source: "..\dist\*"; DestDir: "{app}\dist"; Flags: ignoreversion recursesubdirs createallsubdirs
; Bundled standalone desktop Express proxy server & portable Node runtime
Source: "..\dist-server\server.cjs"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\package.json"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\runtime\*"; DestDir: "{app}\runtime"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\scripts\start-trader.bat"; DestDir: "{app}\scripts"; Flags: ignoreversion
Source: "..\scripts\launch-trader.ps1"; DestDir: "{app}\scripts"; Flags: ignoreversion
Source: "..\scripts\stop-trader.bat"; DestDir: "{app}\scripts"; Flags: ignoreversion
; Configuration template (never overwrite existing user settings)
Source: "..\config\bridge.env.example"; DestDir: "{localappdata}\ExnessMT5Trader"; DestName: "bridge.env"; Flags: onlyifdoesntexist uninsneveruninstall

[Dirs]
Name: "{localappdata}\ExnessMT5Trader\logs"; Flags: uninsneveruninstall

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"
Name: "{group}\Stop {#MyAppName}"; Filename: "{app}\scripts\stop-trader.bat"
Name: "{group}\{cm:UninstallProgram,{#MyAppName}}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent shellexec

[UninstallRun]
Filename: "{app}\scripts\stop-trader.bat"; Flags: runhidden; RunOnceId: "StopExnessTrader"

[Code]
function IsMT5Installed(): Boolean;
var
  pf64: String;
  pf32: String;
  localProg: String;
begin
  pf64 := ExpandConstant('{pf64}');
  pf32 := ExpandConstant('{pf32}');
  localProg := ExpandConstant('{localappdata}\Programs');
  Result :=
    FileExists(pf64 + '\MetaTrader 5 EXNESS\terminal64.exe') or
    FileExists(pf64 + '\Exness\MetaTrader 5\terminal64.exe') or
    FileExists(pf64 + '\Exness MetaTrader 5\terminal64.exe') or
    FileExists(pf64 + '\MetaTrader 5\terminal64.exe') or
    FileExists(pf32 + '\MetaTrader 5 EXNESS\terminal64.exe') or
    FileExists(pf32 + '\Exness\MetaTrader 5\terminal64.exe') or
    FileExists(pf32 + '\Exness MetaTrader 5\terminal64.exe') or
    FileExists(pf32 + '\MetaTrader 5\terminal64.exe') or
    FileExists(localProg + '\MetaTrader 5 EXNESS\terminal64.exe') or
    FileExists(localProg + '\Exness\MetaTrader 5\terminal64.exe') or
    FileExists(localProg + '\Exness MetaTrader 5\terminal64.exe') or
    FileExists(localProg + '\MetaTrader 5\terminal64.exe') or
    RegKeyExists(HKCU, 'Software\MetaQuotes\Terminal');
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then
  begin
    if not IsMT5Installed() then
    begin
      MsgBox(
        'Exness MetaTrader 5 (terminal64.exe) was not detected on this computer.' + #13#10 + #13#10 +
        'Exness MT5 Trader does not bundle MetaTrader 5 or store account passwords.' + #13#10 +
        'To execute live or demo orders:' + #13#10 +
        '1. Download and install Exness MetaTrader 5 for Windows.' + #13#10 +
        '2. Sign into your Exness DEMO or REAL account in MT5.' + #13#10 +
        '3. Enable Algo Trading in MT5, then launch Exness MT5 Trader.',
        mbInformation, MB_OK
      );
    end;
  end;
end;
