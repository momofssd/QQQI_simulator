import test from "node:test";
import assert from "node:assert/strict";
import { applyROCTaxation } from "../js/modules/taxation.js";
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
    ...overrides,
  };
  const elements = new Map();
  const getElement = (id) => {
    if (!elements.has(id)) {
      elements.set(id, {
        value: inputs[id],
        checked: id === "stopReinvestment" && !!inputs.stopReinvestment,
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
    window.calculate();
    window.downloadCSV();
    const lines = (await csvBlob.text()).trim().split("\n");
    const headers = lines.shift().split(",");
    const rows = lines.map((line) => Object.fromEntries(
      line.split(",").map((value, index) => [headers[index], parseFloat(value)]),
    ));
    window.reset();
    assert.equal(getElement("stopReinvestment").checked, false);
    return { rows, elements, chart };
  } finally {
    globalThis.document = originals.document;
    globalThis.Chart = originals.Chart;
    globalThis.alert = originals.alert;
    Math.random = originals.random;
    URL.createObjectURL = originals.createObjectURL;
  }
}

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
