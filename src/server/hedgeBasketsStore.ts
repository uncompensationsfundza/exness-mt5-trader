import fs from 'fs';
import path from 'path';
import { HedgeBasket } from '../types/trading';
import { getDataDir } from './settingsStore';

export interface PersistedHedgeBasketsFile {
  version: 1;
  updatedAt: string;
  baskets: HedgeBasket[];
}

export function getHedgeBasketsFilePath(customPath?: string): string {
  if (customPath?.trim()) {
    return path.resolve(customPath.trim());
  }
  return path.join(getDataDir(), 'hedge-baskets.json');
}

function sanitizeHedgeBaskets(raw: unknown): HedgeBasket[] {
  if (!Array.isArray(raw)) return [];
  const valid: HedgeBasket[] = [];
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
    valid.push(item as HedgeBasket);
  }
  return valid.slice(0, 100);
}

export function loadPersistedHedgeBaskets(customPath?: string): {
  basketsPath: string;
  updatedAt: string;
  baskets: HedgeBasket[];
} {
  const basketsPath = getHedgeBasketsFilePath(customPath);
  if (!fs.existsSync(basketsPath)) {
    return { basketsPath, updatedAt: '', baskets: [] };
  }
  try {
    const raw = JSON.parse(fs.readFileSync(basketsPath, 'utf8')) as Partial<PersistedHedgeBasketsFile>;
    const baskets = sanitizeHedgeBaskets(raw?.baskets);
    return {
      basketsPath,
      updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : '',
      baskets,
    };
  } catch {
    return { basketsPath, updatedAt: '', baskets: [] };
  }
}

export function savePersistedHedgeBaskets(
  rawBaskets: unknown,
  customPath?: string
): {
  basketsPath: string;
  savedAt: string;
  baskets: HedgeBasket[];
} {
  const basketsPath = getHedgeBasketsFilePath(customPath);
  const dir = path.dirname(basketsPath);
  fs.mkdirSync(dir, { recursive: true });

  const baskets = sanitizeHedgeBaskets(rawBaskets);
  const savedAt = new Date().toISOString();
  const payload: PersistedHedgeBasketsFile = {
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
