# MT5 Multi-Broker Trader - Windows Startup Orchestrator
# Handles:
#   1. Saved/custom + universal multi-broker MT5 terminal64.exe detection & non-blocking launch
#   2. Single-instance bridge startup on 127.0.0.1:18765 + bounded authenticated check
#   3. Single-instance bundled Node.js dashboard server on 127.0.0.1:3000 + health wait
#   4. Opening http://127.0.0.1:3000 once in the default browser and logging diagnostics

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$AppDir = (Resolve-Path (Join-Path $ScriptDir "..")).Path
$DataDir = Join-Path $env:LOCALAPPDATA "ExnessMT5Trader"
$LogDir = Join-Path $DataDir "logs"
$StartupLog = Join-Path $LogDir "startup.log"
$BridgeLog = Join-Path $LogDir "mt5_bridge.log"
$DashboardLog = Join-Path $LogDir "dashboard.log"
$DashboardErrLog = Join-Path $LogDir "dashboard-stderr.log"
$TokenFile = Join-Path $DataDir "bridge.token"
$EnvFile = Join-Path $DataDir "bridge.env"
$SettingsFile = Join-Path $DataDir "settings.json"

New-Item -ItemType Directory -Force -Path $DataDir | Out-Null
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

function Write-StartupLog {
    param(
        [string]$Level,
        [string]$Message
    )
    $stamp = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
    $line = "$stamp [$Level] $Message"
    Write-Host $line
    try {
        Add-Content -Path $StartupLog -Value $line -Encoding UTF8
    } catch {
        # Best effort file logging
    }
}

function Show-LogTail {
    param(
        [string]$Path,
        [string]$Label
    )
    if (Test-Path $Path) {
        Write-Host "--- Last lines of $Label ($Path) ---"
        Get-Content -Path $Path -Tail 15 | ForEach-Object { Write-Host "  $_" }
    }
}

Write-StartupLog "INFO" "=========================================="
Write-StartupLog "INFO" "Starting MT5 Multi-Broker Trader from $AppDir"

# Load user overrides from %LOCALAPPDATA%\ExnessMT5Trader\bridge.env (excluding secrets)
$envSettings = @{
    "MT5_BRIDGE_HOST"   = "127.0.0.1"
    "MT5_BRIDGE_PORT"   = "18765"
    "DESKTOP_HOST"      = "127.0.0.1"
    "PORT"              = "3000"
    "MT5_TERMINAL_PATH" = ""
}

if (Test-Path $EnvFile) {
    foreach ($rawLine in (Get-Content -Path $EnvFile -Encoding UTF8)) {
        $line = $rawLine.Trim()
        if (-not $line -or $line.StartsWith("#")) { continue }
        $idx = $line.IndexOf("=")
        if ($idx -le 0) { continue }
        $key = $line.Substring(0, $idx).Trim()
        $val = $line.Substring($idx + 1).Trim().Trim('"').Trim("'")
        if ($key -and $val -ne "") {
            $envSettings[$key] = $val
        }
    }
}

$BridgePort = 18765
if ($envSettings["MT5_BRIDGE_PORT"] -match "^\d+$") {
    $BridgePort = [int]$envSettings["MT5_BRIDGE_PORT"]
}
$DashboardHost = "127.0.0.1"
if ($envSettings["DESKTOP_HOST"]) {
    $DashboardHost = $envSettings["DESKTOP_HOST"]
}
$DashboardPort = 3000
if ($envSettings["PORT"] -match "^\d+$") {
    $DashboardPort = [int]$envSettings["PORT"]
}
$CustomMt5Path = $envSettings["MT5_TERMINAL_PATH"]
if (-not $CustomMt5Path -and $env:MT5_TERMINAL_PATH) {
    $CustomMt5Path = $env:MT5_TERMINAL_PATH.Trim()
}
if (-not $CustomMt5Path -and (Test-Path $SettingsFile)) {
    try {
        $savedCfg = Get-Content -Raw $SettingsFile -Encoding UTF8 | ConvertFrom-Json
        if ($savedCfg -and $savedCfg.mt5TerminalPath) {
            $CustomMt5Path = [string]$savedCfg.mt5TerminalPath
        }
    } catch {
        # Ignore malformed settings file during startup probe
    }
}

# Export runtime environment variables for child processes
$env:APP_DIR = $AppDir
$env:MT5_BRIDGE_HOST = "127.0.0.1"
$env:MT5_BRIDGE_PORT = "$BridgePort"
$env:DESKTOP_HOST = $DashboardHost
$env:PORT = "$DashboardPort"
if ($CustomMt5Path) {
    $env:MT5_TERMINAL_PATH = $CustomMt5Path
}

function Find-MT5TerminalExe {
    param([string]$CustomPath)

    $candidates = New-Object System.Collections.Generic.List[string]

    if ($CustomPath) {
        $trimmed = $CustomPath.Trim().Trim('"')
        if ($trimmed) {
            if ($trimmed.ToLower().EndsWith(".exe")) {
                $candidates.Add($trimmed)
            } else {
                $candidates.Add((Join-Path $trimmed "terminal64.exe"))
            }
        }
    }

    # Check common broker installation folders across any MT5 broker
    $roots = @(
        $env:ProgramFiles,
        ${env:ProgramFiles(x86)},
        (Join-Path $env:LOCALAPPDATA "Programs")
    ) | Where-Object { $_ -and (Test-Path $_) }

    $subFolders = @(
        "MetaTrader 5",
        "MetaTrader 5 EXNESS",
        "Exness\MetaTrader 5",
        "Exness MetaTrader 5",
        "MetaTrader 5 IC Markets",
        "IC Markets\MetaTrader 5",
        "Pepperstone MetaTrader 5",
        "XM Global MT5",
        "XM\MetaTrader 5",
        "Tickmill MT5 Terminal",
        "Tickmill\MetaTrader 5"
    )

    foreach ($root in $roots) {
        foreach ($sub in $subFolders) {
            $candidates.Add((Join-Path (Join-Path $root $sub) "terminal64.exe"))
        }
        # Scan 1st & 2nd level subdirectories under Program Files / LocalAppData\Programs
        try {
            Get-ChildItem -Path $root -Directory -ErrorAction SilentlyContinue | ForEach-Object {
                $candidates.Add((Join-Path $_.FullName "terminal64.exe"))
                Get-ChildItem -Path $_.FullName -Directory -ErrorAction SilentlyContinue | ForEach-Object {
                    $candidates.Add((Join-Path $_.FullName "terminal64.exe"))
                }
            }
        } catch {
            # Ignore permission errors while enumerating root folders
        }
    }

    # Check MetaQuotes Terminal origin.txt profiles in AppData\Roaming
    $mqDataRoot = Join-Path $env:APPDATA "MetaQuotes\Terminal"
    if (Test-Path $mqDataRoot) {
        try {
            Get-ChildItem -Path $mqDataRoot -Directory -ErrorAction SilentlyContinue | ForEach-Object {
                $originFile = Join-Path $_.FullName "origin.txt"
                if (Test-Path $originFile) {
                    $originDir = (Get-Content -Raw $originFile -ErrorAction SilentlyContinue)
                    if ($originDir) {
                        $originTrim = $originDir.Trim().Trim('"')
                        if ($originTrim) {
                            $candidates.Add((Join-Path $originTrim "terminal64.exe"))
                        }
                    }
                }
            }
        } catch {
            # Ignore origin.txt read errors
        }
    }

    # Check MetaQuotes Terminal registry entries
    if (Test-Path "HKCU:\Software\MetaQuotes\Terminal") {
        try {
            Get-ChildItem "HKCU:\Software\MetaQuotes\Terminal" -ErrorAction SilentlyContinue | ForEach-Object {
                $props = Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue
                foreach ($propName in @("InstallPath", "Path", "ExePath", "(default)")) {
                    $val = $props.$propName
                    if ($val -is [string] -and $val.Trim()) {
                        $p = $val.Trim().Trim('"')
                        if ($p.ToLower().EndsWith(".exe")) {
                            $candidates.Add($p)
                        } else {
                            $candidates.Add((Join-Path $p "terminal64.exe"))
                        }
                    }
                }
            }
        } catch {
            # Ignore registry read errors
        }
    }

    # Check Windows Uninstall registry keys for any MetaTrader 5 broker terminal
    foreach ($regRoot in @(
        "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*",
        "HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*",
        "HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*"
    )) {
        try {
            Get-ItemProperty $regRoot -ErrorAction SilentlyContinue | Where-Object {
                $_.DisplayName -match "MetaTrader 5|MetaQuotes|Exness|IC Markets|Pepperstone|XM|Tickmill|FTMO"
            } | ForEach-Object {
                if ($_.InstallLocation) {
                    $candidates.Add((Join-Path $_.InstallLocation.Trim().Trim('"') "terminal64.exe"))
                }
                if ($_.DisplayIcon) {
                    $iconPath = ($_.DisplayIcon -split ",")[0].Trim().Trim('"')
                    if ($iconPath.ToLower().EndsWith("terminal64.exe")) {
                        $candidates.Add($iconPath)
                    }
                }
            }
        } catch {
            # Ignore registry read errors
        }
    }

    foreach ($cand in $candidates) {
        if ($cand -and (Test-Path $cand -PathType Leaf)) {
            return $cand
        }
    }
    return $null
}

# 1. Detect and launch/attach MetaTrader 5 (non-blocking if absent)
$runningMt5 = Get-Process -Name "terminal64" -ErrorAction SilentlyContinue
if ($runningMt5) {
    Write-StartupLog "INFO" "Detected running MetaTrader 5 (terminal64.exe PID=$($runningMt5[0].Id))."
} else {
    $mt5Exe = Find-MT5TerminalExe -CustomPath $CustomMt5Path
    if ($mt5Exe) {
        Write-StartupLog "INFO" "Detected MetaTrader 5 at '$mt5Exe'. Launching terminal64.exe..."
        try {
            Start-Process -FilePath $mt5Exe -WorkingDirectory (Split-Path -Parent $mt5Exe) | Out-Null
            Start-Sleep -Seconds 2
        } catch {
            Write-StartupLog "WARN" "Could not launch terminal64.exe automatically: $($_.Exception.Message)"
        }
    } else {
        Write-StartupLog "WARN" "MetaTrader 5 (terminal64.exe) was not detected in Program Files, AppData, or Registry."
        Write-StartupLog "WARN" "Dashboard will still open in Simulated Preview. Install MT5 from your broker or choose terminal64.exe in the Broker Connection Wizard."
    }
}

function Test-BridgeAuthenticated {
    param(
        [int]$Port,
        [string]$TokFile
    )
    try {
        $health = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/health" -TimeoutSec 2
        if (-not $health.ok) { return $false }
    } catch {
        return $false
    }

    if (-not (Test-Path $TokFile)) { return $false }
    $tok = (Get-Content -Raw $TokFile -ErrorAction SilentlyContinue)
    if (-not $tok) { return $false }
    $tok = $tok.Trim()
    if (-not $tok) { return $false }

    try {
        $status = Invoke-RestMethod `
            -Uri "http://127.0.0.1:$Port/api/mt5/status" `
            -Headers @{ Authorization = "Bearer $tok" } `
            -TimeoutSec 2
        return [bool]$status.bridge_running
    } catch {
        return $false
    }
}

# 2. Start or reuse local MT5 Bridge on 127.0.0.1:$BridgePort
$BridgeExe = Join-Path (Join-Path $AppDir "bridge") "ExnessMT5Bridge.exe"
if (Test-BridgeAuthenticated -Port $BridgePort -TokFile $TokenFile) {
    Write-StartupLog "INFO" "MT5 Bridge is already healthy on 127.0.0.1:$BridgePort (reusing existing instance)."
} else {
    if (-not (Test-Path $BridgeExe)) {
        Write-StartupLog "ERROR" "ExnessMT5Bridge.exe was not found at '$BridgeExe'."
        Write-StartupLog "ERROR" "Reinstall MT5 Multi-Broker Trader using ExnessTrader-Setup-1.0.0.exe."
        exit 1
    }

    # Clean up stale unresponsive bridge processes if port 18765 is not answering
    $staleBridge = Get-Process -Name "ExnessMT5Bridge" -ErrorAction SilentlyContinue
    if ($staleBridge) {
        Write-StartupLog "WARN" "Found unresponsive ExnessMT5Bridge process; restarting cleanly..."
        $staleBridge | Stop-Process -Force -ErrorAction SilentlyContinue
        Start-Sleep -Milliseconds 500
    }

    Write-StartupLog "INFO" "Starting MT5 Bridge on 127.0.0.1:$BridgePort..."
    $bridgeProc = Start-Process `
        -FilePath $BridgeExe `
        -WorkingDirectory (Join-Path $AppDir "bridge") `
        -WindowStyle Hidden `
        -PassThru

    $bridgeReady = $false
    for ($i = 0; $i -lt 30; $i++) {
        if ($bridgeProc.HasExited) {
            Write-StartupLog "ERROR" "ExnessMT5Bridge.exe exited early with code $($bridgeProc.ExitCode)."
            Show-LogTail -Path $BridgeLog -Label "MT5 Bridge Log"
            exit 1
        }
        if (Test-BridgeAuthenticated -Port $BridgePort -TokFile $TokenFile) {
            $bridgeReady = $true
            break
        }
        Start-Sleep -Milliseconds 500
    }

    if (-not $bridgeReady) {
        Write-StartupLog "ERROR" "MT5 Bridge failed its authenticated health check on 127.0.0.1:$BridgePort within 15 seconds."
        Show-LogTail -Path $BridgeLog -Label "MT5 Bridge Log"
        try {
            if (-not $bridgeProc.HasExited) { $bridgeProc | Stop-Process -Force -ErrorAction SilentlyContinue }
        } catch {}
        exit 1
    }
    Write-StartupLog "INFO" "Authenticated MT5 Bridge health check succeeded on 127.0.0.1:$BridgePort."
}

function Test-DashboardReady {
    param(
        [string]$HostAddr,
        [int]$Port
    )
    try {
        $resp = Invoke-WebRequest -Uri "http://${HostAddr}:${Port}/health" -UseBasicParsing -TimeoutSec 2
        return ($resp.StatusCode -eq 200)
    } catch {
        return $false
    }
}

# 3. Start or reuse bundled Node.js Express Dashboard server on http://127.0.0.1:$DashboardPort
$DashboardUrl = "http://${DashboardHost}:${DashboardPort}"
if (Test-DashboardReady -HostAddr $DashboardHost -Port $DashboardPort) {
    Write-StartupLog "INFO" "Dashboard server is already running at $DashboardUrl (reusing existing instance)."
} else {
    $ServerEntry = Join-Path $AppDir "server.cjs"
    $DistIndex = Join-Path (Join-Path $AppDir "dist") "index.html"
    if (-not (Test-Path $ServerEntry)) {
        Write-StartupLog "ERROR" "Bundled server file not found at '$ServerEntry'."
        exit 1
    }
    if (-not (Test-Path $DistIndex)) {
        Write-StartupLog "ERROR" "Frontend build output not found at '$DistIndex'."
        exit 1
    }

    $BundledNode = Join-Path (Join-Path $AppDir "runtime") "node.exe"
    $NodeExe = $null
    if (Test-Path $BundledNode) {
        $NodeExe = $BundledNode
    } else {
        $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
        if ($nodeCmd) { $NodeExe = $nodeCmd.Source }
    }
    if (-not $NodeExe) {
        Write-StartupLog "ERROR" "Node.js runtime not found at '$BundledNode' or in system PATH."
        exit 1
    }

    Write-StartupLog "INFO" "Starting bundled dashboard server ($NodeExe) on $DashboardUrl..."
    $nodeProc = Start-Process `
        -FilePath $NodeExe `
        -ArgumentList @("`"$ServerEntry`"") `
        -WorkingDirectory $AppDir `
        -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $LogDir "dashboard-stdout.log") `
        -RedirectStandardError $DashboardErrLog `
        -PassThru

    $dashReady = $false
    for ($i = 0; $i -lt 30; $i++) {
        if ($nodeProc.HasExited) {
            Write-StartupLog "ERROR" "Dashboard server exited early with code $($nodeProc.ExitCode)."
            Show-LogTail -Path $DashboardLog -Label "Dashboard Log"
            Show-LogTail -Path $DashboardErrLog -Label "Dashboard Stderr Log"
            exit 1
        }
        if (Test-DashboardReady -HostAddr $DashboardHost -Port $DashboardPort) {
            $dashReady = $true
            break
        }
        Start-Sleep -Milliseconds 500
    }

    if (-not $dashReady) {
        Write-StartupLog "ERROR" "Dashboard server failed to respond with HTTP 200 on $DashboardUrl within 15 seconds."
        Show-LogTail -Path $DashboardLog -Label "Dashboard Log"
        Show-LogTail -Path $DashboardErrLog -Label "Dashboard Stderr Log"
        try {
            if (-not $nodeProc.HasExited) { $nodeProc | Stop-Process -Force -ErrorAction SilentlyContinue }
        } catch {}
        exit 1
    }
    Write-StartupLog "INFO" "Dashboard server is ready at $DashboardUrl."
}

# 4. Open Dashboard UI in default browser once
Write-StartupLog "INFO" "Opening dashboard in default browser: $DashboardUrl"
Start-Process $DashboardUrl | Out-Null
exit 0
