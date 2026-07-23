from __future__ import annotations

from indiastock.models import Signal, SignalAction
from indiastock.strategies.base import BaseStrategy, MarketContext


class GapAndGoStrategy(BaseStrategy):
    """Pre-market / previous-day-driven strategy: reads yesterday's close,
    today's opening gap, and the overnight international-market bias
    (US close, Asia session, crude, USD/INR) to decide whether to ride a
    gap continuation or fade an overextended gap."""

    name = "gap_and_go"
    min_gap_pct = 0.4
    risk_reward = 1.5

    def evaluate(self, symbol: str, ctx: MarketContext) -> Signal | None:
        df = ctx.intraday.get(symbol)
        prev = ctx.prev_day.get(symbol)
        if df is None or df.empty or prev is None or prev.close <= 0:
            return None

        today_open = float(df["Open"].iloc[0])
        price = float(df["Close"].iloc[-1])
        gap_pct = (today_open - prev.close) / prev.close * 100
        intl_bias = ctx.international_bias()  # [-1, 1]

        if abs(gap_pct) < self.min_gap_pct:
            return None

        holding_above_open = price >= today_open
        holding_below_open = price <= today_open

        # Gap-up, confirmed by positive overnight bias, and price holding the
        # gap (not filling back below the open) -> continuation long.
        if gap_pct > 0 and intl_bias > 0.1 and holding_above_open:
            stop = min(today_open, prev.close)
            risk = price - stop
            if risk <= 0:
                return None
            return Signal(
                strategy=self.name, symbol=symbol, action=SignalAction.LONG,
                confidence=min(0.5 + intl_bias / 2, 0.8), price_hint=price,
                stop_loss=stop, target=price + risk * self.risk_reward,
                reason=f"Gap up {gap_pct:+.2f}% vs prev close {prev.close:.2f}, "
                       f"positive overnight/international bias ({intl_bias:+.2f}), holding gap",
            )
        if gap_pct < 0 and intl_bias < -0.1 and holding_below_open:
            stop = max(today_open, prev.close)
            risk = stop - price
            if risk <= 0:
                return None
            return Signal(
                strategy=self.name, symbol=symbol, action=SignalAction.SHORT,
                confidence=min(0.5 + abs(intl_bias) / 2, 0.8), price_hint=price,
                stop_loss=stop, target=price - risk * self.risk_reward,
                reason=f"Gap down {gap_pct:+.2f}% vs prev close {prev.close:.2f}, "
                       f"negative overnight/international bias ({intl_bias:+.2f}), holding gap",
            )
        return None
