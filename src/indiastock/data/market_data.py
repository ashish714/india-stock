"""Market data access via yfinance (free, no API key).

Notes on limitations (documented rather than hidden):
- Yahoo Finance intraday data for NSE (.NS) tickers is typically delayed by
  ~15 minutes and 1m candles are only available for the trailing ~7 days.
- There is no real level-2 order book available for free, so the
  "order flow" strategy approximates imbalance from volume + VWAP deviation
  rather than true bid/ask depth. See strategies/order_flow_imbalance.py.
"""
from __future__ import annotations

import logging
import time
from dataclasses import dataclass

import pandas as pd
import yfinance as yf

log = logging.getLogger(__name__)

_CACHE: dict[str, tuple[float, object]] = {}
_EMPTY_TTL = 20  # short negative-cache so a data-source outage doesn't hammer it every call


def _cached(key: str, ttl: float, fn):
    now = time.time()
    hit = _CACHE.get(key)
    if hit and now - hit[0] < ttl:
        return hit[1]
    try:
        value = fn()
    except Exception as exc:
        log.warning("market data fetch failed for %s: %s", key, exc)
        value = pd.DataFrame()
        ttl = min(ttl, _EMPTY_TTL)
    _CACHE[key] = (now, value)
    return value


def get_intraday(symbol: str, period: str = "5d", interval: str = "5m") -> pd.DataFrame:
    """Fetch recent intraday candles for a symbol. Returns an empty
    DataFrame (never raises) if the data source is unreachable."""

    def _fetch():
        df = yf.Ticker(symbol).history(period=period, interval=interval)
        df.index.name = "datetime"
        return df

    return _cached(f"intraday:{symbol}:{period}:{interval}", ttl=45, fn=_fetch)


def get_daily_history(symbol: str, period: str = "30d") -> pd.DataFrame:
    """Returns an empty DataFrame (never raises) if unreachable."""

    def _fetch():
        return yf.Ticker(symbol).history(period=period, interval="1d")

    return _cached(f"daily:{symbol}:{period}", ttl=300, fn=_fetch)


def get_last_price(symbol: str) -> float | None:
    df = get_intraday(symbol, period="1d", interval="1m")
    if df.empty:
        df = get_daily_history(symbol, period="5d")
    if df.empty:
        return None
    return float(df["Close"].iloc[-1])


@dataclass
class PreviousDay:
    high: float
    low: float
    close: float
    open: float
    volume: float


def get_previous_day(symbol: str) -> PreviousDay | None:
    """Previous completed trading day's OHLCV (for gap/pivot analysis)."""
    df = get_daily_history(symbol, period="10d")
    if len(df) < 2:
        return None
    prev = df.iloc[-2]
    return PreviousDay(
        high=float(prev["High"]),
        low=float(prev["Low"]),
        close=float(prev["Close"]),
        open=float(prev["Open"]),
        volume=float(prev["Volume"]),
    )


def classic_pivots(prev: PreviousDay) -> dict[str, float]:
    pivot = (prev.high + prev.low + prev.close) / 3
    r1 = 2 * pivot - prev.low
    s1 = 2 * pivot - prev.high
    r2 = pivot + (prev.high - prev.low)
    s2 = pivot - (prev.high - prev.low)
    return {"pivot": pivot, "r1": r1, "r2": r2, "s1": s1, "s2": s2}


def opening_range(symbol: str, minutes: int = 15) -> tuple[float, float] | None:
    """Return (high, low) of the first `minutes` of today's session."""
    df = get_intraday(symbol, period="1d", interval="1m")
    if df.empty:
        return None
    window = df.iloc[: max(minutes, 1)]
    if window.empty:
        return None
    return float(window["High"].max()), float(window["Low"].min())


def vwap(df: pd.DataFrame) -> pd.Series:
    typical = (df["High"] + df["Low"] + df["Close"]) / 3
    cum_vol = df["Volume"].cumsum().replace(0, pd.NA)
    return (typical * df["Volume"]).cumsum() / cum_vol


def international_snapshot(symbols: dict[str, str]) -> dict[str, float]:
    """Overnight % change for each international symbol (pre-market bias input)."""
    out: dict[str, float] = {}
    for label, sym in symbols.items():
        hist = get_daily_history(sym, period="5d")
        if len(hist) < 2:
            continue
        prev_close = float(hist["Close"].iloc[-2])
        last = float(hist["Close"].iloc[-1])
        if prev_close:
            out[label] = round((last - prev_close) / prev_close * 100, 3)
    return out
