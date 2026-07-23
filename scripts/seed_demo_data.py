#!/usr/bin/env python3
"""Seed the SQLite trade store with synthetic demo trades so the dashboard
can be previewed without waiting for live market hours or historical data.
Not connected to real prices - purely illustrative sample data.
"""
from __future__ import annotations

import random
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent / "src"))

from indiastock.config import Config  # noqa: E402
from indiastock.models import Side, Trade  # noqa: E402
from indiastock.storage.db import TradeStore  # noqa: E402

STRATEGIES = ["orb_breakout", "mean_reversion", "order_flow_imbalance", "news_sentiment", "gap_and_go"]
SYMBOLS = ["RELIANCE.NS", "TCS.NS", "INFY.NS", "HDFCBANK.NS", "ICICIBANK.NS",
           "SBIN.NS", "TATAMOTORS.NS", "AXISBANK.NS", "LT.NS", "ITC.NS"]
REASONS = {
    "orb_breakout": "Broke opening range high on strong volume",
    "mean_reversion": "Price at lower Bollinger band, RSI oversold",
    "order_flow_imbalance": "Buy-side volume imbalance above VWAP",
    "news_sentiment": "Positive market mood with confirming momentum",
    "gap_and_go": "Gap up with positive overnight international bias",
}


def make_trade(rng: random.Random, day_offset: int) -> Trade:
    strategy = rng.choice(STRATEGIES)
    symbol = rng.choice(SYMBOLS)
    side = rng.choice([Side.BUY, Side.SELL])
    entry_price = round(rng.uniform(300, 3200), 2)
    qty = rng.choice([5, 10, 15, 20, 25, 40])
    win = rng.random() < 0.56
    move_pct = rng.uniform(0.3, 1.6) / 100 * (1 if win else -1)
    direction = 1 if side == Side.BUY else -1
    exit_price = round(entry_price * (1 + move_pct * direction), 2)

    entry_time = datetime.now(timezone.utc) - timedelta(days=day_offset, minutes=rng.randint(0, 300))
    exit_time = entry_time + timedelta(minutes=rng.randint(5, 180))
    pnl = round((exit_price - entry_price) * qty * direction, 2)
    fees = round(abs(entry_price * qty) * 0.0006 + 20, 2)

    return Trade(
        strategy=strategy, symbol=symbol, side=side, qty=qty,
        entry_price=entry_price, entry_time=entry_time,
        stop_loss=round(entry_price * (0.99 if side == Side.BUY else 1.01), 2),
        target=round(entry_price * (1.02 if side == Side.BUY else 0.98), 2),
        exit_price=exit_price, exit_time=exit_time, status="CLOSED", mode="paper",
        reason=REASONS[strategy], exit_reason="target" if win else "stop-loss",
        fees=fees,
    )


def main() -> None:
    config = Config.load()
    store = TradeStore(config.db_full_path)
    store.clear()
    rng = random.Random(42)

    for day_offset in range(6, -1, -1):
        if (datetime.now(timezone.utc) - timedelta(days=day_offset)).weekday() >= 5:
            continue
        for _ in range(rng.randint(3, 7)):
            store.upsert(make_trade(rng, day_offset))

    # a couple of still-open positions for today
    for _ in range(2):
        t = make_trade(rng, 0)
        t.exit_price, t.exit_time, t.status, t.exit_reason = None, None, "OPEN", ""
        store.upsert(t)

    store.set_state({
        "realized_pnl": 640.0,
        "halted": False,
        "halt_reason": "",
        "updated_at": datetime.now(timezone.utc).isoformat(),
    })
    print(f"Seeded demo trades into {config.db_full_path}")


if __name__ == "__main__":
    main()
