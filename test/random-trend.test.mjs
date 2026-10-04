import test from "node:test";
import assert from "node:assert/strict";
import { generateMarketTrends } from "../js/modules/market.js";

function seededRandom(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

test("Random stays on a modest twenty-year trend across different runs", () => {
  for (let seed = 1; seed <= 30; seed++) {
    const path = generateMarketTrends(240, "random", { randomSource: seededRandom(seed) });
    const finalPrice = path.reduce((price, change) => price * (1 + change), 50);
    assert.ok(Math.abs(finalPrice - 50 * 1.02 ** 20) < 1e-8);
    assert.ok(path.some((change) => change < 0));
    assert.ok(path.some((change) => change > 0));
    assert.ok(path.every((change) => Number.isFinite(change) && change > -1));
  }
});

test("Random keeps ten percent annualized volatility, below the QQQ model baseline", () => {
  const path = generateMarketTrends(240, "random", { randomSource: seededRandom(42) });
  const logs = path.map(Math.log1p);
  const mean = logs.reduce((sum, value) => sum + value, 0) / logs.length;
  const variance = logs.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (logs.length - 1);
  const volatility = Math.sqrt(variance * 12);
  assert.ok(Math.abs(volatility - 0.1) < 1e-12);
  assert.ok(volatility < 0.2);
});

test("Random changes the monthly route while retaining the modest overall trend", () => {
  const first = generateMarketTrends(120, "random", { randomSource: seededRandom(1) });
  const second = generateMarketTrends(120, "random", { randomSource: seededRandom(2) });
  assert.notDeepEqual(first, second);
  const legacy = generateMarketTrends(120, "Trace QQQ", { randomSource: seededRandom(1) });
  assert.deepEqual(first, legacy);
});

test("zero-length, one-month and constant random samples stay finite", () => {
  assert.deepEqual(generateMarketTrends(0, "random"), []);
  for (const months of [1, 12]) {
    const path = generateMarketTrends(months, "random", { randomSource: () => 0 });
    const finalFactor = path.reduce((value, change) => value * (1 + change), 1);
    assert.ok(Math.abs(finalFactor - 1.02 ** (months / 12)) < 1e-12);
    assert.ok(path.every(Number.isFinite));
  }
});

test("Neutral remains flat and the other scenarios retain positive prices", () => {
  assert.deepEqual(generateMarketTrends(12, "neutral"), Array(12).fill(0));
  for (const trend of ["bullish", "bearish"]) {
    const path = generateMarketTrends(240, trend, { randomSource: seededRandom(42) });
    assert.ok(path.every((value) => Number.isFinite(value) && value > -1));
  }
});
