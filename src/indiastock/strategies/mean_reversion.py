from __future__ import annotations

import pandas as pd

from indiastock.data.indicators import bollinger_bands, rsi
from indiastock.models import Signal, SignalAction
from indiastock.strategies.base import BaseStrategy, MarketContext


class MeanReversionStrategy(BaseStrategy):
    """RSI + Bollinger Band mean reversion for range-bound stocks: fade
    stretched moves back toward the mean, with an RSI extreme as
    confirmation."""

    name = "mean_reversion"
    period = 20
    risk_reward = 1.2

    def evaluate(self, symbol: str, ctx: MarketContext) -> Signal | None:
        df = ctx.intraday.get(symbol)
        if df is None or len(df) < self.period + 5:
            return None

        close = df["Close"]
        upper, mid, lower = bollinger_bands(close, self.period)
        r = rsi(close, 14)
        price = float(close.iloc[-1])
        if pd.isna(upper.iloc[-1]) or pd.isna(lower.iloc[-1]):
            return None

        rsi_val = float(r.iloc[-1])
        band_mid = float(mid.iloc[-1])

        if price <= float(lower.iloc[-1]) and rsi_val < 32:
            stop = price * 0.996
            risk = price - stop
            return Signal(
                strategy=self.name, symbol=symbol, action=SignalAction.LONG,
                confidence=0.55, price_hint=price, stop_loss=stop,
                target=price + risk * self.risk_reward if risk > 0 else band_mid,
                reason=f"Price at lower Bollinger band, RSI {rsi_val:.0f} oversold",
            )
        if price >= float(upper.iloc[-1]) and rsi_val > 68:
            stop = price * 1.004
            risk = stop - price
            return Signal(
                strategy=self.name, symbol=symbol, action=SignalAction.SHORT,
                confidence=0.5, price_hint=price, stop_loss=stop,
                target=price - risk * self.risk_reward if risk > 0 else band_mid,
                reason=f"Price at upper Bollinger band, RSI {rsi_val:.0f} overbought",
            )
        return None
