# ETF DCA Simulator

Simulates dollar-cost averaging and distribution reinvestment for **QQQI** and **CHPY**. Select either ticker to load its starting assumptions.

## CHPY historical calibration

Run `python fetch_chpy_history.py` from the project directory. The script reads the supplied [weekly distributions](chpy_distributions.csv), fetches daily closes for CHPY and SOXX from Yahoo Finance, and writes [matched payouts and prices](chpy_price_distributions.csv). Each weekly rate equals the per-share payout divided by the previous trading session’s close. The CSV also records the ex-date close. The script leaves unavailable price matches blank and excludes them from the rate estimates.

- The 84 payouts through November 18, 2026 averaged **0.7903% per week**. Multiplying by 52 gives the default **41.09%** annual distribution assumption. The calculator applies the entered rate throughout the projection. Actual payouts can vary. [YieldMax CHPY fund page](https://yieldmaxetfs.com/our-etfs/chpy/)
- The starting price is CHPY’s **$47.26** close on November 27, 2026.

### CHPY price scenarios

**Random** samples consecutive months from historical SOXX price windows and runs them around an assumed **2%** annual share-price trend. **Bullish Bias** skips the weakest quarter of windows by compounded return and uses a **5%** annual trend. These are illustrative price assumptions with distributions modeled separately. Both scenarios scale SOXX's deviations from its historical average by **0.8805**, the observed volatility ratio, and let the accumulated effect of past shocks halve each year. The snapshot uses split-adjusted month-end closes from November 2021 through October 2026. [Yahoo Finance SOXX history](https://finance.yahoo.com/quote/SOXX/history/)

**Bearish Bias** uses **35.20%** annualized volatility, calculated by applying the same volatility ratio to SOXX's five-year daily volatility.

To refresh the saved monthly history, run `python fetch_chpy_history.py --soxx-history js/modules/soxx-history.js`.

### CHPY tax assumptions

YieldMax’s final 2025 tax report classified **24.47%** of CHPY’s payouts as ROC and **75.53%** as taxable dividends, including **2.82%** of the full payout reported as qualified dividends. The calculator uses the final report for its starting assumptions. The ROC percentages in the distribution history are preliminary issuer estimates. [YieldMax 2025 final tax report, pages 8–9](https://yieldmaxetfs.com/wp-content/uploads/TaxDocuments/All%20Funds%20Tax%20Documents/2025%20ICI%20Primary%20Layout%20%E2%80%93%20YieldMax.pdf)

ROC reduces each lot’s remaining basis. Additional ROC after a lot reaches zero basis is a capital gain. The model assumes 24% for ordinary dividends and short-term gains and 15% for eligible qualified dividends and long-term gains. Its default assumes that 3.73% of taxable dividends qualify for the lower rate. It uses gross payouts for reinvestment and tracks the modeled taxes separately. Gains and losses are netted within the simulated sale. Offsets against earlier distributions, other investments, and carryforwards are outside the projection. Use the final Form 1099-DIV and your own holding periods for actual tax reporting. [IRS Publication 550](https://www.irs.gov/publications/p550)

## What is QQQI?

QQQI is an ETF that seeks to provide high income through an options strategy on the Nasdaq-100 index. A significant portion of its distributions is often classified as **Return of Capital (ROC)**.

### QQQI Tax Efficiency (The "Deferral Rule")

Unlike traditional dividends which are taxed in the year they are received, QQQI's ROC distributions follow a specific tax deferral path:

1.  **Basis Reduction**: When you receive ROC, it is not immediately taxable. Instead, it reduces your **cost basis** for that specific "lot" of shares.
2.  **Tax Deferral**: Taxes are deferred until you sell the shares or until your cost basis reaches **$0**.
3.  **Excess ROC**: Once a lot’s basis reaches $0, additional ROC is a capital gain. The QQQI projection uses a legacy blended 18.6% tax assumption for this amount.

## Simulator Logic

This simulator calculates the long-term growth of a position in either fund by modeling the following.

### 1. Market Simulation

- **Volatility & Trends**: QQQI uses a monthly model with a preset drift and volatility. CHPY’s Random and Bullish Bias scenarios sample historical SOXX price paths.

### 2. Share Tracking (FIFO Method)

- The initial investment is purchased on day one at the entered QQQI price, before the first monthly distribution. The simulator tracks every purchase (initial investment, monthly DCA, and ROC reinvestments) as individual **Investment Lots**.
- This is crucial because each lot has its own unique cost basis that is reduced independently by ROC distributions.

### 3. ROC and Reinvestment

- **Monthly Distribution**: Calculated based on the annual ROC rate set by the user.
- **Reinvestment**: By default, the full ROC amount is used to purchase new shares until target age. Check **Stop reinvestment** to receive distributions as cash from the start; monthly DCA continues until target age.
- **Distribution Timing**: Monthly DCA is purchased before that month's distribution. ROC reduces the basis of the receiving lots before reinvestment creates a new lot. That new lot first receives ROC the following month.
- **Tax-deferred ROC**: This displays the amount of ROC that reduced cost basis, rather than an estimate of tax dollars saved.
- **Compounding**: Reinvested ROC increases the total share count, which in turn increases future ROC distributions.

### 4. Taxation Engine (`taxation.js`)

- **Step-by-Step Deferral**: For every month, the simulator calculates the distribution per share and reduces the basis of each lot that received it.
- **Cost Basis Tracking**: It reduces the `costBasisPerShare` for each lot.
- **Excess ROC**: The simulator uses the selected ticker’s tax assumptions for any ROC that exceeds the lot’s remaining basis.
- **Final Sale Tax**: Upon the "Sell Age," the simulator calculates the final capital gains tax on the remaining balance minus the remaining total cost basis.

## How to Use

1.  **Initial Setup**: Enter your starting balance and current QQQI price.
2.  **Timeline**: Set your current age, target age (when DCA and reinvestment stops), and sell age (for final liquidation calculation).
3.  **Market Assumptions**: Choose a market trend and expected annual ROC percentage.
4.  **Calculate**: View the monthly breakdown of share growth, tax deferral amounts, and the impact of the $0 cost basis "cliff."

Leave **Monthly DCA Amount** blank to contribute $0 per month. For a single initial investment that pays distributions in cash, turn on **One-time purchase**, enter the initial investment and sell age, and select **Calculate**. The projection uses the initial shares through the sell age.

## Technical Implementation

- **Frontend**: Vanilla JavaScript, HTML5, CSS3.
- **Charts**: Chart.js for visualizing balance growth and income.
- **Modules**: Modular JS architecture for market logic, taxation, and UI updates.

---

_Disclaimer: This simulator is for educational purposes only and does not constitute financial or tax advice. Always consult with a qualified tax professional regarding Section 1256 and ROC tax treatments._
