import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  AutomaticRecoveryConfig,
  EmergencyEquityStopConfig,
  EquityKillSwitchConfig,
  FastProfitProtectionConfig,
  ImmediateHedgeConfig,
  PivotEngulfingConfig,
  Timeframe,
  TradingMode,
  TradingSettings,
  TradingStrategy,
  TrendPullbackConfig,
} from '../types/trading';
import {
  DEFAULT_PIVOT_ENGULFING_CONFIG,
  validatePivotEngulfingConfig,
} from '../services/pivotEngulfingStrategy';
import {
  DEFAULT_TREND_PULLBACK_CONFIG,
  validateTrendPullbackConfig,
} from '../services/trendPullbackStrategy';
import {
  DEFAULT_EMERGENCY_EQUITY_STOP,
  DEFAULT_EQUITY_KILL_SWITCH,
  DEFAULT_FAST_PROFIT_PROTECTION,
  SL_TP_MAX_PIPS,
  SL_TP_MIN_PIPS,
  validateEmergencyEquityStopConfig,
  validateEquityKillSwitchConfig,
  validateFastProfitProtectionConfig,
  validateSlTpSettings,
} from '../services/riskProtection';
import { isApprovedInstrumentSymbol, symbolsMatchCanonical } from '../services/instrumentUniverse';
import {
  createDefaultImmediateHedgeConfig,
  validateImmediateHedgeConfig,
} from '../services/immediateHedgeManager';
import {
  createDefaultAutomaticRecoveryConfig,
  validateAutomaticRecoveryConfig,
} from '../services/automaticRecoveryManager';

export interface PersistedAppSettings {
  version: 1;
  updatedAt: string;
  unrestrictedMarketHoursMigrated?: boolean;
  cryptoPairsMigrated?: boolean;
  mt5TerminalPath?: string;
  settings: TradingSettings;
  manualLots: number;
  selectedSymbol: string;
  scannerEnabled: boolean;
  disabledSymbols: string[];
  preferredAccountMode: 'DEMO' | 'REAL';
  pivotEngulfing: PivotEngulfingConfig;
  trendPullback: TrendPullbackConfig;
  equityKillSwitch: EquityKillSwitchConfig;
  emergencyEquityStop?: EmergencyEquityStopConfig;
  fastProfitProtection: FastProfitProtectionConfig;
  immediateHedge?: ImmediateHedgeConfig;
  automaticRecovery?: AutomaticRecoveryConfig;
}

export interface LoadSettingsResult {
  exists: boolean;
  restoredFromBackup: boolean;
  usedDefaults: boolean;
  migrated?: boolean;
  warnings: string[];
  settingsPath: string;
  data: PersistedAppSettings;
}

export interface SaveSettingsResult {
  savedAt: string;
  settingsPath: string;
  backupPath: string;
  data: PersistedAppSettings;
}

const VALID_TRADING_MODES: readonly TradingMode[] = [
  'Live Trading',
  'Demo Simulation',
  'Conservative',
];
const VALID_STRATEGIES: readonly TradingStrategy[] = [
  'Confluence',
  'EMA Cross',
  'Breakout',
  'Scalping',
  'Pivot Engulfing',
  'Trend-Pullback Confluence',
];
const VALID_TIMEFRAMES: readonly Timeframe[] = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1'];
const VALID_RISK_VALUES = ['0.5%', '1%', '2%', '3%', '5%'] as const;
const VALID_DAILY_LOSS = ['-2%', '-5%', '-10%', '-15%'] as const;
const VALID_SYMBOL_SCOPES = [
  'All Broker Markets',
  'All Exness Markets',
  'Forex & Gold Only',
  'Crypto Pairs Only',
] as const;

export const DEFAULT_TRADING_SETTINGS: TradingSettings = {
  riskPerTrade: '1%',
  timeframe: 'M15',
  strategy: 'Confluence',
  tradingMode: 'Live Trading',
  symbolScope: 'Forex & Gold Only',
  maxOpenTrades: 5,
  maxDailyLoss: '-5%',
  enableTakeProfit: true,
  takeProfitPips: 25,
  stopLossPips: 25,
  useTrendFilter: true,
  useVolumeFilter: true,
  enableNewsFilter: true,
};

export function createDefaultPersistedSettings(): PersistedAppSettings {
  return {
    version: 1,
    updatedAt: '',
    unrestrictedMarketHoursMigrated: true,
    cryptoPairsMigrated: true,
    mt5TerminalPath: '',
    settings: { ...DEFAULT_TRADING_SETTINGS },
    manualLots: 0.1,
    selectedSymbol: 'XAUUSDm',
    scannerEnabled: true,
    disabledSymbols: [],
    preferredAccountMode: 'DEMO',
    pivotEngulfing: {
      ...DEFAULT_PIVOT_ENGULFING_CONFIG,
      tradingSymbols: [...DEFAULT_PIVOT_ENGULFING_CONFIG.tradingSymbols],
    },
    trendPullback: {
      ...DEFAULT_TREND_PULLBACK_CONFIG,
      tradingSymbols: [...DEFAULT_TREND_PULLBACK_CONFIG.tradingSymbols],
    },
    equityKillSwitch: { ...DEFAULT_EQUITY_KILL_SWITCH },
    emergencyEquityStop: { ...DEFAULT_EMERGENCY_EQUITY_STOP },
    fastProfitProtection: { ...DEFAULT_FAST_PROFIT_PROTECTION },
    immediateHedge: createDefaultImmediateHedgeConfig(),
    automaticRecovery: createDefaultAutomaticRecoveryConfig(),
  };
}

export function getDataDir(): string {
  const overrideDir = process.env.EXNESS_DATA_DIR?.trim();
  if (overrideDir) {
    return path.resolve(overrideDir);
  }
  if (process.env.LOCALAPPDATA?.trim()) {
    return path.join(process.env.LOCALAPPDATA.trim(), 'ExnessMT5Trader');
  }
  return path.join(os.homedir(), '.exness_mt5_trader');
}

export function getSettingsFilePath(customPath?: string): string {
  if (customPath?.trim()) {
    return path.resolve(customPath.trim());
  }
  return path.join(getDataDir(), 'settings.json');
}

export function getSettingsBackupPath(settingsFilePath: string): string {
  return `${settingsFilePath}.bak`;
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

export function validatePersistedSettings(raw: unknown): {
  valid: boolean;
  migrated: boolean;
  warnings: string[];
  errors: string[];
  data: PersistedAppSettings;
} {
  const defaults = createDefaultPersistedSettings();
  const warnings: string[] = [];
  const errors: string[] = [];

  if (!isPlainObject(raw)) {
    return {
      valid: false,
      migrated: false,
      warnings: ['Settings root payload must be a JSON object'],
      errors: ['Settings payload must be a JSON object'],
      data: defaults,
    };
  }

  // Allow either { settings: { ... }, manualLots, ... } or direct TradingSettings keys
  const rawSettings = isPlainObject(raw.settings) ? raw.settings : raw;
  const normalizedSettings: TradingSettings = { ...defaults.settings };

  if (
    typeof rawSettings.tradingMode === 'string' &&
    (VALID_TRADING_MODES as readonly string[]).includes(rawSettings.tradingMode)
  ) {
    normalizedSettings.tradingMode = rawSettings.tradingMode as TradingMode;
  } else if (rawSettings.tradingMode !== undefined) {
    warnings.push('Invalid tradingMode; using default');
  }

  if (
    typeof rawSettings.strategy === 'string' &&
    (VALID_STRATEGIES as readonly string[]).includes(rawSettings.strategy)
  ) {
    normalizedSettings.strategy = rawSettings.strategy as TradingStrategy;
  } else if (rawSettings.strategy !== undefined) {
    warnings.push('Invalid strategy; using default');
  }

  if (
    typeof rawSettings.timeframe === 'string' &&
    (VALID_TIMEFRAMES as readonly string[]).includes(rawSettings.timeframe)
  ) {
    normalizedSettings.timeframe = rawSettings.timeframe as Timeframe;
  } else if (rawSettings.timeframe !== undefined) {
    warnings.push('Invalid timeframe; using default');
  }

  if (
    typeof rawSettings.riskPerTrade === 'string' &&
    (VALID_RISK_VALUES as readonly string[]).includes(rawSettings.riskPerTrade)
  ) {
    normalizedSettings.riskPerTrade = rawSettings.riskPerTrade;
  } else if (rawSettings.riskPerTrade !== undefined) {
    warnings.push('Invalid riskPerTrade; using default');
  }

  if (
    typeof rawSettings.symbolScope === 'string' &&
    (VALID_SYMBOL_SCOPES as readonly string[]).includes(rawSettings.symbolScope)
  ) {
    normalizedSettings.symbolScope = rawSettings.symbolScope;
  } else if (rawSettings.symbolScope !== undefined) {
    warnings.push('Invalid symbolScope; using default');
  }

  if (
    typeof rawSettings.maxOpenTrades === 'number' &&
    Number.isInteger(rawSettings.maxOpenTrades) &&
    rawSettings.maxOpenTrades >= 1 &&
    rawSettings.maxOpenTrades <= 100
  ) {
    normalizedSettings.maxOpenTrades = rawSettings.maxOpenTrades;
  } else if (rawSettings.maxOpenTrades !== undefined) {
    warnings.push('Invalid maxOpenTrades; using default');
  }

  if (
    typeof rawSettings.maxDailyLoss === 'string' &&
    (VALID_DAILY_LOSS as readonly string[]).includes(rawSettings.maxDailyLoss)
  ) {
    normalizedSettings.maxDailyLoss = rawSettings.maxDailyLoss;
  } else if (rawSettings.maxDailyLoss !== undefined) {
    warnings.push('Invalid maxDailyLoss; using default');
  }

  if (typeof rawSettings.enableTakeProfit === 'boolean') {
    normalizedSettings.enableTakeProfit = rawSettings.enableTakeProfit;
  } else if (rawSettings.enableTakeProfit !== undefined) {
    errors.push('Invalid enableTakeProfit: must be true or false');
    warnings.push('Invalid enableTakeProfit; using default');
  }

  if (
    typeof rawSettings.takeProfitPips === 'number' &&
    Number.isFinite(rawSettings.takeProfitPips) &&
    Number.isInteger(rawSettings.takeProfitPips) &&
    (normalizedSettings.enableTakeProfit
      ? rawSettings.takeProfitPips >= SL_TP_MIN_PIPS && rawSettings.takeProfitPips <= SL_TP_MAX_PIPS
      : rawSettings.takeProfitPips >= 0 && rawSettings.takeProfitPips <= SL_TP_MAX_PIPS)
  ) {
    normalizedSettings.takeProfitPips = rawSettings.takeProfitPips;
  } else if (rawSettings.takeProfitPips !== undefined) {
    const tpErr = `Invalid takeProfitPips: must be a whole number between ${SL_TP_MIN_PIPS} and ${SL_TP_MAX_PIPS} pips`;
    errors.push(tpErr);
    warnings.push('Invalid takeProfitPips; using default');
  }

  if (
    typeof rawSettings.stopLossPips === 'number' &&
    Number.isFinite(rawSettings.stopLossPips) &&
    Number.isInteger(rawSettings.stopLossPips) &&
    rawSettings.stopLossPips >= SL_TP_MIN_PIPS &&
    rawSettings.stopLossPips <= SL_TP_MAX_PIPS
  ) {
    normalizedSettings.stopLossPips = rawSettings.stopLossPips;
  } else if (rawSettings.stopLossPips !== undefined) {
    const slErr = `Invalid stopLossPips: must be a whole number between ${SL_TP_MIN_PIPS} and ${SL_TP_MAX_PIPS} pips`;
    errors.push(slErr);
    warnings.push('Invalid stopLossPips; using default');
  }

  const slTpCheck = validateSlTpSettings(
    normalizedSettings.enableTakeProfit,
    normalizedSettings.takeProfitPips,
    normalizedSettings.stopLossPips
  );
  if (!slTpCheck.valid) {
    for (const msg of Object.values(slTpCheck.errors)) {
      if (msg) errors.push(`Invalid ${msg}`);
    }
  }

  if (typeof rawSettings.useTrendFilter === 'boolean') {
    normalizedSettings.useTrendFilter = rawSettings.useTrendFilter;
  } else if (rawSettings.useTrendFilter !== undefined) {
    warnings.push('Invalid useTrendFilter; using default');
  }

  if (typeof rawSettings.useVolumeFilter === 'boolean') {
    normalizedSettings.useVolumeFilter = rawSettings.useVolumeFilter;
  } else if (rawSettings.useVolumeFilter !== undefined) {
    warnings.push('Invalid useVolumeFilter; using default');
  }

  if (typeof rawSettings.enableNewsFilter === 'boolean') {
    normalizedSettings.enableNewsFilter = rawSettings.enableNewsFilter;
  } else if (rawSettings.enableNewsFilter !== undefined) {
    warnings.push('Invalid enableNewsFilter; using default');
  }

  let manualLots = defaults.manualLots;
  if (
    typeof raw.manualLots === 'number' &&
    Number.isFinite(raw.manualLots) &&
    raw.manualLots >= 0.01 &&
    raw.manualLots <= 100
  ) {
    manualLots = Number(raw.manualLots.toFixed(2));
  } else if (raw.manualLots !== undefined) {
    warnings.push('Invalid manualLots; using default');
  }

  let selectedSymbol = defaults.selectedSymbol;
  if (
    typeof raw.selectedSymbol === 'string' &&
    raw.selectedSymbol.trim().length > 0 &&
    raw.selectedSymbol.trim().length <= 32
  ) {
    const candidateSym = raw.selectedSymbol.trim();
    if (isApprovedInstrumentSymbol(candidateSym)) {
      selectedSymbol = candidateSym;
    } else {
      warnings.push(`Unsupported selectedSymbol (${candidateSym}); using default ${defaults.selectedSymbol}`);
    }
  } else if (raw.selectedSymbol !== undefined) {
    warnings.push('Invalid selectedSymbol; using default');
  }

  let scannerEnabled = defaults.scannerEnabled;
  if (typeof raw.scannerEnabled === 'boolean') {
    scannerEnabled = raw.scannerEnabled;
  } else if (raw.scannerEnabled !== undefined) {
    warnings.push('Invalid scannerEnabled; using default');
  }

  let disabledSymbols: string[] = [];
  if (Array.isArray(raw.disabledSymbols)) {
    const cleaned = raw.disabledSymbols
      .filter((s): s is string => typeof s === 'string' && s.trim().length > 0 && s.trim().length <= 32)
      .map((s) => s.trim());
    disabledSymbols = Array.from(new Set(cleaned));
  } else if (raw.disabledSymbols !== undefined) {
    warnings.push('Invalid disabledSymbols; using default');
  }

  let preferredAccountMode: 'DEMO' | 'REAL' = defaults.preferredAccountMode;
  if (raw.preferredAccountMode === 'DEMO' || raw.preferredAccountMode === 'REAL') {
    preferredAccountMode = raw.preferredAccountMode;
  } else if (raw.preferredAccountMode !== undefined) {
    warnings.push('Invalid preferredAccountMode; using DEMO');
  }

  const updatedAt =
    typeof raw.updatedAt === 'string' && raw.updatedAt.trim().length > 0
      ? raw.updatedAt.trim()
      : '';

  let pivotEngulfing = defaults.pivotEngulfing;
  if (raw.pivotEngulfing !== undefined) {
    if (isPlainObject(raw.pivotEngulfing)) {
      const checked = validatePivotEngulfingConfig(raw.pivotEngulfing);
      pivotEngulfing = checked.normalized;
      for (const [k, msg] of Object.entries(checked.errors)) {
        errors.push(`Invalid pivotEngulfing.${k}: ${msg}`);
        warnings.push(`Invalid pivotEngulfing.${k}: ${msg}`);
      }
    } else {
      warnings.push('Invalid pivotEngulfing object; using defaults');
      errors.push('Invalid pivotEngulfing payload');
    }
  }

  let trendPullback = defaults.trendPullback;
  if (raw.trendPullback !== undefined) {
    if (isPlainObject(raw.trendPullback)) {
      const checkedTp = validateTrendPullbackConfig(raw.trendPullback);
      trendPullback = checkedTp.normalized;
      for (const [k, msg] of Object.entries(checkedTp.errors)) {
        errors.push(`Invalid trendPullback.${k}: ${msg}`);
        warnings.push(`Invalid trendPullback.${k}: ${msg}`);
      }
    } else {
      warnings.push('Invalid trendPullback object; using defaults');
      errors.push('Invalid trendPullback payload');
    }
  }

  let equityKillSwitch = defaults.equityKillSwitch;
  if (raw.equityKillSwitch !== undefined) {
    if (isPlainObject(raw.equityKillSwitch)) {
      const checkedKill = validateEquityKillSwitchConfig(raw.equityKillSwitch);
      equityKillSwitch = checkedKill.normalized;
      for (const [k, msg] of Object.entries(checkedKill.errors)) {
        errors.push(`Invalid equityKillSwitch.${k}: ${msg}`);
        warnings.push(`Invalid equityKillSwitch.${k}: ${msg}`);
      }
    } else {
      warnings.push('Invalid equityKillSwitch object; using defaults');
      errors.push('Invalid equityKillSwitch payload');
    }
  }

  let mt5TerminalPath = defaults.mt5TerminalPath ?? '';
  if (typeof raw.mt5TerminalPath === 'string') {
    const cleanedPath = raw.mt5TerminalPath.trim().replace(/^"|"$/g, '');
    if (cleanedPath.includes('\0') || cleanedPath.length > 400) {
      errors.push('Invalid mt5TerminalPath');
      warnings.push('Invalid mt5TerminalPath; ignoring');
    } else {
      mt5TerminalPath = cleanedPath;
    }
  } else if (raw.mt5TerminalPath !== undefined) {
    warnings.push('Invalid mt5TerminalPath; using default');
  }

  let emergencyEquityStop = defaults.emergencyEquityStop ?? { ...DEFAULT_EMERGENCY_EQUITY_STOP };
  if (raw.emergencyEquityStop !== undefined) {
    if (isPlainObject(raw.emergencyEquityStop)) {
      const checkedStop = validateEmergencyEquityStopConfig(raw.emergencyEquityStop);
      emergencyEquityStop = checkedStop.normalized;
      for (const [k, msg] of Object.entries(checkedStop.errors)) {
        errors.push(`Invalid emergencyEquityStop.${k}: ${msg}`);
        warnings.push(`Invalid emergencyEquityStop.${k}: ${msg}`);
      }
    } else {
      warnings.push('Invalid emergencyEquityStop object; using defaults');
      errors.push('Invalid emergencyEquityStop payload');
    }
  }

  let fastProfitProtection = defaults.fastProfitProtection;
  if (raw.fastProfitProtection !== undefined) {
    if (isPlainObject(raw.fastProfitProtection)) {
      const checkedFast = validateFastProfitProtectionConfig(raw.fastProfitProtection);
      fastProfitProtection = checkedFast.normalized;
      for (const [k, msg] of Object.entries(checkedFast.errors)) {
        errors.push(`Invalid fastProfitProtection.${k}: ${msg}`);
        warnings.push(`Invalid fastProfitProtection.${k}: ${msg}`);
      }
    } else {
      warnings.push('Invalid fastProfitProtection object; using defaults');
      errors.push('Invalid fastProfitProtection payload');
    }
  }

  let immediateHedge = defaults.immediateHedge ?? createDefaultImmediateHedgeConfig();
  if (raw.immediateHedge !== undefined) {
    if (isPlainObject(raw.immediateHedge)) {
      const checkedHedge = validateImmediateHedgeConfig(raw.immediateHedge);
      immediateHedge = checkedHedge.normalized;
      for (const [k, msg] of Object.entries(checkedHedge.errors)) {
        errors.push(`Invalid immediateHedge.${k}: ${msg}`);
        warnings.push(`Invalid immediateHedge.${k}: ${msg}`);
      }
    } else {
      warnings.push('Invalid immediateHedge object; using defaults');
      errors.push('Invalid immediateHedge payload');
    }
  }

  let automaticRecovery = defaults.automaticRecovery ?? createDefaultAutomaticRecoveryConfig();
  if (raw.automaticRecovery !== undefined) {
    if (isPlainObject(raw.automaticRecovery)) {
      const checkedRecovery = validateAutomaticRecoveryConfig(raw.automaticRecovery);
      automaticRecovery = checkedRecovery.normalized;
      for (const [k, msg] of Object.entries(checkedRecovery.errors)) {
        errors.push(`Invalid automaticRecovery.${k}: ${msg}`);
        warnings.push(`Invalid automaticRecovery.${k}: ${msg}`);
      }
    } else {
      warnings.push('Invalid automaticRecovery object; using defaults');
      errors.push('Invalid automaticRecovery payload');
    }
  }

  const alreadyMigratedUnrestricted = raw.unrestrictedMarketHoursMigrated === true;
  let migrated = false;
  if (!alreadyMigratedUnrestricted && isPlainObject(raw.trendPullback)) {
    if (trendPullback.enableSessionFilter) {
      trendPullback = {
        ...trendPullback,
        enableSessionFilter: false,
      };
      warnings.push(
        'Migrated Trend-Pullback Confluence Session Filter to Allow All Market Hours while preserving all other settings'
      );
    }
    migrated = true;
  }

  const alreadyMigratedCrypto = raw.cryptoPairsMigrated === true;
  if (!alreadyMigratedCrypto) {
    const appendMissingCrypto = (list: string[]): { next: string[]; changed: boolean } => {
      if (list.length === 0) return { next: list, changed: false };
      const next = [...list];
      let changed = false;
      for (const cryptoDefault of ['BTCUSDm', 'ETHUSDm'] as const) {
        if (!next.some((s) => symbolsMatchCanonical(s, cryptoDefault))) {
          next.push(cryptoDefault);
          changed = true;
        }
      }
      return { next, changed };
    };

    if (isPlainObject(raw.trendPullback) && errors.every((e) => !e.startsWith('Invalid trendPullback.tradingSymbols'))) {
      const resTp = appendMissingCrypto(trendPullback.tradingSymbols);
      if (resTp.changed) {
        trendPullback = {
          ...trendPullback,
          tradingSymbols: resTp.next,
        };
        migrated = true;
      }
    }
    if (isPlainObject(raw.pivotEngulfing) && errors.every((e) => !e.startsWith('Invalid pivotEngulfing.tradingSymbols'))) {
      const resPe = appendMissingCrypto(pivotEngulfing.tradingSymbols);
      if (resPe.changed) {
        pivotEngulfing = {
          ...pivotEngulfing,
          tradingSymbols: resPe.next,
        };
        migrated = true;
      }
    }
    if (migrated) {
      warnings.push('Added BTCUSDm and ETHUSDm to approved strategy trading symbols while preserving user settings');
    }
  }

  // Recognize whether the object actually held recognizable settings data
  const hasAnyRecognizedField =
    isPlainObject(raw.settings) ||
    isPlainObject(raw.pivotEngulfing) ||
    isPlainObject(raw.trendPullback) ||
    isPlainObject(raw.equityKillSwitch) ||
    isPlainObject(raw.emergencyEquityStop) ||
    isPlainObject(raw.fastProfitProtection) ||
    isPlainObject(raw.immediateHedge) ||
    isPlainObject(raw.automaticRecovery) ||
    raw.mt5TerminalPath !== undefined ||
    raw.manualLots !== undefined ||
    raw.selectedSymbol !== undefined ||
    raw.scannerEnabled !== undefined ||
    raw.disabledSymbols !== undefined ||
    raw.preferredAccountMode !== undefined ||
    raw.timeframe !== undefined ||
    raw.strategy !== undefined ||
    raw.riskPerTrade !== undefined;

  return {
    valid: hasAnyRecognizedField && errors.length === 0,
    migrated,
    warnings,
    errors,
    data: {
      version: 1,
      updatedAt,
      unrestrictedMarketHoursMigrated: true,
      cryptoPairsMigrated: true,
      mt5TerminalPath,
      settings: normalizedSettings,
      manualLots,
      selectedSymbol,
      scannerEnabled,
      disabledSymbols,
      preferredAccountMode,
      pivotEngulfing,
      trendPullback,
      equityKillSwitch,
      emergencyEquityStop,
      fastProfitProtection,
      immediateHedge,
      automaticRecovery,
    },
  };
}

function tryReadAndValidate(filePath: string): {
  ok: boolean;
  migrated: boolean;
  warnings: string[];
  data: PersistedAppSettings;
} {
  const rawText = fs.readFileSync(filePath, 'utf8');
  const parsed: unknown = JSON.parse(rawText);
  const validated = validatePersistedSettings(parsed);
  return {
    ok: validated.valid,
    migrated: validated.migrated,
    warnings: validated.warnings,
    data: validated.data,
  };
}

export function loadPersistedSettings(customPath?: string): LoadSettingsResult {
  const settingsPath = getSettingsFilePath(customPath);
  const backupPath = getSettingsBackupPath(settingsPath);
  const defaults = createDefaultPersistedSettings();

  if (!fs.existsSync(settingsPath)) {
    if (fs.existsSync(backupPath)) {
      try {
        const bak = tryReadAndValidate(backupPath);
        if (bak.ok) {
          return {
            exists: true,
            restoredFromBackup: true,
            usedDefaults: false,
            migrated: bak.migrated,
            warnings: ['Primary settings.json missing; restored from backup', ...bak.warnings],
            settingsPath,
            data: bak.data,
          };
        }
      } catch {
        // Backup unreadable, fall back cleanly to defaults
      }
    }
    return {
      exists: false,
      restoredFromBackup: false,
      usedDefaults: true,
      migrated: false,
      warnings: [],
      settingsPath,
      data: defaults,
    };
  }

  try {
    const primary = tryReadAndValidate(settingsPath);
    if (primary.ok) {
      let persistedData = primary.data;
      if (primary.migrated) {
        try {
          const savedMigrated = savePersistedSettings(primary.data, settingsPath);
          persistedData = savedMigrated.data;
        } catch {
          // Keep migrated in-memory payload even if filesystem write fails
        }
      }
      return {
        exists: true,
        restoredFromBackup: false,
        usedDefaults: false,
        migrated: primary.migrated,
        warnings: primary.warnings,
        settingsPath,
        data: persistedData,
      };
    }
  } catch {
    // Primary corrupted; try backup below
  }

  if (fs.existsSync(backupPath)) {
    try {
      const bak = tryReadAndValidate(backupPath);
      if (bak.ok) {
        let persistedData = bak.data;
        if (bak.migrated) {
          try {
            const savedMigrated = savePersistedSettings(bak.data, settingsPath);
            persistedData = savedMigrated.data;
          } catch {
            // Keep migrated in-memory payload even if filesystem write fails
          }
        }
        return {
          exists: true,
          restoredFromBackup: true,
          usedDefaults: false,
          migrated: bak.migrated,
          warnings: [
            'Primary settings.json was invalid or corrupted; restored from settings.json.bak',
            ...bak.warnings,
          ],
          settingsPath,
          data: persistedData,
        };
      }
    } catch {
      // Backup also corrupted
    }
  }

  return {
    exists: false,
    restoredFromBackup: false,
    usedDefaults: true,
    migrated: false,
    warnings: ['Stored settings file was invalid; loaded default application settings'],
    settingsPath,
    data: defaults,
  };
}

export function savePersistedSettings(
  input: unknown,
  customPath?: string
): SaveSettingsResult {
  if (!isPlainObject(input)) {
    throw new Error('Settings payload must be a JSON object');
  }

  const settingsPath = getSettingsFilePath(customPath);
  const backupPath = getSettingsBackupPath(settingsPath);
  const dir = path.dirname(settingsPath);
  fs.mkdirSync(dir, { recursive: true });

  // Deliberate writes through the current app/API preserve intentional Trend-Pullback settings
  let inputWithMigrationFlags =
    input.unrestrictedMarketHoursMigrated === undefined
      ? { ...input, unrestrictedMarketHoursMigrated: true }
      : input;
  if (inputWithMigrationFlags.cryptoPairsMigrated === undefined) {
    inputWithMigrationFlags = { ...inputWithMigrationFlags, cryptoPairsMigrated: true };
  }
  const validated = validatePersistedSettings(inputWithMigrationFlags);
  if (validated.errors.length > 0) {
    throw new Error(validated.errors.join('; '));
  }
  const savedAt = new Date().toISOString();
  const payloadToPersist: PersistedAppSettings = {
    ...validated.data,
    version: 1,
    updatedAt: savedAt,
    unrestrictedMarketHoursMigrated: true,
    cryptoPairsMigrated: true,
  };

  // Back up existing valid settings.json before replacing
  if (fs.existsSync(settingsPath)) {
    try {
      const existing = tryReadAndValidate(settingsPath);
      if (existing.ok) {
        fs.copyFileSync(settingsPath, backupPath);
      }
    } catch {
      // Do not overwrite a potentially good .bak with a corrupted primary file
    }
  }

  const serialized = `${JSON.stringify(payloadToPersist, null, 2)}\n`;
  const tmpPath = `${settingsPath}.tmp-${process.pid}-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;

  let fd: number | null = null;
  try {
    fd = fs.openSync(tmpPath, 'w', 0o600);
    fs.writeFileSync(fd, serialized, 'utf8');
    try {
      fs.fsyncSync(fd);
    } catch {
      // fsync may be unsupported on some virtual filesystems
    }
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmpPath, settingsPath);
  } catch (err) {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore close cleanup failure
      }
    }
    try {
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath);
      }
    } catch {
      // ignore temp cleanup failure
    }
    throw err;
  }

  return {
    savedAt,
    settingsPath,
    backupPath,
    data: payloadToPersist,
  };
}
