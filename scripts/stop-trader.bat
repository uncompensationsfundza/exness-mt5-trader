@echo off
echo Stopping Exness MT5 Trader services...
taskkill /F /IM ExnessMT5Bridge.exe >nul 2>&1
for /f "tokens=5" %%P in ('netstat -ano ^| findstr ":3000 " ^| findstr "LISTENING"') do (
  taskkill /F /PID %%P >nul 2>&1
)
echo Exness MT5 Trader stopped.
exit /b 0
