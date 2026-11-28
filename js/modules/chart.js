import { formatCurrency } from "./ui.js";

let rocChart = null;
const formatSharePrice = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
}).format;

export function updateChart(yearlyData, { distributionLabel = "Annual ROC", fixedShares = false } = {}) {
  const ctx = document.getElementById("rocChart").getContext("2d");

  if (rocChart) {
    rocChart.destroy();
  }

  rocChart = new Chart(ctx, {
    type: "line",
    data: {
      labels: yearlyData.map((d) => d.year),
      datasets: [
        {
          label: "Position Value",
          data: yearlyData.map((d) => d.endBalance),
          borderColor: "#00683d",
          backgroundColor: "rgba(0, 104, 61, 0.1)",
          borderWidth: 3,
          fill: true,
          yAxisID: "y",
        },
        {
          label: fixedShares ? "Annual Cash Distributions" : distributionLabel,
          data: yearlyData.map((d) => d.rocReceived),
          borderColor: "#6cae4f",
          borderWidth: 2,
          fill: false,
          yAxisID: "y",
        },
        {
          label: "Share Price",
          data: yearlyData.map((d) => d.sharePrice),
          borderColor: "#c8102e",
          borderDash: [5, 5],
          borderWidth: 2,
          hidden: fixedShares,
          fill: false,
          yAxisID: "y1",
        },
        {
          label: "Annual Tax (Includes Sale)",
          data: yearlyData.map((d) => d.taxesPaid),
          borderColor: "#d97706",
          backgroundColor: "rgba(217, 119, 6, 0.1)",
          borderWidth: 2,
          fill: false,
          yAxisID: "y",
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      elements: { point: { radius: 2 } },
      plugins: {
        legend: {
          display: true,
          position: "bottom",
          labels: {
            font: {
              size: 13,
              weight: "600",
              family: "'Helvetica Neue', Helvetica, Arial, sans-serif",
            },
            padding: 15,
            color: "#333",
          },
        },
        tooltip: {
          mode: "index",
          intersect: false,
          backgroundColor: "rgba(0, 0, 0, 0.8)",
          titleFont: {
            size: 14,
            weight: "600",
          },
          bodyFont: {
            size: 13,
          },
          padding: 12,
          callbacks: {
            label: function (context) {
              let label = context.dataset.label || "";
              if (label) {
                label += ": ";
              }
              if (context.dataset.yAxisID === "y1") {
                label += formatSharePrice(context.parsed.y);
              } else {
                label += formatCurrency(context.parsed.y);
              }
              return label;
            },
          },
        },
      },
      scales: {
        y: {
          type: "linear",
          display: true,
          position: "left",
          beginAtZero: true,
          title: {
            display: true,
            text: "Balance / Distributions / Tax ($)",
          },
          ticks: {
            callback: function (value) {
              return formatCurrency(value);
            },
            font: {
              size: 11,
            },
            color: "#666",
          },
          grid: {
            color: "rgba(0, 0, 0, 0.06)",
            drawBorder: false,
          },
        },
        y1: {
          type: "linear",
          display: "auto",
          position: "right",
          beginAtZero: false,
          title: {
            display: true,
            text: "Share Price ($)",
          },
          ticks: {
            callback: function (value) {
              return formatSharePrice(value);
            },
            font: {
              size: 11,
            },
            color: "#c8102e",
          },
          grid: {
            drawOnChartArea: false,
          },
        },
        x: {
          ticks: {
            font: {
              size: 11,
            },
            maxRotation: 45,
            minRotation: 45,
            color: "#666",
          },
          grid: {
            display: false,
          },
        },
      },
    },
  });
}

export function destroyChart() {
  if (rocChart) {
    rocChart.destroy();
    rocChart = null;
  }
}
