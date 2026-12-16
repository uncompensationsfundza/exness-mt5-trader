import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateOrderStopsFromPips,
  resolveSymbolPipSize,
  roundVolumeToStep,
  SL_TP_MAX_PIPS,
  SL_TP_MIN_PIPS,
  validateSlTpSettings,
} from '../src/services/mt5OrderMath';

describe('MT5 Order Math & SL/TP Validation', () => {
  it('enforces valid Stop Loss and Take Profit pip bounds', () => {
    assert.equal(SL_TP_MIN_PIPS, 1);
    assert.equal(SL_TP_MAX_PIPS, 100);

    const ok = validateSlTpSettings(true, 30, 15);
    assert.equal(ok.valid, true);
    assert.equal(ok.effectiveTakeProfitPips, 30);

    const tpDisabled = validateSlTpSettings(false, 25, 20);
    assert.equal(tpDisabled.valid, true);
    assert.equal(tpDisabled.effectiveTakeProfitPips, 0);

    const badSl = validateSlTpSettings(true, 20, 0);
    assert.equal(badSl.valid, false);
    assert.ok(badSl.errors.stopLossPips);

    const badTp = validateSlTpSettings(true, 150, 20);
    assert.equal(badTp.valid, false);
    assert.ok(badTp.errors.takeProfitPips);
  });

  it('resolves symbol pip sizes accurately across Forex, JPY, Metals, and Crypto', () => {
    assert.equal(
      resolveSymbolPipSize({ symbol: 'EURUSDm', decimals: 5, point: 0.00001 }),
      0.0001
    );
    assert.equal(
      resolveSymbolPipSize({ symbol: 'USDJPYm', decimals: 3, point: 0.001 }),
      0.01
    );
    assert.equal(
      resolveSymbolPipSize({ symbol: 'XAUUSDm', decimals: 2, point: 0.01 }),
      0.1
    );
    assert.equal(
      resolveSymbolPipSize({ symbol: 'BTCUSDm', decimals: 2, point: 0.01 }),
      1.0
    );
  });

  it('rounds and clamps order volume strictly to broker step limits', () => {
    assert.equal(roundVolumeToStep(0.001, 0.01, 50, 0.01), 0.01);
    assert.equal(roundVolumeToStep(0.146, 0.01, 50, 0.01), 0.15);
    assert.equal(roundVolumeToStep(0.14, 0.1, 10, 0.1), 0.1);
    assert.equal(roundVolumeToStep(120, 0.01, 50, 0.01), 50);
  });

  it('calculates BUY and SELL stop loss and take profit levels from pips and enforces broker stops level', () => {
    const buyStops = calculateOrderStopsFromPips({
      side: 'BUY',
      bid: 1.1,
      ask: 1.1002,
      stopLossPips: 15,
      takeProfitPips: 30,
      enableTakeProfit: true,
      symbolSpec: {
        symbol: 'EURUSDm',
        decimals: 5,
        point: 0.00001,
        tradeStopsLevel: 10,
      },
    });
    assert.equal(buyStops.ok, true);
    assert.equal(buyStops.entryPrice, 1.1002);
    assert.equal(buyStops.sl, 1.0987);
    assert.equal(buyStops.tp, 1.1032);

    const sellStops = calculateOrderStopsFromPips({
      side: 'SELL',
      bid: 2650.0,
      ask: 2650.3,
      stopLossPips: 20,
      takeProfitPips: 40,
      enableTakeProfit: false,
      symbolSpec: {
        symbol: 'XAUUSDm',
        decimals: 2,
        point: 0.01,
      },
    });
    assert.equal(sellStops.ok, true);
    assert.equal(sellStops.entryPrice, 2650.0);
    assert.equal(sellStops.sl, 2652.0);
    assert.equal(sellStops.tp, 0);

    const tooClose = calculateOrderStopsFromPips({
      side: 'BUY',
      bid: 1.1,
      ask: 1.1002,
      stopLossPips: 1,
      takeProfitPips: 10,
      enableTakeProfit: true,
      symbolSpec: {
        symbol: 'EURUSDm',
        decimals: 5,
        point: 0.00001,
        tradeStopsLevel: 50,
      },
    });
    assert.equal(tooClose.ok, false);
    assert.match(tooClose.error || '', /minimum stops level/i);
  });
});
