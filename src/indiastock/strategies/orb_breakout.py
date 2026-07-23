from __future__ import annotations

from indiastock.models import Signal, SignalAction
from indiastock.strategies.base import BaseStrategy, MarketContext


class ORBBreakoutStrategy(BaseStrategy):
    """Opening Range Breakout: trade a break of the first N minutes' high/low
    with above-average volume confirmation. Classic, high-liquidity NSE
    day-trading setup."""

    name = "orb_breakout"
    # Number of leading candles of the session treated as the "opening range"
    # window (independent of the candle interval - e.g. 3x5m bars = 15 min).
    opening_bars = 3
    volume_multiple = 1.3
    risk_reward = 1.5

    def evaluate(self, symbol: str, ctx: MarketContext) -> Signal | None:
        df = ctx.intraday.get(symbol)
        rng = ctx.opening_range.get(symbol)
        if df is None or df.empty or rng is None:
            return None

        today = df.index[-1].date()
        today_df = df[df.index.map(lambda ts: ts.date()) == today]
        if len(today_df) < self.opening_bars + 1:
            return None

        orb_high, orb_low = rng
        recent = today_df.iloc[self.opening_bars:]
        if recent.empty:
            return None
        last = recent.iloc[-1]
        avg_vol = today_df["Volume"].iloc[: self.opening_bars].mean() or 1
        vol_ok = last["Volume"] >= avg_vol * self.volume_multiple

        price = float(last["Close"])

        if price > orb_high and vol_ok:
            stop = orb_low
            risk = price - stop
            return Signal(
                strategy=self.name, symbol=symbol, action=SignalAction.LONG,
                confidence=0.65, price_hint=price, stop_loss=stop,
                target=price + risk * self.risk_reward,
                reason=f"Broke opening range high {orb_high:.2f} on {last['Volume']:.0f} vol "
                       f"(>{self.volume_multiple}x avg)",
            )
        if price < orb_low and vol_ok:
            stop = orb_high
            risk = stop - price
            return Signal(
                strategy=self.name, symbol=symbol, action=SignalAction.SHORT,
                confidence=0.6, price_hint=price, stop_loss=stop,
                target=price - risk * self.risk_reward,
                reason=f"Broke opening range low {orb_low:.2f} on {last['Volume']:.0f} vol "
                       f"(>{self.volume_multiple}x avg)",
            )
        return None
