; MT5 Multi-Broker Trader - Windows x64 Standalone Installer (Inno Setup 6)
#define MyAppName "MT5 Multi-Broker Trader"
#define MyAppVersion "1.0.0"
#define MyAppPublisher "MT5 Multi-Broker Trader"
#define MyAppExeName "scripts\start-trader.bat"

[Setup]
AppId={{8F9C3F1E-2C4B-4E19-9D7D-5B68C148A101}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={autopf}\MT5 Multi-Broker Trader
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
; Packaged Python MT5 Bridge executable (includes bundled Python runtime & MetaTrader5/numpy libs)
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
; Configuration template (never overwrite existing user config or settings.json on upgrade)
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
Filename: "{app}\scripts\stop-trader.bat"; Flags: runhidden; RunOnceId: "StopMT5MultiBrokerTrader"

[Code]
function HasTerminal64InSubdirs(const RootDir: String; const Depth: Integer): Boolean;
var
  FindRec: TFindRec;
  SubDir: String;
begin
  Result := False;
  if (RootDir = '') or (not DirExists(RootDir)) then
    Exit;

  if FileExists(AddBackslash(RootDir) + 'terminal64.exe') then
  begin
    Result := True;
    Exit;
  end;

  if Depth <= 0 then
    Exit;

  if FindFirst(AddBackslash(RootDir) + '*', FindRec) then
  begin
    try
      repeat
        if (FindRec.Attributes and FILE_ATTRIBUTE_DIRECTORY) <> 0 then
        begin
          if (FindRec.Name <> '.') and (FindRec.Name <> '..') then
          begin
            SubDir := AddBackslash(RootDir) + FindRec.Name;
            if FileExists(AddBackslash(SubDir) + 'terminal64.exe') then
            begin
              Result := True;
              Exit;
            end;
            if (Depth > 1) and HasTerminal64InSubdirs(SubDir, Depth - 1) then
            begin
              Result := True;
              Exit;
            end;
          end;
        end;
      until not FindNext(FindRec);
    finally
      FindClose(FindRec);
    end;
  end;
end;

function IsMT5Installed(): Boolean;
var
  pf64: String;
  pf32: String;
  localProg: String;
  metaQuotesAppData: String;
begin
  pf64 := ExpandConstant('{pf64}');
  pf32 := ExpandConstant('{pf32}');
  localProg := ExpandConstant('{localappdata}\Programs');
  metaQuotesAppData := ExpandConstant('{userappdata}\MetaQuotes\Terminal');

  Result :=
    HasTerminal64InSubdirs(pf64, 2) or
    HasTerminal64InSubdirs(pf32, 2) or
    HasTerminal64InSubdirs(localProg, 2) or
    DirExists(metaQuotesAppData) or
    RegKeyExists(HKCU, 'Software\MetaQuotes\Terminal');
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then
  begin
    if not IsMT5Installed() then
    begin
      MsgBox(
        'No MetaTrader 5 terminal (terminal64.exe) was detected on this computer yet.' + #13#10 + #13#10 +
        'MT5 Multi-Broker Trader works with any MetaTrader 5 broker (Exness, IC Markets, Pepperstone, XM, Tickmill, etc.), and does not bundle MT5 or store broker passwords.' + #13#10 + #13#10 +
        'To enable live or demo order execution:' + #13#10 +
        '1. Install MetaTrader 5 for Windows from your preferred broker.' + #13#10 +
        '2. Log into your DEMO or REAL broker account in MetaTrader 5.' + #13#10 +
        '3. Enable Algo Trading in MetaTrader 5.' + #13#10 +
        '4. Open "Connect MT5 Broker" in this app to auto-detect or browse to terminal64.exe.' + #13#10 + #13#10 +
        'Note: Simulated Preview mode will still run right away without MT5.',
        mbInformation, MB_OK
      );
    end;
  end;
end;
