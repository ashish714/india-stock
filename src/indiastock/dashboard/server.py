from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from indiastock.config import Config
from indiastock.data.market_data import get_last_price
from indiastock.storage.db import TradeStore

STATIC_DIR = Path(__file__).parent / "static"


def create_app(config: Config | None = None, store: TradeStore | None = None) -> FastAPI:
    config = config or Config.load()
    store = store or TradeStore(config.db_full_path)

    app = FastAPI(title="india-stock dashboard")

    @app.get("/api/summary")
    def summary():
        state = store.get_state()
        closed = store.closed_trades(limit=5000)
        open_rows = store.open_trades()
        wins = sum(1 for r in closed if (r["pnl"] or 0) > 0)
        total_pnl_all_time = sum((r["pnl"] or 0) for r in closed)
        return {
            "capital": config.capital,
            "daily_target": config.daily_target,
            "max_daily_loss": config.max_daily_loss,
            "mode": config.mode,
            "realized_pnl_today": state.get("realized_pnl", 0.0),
            "halted": state.get("halted", False),
            "halt_reason": state.get("halt_reason", ""),
            "updated_at": state.get("updated_at"),
            "open_count": len(open_rows),
            "closed_count": len(closed),
            "win_rate": round(wins / len(closed), 3) if closed else 0.0,
            "total_pnl_all_time": round(total_pnl_all_time, 2),
        }

    @app.get("/api/positions")
    def positions():
        rows = store.open_trades()
        out = []
        for r in rows:
            row = dict(r)
            ltp = get_last_price(row["symbol"]) or row["entry_price"]
            direction = 1 if row["side"] == "BUY" else -1
            row["ltp"] = round(ltp, 2)
            row["unrealized_pnl"] = round((ltp - row["entry_price"]) * row["qty"] * direction, 2)
            out.append(row)
        return out

    @app.get("/api/trades")
    def trades(limit: int = 200):
        return [dict(r) for r in store.closed_trades(limit=limit)]

    @app.get("/api/strategies")
    def strategies():
        return [dict(r) for r in store.summary_by_strategy()]

    @app.get("/api/equity_curve")
    def equity_curve():
        rows = sorted(store.closed_trades(limit=5000), key=lambda r: r["exit_time"] or "")
        cum = 0.0
        points = []
        for r in rows:
            cum += r["pnl"] or 0.0
            points.append({"t": r["exit_time"], "pnl": round(cum, 2)})
        return points

    app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="static")
    return app


app = create_app()
