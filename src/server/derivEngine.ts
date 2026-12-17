import fs from 'fs';
import path from 'path';
import NodeWebSocket from 'ws';
import {
  DerivEngineSocket,
  DerivEngineSocketFactory,
  DerivRuntimePersistenceAdapter,
  DerivTokenVaultAdapter,
  DerivTradingEngineCore,
  PersistedDerivRuntime,
} from '../services/derivEngineCore';
import {
  clearDerivToken,
  getDerivTokenSummary,
  loadDerivToken,
  redactDerivSecrets,
  resolveDerivDataDir,
  saveDerivToken,
} from './derivTokenStore';

export type { DerivEngineSocket, DerivEngineSocketFactory };

function formatWsTransportError(err: NodeJS.ErrnoException): string {
  const code = err.code ? String(err.code) : '';
  const msg = String(err.message || 'WebSocket transport error').trim();
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
    return `[WebSocket Connectivity] [${code}] DNS lookup failed for Deriv WebSocket host (${msg}). Check internet connection or DNS settings.`;
  }
  if (code === 'ECONNREFUSED') {
    return `[WebSocket Connectivity] [ECONNREFUSED] Connection refused by Deriv endpoint or local proxy (${msg}). Check firewall or proxy settings.`;
  }
  if (code === 'ETIMEDOUT' || code === 'ESOCKETTIMEDOUT') {
    return `[WebSocket Connectivity] [${code}] Timed out establishing TLS/WebSocket connection to Deriv on port 443. Check firewall or network connectivity.`;
  }
  if (code === 'ECONNRESET' || code === 'EPIPE') {
    return `[WebSocket Connectivity] [${code}] Connection reset by peer during WebSocket handshake or stream (${msg}).`;
  }
  if (
    code === 'CERT_HAS_EXPIRED' ||
    code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' ||
    code === 'SELF_SIGNED_CERT_IN_CHAIN' ||
    code === 'ERR_TLS_CERT_ALTNAME_INVALID'
  ) {
    return `[WebSocket Connectivity] [${code}] TLS certificate verification failed (${msg}). Verify system date/time and corporate SSL proxy settings.`;
  }
  return code ? `[WebSocket Connectivity] [${code}] ${msg}` : `[WebSocket Connectivity] ${msg}`;
}

function formatUnexpectedHttpResponse(
  statusCode: number,
  statusMessage: string,
  cfRay: string,
  bodySnippet: string
): string {
  const cleanBody = bodySnippet.replace(/\s+/g, ' ').trim();
  if (statusCode === 520) {
    return `[Deriv Gateway] [HTTP 520] Deriv WebSocket gateway returned Cloudflare 520 (origin rejected or dropped the WebSocket upgrade${
      cfRay ? `, CF-Ray ${cfRay}` : ''
    }). Use Direct Browser WebSocket or run on your Windows PC directly.`;
  }
  if (statusCode === 403) {
    return `[Deriv Gateway] [HTTP 403] Deriv/Cloudflare denied the WebSocket upgrade${
      cfRay ? ` (CF-Ray ${cfRay})` : ''
    }. Check VPN, firewall, or regional access restrictions.`;
  }
  if (statusCode === 429) {
    return `[Deriv Gateway] [HTTP 429] Deriv WebSocket rate limit exceeded (${cleanBody || 'Too Many Requests'}). Wait briefly before reconnecting.`;
  }
  return `[Deriv Gateway] [HTTP ${statusCode}] Deriv WebSocket handshake failed (${
    statusMessage || cleanBody || 'unexpected non-101 response'
  }${cfRay ? `, CF-Ray ${cfRay}` : ''}).`;
}

function defaultEngineSocketFactory(url: string): DerivEngineSocket {
  const raw = new NodeWebSocket(url, { handshakeTimeout: 10000 });
  const listenerMap = new Map<string, Set<(event: any) => void>>();
  let detailedError: string | null = null;
  let errorEmitted = false;

  const dispatch = (type: string, event: any) => {
    for (const listener of listenerMap.get(type) ?? []) {
      try {
        listener(event);
      } catch {
        // ignore listener exceptions
      }
    }
  };

  raw.on('open', () => {
    dispatch('open', {});
  });

  raw.on('message', (data: NodeWebSocket.RawData) => {
    let text = '';
    if (typeof data === 'string') {
      text = data;
    } else if (Buffer.isBuffer(data)) {
      text = data.toString('utf8');
    } else if (Array.isArray(data)) {
      text = Buffer.concat(data).toString('utf8');
    } else if (data instanceof ArrayBuffer) {
      text = Buffer.from(data).toString('utf8');
    } else {
      text = String(data ?? '');
    }
    dispatch('message', { data: text });
  });

  raw.on('unexpected-response', (req, res) => {
    const statusCode = res.statusCode ?? 0;
    const statusMessage = res.statusMessage || '';
    const cfRay = String(res.headers?.['cf-ray'] || '');
    const chunks: Buffer[] = [];
    let totalLen = 0;

    const finalizeHttpError = () => {
      if (errorEmitted) return;
      errorEmitted = true;
      const body = Buffer.concat(chunks).toString('utf8').slice(0, 256);
      detailedError = formatUnexpectedHttpResponse(statusCode, statusMessage, cfRay, body);
      dispatch('error', { message: detailedError, error: new Error(detailedError) });
      try {
        req.destroy();
      } catch {
        // ignore
      }
    };

    res.on('data', (chunk: Buffer) => {
      if (totalLen < 256) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        totalLen += chunk.length;
      }
    });
    res.on('end', finalizeHttpError);
    res.on('error', finalizeHttpError);
    setTimeout(finalizeHttpError, 400).unref();
  });

  raw.on('error', (err: NodeJS.ErrnoException) => {
    if (errorEmitted) return;
    errorEmitted = true;
    const formatted = detailedError || formatWsTransportError(err);
    detailedError = formatted;
    dispatch('error', { message: formatted, error: err });
  });

  raw.on('close', (code: number, reason: Buffer) => {
    const reasonText = Buffer.isBuffer(reason) ? reason.toString('utf8') : String(reason || '');
    dispatch('close', { code, reason: reasonText, errorMessage: detailedError });
  });

  return {
    get readyState() {
      return raw.readyState;
    },
    send(data: string) {
      raw.send(data);
    },
    close() {
      try {
        if (raw.readyState === NodeWebSocket.CONNECTING) {
          raw.terminate();
        } else if (
          raw.readyState === NodeWebSocket.OPEN ||
          raw.readyState === NodeWebSocket.CLOSING
        ) {
          raw.close();
        }
      } catch {
        // ignore close failures
      }
    },
    addEventListener(type: string, listener: (event: any) => void) {
      if (!listenerMap.has(type)) listenerMap.set(type, new Set());
      listenerMap.get(type)!.add(listener);
    },
    removeEventListener(type: string, listener: (event: any) => void) {
      listenerMap.get(type)?.delete(listener);
    },
  };
}

function createNodeDpapiTokenVault(): DerivTokenVaultAdapter {
  return {
    loadToken: loadDerivToken,
    saveToken: saveDerivToken,
    clearToken: clearDerivToken,
    getSummary: getDerivTokenSummary,
    redactSecrets(text, knownTokens = []) {
      return redactDerivSecrets(text, [
        ...knownTokens,
        loadDerivToken('DEMO'),
        loadDerivToken('REAL'),
      ]);
    },
  };
}

function createNodeFileRuntimePersistence(): DerivRuntimePersistenceAdapter {
  const getRuntimeFilePath = () => path.join(resolveDerivDataDir(), 'deriv.session.json');
  return {
    load(): PersistedDerivRuntime | null {
      const filePath = getRuntimeFilePath();
      if (!fs.existsSync(filePath)) return null;
      try {
        const raw = fs.readFileSync(filePath, 'utf8');
        return JSON.parse(raw) as PersistedDerivRuntime;
      } catch {
        return null;
      }
    },
    save(payload: PersistedDerivRuntime): void {
      const filePath = getRuntimeFilePath();
      try {
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
        fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
        fs.renameSync(tmpPath, filePath);
      } catch {
        // Best-effort persistence
      }
    },
  };
}

export class DerivTradingEngine extends DerivTradingEngineCore {
  constructor(options: { socketFactory?: DerivEngineSocketFactory } = {}) {
    super({
      socketFactory: options.socketFactory ?? defaultEngineSocketFactory,
      tokenVault: createNodeDpapiTokenVault(),
      runtimePersistence: createNodeFileRuntimePersistence(),
      transportMode: 'LOCAL_BACKEND',
    });
  }
}

export const sharedDerivEngine = new DerivTradingEngine();
