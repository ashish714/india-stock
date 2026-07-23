from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from pathlib import Path

from indiastock.models import Side, Trade

SCHEMA = """
CREATE TABLE IF NOT EXISTS trades (
    id TEXT PRIMARY KEY,
    strategy TEXT NOT NULL,
    symbol TEXT NOT NULL,
    side TEXT NOT NULL,
    qty INTEGER NOT NULL,
    entry_price REAL NOT NULL,
    entry_time TEXT NOT NULL,
    stop_loss REAL,
    target REAL,
    exit_price REAL,
    exit_time TEXT,
    status TEXT NOT NULL,
    mode TEXT NOT NULL,
    reason TEXT,
    exit_reason TEXT,
    fees REAL DEFAULT 0,
    pnl REAL
);
CREATE INDEX IF NOT EXISTS idx_trades_status ON trades(status);
CREATE INDEX IF NOT EXISTS idx_trades_strategy ON trades(strategy);
CREATE TABLE IF NOT EXISTS bot_state (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
"""


class TradeStore:
    def __init__(self, path: str | Path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    @contextmanager
    def _conn(self):
        conn = sqlite3.connect(self.path)
        conn.row_factory = sqlite3.Row
        try:
            yield conn
            conn.commit()
        finally:
            conn.close()

    def _init_schema(self) -> None:
        with self._conn() as conn:
            conn.executescript(SCHEMA)

    def upsert(self, trade: Trade) -> None:
        with self._conn() as conn:
            conn.execute(
                """
                INSERT INTO trades (id, strategy, symbol, side, qty, entry_price,
                    entry_time, stop_loss, target, exit_price, exit_time, status,
                    mode, reason, exit_reason, fees, pnl)
                VALUES (:id, :strategy, :symbol, :side, :qty, :entry_price,
                    :entry_time, :stop_loss, :target, :exit_price, :exit_time,
                    :status, :mode, :reason, :exit_reason, :fees, :pnl)
                ON CONFLICT(id) DO UPDATE SET
                    exit_price=excluded.exit_price, exit_time=excluded.exit_time,
                    status=excluded.status, exit_reason=excluded.exit_reason,
                    fees=excluded.fees, pnl=excluded.pnl
                """,
                {
                    "id": trade.id,
                    "strategy": trade.strategy,
                    "symbol": trade.symbol,
                    "side": trade.side.value,
                    "qty": trade.qty,
                    "entry_price": trade.entry_price,
                    "entry_time": trade.entry_time.isoformat(),
                    "stop_loss": trade.stop_loss,
                    "target": trade.target,
                    "exit_price": trade.exit_price,
                    "exit_time": trade.exit_time.isoformat() if trade.exit_time else None,
                    "status": trade.status,
                    "mode": trade.mode,
                    "reason": trade.reason,
                    "exit_reason": trade.exit_reason,
                    "fees": trade.fees,
                    "pnl": trade.pnl,
                },
            )

    def all_trades(self, limit: int = 500) -> list[sqlite3.Row]:
        with self._conn() as conn:
            cur = conn.execute(
                "SELECT * FROM trades ORDER BY entry_time DESC LIMIT ?", (limit,)
            )
            return cur.fetchall()

    def open_trades(self) -> list[sqlite3.Row]:
        with self._conn() as conn:
            cur = conn.execute("SELECT * FROM trades WHERE status='OPEN'")
            return cur.fetchall()

    def closed_trades(self, limit: int = 500) -> list[sqlite3.Row]:
        with self._conn() as conn:
            cur = conn.execute(
                "SELECT * FROM trades WHERE status='CLOSED' "
                "ORDER BY exit_time DESC LIMIT ?", (limit,)
            )
            return cur.fetchall()

    def summary_by_strategy(self) -> list[sqlite3.Row]:
        with self._conn() as conn:
            cur = conn.execute(
                """
                SELECT strategy,
                       COUNT(*) AS trades,
                       SUM(CASE WHEN pnl > 0 THEN 1 ELSE 0 END) AS wins,
                       SUM(CASE WHEN pnl <= 0 THEN 1 ELSE 0 END) AS losses,
                       COALESCE(SUM(pnl), 0) AS total_pnl,
                       COALESCE(AVG(pnl), 0) AS avg_pnl
                FROM trades WHERE status='CLOSED'
                GROUP BY strategy
                ORDER BY total_pnl DESC
                """
            )
            return cur.fetchall()

    def clear(self) -> None:
        with self._conn() as conn:
            conn.execute("DELETE FROM trades")

    def set_state(self, state: dict) -> None:
        with self._conn() as conn:
            conn.execute(
                "INSERT INTO bot_state (key, value) VALUES ('runtime', ?) "
                "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                (json.dumps(state),),
            )

    def get_state(self) -> dict:
        with self._conn() as conn:
            cur = conn.execute("SELECT value FROM bot_state WHERE key='runtime'")
            row = cur.fetchone()
            return json.loads(row["value"]) if row else {}
