@echo off
setlocal
set "SCRIPT_DIR=%~dp0"
set "PS_SCRIPT=%SCRIPT_DIR%launch-trader.ps1"
set "MT5_BRIDGE_PORT=18765"
set "DESKTOP_HOST=127.0.0.1"
set "PORT=3000"

if not exist "%PS_SCRIPT%" (
  echo [ERROR] Launcher script not found: "%PS_SCRIPT%"
  pause
  exit /b 1
)

powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%PS_SCRIPT%"
if errorlevel 1 (
  echo.
  echo MT5 Multi-Broker Trader failed to start. Review logs in:
  echo   "%LOCALAPPDATA%\ExnessMT5Trader\logs"
  pause
  exit /b 1
)

exit /b 0
