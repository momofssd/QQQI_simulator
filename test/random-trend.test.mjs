import test from "node:test";
import assert from "node:assert/strict";
import { generateMarketTrends } from "../js/modules/market.js";
import { chpySoxxMoveScale, soxxMonthEndCloses } from "../js/modules/soxx-history.js";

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

test("CHPY Random replays consecutive SOXX price shocks in each sampled year", () => {
  const historicalReturns = soxxMonthEndCloses.slice(1).map(([, close], i) =>
    Math.log(close / soxxMonthEndCloses[i][1]));
  const mean = historicalReturns.reduce((total, move) => total + move, 0) / historicalReturns.length;
  const persistence = 0.5 ** (1 / 12);
  const options = { ticker: "CHPY", randomSource: seededRandom(42) };
  const path = generateMarketTrends(25, "random", options);
  assert.equal(path.length, 25);
  let deviation = 0;
  const replayedMoves = path.map(change => {
    const nextDeviation = deviation + Math.log1p(change) - Math.log1p(0.02) / 12;
    const historicalMove = mean + (nextDeviation - persistence * deviation) / chpySoxxMoveScale;
    deviation = nextDeviation;
    return historicalMove;
  });
  for (let offset = 0; offset < replayedMoves.length; offset += 12) {
    const block = replayedMoves.slice(offset, offset + 12);
    assert.ok(historicalReturns.some((_, start) =>
      block.every((change, month) => Math.abs(change - historicalReturns[start + month]) < 1e-12)));
  }
  assert.notDeepEqual(path, generateMarketTrends(25, "random", {
    ...options, randomSource: seededRandom(7),
  }));
});

test("CHPY's strongest repeated SOXX windows do not turn a 36-year run into billions", () => {
  const months = 36 * 12;
  const path = generateMarketTrends(months, "bullish", {
    ticker: "CHPY",
    randomSource: () => 0.999,
  });
  const finalValue = path.reduce((value, change) => value * (1 + change), 10_000);
  assert.ok(finalValue < 10_000 * 1.10 ** 36);
  assert.ok(finalValue > 10_000 * 1.05 ** 36);
  assert.ok(path.some(change => change < 0));
});

test("CHPY Bullish Bias skips the lowest-return SOXX windows", () => {
  const growth = path => path.reduce((value, change) => value * (1 + change), 1);
  const bottom = { ticker: "CHPY", randomSource: () => 0 };
  const randomLow = growth(generateMarketTrends(12, "random", bottom));
  const bullishLow = growth(generateMarketTrends(12, "bullish", bottom));
  assert.ok(bullishLow > randomLow);
  for (const rank of [0.1, 0.3, 0.5, 0.7, 0.9]) {
    const options = { ticker: "CHPY", randomSource: () => rank };
    const random = growth(generateMarketTrends(24, "random", options));
    const bullish = growth(generateMarketTrends(24, "bullish", options));
    assert.ok(bullish >= random);
  }
});
