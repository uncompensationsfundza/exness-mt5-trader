import fs from 'fs';
import path from 'path';
import { RecoveryBasket } from '../types/trading';
import { getDataDir } from './settingsStore';

export interface PersistedRecoveryBasketsFile {
  version: 1;
  updatedAt: string;
  baskets: RecoveryBasket[];
}

export function getRecoveryBasketsFilePath(customPath?: string): string {
  if (customPath?.trim()) {
    return path.resolve(customPath.trim());
  }
  return path.join(getDataDir(), 'recovery-baskets.json');
}

function sanitizeRecoveryBaskets(raw: unknown): RecoveryBasket[] {
  if (!Array.isArray(raw)) return [];
  const valid: RecoveryBasket[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    if (
      typeof obj.basketId !== 'string' ||
      typeof obj.symbol !== 'string' ||
      typeof obj.originalTicket !== 'number' ||
      !Number.isFinite(obj.originalTicket)
    ) {
      continue;
    }
    valid.push(item as RecoveryBasket);
  }
  return valid.slice(0, 100);
}

export function loadPersistedRecoveryBaskets(customPath?: string): {
  basketsPath: string;
  updatedAt: string;
  baskets: RecoveryBasket[];
} {
  const basketsPath = getRecoveryBasketsFilePath(customPath);
  if (!fs.existsSync(basketsPath)) {
    return { basketsPath, updatedAt: '', baskets: [] };
  }
  try {
    const raw = JSON.parse(
      fs.readFileSync(basketsPath, 'utf8')
    ) as Partial<PersistedRecoveryBasketsFile>;
    const baskets = sanitizeRecoveryBaskets(raw?.baskets);
    return {
      basketsPath,
      updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : '',
      baskets,
    };
  } catch {
    return { basketsPath, updatedAt: '', baskets: [] };
  }
}

export function savePersistedRecoveryBaskets(
  rawBaskets: unknown,
  customPath?: string
): {
  basketsPath: string;
  savedAt: string;
  baskets: RecoveryBasket[];
} {
  const basketsPath = getRecoveryBasketsFilePath(customPath);
  const dir = path.dirname(basketsPath);
  fs.mkdirSync(dir, { recursive: true });

  const baskets = sanitizeRecoveryBaskets(rawBaskets);
  const savedAt = new Date().toISOString();
  const payload: PersistedRecoveryBasketsFile = {
    version: 1,
    updatedAt: savedAt,
    baskets,
  };

  const serialized = `${JSON.stringify(payload, null, 2)}\n`;
  const tmpPath = `${basketsPath}.tmp-${process.pid}-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;

  let fd: number | null = null;
  try {
    fd = fs.openSync(tmpPath, 'w', 0o600);
    fs.writeFileSync(fd, serialized, 'utf8');
    try {
      fs.fsyncSync(fd);
    } catch {
      // ignore if unsupported
    }
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmpPath, basketsPath);
  } catch (err) {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore
    }
    throw err;
  }

  return { basketsPath, savedAt, baskets };
}
