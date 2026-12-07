@echo off
setlocal enabledelayedexpansion

set "APP_DIR=%~dp0.."
set "DATA_DIR=%LOCALAPPDATA%\ExnessMT5Trader"
set "LOG_DIR=%DATA_DIR%\logs"
set "TOKEN_FILE=%DATA_DIR%\bridge.token"
set "MT5_BRIDGE_PORT=18765"
set "DESKTOP_HOST=127.0.0.1"
set "PORT=3000"

if not exist "%DATA_DIR%" mkdir "%DATA_DIR%"
if not exist "%LOG_DIR%" mkdir "%LOG_DIR%"

REM Check whether MetaTrader 5 is installed on this PC
set "MT5_FOUND=0"
if exist "%ProgramFiles%\MetaTrader 5 EXNESS\terminal64.exe" set "MT5_FOUND=1"
if exist "%ProgramFiles%\Exness\MetaTrader 5\terminal64.exe" set "MT5_FOUND=1"
if exist "%ProgramFiles%\MetaTrader 5\terminal64.exe" set "MT5_FOUND=1"
if "%MT5_FOUND%"=="0" (
  echo [WARNING] Exness MetaTrader 5 ^(terminal64.exe^) was not detected in Program Files.
  echo Please install Exness MetaTrader 5 and sign into your DEMO or REAL account before trading.
)

REM Load user configuration if present (without overwriting existing user choices)
if exist "%DATA_DIR%\bridge.env" (
  for /f "usebackq tokens=1,* delims==" %%A in ("%DATA_DIR%\bridge.env") do (
    set "LINE=%%A"
    if not "!LINE:~0,1!"=="#" (
      if not "%%A"=="" set "%%A=%%B"
    )
  )
)

REM Verify bridge executable exists
if not exist "%APP_DIR%\bridge\ExnessMT5Bridge.exe" (
  echo [ERROR] ExnessMT5Bridge.exe was not found at "%APP_DIR%\bridge\ExnessMT5Bridge.exe".
  echo Reinstall Exness MT5 Trader using ExnessTrader-Setup-1.0.0.exe.
  pause
  exit /b 1
)

REM 1. Start the Python MT5 Bridge first on 127.0.0.1:%MT5_BRIDGE_PORT%
echo Starting Exness MT5 Bridge on 127.0.0.1:%MT5_BRIDGE_PORT%...
start "ExnessMT5Bridge" /B "%APP_DIR%\bridge\ExnessMT5Bridge.exe"

REM 2. Wait until the authenticated health/status check succeeds
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$port = '%MT5_BRIDGE_PORT%';" ^
  "$tokenFile = '%TOKEN_FILE%';" ^
  "$ready = $false;" ^
  "for ($i = 0; $i -lt 20; $i++) {" ^
  "  if (Test-Path $tokenFile) {" ^
  "    $tok = (Get-Content -Raw $tokenFile).Trim();" ^
  "    if ($tok) {" ^
  "      try {" ^
  "        $resp = Invoke-RestMethod -Uri \"http://127.0.0.1:$port/api/mt5/status\" -Headers @{ Authorization = \"Bearer $tok\" } -TimeoutSec 2;" ^
  "        if ($resp.bridge_running -eq $true) { $ready = $true; break }" ^
  "      } catch {}" ^
  "    }" ^
  "  }" ^
  "  Start-Sleep -Seconds 1;" ^
  "}" ^
  "if (-not $ready) { exit 1 }"

if errorlevel 1 (
  echo [ERROR] Exness MT5 Bridge failed its authenticated health check on 127.0.0.1:%MT5_BRIDGE_PORT%.
  echo Inspect "%LOG_DIR%\mt5_bridge.log" and ensure port %MT5_BRIDGE_PORT% is free.
  taskkill /F /IM ExnessMT5Bridge.exe >nul 2>&1
  pause
  exit /b 1
)

echo Authenticated bridge check succeeded. Starting Express dashboard server on http://127.0.0.1:%PORT%...

REM 3. Start the local Express Dashboard server
pushd "%APP_DIR%"
if exist "%APP_DIR%\runtime\node.exe" (
  start "ExnessMT5TraderServer" /B "%APP_DIR%\runtime\node.exe" "%APP_DIR%\server.cjs" >> "%LOG_DIR%\dashboard.log" 2>&1
) else (
  where node >nul 2>&1
  if errorlevel 1 (
    echo [ERROR] Node.js runtime was not found in "%APP_DIR%\runtime\node.exe" or PATH.
    popd
    pause
    exit /b 1
  )
  start "ExnessMT5TraderServer" /B cmd /c "node "%APP_DIR%\server.cjs" >> "%LOG_DIR%\dashboard.log" 2>&1"
)
popd

REM 4. Wait until dashboard HTTP endpoint responds, then open browser
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ok = $false;" ^
  "for ($i = 0; $i -lt 15; $i++) {" ^
  "  try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:%PORT%/' -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { $ok = $true; break } } catch {}" ^
  "  Start-Sleep -Seconds 1;" ^
  "}" ^
  "if (-not $ok) { exit 1 }"

if errorlevel 1 (
  echo [ERROR] Dashboard server failed to start on http://127.0.0.1:%PORT%.
  echo Inspect "%LOG_DIR%\dashboard.log" for details.
  pause
  exit /b 1
)

start "" "http://127.0.0.1:%PORT%"
exit /b 0
