import { destroyChart, updateChart } from "./js/modules/chart.js";
import { generateMarketTrends } from "./js/modules/market.js";
import { calculateMonthlyROC } from "./js/modules/payout.js";
import {
  applyROCTaxation,
  calculateCapitalGainsTax,
  estimateDividendTax,
  estimateLotSaleTax,
} from "./js/modules/taxation.js";
import { formatCurrency, setCardValue } from "./js/modules/ui.js";
import { downloadCSV as downloadCSVUtil } from "./js/modules/utils.js";

let lastMonthlyData = [];
let lastTicker = "QQQI";

// CHPY snapshot from fetch_chpy_history.py, with payouts through 2026-11-18.
const tickerDefaults = {
  QQQI: { price: 50, annualRate: 14 },
  // YieldMax calendar-year 2025 ICI data: Box 3 / total and Box 1b / Box 1a.
  CHPY: {
    price: 47.26,
    annualRate: 41.09,
    rocShare: 24.47,
    qualifiedShare: 3.73,
    annualVolatility: 0.352023,
  },
};

window.selectTicker = function selectTicker() {
  const ticker = document.getElementById("ticker").value;
  const defaults = tickerDefaults[ticker];
  const isChpy = ticker === "CHPY";
  document.getElementById("qqqiPrice").value = String(defaults.price);
  document.getElementById("annualROC").value = String(defaults.annualRate);
  document.getElementById("annualRateLabel").textContent = isChpy
    ? "Annual Distribution Rate (%)" : "Annual ROC Rate (%)";
  document.getElementById("rocShareGroup").hidden = !isChpy;
  document.getElementById("qualifiedShareGroup").hidden = !isChpy;
  document.getElementById("tickerHelp").hidden = !isChpy;
  document.getElementById("distributionRateHelp").hidden = !isChpy;
  if (isChpy) {
    document.getElementById("rocShare").value = String(defaults.rocShare);
    document.getElementById("qualifiedShare").value = String(defaults.qualifiedShare);
  }
  lastMonthlyData = [];
  document.getElementById("results").classList.remove("show");
  destroyChart();
};

function isOneTimePurchase() {
  return document.getElementById("oneTimePurchase").getAttribute("aria-pressed") === "true";
}

window.updatePurchaseMode = function updatePurchaseMode(oneTimePurchase = !isOneTimePurchase()) {
  document.getElementById("oneTimePurchase").setAttribute("aria-pressed", String(oneTimePurchase));
  for (const id of ["monthlyDcaAmount", "targetAge", "stopReinvestment"]) {
    document.getElementById(id).disabled = oneTimePurchase;
  }
};

window.calculate = function calculate() {
  const oneTimePurchase = isOneTimePurchase();
  const initialBalance = Number(document.getElementById("initialBalance").value);
  const ticker = document.getElementById("ticker")?.value || "QQQI";
  const isChpy = ticker === "CHPY";
  const sharePrice = parseFloat(document.getElementById("qqqiPrice").value);
  const monthlyDcaAmount = oneTimePurchase ? 0
    : Number(document.getElementById("monthlyDcaAmount").value);
  const currentAge = parseInt(document.getElementById("currentAge").value);
  const targetAge = oneTimePurchase ? null : parseInt(document.getElementById("targetAge").value);
  const stopReinvestment = document.getElementById("stopReinvestment").checked;
  const sellAge = parseInt(document.getElementById("sellAge").value);
  const marketTrend = document.getElementById("marketTrend").value;

  if (!Number.isFinite(initialBalance) || initialBalance < 0 ||
      !Number.isFinite(monthlyDcaAmount) || monthlyDcaAmount < 0) {
    alert("Enter nonnegative investment amounts.");
    return;
  }

  if (!Number.isFinite(currentAge) || !(sellAge > currentAge)) {
    alert("Enter a current age and a later sell age.");
    return;
  }

  if (!oneTimePurchase && !(targetAge > currentAge)) {
    alert("Target age must be greater than current age");
    return;
  }

  if (!oneTimePurchase && sellAge < targetAge) {
    alert("Sell age must be greater than or equal to target age");
    return;
  }

  const currentYear = new Date().getFullYear();
  const currentMonth = new Date().getMonth() + 1;

  // Calculate projection periods
  const totalProjectionYears = sellAge - currentAge; // Project to sell age
  const totalMonths = totalProjectionYears * 12;

  // Use the annual ROC rate from the user input
  const annualROC =
    parseFloat(document.getElementById("annualROC").value) / 100;
  const monthlyRate = annualROC / 12;
  const rocFraction = isChpy
    ? parseFloat(document.getElementById("rocShare").value) / 100
    : 1;
  const eligibleQualifiedFraction = isChpy
    ? parseFloat(document.getElementById("qualifiedShare").value) / 100
    : 0;
  if (!Number.isFinite(sharePrice) || sharePrice <= 0 ||
      !(annualROC >= 0 && annualROC <= 1) || !(rocFraction >= 0 && rocFraction <= 1) ||
      !(eligibleQualifiedFraction >= 0 && eligibleQualifiedFraction <= 1)) {
    alert("Enter a positive share price and rates between 0% and 100%.");
    return;
  }

  // Generate market trends (Monthly)
  const monthlyTrends = generateMarketTrends(
    totalMonths,
    marketTrend,
    { ...tickerDefaults[ticker], ticker },
  );

  // Initialize share tracking
  let totalShares = initialBalance / sharePrice;
  let currentSharePrice = sharePrice;
  let totalPrincipal = initialBalance; // Out-of-pocket cash
  let totalROCReceived = 0;
  let totalROCReinvested = 0;
  let totalTaxDeferred = 0;
  let totalTaxesPaid = 0;

  // Buy the initial investment on day one, before any monthly distribution.
  // Track each purchase separately so ROC reduces only its own remaining basis.
  const investmentLots = [
    {
      shares: totalShares,
      costBasisPerShare: sharePrice,
      totalCostBasis: initialBalance,
      monthAdded: 0,
    },
  ];

  const monthlyData = [];
  const chartData = [];

  let yearlyAggregate = {
    year: currentYear,
    endBalance: 0,
    rocReceived: 0,
    taxesPaid: 0,
  };

  // Simulate month by month
  for (let month = 0; month < totalMonths; month++) {
    const yearIndex = Math.floor(month / 12);
    const monthInYear = ((currentMonth + month - 1) % 12) + 1;
    const year = currentYear + Math.floor((currentMonth + month - 1) / 12);
    const age = currentAge + yearIndex;
    const beforeTarget = !oneTimePurchase && age < targetAge;

    // Update share price based on market trend
    // Monthly trends are now generated as direct monthly factors
    const monthlyVolatility = monthlyTrends[month];
    currentSharePrice = currentSharePrice * (1 + monthlyVolatility);

    // Add Monthly DCA only until target age
    if (beforeTarget && monthlyDcaAmount > 0) {
      const sharesAdded = monthlyDcaAmount / currentSharePrice;
      totalShares += sharesAdded;
      totalPrincipal += monthlyDcaAmount;

      // Add new investment lot
      investmentLots.push({
        shares: sharesAdded,
        costBasisPerShare: currentSharePrice,
        totalCostBasis: monthlyDcaAmount,
        monthAdded: month + 1,
      });
    }

    // Project weekly CHPY payouts as an equivalent monthly cash distribution.
    const balance = totalShares * currentSharePrice;
    const distribution = isChpy ? balance * monthlyRate : calculateMonthlyROC({
      balance,
      targetMonthlyROC: monthlyRate,
      monthlyVolatility,
      totalShares,
    }).rocAmount;
    const rocAmount = distribution * rocFraction;
    const rocPerShare = totalShares > 0 ? rocAmount / totalShares : 0;

    totalROCReceived += distribution;

    // Apply this distribution only to the shares that received it, including
    // the day-one purchase. Shares bought with this ROC start receiving next month.
    const { taxDeferred, taxesPaid: rocTaxes } = applyROCTaxation({
      investmentLots,
      rocPerShare,
      month: isChpy ? month + 1 : undefined,
    });
    const taxesPaid = rocTaxes + estimateDividendTax(distribution - rocAmount, eligibleQualifiedFraction);

    totalTaxDeferred += taxDeferred;
    totalTaxesPaid += taxesPaid;

    // Reinvest ROC only until target age
    if (beforeTarget && !stopReinvestment) {
      const sharesFromROC = distribution / currentSharePrice;
      totalShares += sharesFromROC;
      totalROCReinvested += distribution;

      // Reinvestment is treated like a new DCA contribution for cost basis purposes
      // It creates a new lot with the current share price as the cost basis
      investmentLots.push({
        shares: sharesFromROC,
        costBasisPerShare: currentSharePrice,
        totalCostBasis: distribution,
        monthAdded: month + 1,
      });
    }

    const endBalance = totalShares * currentSharePrice;

    // Calculate total remaining cost basis
    const totalCostBasis = investmentLots.reduce(
      (sum, lot) => sum + lot.totalCostBasis,
      0,
    );

    monthlyData.push({
      month: monthInYear,
      year: year,
      age: age,
      shares: totalShares,
      sharePrice: currentSharePrice,
      totalInvested: totalPrincipal,
      balance: endBalance,
      monthlyROC: distribution,
      rocReinvested: totalROCReceived,
      taxDeferred: taxDeferred,
      taxesPaid: taxesPaid,
      accumulatedTax: totalTaxesPaid,
      costBasis: totalCostBasis,
      trend: monthlyTrends[month],
    });

    // Aggregate for chart (yearly basis)
    yearlyAggregate.endBalance = endBalance;
    yearlyAggregate.rocReceived += distribution;
    yearlyAggregate.taxesPaid += taxesPaid;
    yearlyAggregate.sharePrice = currentSharePrice; // Take price at end of year

    if ((month + 1) % 12 === 0 || month === totalMonths - 1) {
      chartData.push({
        year: year,
        endBalance: yearlyAggregate.endBalance,
        rocReceived: yearlyAggregate.rocReceived,
        sharePrice: yearlyAggregate.sharePrice,
        taxesPaid: yearlyAggregate.taxesPaid,
      });
      yearlyAggregate = {
        year: year + 1,
        endBalance: 0,
        rocReceived: 0,
        taxesPaid: 0,
      };
    }
  }

  const finalBalance =
    monthlyData.length > 0
      ? monthlyData[monthlyData.length - 1].balance
      : totalShares * currentSharePrice;

  const finalCostBasis = investmentLots.reduce(
    (sum, lot) => sum + lot.totalCostBasis,
    0,
  );
  // Calculate the sum of the last 12 months of ROC
  const last12Months = monthlyData.slice(-12);
  const latestAnnualROC =
    last12Months.length > 0
      ? last12Months.reduce((sum, data) => sum + data.monthlyROC, 0)
      : 0;

  // Use the sum of monthly data for Total ROC Received to ensure absolute consistency
  const totalROC = monthlyData.reduce((sum, data) => sum + data.monthlyROC, 0);

  // Calculate capital gains tax on selling all shares
  const capitalGainsTax = isChpy
    ? estimateLotSaleTax(investmentLots, currentSharePrice, totalMonths)
    : calculateCapitalGainsTax(finalBalance, finalCostBasis);

  // Add capital gains tax to the last month's tax
  if (monthlyData.length > 0) {
    monthlyData[monthlyData.length - 1].taxesPaid += capitalGainsTax;
    monthlyData[monthlyData.length - 1].accumulatedTax += capitalGainsTax;
    monthlyData[monthlyData.length - 1].capitalGainsTax = capitalGainsTax;
    chartData[chartData.length - 1].taxesPaid += capitalGainsTax;
  }

  const totalAllTaxes = totalTaxesPaid + capitalGainsTax;

  // Total Invested = Out-of-pocket Principal + Reinvested ROC
  const totalInvested = totalPrincipal + totalROCReinvested;

  // Display results with dynamic font sizing
  setCardValue("totalPrincipal", totalPrincipal);
  setCardValue("totalInvested", totalInvested);
  setCardValue("totalGain", finalBalance - totalInvested + totalROC);
  setCardValue("finalBalance", finalBalance);
  setCardValue("totalROC", totalROC);
  setCardValue("latestAnnualROC", latestAnnualROC);
  setCardValue("totalTaxDeferred", totalTaxDeferred);
  setCardValue("totalROCTaxesPaid", totalTaxesPaid);
  setCardValue("capitalGainsTax", capitalGainsTax);
  setCardValue("totalTaxesPaid", totalAllTaxes);
  setCardValue("finalCostBasis", finalCostBasis);

  const projectionAge = oneTimePurchase ? sellAge : targetAge;
  document.getElementById("projectionYearLabel").textContent =
    oneTimePurchase ? "Sell Year" : "Target Year";
  document.getElementById("targetYearDisplay").textContent =
    currentYear + projectionAge - currentAge;

  // Calculate market growth statistics
  const initialMarketPrice = sharePrice;
  const finalMarketPrice = currentSharePrice;
  const totalMarketGrowthPct =
    ((finalMarketPrice - initialMarketPrice) / initialMarketPrice) * 100;
  const avgAnnualMarketGrowthPct =
    (Math.pow(finalMarketPrice / initialMarketPrice, 1 / totalProjectionYears) -
      1) *
    100;

  const avgGrowthEl = document.getElementById("avgMarketGrowth");
  const totalGrowthEl = document.getElementById("totalMarketGrowth");

  avgGrowthEl.textContent = avgAnnualMarketGrowthPct.toFixed(2) + "%";
  totalGrowthEl.textContent = totalMarketGrowthPct.toFixed(2) + "%";

  if (avgAnnualMarketGrowthPct < 0) {
    avgGrowthEl.classList.add("negative");
  } else {
    avgGrowthEl.classList.remove("negative");
  }

  if (totalMarketGrowthPct < 0) {
    totalGrowthEl.classList.add("negative");
  } else {
    totalGrowthEl.classList.remove("negative");
  }

  // Update table
  const tbody = document.getElementById("yearTableBody");
  tbody.innerHTML = "";
  monthlyData.forEach((data, index) => {
    const row = tbody.insertRow();
    const isLastRow = index === monthlyData.length - 1;

    if (data.age === targetAge && data.month === 12) {
      row.classList.add("highlight");
    }
    if (data.age === sellAge && data.month === 12) {
      row.style.backgroundColor = "#e8f5e9";
      row.style.borderLeft = "3px solid #00683d";
      row.style.fontWeight = "bold";
    }
    const monthNames = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ];

    // Highlight rows where taxes were paid
    if (data.taxesPaid > 0 && data.age !== sellAge) {
      row.style.backgroundColor = "#fff5f5";
      row.style.borderLeft = "3px solid #c8102e";
    }

    // Format tax paid cell - show breakdown for last row
    let taxPaidCell = "";
    if (isLastRow && data.capitalGainsTax) {
      const rocTax = data.taxesPaid - data.capitalGainsTax;
      taxPaidCell = `<strong style="color: #c8102e;">${formatCurrency(data.taxesPaid)}</strong><br><small style="color: #666;">(Distributions: ${formatCurrency(rocTax)}<br>Sale: ${formatCurrency(data.capitalGainsTax)})</small>`;
    } else if (data.taxesPaid > 0) {
      taxPaidCell = `<strong style="color: #c8102e;">${formatCurrency(data.taxesPaid)}</strong>`;
    } else {
      taxPaidCell = formatCurrency(data.taxesPaid);
    }

    row.innerHTML = `
                    <td>${monthNames[data.month - 1]}</td>
                    <td>${data.year}</td>
                    <td>${data.age}</td>
                    <td>${data.shares.toFixed(2)}</td>
                    <td>$${data.sharePrice.toFixed(2)}</td>
                    <td>${formatCurrency(data.totalInvested)}</td>
                    <td>${formatCurrency(data.balance)}</td>
                    <td>${formatCurrency(data.monthlyROC)}</td>
                    <td>${formatCurrency(data.rocReinvested)}</td>
                    <td>${formatCurrency(data.taxDeferred)}</td>
                    <td>${taxPaidCell}</td>
                    <td>${formatCurrency(data.accumulatedTax)}</td>
                    <td>${formatCurrency(data.costBasis)}</td>
                    <td>${data.trend >= 0 ? "+" : ""}${(data.trend * 100).toFixed(2)}%</td>
                `;
  });

  // Update chart with yearly data
  updateChart(chartData, {
    distributionLabel: isChpy ? "Annual Distributions" : "Annual ROC",
    fixedShares: oneTimePurchase,
  });

  // Store data for download
  lastMonthlyData = monthlyData;
  lastTicker = ticker;

  // Show results
  document.getElementById("results").classList.add("show");
  document
    .getElementById("results")
    .scrollIntoView({ behavior: "smooth", block: "nearest" });
};

window.downloadCSV = function downloadCSV() {
  downloadCSVUtil(lastMonthlyData, lastTicker);
};

window.reset = function reset() {
  document.getElementById("initialBalance").value = "0";
  document.getElementById("ticker").value = "QQQI";
  window.selectTicker();
  document.getElementById("monthlyDcaAmount").value = "400";
  document.getElementById("currentAge").value = "39";
  document.getElementById("targetAge").value = "50";
  document.getElementById("stopReinvestment").checked = false;
  window.updatePurchaseMode(false);
  document.getElementById("sellAge").value = "60";
  document.getElementById("marketTrend").value = "random";
};
