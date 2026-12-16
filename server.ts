import express from 'express';
import { execFile } from 'child_process';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import {
  getSettingsFilePath,
  loadPersistedSettings,
  savePersistedSettings,
} from './src/server/settingsStore';
import { sharedDerivEngine } from './src/server/derivEngine';
import { redactDerivSecrets } from './src/server/derivTokenStore';

const app = express();
const PORT = Number(process.env.PORT || 3000);
const HOST =
  process.env.MOBILE_LAN_ACCESS === '1'
    ? '0.0.0.0'
    : process.env.DESKTOP_HOST || '127.0.0.1';
const BRIDGE_PORT = Number(process.env.MT5_BRIDGE_PORT || 18765);
const BRIDGE_ORIGIN = `http://127.0.0.1:${BRIDGE_PORT}`;

const ALLOWED_BRIDGE_PATHS = new Set([
  '/health',
  '/api/mt5/status',
  '/api/mt5/terminals',
  '/api/mt5/terminal',
  '/api/mt5/account',
  '/api/mt5/symbols',
  '/api/mt5/candles',
  '/api/mt5/positions',
  '/api/mt5/history',
  '/api/mt5/order',
  '/api/mt5/position/modify',
  '/api/mt5/position/close',
]);

const LOG_DIR = process.env.LOCALAPPDATA
  ? path.join(process.env.LOCALAPPDATA, 'ExnessMT5Trader', 'logs')
  : path.join(os.homedir(), '.exness_mt5_trader', 'logs');
const LOG_FILE = path.join(LOG_DIR, 'dashboard.log');

function writeLog(level: 'INFO' | 'WARN' | 'ERROR', message: string): void {
  const line = `${new Date().toISOString()} [${level}] ${message}`;
  if (level === 'ERROR') {
    console.error(line);
  } else {
    console.log(line);
  }
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    fs.appendFileSync(LOG_FILE, `${line}\n`, 'utf8');
  } catch {
    // Ignore file-logging errors if directory is read-only
  }
}

function resolveAppRoot(): string {
  const candidates: string[] = [];
  if (process.env.APP_DIR && process.env.APP_DIR.trim()) {
    candidates.push(path.resolve(process.env.APP_DIR.trim()));
  }
  if (typeof __dirname === 'string' && __dirname) {
    candidates.push(__dirname);
  }
  if (process.argv[1]) {
    candidates.push(path.dirname(path.resolve(process.argv[1])));
  }
  candidates.push(process.cwd());

  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, 'dist', 'index.html'))) {
      return candidate;
    }
  }
  return candidates[0] || process.cwd();
}

function readLocalBridgeToken(): string {
  if (process.env.MT5_BRIDGE_TOKEN) {
    return process.env.MT5_BRIDGE_TOKEN.trim();
  }
  const candidates = [
    process.env.EXNESS_DATA_DIR?.trim()
      ? path.join(path.resolve(process.env.EXNESS_DATA_DIR.trim()), 'bridge.token')
      : '',
    process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, 'ExnessMT5Trader', 'bridge.token')
      : '',
    path.join(os.homedir(), '.exness_mt5_trader', 'bridge.token'),
  ].filter(Boolean);

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        const token = fs.readFileSync(candidate, 'utf8').trim();
        if (token) return token;
      }
    } catch {
      // ignore unreadable token path
    }
  }
  return '';
}

const appRoot = resolveAppRoot();
const distDir = path.join(appRoot, 'dist');
const indexHtmlPath = path.join(distDir, 'index.html');
const distReady = fs.existsSync(indexHtmlPath);

app.use(express.json({ limit: '1mb' }));

// Allow mobile browsers and Capacitor Android WebView origins to access /api/* cleanly
app.use((req, res, next) => {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
  const isAllowedMobileOrigin =
    origin === 'capacitor://localhost' ||
    origin === 'http://localhost' ||
    origin === 'https://localhost' ||
    /^https?:\/\/(127\.0\.0\.1|localhost|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/i.test(
      origin
    );
  if (isAllowedMobileOrigin && origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Accept');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

function getLocalLanUrls(): string[] {
  const urls: string[] = [];
  try {
    const nets = os.networkInterfaces();
    for (const entries of Object.values(nets)) {
      if (!entries) continue;
      for (const info of entries) {
        if (info.family === 'IPv4' && !info.internal && info.address) {
          urls.push(`http://${info.address}:${PORT}`);
        }
      }
    }
  } catch {
    // ignore network interface lookup failures
  }
  return urls;
}

function findPackagedApkPath(): string | null {
  const candidates = [
    path.join(appRoot, 'dist-installer', 'MT5-Multi-Broker-Trader-1.0.0.apk'),
    path.join(appRoot, 'public', 'downloads', 'MT5-Multi-Broker-Trader-1.0.0.apk'),
    path.join(process.cwd(), 'dist-installer', 'MT5-Multi-Broker-Trader-1.0.0.apk'),
  ];
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // ignore stat failure
    }
  }
  return null;
}

// Local dashboard server readiness endpoint (port 3000)
app.get('/health', (_req, res) => {
  res.status(distReady ? 200 : 503).json({
    ok: distReady,
    service: 'exness-mt5-trader-dashboard',
    host: HOST,
    port: PORT,
    bridgeOrigin: BRIDGE_ORIGIN,
    appRoot,
    distReady,
    settingsPath: getSettingsFilePath(),
  });
});

app.get('/api/mobile/info', (_req, res) => {
  const apkPath = findPackagedApkPath();
  let apkSizeBytes = 0;
  if (apkPath) {
    try {
      apkSizeBytes = fs.statSync(apkPath).size;
    } catch {
      apkSizeBytes = 0;
    }
  }
  res.status(200).json({
    ok: true,
    apkAvailable: Boolean(apkPath),
    apkFilename: 'MT5-Multi-Broker-Trader-1.0.0.apk',
    apkSizeBytes,
    apkDownloadUrl: apkPath ? '/api/mobile/download-apk' : null,
    androidProjectReady: fs.existsSync(path.join(appRoot, 'android', 'app', 'build.gradle')),
    lanUrls: getLocalLanUrls(),
    host: HOST,
    port: PORT,
  });
});

app.get('/api/mobile/download-apk', (_req, res) => {
  const apkPath = findPackagedApkPath();
  if (!apkPath) {
    res.status(404).json({
      ok: false,
      error:
        'Signed Android APK binary is not present on this host yet. Run the "Build Android APK" GitHub Actions workflow or npm run android:apk on an Android SDK machine to generate MT5-Multi-Broker-Trader-1.0.0.apk.',
    });
    return;
  }
  res.setHeader('Content-Type', 'application/vnd.android.package-archive');
  res.setHeader('Content-Disposition', 'attachment; filename="MT5-Multi-Broker-Trader-1.0.0.apk"');
  res.sendFile(apkPath);
});

// Persistent user settings stored in %LOCALAPPDATA%\ExnessMT5Trader\settings.json
app.get('/api/settings', (_req, res) => {
  try {
    const loaded = loadPersistedSettings();
    if (loaded.warnings.length > 0) {
      writeLog('WARN', `Settings load warnings: ${loaded.warnings.join('; ')}`);
    }
    res.status(200).json({ ok: true, ...loaded });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to load settings';
    writeLog('ERROR', `GET /api/settings failed: ${message}`);
    res.status(500).json({ ok: false, error: message });
  }
});

const handleSaveSettingsRequest = (req: express.Request, res: express.Response) => {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      res.status(400).json({ ok: false, error: 'Settings payload must be a JSON object' });
      return;
    }
    const saved = savePersistedSettings(req.body);
    writeLog('INFO', `Saved settings to ${saved.settingsPath}`);
    res.status(200).json({ ok: true, ...saved });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to save settings';
    writeLog('ERROR', `Save /api/settings failed: ${message}`);
    const status = message.includes('Invalid ') || message.includes('must be') ? 400 : 500;
    res.status(status).json({ ok: false, error: message });
  }
};

app.put('/api/settings', handleSaveSettingsRequest);
app.post('/api/settings', handleSaveSettingsRequest);

// Native Windows file picker for selecting any broker's MetaTrader 5 terminal64.exe
app.post('/api/system/browse-terminal', (_req, res) => {
  if (process.platform !== 'win32') {
    res.status(200).json({ ok: true, canceled: true, unsupported: true });
    return;
  }
  const psScript = [
    'Add-Type -AssemblyName System.Windows.Forms;',
    '$dlg = New-Object System.Windows.Forms.OpenFileDialog;',
    '$dlg.Title = "Select MetaTrader 5 Terminal (terminal64.exe)";',
    '$dlg.Filter = "MetaTrader 5 Terminal (terminal64.exe)|terminal64.exe|Executable Files (*.exe)|*.exe";',
    '$dlg.CheckFileExists = $true;',
    'if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $dlg.FileName }',
  ].join(' ');

  execFile(
    'powershell.exe',
    ['-NoProfile', '-STA', '-Command', psScript],
    { timeout: 60000 },
    (err, stdout) => {
      if (err) {
        res.status(200).json({ ok: true, canceled: true, unsupported: true });
        return;
      }
      const picked = String(stdout || '').trim();
      if (!picked) {
        res.status(200).json({ ok: true, canceled: true });
        return;
      }
      res.status(200).json({ ok: true, canceled: false, path: picked });
    }
  );
});

// Authenticated local proxy strictly pinned to 127.0.0.1:<BRIDGE_PORT> and allowlisted endpoints
app.use('/api/bridge', async (req, res) => {
  const targetPath = req.path;
  if (!ALLOWED_BRIDGE_PATHS.has(targetPath)) {
    res.status(404).json({ error: `Bridge route not allowed: ${targetPath}` });
    return;
  }

  const queryIndex = req.originalUrl.indexOf('?');
  const querySuffix = queryIndex >= 0 ? req.originalUrl.slice(queryIndex) : '';
  const url = `${BRIDGE_ORIGIN}${targetPath}${querySuffix}`;
  const token = readLocalBridgeToken();

  try {
    const upstream = await fetch(url, {
      method: req.method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: req.method === 'POST' ? JSON.stringify(req.body ?? {}) : undefined,
    });
    const text = await upstream.text();
    res.status(upstream.status);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.send(text);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Local MT5 bridge unreachable';
    res.status(503).json({
      error: `Local MT5 Bridge is not running on ${BRIDGE_ORIGIN}: ${message}`,
    });
  }
});

// Independent Deriv Trading Engine API endpoints (server-held encrypted tokens & WebSocket)
app.get('/api/deriv/status', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.status(200).json({ ok: true, snapshot: sharedDerivEngine.getSnapshot() });
});

app.post('/api/deriv/connect', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const accountMode = body.accountMode === 'REAL' ? 'REAL' : 'DEMO';
    const appId = typeof body.appId === 'string' ? body.appId.trim().slice(0, 32) : undefined;
    const token = typeof body.token === 'string' ? body.token.trim() : undefined;
    const useStoredToken = body.useStoredToken !== false;
    const realConfirmed = body.realConfirmed === true;

    const snapshot = await sharedDerivEngine.connect({
      accountMode,
      appId,
      token,
      useStoredToken,
      realConfirmed,
    });
    writeLog(
      'INFO',
      `Deriv ${accountMode} account connected (${snapshot.account.loginid}, ${snapshot.account.currency})`
    );
    res.status(200).json({ ok: true, snapshot });
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Unable to connect Deriv account';
    const safeMsg = redactDerivSecrets(rawMsg, [
      typeof req.body?.token === 'string' ? req.body.token : '',
    ]);
    writeLog('WARN', `POST /api/deriv/connect rejected: ${safeMsg}`);
    res.status(400).json({ ok: false, error: safeMsg });
  }
});

app.post('/api/deriv/disconnect', (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const clearToken = body.clearToken === true;
  const accountMode =
    body.accountMode === 'REAL' || body.accountMode === 'DEMO' ? body.accountMode : undefined;
  const snapshot = sharedDerivEngine.disconnect({ clearToken, accountMode });
  res.status(200).json({ ok: true, snapshot });
});

app.post('/api/deriv/config', (req, res) => {
  const cfg = req.body?.config;
  if (cfg && typeof cfg === 'object') {
    sharedDerivEngine.updateConfig(cfg);
  }
  res.status(200).json({ ok: true, snapshot: sharedDerivEngine.getSnapshot() });
});

app.post('/api/deriv/assets', async (req, res) => {
  const appId = typeof req.body?.appId === 'string' ? req.body.appId : undefined;
  const result = await sharedDerivEngine.fetchVolatilityAssets(appId);
  res.status(200).json({ ok: true, ...result });
});

app.post('/api/deriv/verify-contract', async (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const symbol = typeof body.symbol === 'string' ? body.symbol.trim() : 'R_100';
  const tradeType = body.tradeType === 'OPTIONS' ? 'OPTIONS' : 'ACCUMULATORS';
  const growthRate =
    typeof body.growthRate === 'number' && Number.isFinite(body.growthRate)
      ? body.growthRate
      : undefined;
  const appId = typeof body.appId === 'string' ? body.appId : undefined;
  const result = await sharedDerivEngine.verifyContractAvailability({
    symbol,
    tradeType,
    growthRate: growthRate as any,
    appId,
  });
  res.status(200).json({ ok: true, result });
});

app.post('/api/deriv/proposal', async (req, res) => {
  try {
    const quote = await sharedDerivEngine.requestProposal(req.body?.config);
    res.status(200).json({ ok: true, quote, snapshot: sharedDerivEngine.getSnapshot() });
  } catch (err) {
    const safeMsg = redactDerivSecrets(
      err instanceof Error ? err.message : 'Proposal request failed'
    );
    res.status(400).json({ ok: false, error: safeMsg });
  }
});

app.post('/api/deriv/bot/start', async (req, res) => {
  try {
    const cfg = req.body?.config;
    if (!cfg || typeof cfg !== 'object') {
      res.status(400).json({ ok: false, error: 'Missing Deriv bot configuration' });
      return;
    }
    const snapshot = await sharedDerivEngine.startBot(cfg);
    res.status(200).json({ ok: true, snapshot });
  } catch (err) {
    const safeMsg = redactDerivSecrets(
      err instanceof Error ? err.message : 'Unable to start Deriv bot'
    );
    writeLog('WARN', `POST /api/deriv/bot/start rejected: ${safeMsg}`);
    res.status(400).json({ ok: false, error: safeMsg });
  }
});

app.post('/api/deriv/bot/stop', (req, res) => {
  const reason =
    typeof req.body?.reason === 'string' && req.body.reason.trim()
      ? req.body.reason.trim()
      : 'Stopped by user';
  const snapshot = sharedDerivEngine.stopBot(reason);
  res.status(200).json({ ok: true, snapshot });
});

app.post('/api/deriv/bot/reset', (_req, res) => {
  try {
    const snapshot = sharedDerivEngine.resetSession();
    res.status(200).json({ ok: true, snapshot });
  } catch (err) {
    const safeMsg = redactDerivSecrets(
      err instanceof Error ? err.message : 'Unable to reset Deriv session'
    );
    res.status(400).json({ ok: false, error: safeMsg });
  }
});

app.post('/api/deriv/contract/sell', async (req, res) => {
  try {
    const contractId = Number(req.body?.contractId);
    if (!Number.isFinite(contractId) || contractId <= 0) {
      res.status(400).json({ ok: false, error: 'Invalid Deriv contractId' });
      return;
    }
    const result = await sharedDerivEngine.sellContract(contractId);
    res.status(200).json({ ok: true, ...result, snapshot: sharedDerivEngine.getSnapshot() });
  } catch (err) {
    const safeMsg = redactDerivSecrets(
      err instanceof Error ? err.message : 'Unable to sell Deriv contract'
    );
    res.status(400).json({ ok: false, error: safeMsg });
  }
});

app.post('/api/deriv/sync', async (_req, res) => {
  try {
    const snapshot = await sharedDerivEngine.syncAll();
    res.status(200).json({ ok: true, snapshot });
  } catch (err) {
    const safeMsg = redactDerivSecrets(
      err instanceof Error ? err.message : 'Unable to sync Deriv account'
    );
    res.status(400).json({ ok: false, error: safeMsg });
  }
});

const isDevViteMode = process.argv.includes('--dev');

async function startServer(): Promise<void> {
  const httpServer = http.createServer(app);

  if (isDevViteMode) {
    // Non-literal specifier ensures esbuild production bundle (server.cjs) does not bundle vite
    const vitePkg = 'vite';
    const { createServer } = (await import(vitePkg)) as {
      createServer: (opts: any) => Promise<{ middlewares: express.RequestHandler }>;
    };
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const hmrOption = disableHmr ? false : { server: httpServer };
    const vite = await createServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: hmrOption,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (distReady) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(indexHtmlPath);
    });
  } else {
    writeLog(
      'ERROR',
      `Frontend bundle missing at ${indexHtmlPath} (appRoot=${appRoot}, cwd=${process.cwd()})`
    );
    app.get('*', (_req, res) => {
      res
        .status(500)
        .send(
          `MT5 Trader frontend assets were not found at "${distDir}". Reinstall the application or verify the dist directory.`
        );
    });
  }

  const listenHost = isDevViteMode ? '0.0.0.0' : HOST;
  httpServer.listen(PORT, listenHost, () => {
    writeLog(
      'INFO',
      `MT5 Multi-Broker Trader UI listening on http://${listenHost}:${PORT} (bridge=${BRIDGE_ORIGIN}, appRoot=${appRoot}, distReady=${distReady}, devVite=${isDevViteMode})`
    );
  });

  httpServer.on('error', (err: NodeJS.ErrnoException) => {
    writeLog(
      'ERROR',
      `Failed to bind desktop server on http://${listenHost}:${PORT}: ${err.code || 'ERR'} ${err.message}`
    );
    process.exit(1);
  });

  const shutdown = (signal: string) => {
    writeLog('INFO', `Received ${signal}; closing Deriv engine and HTTP server`);
    try {
      sharedDerivEngine.destroy();
    } catch {
      // ignore teardown errors
    }
    httpServer.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 2000).unref();
  };

  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
}

process.on('uncaughtException', (err) => {
  writeLog('ERROR', `Uncaught exception: ${err.stack || err.message}`);
  process.exit(1);
});

process.on('unhandledRejection', (reason) => {
  writeLog('ERROR', `Unhandled rejection: ${String(reason)}`);
});

void startServer();
