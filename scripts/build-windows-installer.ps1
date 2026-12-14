# MT5 Multi-Broker Trader - Local Windows x64 Installer Build Script
# Generates dist-installer\ExnessTrader-Setup-1.0.0.exe (+ .sha256) on Windows 10/11 (x64)
# Prerequisites: Node.js 22+, Python 3.12+ (64-bit), Inno Setup 6

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = (Resolve-Path (Join-Path $ScriptDir "..")).Path
Set-Location $RepoRoot

Write-Host "=== 1/6 Installing Node dependencies ==="
npm install --legacy-peer-deps
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "=== 2/6 Installing Python MT5 bridge & PyInstaller dependencies ==="
python -m pip install --upgrade pip
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
python -m pip install --no-cache-dir -r bridge\requirements.txt
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "=== 3/6 Running TypeScript lint & automated test suites ==="
npm run lint
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
python -m unittest discover -s tests -v
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npx --no-install tsx --test `
  tests/test_automatic_recovery.ts `
  tests/test_equity_killswitch_and_sltp.ts `
  tests/test_fast_profit_protection.ts `
  tests/test_immediate_hedge.ts `
  tests/test_pivot_engulfing_strategy.ts `
  tests/test_settings_persistence.ts `
  tests/test_trend_pullback_strategy.ts `
  tests/test_universe_and_pivot_signals.ts
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "=== 4/6 Building dashboard frontend, Express server bundle, & staging portable Node runtime ==="
npm run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
.\node_modules\.bin\esbuild.cmd server.ts --bundle --platform=node --format=cjs --outfile=dist-server/server.cjs
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
node -c dist-server\server.cjs
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

New-Item -ItemType Directory -Force -Path runtime | Out-Null
$nodeExe = (Get-Command node).Source
Copy-Item -Path $nodeExe -Destination "runtime\node.exe" -Force

Write-Host "=== 5/6 Packaging Python MT5 Bridge (ExnessMT5Bridge.exe) ==="
Push-Location bridge
try {
    Remove-Item -Recurse -Force build, dist -ErrorAction SilentlyContinue
    pyinstaller --noconfirm --clean mt5_bridge.spec
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    if (-not (Test-Path "dist\ExnessMT5Bridge.exe")) {
        throw "ExnessMT5Bridge.exe was not generated"
    }
} finally {
    Pop-Location
}

Write-Host "=== 6/6 Compiling Windows x64 Installer (ExnessTrader-Setup-1.0.0.exe) ==="
$isccCandidates = @(
    "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
    "$env:ProgramFiles\Inno Setup 6\ISCC.exe"
)
$iscc = $isccCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) {
    throw "Inno Setup 6 compiler (ISCC.exe) not found. Install Inno Setup 6 first."
}
& $iscc "installer\ExnessTrader.iss"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$exePath = "dist-installer\ExnessTrader-Setup-1.0.0.exe"
if (-not (Test-Path $exePath)) {
    throw "Expected installer executable missing: $exePath"
}
$hash = (Get-FileHash $exePath -Algorithm SHA256).Hash
"$hash  ExnessTrader-Setup-1.0.0.exe" | Out-File -FilePath "dist-installer\ExnessTrader-Setup-1.0.0.exe.sha256" -Encoding ascii
$sizeBytes = (Get-Item $exePath).Length
Write-Host "Successfully built $exePath ($sizeBytes bytes, SHA256=$hash)"
