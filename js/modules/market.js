import { chpySoxxMoveScale, soxxMonthEndCloses } from "./soxx-history.js";

const soxxLogReturns = soxxMonthEndCloses.slice(1).map(([, close], index) =>
  Math.log(close / soxxMonthEndCloses[index][1]),
);

function rankSoxxBlocks(length) {
  const blocks = soxxLogReturns.slice(length - 1).map((_, start) => {
    const returns = soxxLogReturns.slice(start, start + length);
    return { returns, growth: returns.reduce((sum, change) => sum + change, 0) };
  });
  return blocks.sort((first, second) => first.growth - second.growth);
}

const soxxAnnualBlocks = rankSoxxBlocks(12);
const averageSoxxMonth = soxxLogReturns.reduce((sum, change) => sum + change, 0)
  / soxxLogReturns.length;
const monthlyPersistence = 0.5 ** (1 / 12);

function sampleSoxxHistory(months, bullish, randomSource) {
  const monthlyTrend = Math.log1p(bullish ? 0.05 : 0.02) / 12;
  const trends = [];
  let deviation = 0;
  for (let remaining = Math.ceil(months); remaining > 0; remaining -= 12) {
    const length = Math.min(12, remaining);
    const blocks = length === 12 ? soxxAnnualBlocks : rankSoxxBlocks(length);
    const firstEligible = bullish ? Math.floor(blocks.length / 4) : 0;
    const index = firstEligible + Math.floor(randomSource() * (blocks.length - firstEligible));
    for (const change of blocks[index].returns) {
      // Replay SOXX's monthly shocks. The accumulated effect of older shocks
      // halves each year, so a strong historical stretch doesn't set the
      // growth rate for the rest of the projection.
      const nextDeviation = monthlyPersistence * deviation
        + (change - averageSoxxMonth) * chpySoxxMoveScale;
      trends.push(Math.expm1(monthlyTrend + nextDeviation - deviation));
      deviation = nextDeviation;
    }
  }
  return trends;
}

export function generateMarketTrends(
  months,
  trendType,
  { ticker, annualVolatility, randomSource = Math.random } = {},
) {
  if (ticker === "CHPY" && (trendType === "random" || trendType === "bullish")) {
    return sampleSoxxHistory(months, trendType === "bullish", randomSource);
  }

  const trends = [];

  // QQQ statistics (QQQI has 0.8 beta, so multiply volatility by 0.88)
  // QQQ historical: ~13% annual return, ~20% annualized volatility
  const qqqBeta = 0.1;
  const qqqAnnualReturn = 0.13;
  const qqqAnnualVolatility = 0.2; // Standard deviation

  // Convert to monthly parameters
  // Monthly return = annual / 12 (simplified)
  // Monthly volatility = annual / sqrt(12)
  const qqqMonthlyReturn = qqqAnnualReturn / 12;
  const qqqMonthlyVolatility = qqqAnnualVolatility / Math.sqrt(12); // ~5.77% monthly

  // Apply QQQI's 0.88 beta
  const baseMonthlyReturn = qqqMonthlyReturn * qqqBeta;
  const baseMonthlyVol = annualVolatility === undefined
    ? qqqMonthlyVolatility * qqqBeta
    : annualVolatility / Math.sqrt(12);

  // Adjust base return by trend type
  let trendMultiplier = 1.0;
  let volatilityMultiplier = 1.0;

  if (trendType === "bullish") {
    // Bullish case: 3% annual growth mean with randomness
    // 3% annual return = ~0.25% monthly return
    trendMultiplier = 0.03 / 12 / baseMonthlyReturn;
    volatilityMultiplier = 1.0;
  } else if (trendType === "bearish") {
    trendMultiplier = -2.0; // Negative returns (bear market)
    volatilityMultiplier = 1.5; // Higher volatility in bear market
  } else if (trendType === "neutral") {
    trendMultiplier = 0; // No drift
    volatilityMultiplier = 0; // No volatility
  } else if (trendType === "random") {
    trendMultiplier = 1.0; // Normal long-term average
    volatilityMultiplier = 1.0; // Normal volatility
  }

  // Generate monthly returns using random walk with drift
  for (let month = 0; month < months; month++) {
    if (trendType === "neutral") {
      trends.push(0);
    } else {
      // Drift component (expected monthly return)
      const drift = baseMonthlyReturn * trendMultiplier;

      // Random component (volatility shock)
      // Box-Muller transform for normal distribution
      const u1 = 1 - randomSource();
      const u2 = randomSource();
      const normalRandom =
        Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      const volatilityShock =
        normalRandom * baseMonthlyVol * volatilityMultiplier;

      // Monthly return = drift + random shock
      const monthlyReturn = drift + volatilityShock;

      trends.push(annualVolatility === undefined
        ? monthlyReturn
        : Math.expm1(monthlyReturn - (baseMonthlyVol * volatilityMultiplier) ** 2 / 2));
    }
  }

  return trends;
}
