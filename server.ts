import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';

const app = express();
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.DESKTOP_HOST || '127.0.0.1';
const BRIDGE_PORT = Number(process.env.MT5_BRIDGE_PORT || 18765);
const BRIDGE_ORIGIN = `http://127.0.0.1:${BRIDGE_PORT}`;

const ALLOWED_BRIDGE_PATHS = new Set([
  '/health',
  '/api/mt5/status',
  '/api/mt5/account',
  '/api/mt5/symbols',
  '/api/mt5/candles',
  '/api/mt5/positions',
  '/api/mt5/history',
  '/api/mt5/order',
  '/api/mt5/position/modify',
  '/api/mt5/position/close',
]);

function readLocalBridgeToken(): string {
  if (process.env.MT5_BRIDGE_TOKEN) {
    return process.env.MT5_BRIDGE_TOKEN.trim();
  }
  const candidates = [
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

app.use(express.json({ limit: '1mb' }));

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
    res.send(text);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Local MT5 bridge unreachable';
    res.status(503).json({
      error: `Local MT5 Bridge is not running on ${BRIDGE_ORIGIN}: ${message}`,
    });
  }
});

// Serve built production frontend in packaged desktop mode
const distDir = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.listen(PORT, HOST, () => {
  console.log(`Exness MT5 Trader Desktop UI listening on http://${HOST}:${PORT}`);
});
