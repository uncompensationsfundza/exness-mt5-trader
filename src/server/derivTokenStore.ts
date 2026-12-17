import crypto from 'crypto';
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { DerivAccountMode } from '../types/deriv';

interface EncryptedVaultFile {
  version: 1;
  scheme: 'win32-dpapi-v1' | 'aes-256-gcm-v1';
  iv?: string;
  tag?: string;
  ciphertext: string;
  updatedAt: string;
}

interface TokenMap {
  DEMO?: string;
  REAL?: string;
}

interface VaultCacheEntry {
  vaultPath: string;
  exists: boolean;
  mtimeMs: number;
  size: number;
  map: TokenMap;
}

let tokenMapCache: VaultCacheEntry | null = null;

export function resolveDerivDataDir(): string {
  if (process.env.EXNESS_DATA_DIR && process.env.EXNESS_DATA_DIR.trim()) {
    return path.resolve(process.env.EXNESS_DATA_DIR.trim());
  }
  if (process.env.LOCALAPPDATA && process.env.LOCALAPPDATA.trim()) {
    return path.join(process.env.LOCALAPPDATA.trim(), 'ExnessMT5Trader');
  }
  return path.join(os.homedir(), '.exness_mt5_trader');
}

export function getDerivTokenVaultPath(): string {
  return path.join(resolveDerivDataDir(), 'deriv.tokens.enc');
}

function getFallbackKeyPath(): string {
  return path.join(resolveDerivDataDir(), 'deriv.vault.key');
}

export function maskDerivToken(token?: string | null): string {
  const clean = typeof token === 'string' ? token.trim() : '';
  if (!clean) return '';
  if (clean.length <= 4) return '••••';
  return `••••${clean.slice(-4)}`;
}

export function redactDerivSecrets(text: string, knownTokens: Array<string | undefined | null> = []): string {
  if (!text) return '';
  let output = text;
  for (const tok of knownTokens) {
    const clean = typeof tok === 'string' ? tok.trim() : '';
    if (clean.length >= 4) {
      output = output.split(clean).join('[REDACTED_TOKEN]');
    }
  }
  // Redact JSON authorize payloads if ever serialized in an error string
  output = output.replace(/"authorize"\s*:\s*"[^"]+"/gi, '"authorize":"[REDACTED_TOKEN]"');
  return output;
}

function ensureFallbackKey(): Buffer {
  const keyPath = getFallbackKeyPath();
  const dir = path.dirname(keyPath);
  fs.mkdirSync(dir, { recursive: true });
  try {
    if (fs.existsSync(keyPath)) {
      const hex = fs.readFileSync(keyPath, 'utf8').trim();
      const buf = Buffer.from(hex, 'hex');
      if (buf.length === 32) return buf;
    }
  } catch {
    // Regenerate unreadable key
  }
  const fresh = crypto.randomBytes(32);
  fs.writeFileSync(keyPath, fresh.toString('hex'), { encoding: 'utf8', mode: 0o600 });
  try {
    fs.chmodSync(keyPath, 0o600);
  } catch {
    // ignore chmod failures on Windows
  }
  return fresh;
}

function encryptWithWinDpapi(plaintextUtf8: string): string {
  const b64Input = Buffer.from(plaintextUtf8, 'utf8').toString('base64');
  const script = [
    'Add-Type -AssemblyName System.Security;',
    '$inB64 = [Console]::In.ReadToEnd().Trim();',
    '$bytes = [Convert]::FromBase64String($inB64);',
    '$protected = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser);',
    '[Console]::Out.Write([Convert]::ToBase64String($protected));',
  ].join(' ');

  const out = execFileSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', script],
    {
      input: b64Input,
      encoding: 'utf8',
      timeout: 8000,
      windowsHide: true,
    }
  );
  return String(out || '').trim();
}

function decryptWithWinDpapi(ciphertextB64: string): string {
  const script = [
    'Add-Type -AssemblyName System.Security;',
    '$inB64 = [Console]::In.ReadToEnd().Trim();',
    '$protected = [Convert]::FromBase64String($inB64);',
    '$bytes = [System.Security.Cryptography.ProtectedData]::Unprotect($protected, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser);',
    '[Console]::Out.Write([Convert]::ToBase64String($bytes));',
  ].join(' ');

  const out = execFileSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', script],
    {
      input: ciphertextB64.trim(),
      encoding: 'utf8',
      timeout: 8000,
      windowsHide: true,
    }
  );
  return Buffer.from(String(out || '').trim(), 'base64').toString('utf8');
}

function readTokenMap(): TokenMap {
  const vaultPath = getDerivTokenVaultPath();
  let stat: fs.Stats | null = null;
  try {
    stat = fs.statSync(vaultPath);
  } catch {
    stat = null;
  }

  if (!stat) {
    tokenMapCache = {
      vaultPath,
      exists: false,
      mtimeMs: 0,
      size: 0,
      map: {},
    };
    return {};
  }

  if (
    tokenMapCache &&
    tokenMapCache.exists &&
    tokenMapCache.vaultPath === vaultPath &&
    tokenMapCache.mtimeMs === stat.mtimeMs &&
    tokenMapCache.size === stat.size
  ) {
    return { ...tokenMapCache.map };
  }

  try {
    const raw = fs.readFileSync(vaultPath, 'utf8');
    const parsed = JSON.parse(raw) as EncryptedVaultFile;
    if (!parsed || typeof parsed !== 'object' || !parsed.ciphertext) {
      return {};
    }

    let decryptedJson = '';
    if (parsed.scheme === 'win32-dpapi-v1' && process.platform === 'win32') {
      decryptedJson = decryptWithWinDpapi(parsed.ciphertext);
    } else if (parsed.scheme === 'aes-256-gcm-v1' && parsed.iv && parsed.tag) {
      const key = ensureFallbackKey();
      const decipher = crypto.createDecipheriv(
        'aes-256-gcm',
        key,
        Buffer.from(parsed.iv, 'base64')
      );
      decipher.setAuthTag(Buffer.from(parsed.tag, 'base64'));
      const decrypted = Buffer.concat([
        decipher.update(Buffer.from(parsed.ciphertext, 'base64')),
        decipher.final(),
      ]);
      decryptedJson = decrypted.toString('utf8');
    } else {
      return {};
    }

    const tokenObj = JSON.parse(decryptedJson) as TokenMap;
    const result: TokenMap = {};
    if (typeof tokenObj.DEMO === 'string' && tokenObj.DEMO.trim()) {
      result.DEMO = tokenObj.DEMO.trim();
    }
    if (typeof tokenObj.REAL === 'string' && tokenObj.REAL.trim()) {
      result.REAL = tokenObj.REAL.trim();
    }
    tokenMapCache = {
      vaultPath,
      exists: true,
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      map: { ...result },
    };
    return { ...result };
  } catch {
    return {};
  }
}

function writeTokenMap(map: TokenMap): void {
  const vaultPath = getDerivTokenVaultPath();
  const dir = path.dirname(vaultPath);
  fs.mkdirSync(dir, { recursive: true });

  const cleanPayload: TokenMap = {};
  if (typeof map.DEMO === 'string' && map.DEMO.trim()) {
    cleanPayload.DEMO = map.DEMO.trim();
  }
  if (typeof map.REAL === 'string' && map.REAL.trim()) {
    cleanPayload.REAL = map.REAL.trim();
  }

  if (!cleanPayload.DEMO && !cleanPayload.REAL) {
    if (fs.existsSync(vaultPath)) {
      fs.unlinkSync(vaultPath);
    }
    tokenMapCache = {
      vaultPath,
      exists: false,
      mtimeMs: 0,
      size: 0,
      map: {},
    };
    return;
  }

  const plaintext = JSON.stringify(cleanPayload);
  let vault: EncryptedVaultFile;

  if (process.platform === 'win32') {
    try {
      const ciphertext = encryptWithWinDpapi(plaintext);
      vault = {
        version: 1,
        scheme: 'win32-dpapi-v1',
        ciphertext,
        updatedAt: new Date().toISOString(),
      };
    } catch {
      vault = encryptAesGcmVault(plaintext);
    }
  } else {
    vault = encryptAesGcmVault(plaintext);
  }

  const tmpPath = `${vaultPath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmpPath, JSON.stringify(vault, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
  fs.renameSync(tmpPath, vaultPath);
  try {
    fs.chmodSync(vaultPath, 0o600);
  } catch {
    // ignore chmod on Windows
  }
  try {
    const stat = fs.statSync(vaultPath);
    tokenMapCache = {
      vaultPath,
      exists: true,
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      map: { ...cleanPayload },
    };
  } catch {
    tokenMapCache = null;
  }
}

function encryptAesGcmVault(plaintext: string): EncryptedVaultFile {
  const key = ensureFallbackKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    version: 1,
    scheme: 'aes-256-gcm-v1',
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
    updatedAt: new Date().toISOString(),
  };
}

export function saveDerivToken(mode: DerivAccountMode, token: string): void {
  const clean = token.trim();
  if (!clean) {
    throw new Error('Deriv API token cannot be empty');
  }
  const map = readTokenMap();
  map[mode] = clean;
  writeTokenMap(map);
}

export function loadDerivToken(mode: DerivAccountMode): string {
  const map = readTokenMap();
  return map[mode] ?? '';
}

export function clearDerivToken(mode: DerivAccountMode): void {
  const map = readTokenMap();
  delete map[mode];
  writeTokenMap(map);
}

export function getDerivTokenSummary(): {
  hasDemoToken: boolean;
  hasRealToken: boolean;
  maskedDemoToken: string;
  maskedRealToken: string;
} {
  const map = readTokenMap();
  return {
    hasDemoToken: Boolean(map.DEMO),
    hasRealToken: Boolean(map.REAL),
    maskedDemoToken: maskDerivToken(map.DEMO),
    maskedRealToken: maskDerivToken(map.REAL),
  };
}
