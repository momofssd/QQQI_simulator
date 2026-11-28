const ORDINARY_TAX_RATE = 0.24;
const LONG_TERM_TAX_RATE = 0.15;

function isLongTerm(lot, month) {
  return month - lot.monthAdded > 12;
}

export function applyROCTaxation({
  investmentLots,
  rocPerShare,
  blendedTaxRate = 0.6 * LONG_TERM_TAX_RATE + 0.4 * ORDINARY_TAX_RATE,
  month,
}) {
  let taxDeferred = 0;
  let taxesPaid = 0;

  // Caller supplies only lots that held shares for this distribution.
  // Each share receives rocPerShare; reduce each lot's basis independently.
  for (let i = 0; i < investmentLots.length; i++) {
    const lot = investmentLots[i];
    const lotROC = rocPerShare * lot.shares;
    const excessRate = month === undefined ? blendedTaxRate
      : isLongTerm(lot, month) ? LONG_TERM_TAX_RATE : ORDINARY_TAX_RATE;

    if (lot.costBasisPerShare > 0) {
      // ROC reduces cost basis per share
      const basisReductionPerShare = Math.min(
        rocPerShare,
        lot.costBasisPerShare,
      );
      lot.costBasisPerShare -= basisReductionPerShare;
      lot.totalCostBasis = lot.shares * lot.costBasisPerShare;

      const taxDeferredForLot = basisReductionPerShare * lot.shares;
      taxDeferred += taxDeferredForLot;

      // If this lot's cost basis is now zero, any remaining ROC to this lot is taxable
      if (lot.costBasisPerShare === 0 && rocPerShare > basisReductionPerShare) {
        const excessROCPerShare = rocPerShare - basisReductionPerShare;
        const taxableGain = excessROCPerShare * lot.shares;
        taxesPaid += taxableGain * excessRate;
      }
    } else {
      // Cost basis already at zero - all ROC for this lot is taxable
      const taxableGain = lotROC;
      taxesPaid += taxableGain * excessRate;
    }
  }

  return { taxDeferred, taxesPaid };
}

export function estimateDividendTax(taxableDividend, eligibleQualifiedShare) {
  const qualifiedDividend = taxableDividend * eligibleQualifiedShare;
  const ordinaryDividend = taxableDividend - qualifiedDividend;
  return ordinaryDividend * ORDINARY_TAX_RATE + qualifiedDividend * LONG_TERM_TAX_RATE;
}

export function estimateLotSaleTax(investmentLots, salePrice, saleMonth) {
  let shortTermNetGain = 0;
  let longTermNetGain = 0;
  for (const lot of investmentLots) {
    const gain = lot.shares * salePrice - lot.totalCostBasis;
    if (isLongTerm(lot, saleMonth)) {
      longTermNetGain += gain;
    } else {
      shortTermNetGain += gain;
    }
  }

  // A net loss in one holding-period category offsets a net gain in the other.
  const shortTermTaxableGain = Math.max(0, shortTermNetGain + Math.min(0, longTermNetGain));
  const longTermTaxableGain = Math.max(0, longTermNetGain + Math.min(0, shortTermNetGain));
  return shortTermTaxableGain * ORDINARY_TAX_RATE + longTermTaxableGain * LONG_TERM_TAX_RATE;
}

export function calculateCapitalGainsTax(balance, costBasis, rate = 0.2) {
  const capitalGain = balance - costBasis;
  return capitalGain > 0 ? capitalGain * rate : 0;
}
