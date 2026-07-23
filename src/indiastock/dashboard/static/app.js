const STRATEGY_COLORS = {
  orb_breakout: "var(--series-1)",
  mean_reversion: "var(--series-2)",
  order_flow_imbalance: "var(--series-3)",
  news_sentiment: "var(--series-4)",
  gap_and_go: "var(--series-5)",
};
const STRATEGY_LABELS = {
  orb_breakout: "ORB Breakout",
  mean_reversion: "Mean Reversion",
  order_flow_imbalance: "Order Flow",
  news_sentiment: "News Sentiment",
  gap_and_go: "Gap & Go",
};

const fmtMoney = (n) => `₹${Number(n ?? 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const fmtTime = (iso) => {
  if (!iso) return "--";
  const d = new Date(iso);
  return isNaN(d) ? iso : d.toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
};

async function getJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} -> ${r.status}`);
  return r.json();
}

function renderSummary(s) {
  document.getElementById("mode-badge").textContent = s.mode;
  document.getElementById("updated-at").textContent = s.updated_at ? `updated ${fmtTime(s.updated_at)}` : "waiting for first cycle";

  const pnlToday = document.getElementById("tile-pnl-today");
  pnlToday.textContent = fmtMoney(s.realized_pnl_today);
  pnlToday.className = "tile-value " + (s.realized_pnl_today >= 0 ? "good" : "critical");
  document.getElementById("tile-pnl-today-sub").textContent = `target ${fmtMoney(s.daily_target)} · max loss ${fmtMoney(s.max_daily_loss)}`;

  document.getElementById("tile-open").textContent = s.open_count;
  document.getElementById("tile-closed").textContent = s.closed_count;
  document.getElementById("tile-winrate").textContent = `win rate ${(s.win_rate * 100).toFixed(0)}%`;

  const totalPnl = document.getElementById("tile-total-pnl");
  totalPnl.textContent = fmtMoney(s.total_pnl_all_time);
  totalPnl.className = "tile-value " + (s.total_pnl_all_time >= 0 ? "good" : "critical");
  document.getElementById("tile-capital").textContent = `capital ${fmtMoney(s.capital)}`;

  const banner = document.getElementById("status-banner");
  if (s.halted) {
    banner.classList.remove("hidden");
    banner.classList.toggle("good", s.realized_pnl_today >= s.daily_target);
    banner.classList.toggle("critical", s.realized_pnl_today < s.daily_target);
    banner.textContent = s.halt_reason;
  } else {
    banner.classList.add("hidden");
  }
}

function renderPositions(rows) {
  document.getElementById("positions-count").textContent = `${rows.length} position${rows.length === 1 ? "" : "s"}`;
  const tbody = document.querySelector("#positions-table tbody");
  tbody.innerHTML = "";
  document.getElementById("positions-empty").classList.toggle("visible", rows.length === 0);
  for (const r of rows) {
    const tr = document.createElement("tr");
    const pnlClass = r.unrealized_pnl >= 0 ? "pnl-good" : "pnl-bad";
    tr.innerHTML = `
      <td>${r.symbol}</td>
      <td>${strategyPill(r.strategy)}</td>
      <td class="side-${r.side.toLowerCase()}">${r.side}</td>
      <td>${r.qty}</td>
      <td>${fmtMoney(r.entry_price)}</td>
      <td>${fmtMoney(r.ltp)}</td>
      <td>${fmtMoney(r.stop_loss)}</td>
      <td>${fmtMoney(r.target)}</td>
      <td class="${pnlClass}">${fmtMoney(r.unrealized_pnl)}</td>
      <td class="muted small">${fmtTime(r.entry_time)}</td>
    `;
    tbody.appendChild(tr);
  }
}

function strategyPill(name) {
  const color = STRATEGY_COLORS[name] || "var(--text-muted)";
  const label = STRATEGY_LABELS[name] || name;
  return `<span class="strategy-pill"><span class="strategy-dot" style="background:${color}"></span>${label}</span>`;
}

function renderTrades(rows) {
  document.getElementById("trades-count").textContent = `${rows.length} trade${rows.length === 1 ? "" : "s"} (newest first)`;
  const tbody = document.querySelector("#trades-table tbody");
  tbody.innerHTML = "";
  document.getElementById("trades-empty").classList.toggle("visible", rows.length === 0);
  for (const r of rows) {
    const tr = document.createElement("tr");
    const pnlClass = (r.pnl ?? 0) >= 0 ? "pnl-good" : "pnl-bad";
    tr.innerHTML = `
      <td>${r.symbol}</td>
      <td>${strategyPill(r.strategy)}</td>
      <td class="side-${r.side.toLowerCase()}">${r.side}</td>
      <td>${r.qty}</td>
      <td>${fmtMoney(r.entry_price)}</td>
      <td>${fmtMoney(r.exit_price)}</td>
      <td class="${pnlClass}">${fmtMoney(r.pnl)}</td>
      <td class="muted small">${r.exit_reason || "--"}</td>
      <td><span class="badge">${r.mode}</span></td>
      <td class="muted small">${fmtTime(r.exit_time)}</td>
    `;
    tbody.appendChild(tr);
  }
}

function renderStrategyChart(rows) {
  const legend = document.getElementById("strategy-legend");
  const chart = document.getElementById("strategy-chart");
  legend.innerHTML = "";
  chart.innerHTML = "";
  if (!rows.length) {
    chart.innerHTML = `<div class="empty-state visible">No closed trades to summarize yet.</div>`;
    return;
  }
  const maxAbs = Math.max(...rows.map((r) => Math.abs(r.total_pnl)), 1);
  for (const r of rows) {
    const color = STRATEGY_COLORS[r.strategy] || "var(--text-muted)";
    legend.insertAdjacentHTML("beforeend", `
      <span class="legend-item"><span class="legend-swatch" style="background:${color}"></span>${STRATEGY_LABELS[r.strategy] || r.strategy}</span>
    `);
    const pct = Math.min(100, (Math.abs(r.total_pnl) / maxAbs) * 100);
    const wins = r.wins || 0, losses = r.losses || 0, total = wins + losses;
    const winRate = total ? Math.round((wins / total) * 100) : 0;
    const row = document.createElement("div");
    row.className = "bar-row";
    row.innerHTML = `
      <span class="bar-label">${STRATEGY_LABELS[r.strategy] || r.strategy}</span>
      <span class="bar-track"><span class="bar-fill" style="width:${pct}%;background:${color}"></span></span>
      <span class="bar-value ${r.total_pnl >= 0 ? "pnl-good" : "pnl-bad"}">${fmtMoney(r.total_pnl)}</span>
    `;
    row.title = `${r.trades} trades · ${winRate}% win rate · avg ${fmtMoney(r.avg_pnl)}`;
    chart.appendChild(row);
  }
}

function renderEquityCurve(points) {
  const wrap = document.getElementById("equity-chart");
  wrap.innerHTML = "";
  if (points.length < 2) {
    wrap.innerHTML = `<div class="empty-state visible">Not enough closed trades yet for an equity curve.</div>`;
    return;
  }
  const width = wrap.clientWidth || 560;
  const height = 220;
  const pad = { top: 14, right: 14, bottom: 22, left: 46 };
  const values = points.map((p) => p.pnl);
  const minV = Math.min(0, ...values);
  const maxV = Math.max(0, ...values);
  const span = maxV - minV || 1;

  const x = (i) => pad.left + (i / (points.length - 1)) * (width - pad.left - pad.right);
  const y = (v) => height - pad.bottom - ((v - minV) / span) * (height - pad.top - pad.bottom);

  const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.pnl).toFixed(1)}`).join(" ");
  const zeroY = y(0).toFixed(1);
  const lineColor = values[values.length - 1] >= 0 ? "var(--good)" : "var(--critical)";

  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("width", "100%");
  svg.setAttribute("height", height);

  svg.innerHTML = `
    <line x1="${pad.left}" y1="${zeroY}" x2="${width - pad.right}" y2="${zeroY}" stroke="var(--baseline)" stroke-width="1" stroke-dasharray="3,3" />
    <path d="${path}" fill="none" stroke="${lineColor}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
  `;
  wrap.appendChild(svg);

  const tooltip = document.createElement("div");
  tooltip.className = "tooltip";
  wrap.appendChild(tooltip);

  const hoverDot = document.createElementNS(svgNS, "circle");
  hoverDot.setAttribute("r", "4");
  hoverDot.setAttribute("fill", lineColor);
  hoverDot.setAttribute("stroke", "var(--surface-1)");
  hoverDot.setAttribute("stroke-width", "2");
  hoverDot.style.display = "none";
  svg.appendChild(hoverDot);

  svg.addEventListener("mousemove", (ev) => {
    const rect = svg.getBoundingClientRect();
    const mx = ((ev.clientX - rect.left) / rect.width) * width;
    let idx = Math.round(((mx - pad.left) / (width - pad.left - pad.right)) * (points.length - 1));
    idx = Math.max(0, Math.min(points.length - 1, idx));
    const p = points[idx];
    hoverDot.setAttribute("cx", x(idx));
    hoverDot.setAttribute("cy", y(p.pnl));
    hoverDot.style.display = "block";
    tooltip.textContent = `${fmtTime(p.t)} · ${fmtMoney(p.pnl)}`;
    tooltip.style.left = `${Math.min(x(idx) + 10, width - 140)}px`;
    tooltip.style.top = `${Math.max(y(p.pnl) - 30, 0)}px`;
    tooltip.classList.add("visible");
  });
  svg.addEventListener("mouseleave", () => {
    tooltip.classList.remove("visible");
    hoverDot.style.display = "none";
  });
}

async function refresh() {
  try {
    const [summary, positions, trades, strategies, equity] = await Promise.all([
      getJSON("/api/summary"),
      getJSON("/api/positions"),
      getJSON("/api/trades?limit=200"),
      getJSON("/api/strategies"),
      getJSON("/api/equity_curve"),
    ]);
    renderSummary(summary);
    renderPositions(positions);
    renderTrades(trades);
    renderStrategyChart(strategies);
    renderEquityCurve(equity);
  } catch (err) {
    console.error("dashboard refresh failed", err);
  }
}

refresh();
setInterval(refresh, 15000);
