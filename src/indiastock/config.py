from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from zoneinfo import ZoneInfo

import yaml

REPO_ROOT = Path(__file__).resolve().parents[2]


@dataclass
class MarketHours:
    open: str = "09:15"
    close: str = "15:30"
    timezone: str = "Asia/Kolkata"

    @property
    def tz(self) -> ZoneInfo:
        return ZoneInfo(self.timezone)


@dataclass
class Config:
    capital: float = 100_000.0
    daily_target: float = 1000.0
    max_daily_loss: float = 600.0
    risk_per_trade_pct: float = 1.0
    max_trades_per_bot_per_day: int = 4
    min_price: float = 50.0
    mode: str = "paper"
    watchlist: list[str] = field(default_factory=list)
    index_symbol: str = "^NSEI"
    bank_index_symbol: str = "^NSEBANK"
    international_symbols: dict[str, str] = field(default_factory=dict)
    news_feeds: list[dict] = field(default_factory=list)
    strategies: dict[str, bool] = field(default_factory=dict)
    market_hours: MarketHours = field(default_factory=MarketHours)
    db_path: str = "data/trades.db"
    poll_interval_seconds: int = 60

    @property
    def db_full_path(self) -> Path:
        p = Path(self.db_path)
        return p if p.is_absolute() else REPO_ROOT / p

    @classmethod
    def load(cls, path: str | Path | None = None) -> "Config":
        path = Path(path) if path else REPO_ROOT / "config.yaml"
        raw = yaml.safe_load(path.read_text()) if path.exists() else {}
        mh = raw.pop("market_hours", {}) or {}
        cfg = cls(**{k: v for k, v in raw.items() if k in cls.__dataclass_fields__})
        cfg.market_hours = MarketHours(**mh)
        return cfg
