# india-stock

A set of rule-based day-trading bots for the Indian (NSE) market, each running
in **paper-trading** mode by default, plus a live dashboard to track their
performance. Built to explore whether a disciplined, risk-capped approach can
realistically target a small daily profit (e.g. ₹1000) without blowing up the
account on a bad day.

> **This ships in paper-trading mode only. No real orders are placed.**
> See [Going live](#going-live-real-money) before connecting real capital -
> there are real regulatory and financial risks involved.

## What's in here

- **5 independent strategies ("bots")**, each reading live NSE data via
  [yfinance](https://github.com/ranaroussi/yfinance) (free, no API key,
  ~15 min delayed):
  - `orb_breakout` - Opening Range Breakout with volume confirmation.
  - `mean_reversion` - RSI + Bollinger Band fade of stretched moves.
  - `order_flow_imbalance` - buy/sell volume-imbalance vs VWAP, a coarse
    proxy for order-book/market-maker flow (see limitation below).
  - `news_sentiment` - lexicon-based sentiment over international + Indian
    business news RSS feeds, combined with price confirmation.
  - `gap_and_go` - previous day's close/pivots + overnight international
    market bias (US close, Asia session, crude oil, USD/INR) to trade or
    fade the day's opening gap.
- **A shared risk manager** that sizes every position off a fixed
  risk-per-trade %, and **halts all bots for the day** the moment realized
  P&L hits the daily profit target (locks in the win) or the max daily loss
  (capital preservation) - configurable in `config.yaml`.
- **A paper broker** that simulates fills with slippage and an approximate
  NSE intraday-equity cost model (brokerage, STT, GST) so P&L is realistic,
  not a frictionless backtest.
- **A backtester** that replays ~60 days of 5-minute candles per symbol
  through every strategy with the same shared daily risk logic, so you can
  see historically how often the ₹1000/day target would've been hit.
- **A dashboard** (FastAPI + a small dependency-free JS frontend) showing
  open positions, closed trades, per-bot performance, and an equity curve.

## Quick start

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"

# optional: populate the dashboard with synthetic sample trades to look around
python scripts/seed_demo_data.py

# start the dashboard
python run.py dashboard --port 8787
# open http://localhost:8787

# in another terminal: run a historical backtest
python run.py backtest --days 60d

# start the live paper-trading bots (only acts during NSE hours, Mon-Fri 09:15-15:30 IST)
python run.py bots
```

Run the tests with `pytest`.

Edit `config.yaml` to change the watchlist, capital, daily target/max loss,
risk per trade, or to turn individual strategies on/off.

## Architecture

```
src/indiastock/
  config.py, models.py          # Config loader, Signal/Trade/Side dataclasses
  data/
    market_data.py              # yfinance wrapper: candles, prev-day, pivots,
                                 # opening range, VWAP, international snapshot
    news_feed.py                # RSS headlines + lexicon sentiment scoring
    indicators.py                # RSI, Bollinger Bands
  broker/
    base.py                     # Broker interface (implement this to go live)
    paper_broker.py              # simulated fills + fees
  risk/manager.py                # position sizing + daily target/loss circuit breaker
  strategies/                    # the 5 bots, each: evaluate(symbol, ctx) -> Signal|None
  engine/
    runner.py                    # live loop: builds context, runs bots, manages exits
    backtester.py                # historical replay with the same risk logic
    market_time.py               # NSE session-hours check
  storage/db.py                  # SQLite trade log + runtime state
  dashboard/                     # FastAPI API + static dashboard UI
```

Every strategy only ever sees a `MarketContext` (candles, previous day, pivots,
opening range, international bias, news) and returns a `Signal`. That's the
seam for adding a 6th bot, or for backtesting/live-running to share identical
strategy code.

## Known limitations (read before trusting the numbers)

- **Free data, not a real order book.** yfinance intraday data for `.NS`
  tickers is delayed and 1-minute candles only go back ~7 days (5-minute,
  ~60 days). There's no real level-2 depth available for free, so
  `order_flow_imbalance` approximates buy/sell pressure from candle volume
  vs VWAP rather than true bid/ask depth - it will not behave like an actual
  market-maker's order-flow signal.
- **No historical news archive.** The backtester can't reconstruct what
  headlines existed on a past day, so `news_sentiment` and the
  international-bias half of `gap_and_go` are effectively neutral in
  backtests. Trust their live/paper performance over backtested numbers.
- **A ₹1000/day target is not guaranteed.** Position sizing and the circuit
  breakers make losses bounded and disciplined, they don't make profit
  certain. Some days will hit the max-loss halt instead of the target - that
  is the system working as designed, not a bug.
- **Backtests ignore intraday order-execution nuance** (partial fills,
  circuit limits, illiquidity at the exact stop/target price).

## Going live (real money)

This project intentionally stops at paper trading. To place real orders you
would need to:

1. Implement `indiastock.broker.base.Broker` against a real broker's API
   (e.g. Zerodha Kite Connect, Upstox, Angel One SmartAPI) and swap it in for
   `PaperBroker` in `engine/runner.py`.
2. Register the strategy under SEBI's algo-trading framework for retail
   investors (effective 2025) - retail algorithmic orders must go through a
   broker-tagged, exchange-approved strategy ID; unregistered automated
   order placement is not compliant.
3. Re-validate risk limits, slippage assumptions, and order types against
   your real broker's margin/product rules (MIS/intraday square-off times,
   freeze quantity limits, etc.) before sizing positions with real capital.

Until then, treat every number this project produces as a paper-trading
simulation for research and education, not investment advice.
