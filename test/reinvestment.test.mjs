import test from "node:test";
import assert from "node:assert/strict";
import { applyROCTaxation, estimateLotSaleTax } from "../js/modules/taxation.js";
import { calculateMonthlyROC } from "../js/modules/payout.js";

// Exercise the actual calculate/reset/CSV paths with a small DOM and Chart stub.
globalThis.window = {};
await import("../script.js");

async function simulate(overrides = {}) {
  const inputs = {
    initialBalance: "1000",
    qqqiPrice: "50",
    monthlyDcaAmount: "0",
    currentAge: "39",
    targetAge: "40",
    sellAge: "41",
    marketTrend: "neutral",
    annualROC: "12",
    qualifiedShare: "0",
    ...overrides,
  };
  const elements = new Map();
  const getElement = (id) => {
    if (!elements.has(id)) {
      const attributes = new Map();
      elements.set(id, {
        value: inputs[id],
        checked: id === "stopReinvestment" && !!inputs.stopReinvestment,
        getAttribute(name) { return attributes.get(name) ?? null; },
        setAttribute(name, value) { attributes.set(name, String(value)); },
        classList: { add() {}, remove() {} },
        style: {},
        scrollIntoView() {},
        getContext() { return {}; },
        insertRow() { return { classList: { add() {} }, style: {} }; },
      });
    }
    return elements.get(id);
  };
  let csvBlob;
  let chart;
  const originals = {
    document: globalThis.document,
    Chart: globalThis.Chart,
    alert: globalThis.alert,
    random: Math.random,
    createObjectURL: URL.createObjectURL,
  };
  try {
    globalThis.document = {
      getElementById: getElement,
      createElement() { return { style: {}, setAttribute() {}, click() {} }; },
      body: { appendChild() {}, removeChild() {} },
    };
    globalThis.Chart = class {
      constructor(ctx, options) { chart = options; }
      destroy() {}
    };
    globalThis.alert = (message) => assert.fail(message);
    Math.random = () => 0.5;
    URL.createObjectURL = (blob) => { csvBlob = blob; return "blob:test"; };
    const modeInputs = ["monthlyDcaAmount", "targetAge", "stopReinvestment"];
    if (inputs.oneTimePurchase) {
      window.updatePurchaseMode(true);
      assert.equal(getElement("oneTimePurchase").getAttribute("aria-pressed"), "true");
      for (const id of modeInputs) assert.equal(getElement(id).disabled, true);
    }
    window.calculate();
    if (inputs.oneTimePurchase) {
      assert.equal(getElement("projectionYearLabel").textContent, "Sell Year");
    }
    window.downloadCSV();
    const lines = (await csvBlob.text()).trim().split("\n");
    const headers = lines.shift().split(",");
    const rows = lines.map((line) => Object.fromEntries(
      line.split(",").map((value, index) => [headers[index], parseFloat(value)]),
    ));
    window.reset();
    assert.equal(getElement("stopReinvestment").checked, false);
    if (inputs.oneTimePurchase) {
      assert.equal(getElement("oneTimePurchase").getAttribute("aria-pressed"), "false");
      for (const id of modeInputs) assert.equal(getElement(id).disabled, false);
    }
    return { rows, elements, chart };
  } finally {
    globalThis.document = originals.document;
    globalThis.Chart = originals.Chart;
    globalThis.alert = originals.alert;
    Math.random = originals.random;
    URL.createObjectURL = originals.createObjectURL;
  }
}

test("CHPY pays the full distribution and reduces basis by the ROC portion", async () => {
  const { rows, chart } = await simulate({
    ticker: "CHPY",
    annualROC: "40",
    rocShare: "60",
    stopReinvestment: true,
  });
  assert.equal(rows[0]["Monthly Distribution"], 33.33);
  assert.equal(rows[0]["Tax-deferred ROC"], 20);
  assert.equal(rows[0]["Taxes Paid"], 3.2);
  assert.equal(rows[0]["Cost Basis"], 980);
  assert.equal(chart.data.datasets[1].label, "Annual Distributions");
});

test("CHPY taxes eligible qualified dividends at the lower rate", async () => {
  const { rows } = await simulate({
    ticker: "CHPY",
    annualROC: "60",
    rocShare: "20",
    qualifiedShare: "25",
    oneTimePurchase: true,
  });
  assert.equal(rows[0]["Monthly Distribution"], 50);
  assert.equal(rows[0]["Tax-deferred ROC"], 10);
  assert.equal(rows[0]["Taxes Paid"], 8.7);
  assert.equal(rows[0]["Cost Basis"], 990);
});

test("CHPY liquidation taxes gains from reduced basis by holding period", async () => {
  const inputs = {
    ticker: "CHPY",
    rocShare: "100",
    oneTimePurchase: true,
  };
  const { rows: shortTerm } = await simulate({ ...inputs, sellAge: "40" });
  assert.equal(shortTerm.at(-1)["Cost Basis"], 880);
  assert.equal(shortTerm.at(-1)["Taxes Paid"], 28.8);
  const { rows: longTerm } = await simulate({ ...inputs, sellAge: "41" });
  assert.equal(longTerm.at(-1)["Cost Basis"], 760);
  assert.equal(longTerm.at(-1)["Taxes Paid"], 36);
});

test("CHPY sale taxes both holding periods and offsets sale losses across lots", () => {
  const longTerm = { shares: 10, totalCostBasis: 470, monthAdded: 1 };
  const shortTerm = { shares: 10, totalCostBasis: 450, monthAdded: 12 };
  const shortTermLoss = { ...shortTerm, totalCostBasis: 575 };
  assert.equal(estimateLotSaleTax([longTerm, shortTerm], 50, 24), 16.5);
  assert.equal(estimateLotSaleTax([longTerm, shortTerm, shortTermLoss], 50, 24), 0.75);
  assert.equal(estimateLotSaleTax([shortTermLoss], 50, 24), 0);
});

test("day-one purchase receives the first ROC; reinvestment starts with full new basis", async () => {
  const { rows, chart } = await simulate();
  const first = rows[0];
  assert.equal(first["Monthly ROC"], 10.3);
  assert.equal(first["Tax-deferred ROC"], 10.3);
  assert.equal(first["Cost Basis"], 1000);
  assert.equal(first["Total Balance"], 1010.3);
  assert.equal(first.Shares, 20.21);
  const second = rows[1];
  assert.equal(second["Monthly ROC"], 10.41);
  assert.equal(second["Tax-deferred ROC"], 10.41);
  // Before any lot exhausts its basis, full reinvestment offsets ROC reductions.
  for (const row of rows.slice(0, 12)) assert.equal(row["Cost Basis"], 1000);
  const expected = 1000 * 1.0103 ** 12;
  assert.ok(Math.abs(rows[11]["Total Balance"] - expected) < 0.005);
  assert.ok(Math.abs(chart.data.datasets[0].data[0] - expected) < 1e-8);
});

test("blank monthly DCA projects the same results as zero monthly DCA", async () => {
  const { rows: blank } = await simulate({ monthlyDcaAmount: "" });
  const { rows: zero } = await simulate({ monthlyDcaAmount: "0" });
  assert.equal(blank[0]["Monthly ROC"], 10.3);
  assert.equal(blank[0]["Total Invested (Prin)"], 1000);
  assert.deepEqual(blank, zero);
});

test("one-time purchase collects cash ROC through sell age without DCA or reinvestment", async () => {
  const { rows, elements, chart } = await simulate({
    oneTimePurchase: true,
    monthlyDcaAmount: "500",
    targetAge: "",
  });
  assert.equal(rows.length, 24);
  for (const row of rows) {
    assert.equal(row.Shares, 20);
    assert.equal(row["Total Invested (Prin)"], 1000);
    assert.equal(row["Total Balance"], 1000);
    assert.equal(row["Monthly ROC"], 10.3);
  }
  assert.equal(rows.at(-1)["Total ROC (Cumul.)"], 247.2);
  assert.equal(rows.at(-1)["Cost Basis"], 752.8);
  assert.equal(Number(elements.get("targetYearDisplay").textContent), rows[0].Year + 2);
  assert.equal(chart.data.datasets[1].label, "Annual Cash Distributions");
  assert.equal(chart.data.datasets[2].hidden, true);
  assert.equal(chart.options.scales.y1.display, "auto");
});

test("checking stop reinvestment takes ROC as cash but keeps DCA until target age", async () => {
  const { rows, elements } = await simulate({ stopReinvestment: true, monthlyDcaAmount: "100" });
  assert.equal(rows[0]["Total Balance"], 1100);
  assert.equal(rows[0]["Cost Basis"], 1100 - rows[0]["Monthly ROC"]);
  assert.equal(rows[0].Shares, 22);
  assert.equal(rows[11]["Total Invested (Prin)"], 2200);
  for (const row of rows.slice(12)) {
    assert.equal(row["Total Invested (Prin)"], 2200);
    assert.equal(row["Total Balance"], 2200);
    assert.equal(row.Shares, 44);
  }
  assert.equal(elements.get("totalInvested").textContent, "$2,200");
});

test("default reinvestment stops at target age while ROC keeps reducing basis", async () => {
  const { rows } = await simulate();
  assert.ok(rows[11]["Total Balance"] > rows[10]["Total Balance"]);
  for (const row of rows.slice(12)) {
    assert.equal(row["Total Balance"], rows[11]["Total Balance"]);
    assert.equal(row.Shares, rows[11].Shares);
  }
  assert.ok(rows[12]["Cost Basis"] < rows[11]["Cost Basis"]);
});

test("a day-one lot without reinvestment defers only its original basis", async () => {
  const { rows, elements } = await simulate({ stopReinvestment: true, targetAge: "40", sellAge: "50" });
  assert.equal(elements.get("totalTaxDeferred").textContent, "$1,000");
  assert.equal(rows[96]["Cost Basis"], 0.9);
  assert.equal(rows[97]["Tax-deferred ROC"], 0.9);
  assert.equal(rows[97]["Cost Basis"], 0);
  assert.ok(rows[97]["Taxes Paid"] > 0);
  assert.equal(rows[98]["Tax-deferred ROC"], 0);
  assert.equal(rows[96]["Accumulated Tax"], 0);
  assert.equal(rows[98]["Accumulated Tax"], 3.66);
  // At liquidation, include both all ROC taxes and the $200 sale tax.
  assert.equal(rows.at(-1)["Accumulated Tax"], 266.89);
  assert.equal(elements.get("totalTaxesPaid").textContent, "$267");
});

test("ROC crossing zero basis taxes only the excess for each receiving lot", () => {
  const lots = [
    { shares: 10, costBasisPerShare: 0.5, totalCostBasis: 5 },
    { shares: 3, costBasisPerShare: 0, totalCostBasis: 0 },
    { shares: 2, costBasisPerShare: 5, totalCostBasis: 10 },
  ];
  const result = applyROCTaxation({ investmentLots: lots, rocPerShare: 1, blendedTaxRate: 0.2 });
  assert.equal(result.taxDeferred, 7);
  assert.equal(result.taxesPaid, 1.6);
  assert.deepEqual(lots.map((lot) => lot.totalCostBasis), [0, 0, 8]);
});

test("CHPY excess ROC uses the holding period of each lot", () => {
  const investmentLots = [
    { shares: 10, costBasisPerShare: 0, totalCostBasis: 0, monthAdded: 0 },
    { shares: 10, costBasisPerShare: 0, totalCostBasis: 0, monthAdded: 1 },
  ];
  const result = applyROCTaxation({ investmentLots, rocPerShare: 1, month: 13 });
  assert.equal(result.taxDeferred, 0);
  assert.equal(result.taxesPaid, 3.9);
});

test("zero holdings produces zero ROC and finite projections with reinvestment on or off", async () => {
  assert.deepEqual(calculateMonthlyROC({ totalShares: 0 }), { rocAmount: 0, rocPerShare: 0 });
  for (const stopReinvestment of [false, true]) {
    const { rows } = await simulate({ initialBalance: "0", stopReinvestment });
    for (const row of rows) {
      for (const key of ["Monthly ROC", "Tax-deferred ROC", "Cost Basis", "Total Balance", "Shares", "Taxes Paid"]) {
        assert.equal(row[key], 0);
      }
    }
  }
});
