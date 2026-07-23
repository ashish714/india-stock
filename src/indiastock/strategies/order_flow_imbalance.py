from __future__ import annotations

from indiastock.data.market_data import vwap
from indiastock.models import Signal, SignalAction
from indiastock.strategies.base import BaseStrategy, MarketContext


class OrderFlowImbalanceStrategy(BaseStrategy):
    """Approximates order-book / "smart money" imbalance without real L2
    depth (free data feeds don't expose bid/ask depth). Proxy: split each
    candle's volume into up-tick vs down-tick buckets by close-vs-open, and
    compare against VWAP to infer buy/sell pressure - similar to how a
    market-maker desk reads flow, just coarser."""

    name = "order_flow_imbalance"
    lookback = 20
    imbalance_threshold = 0.62
    risk_reward = 1.5

    def evaluate(self, symbol: str, ctx: MarketContext) -> Signal | None:
        df = ctx.intraday.get(symbol)
        if df is None or len(df) < self.lookback + 1:
            return None

        window = df.iloc[-self.lookback:]
        up_vol = window.loc[window["Close"] >= window["Open"], "Volume"].sum()
        down_vol = window.loc[window["Close"] < window["Open"], "Volume"].sum()
        total = up_vol + down_vol
        if total <= 0:
            return None
        buy_pressure = up_vol / total

        vw = vwap(df).iloc[-1]
        price = float(df["Close"].iloc[-1])
        if vw != vw:  # NaN
            return None
        vw = float(vw)

        if buy_pressure >= self.imbalance_threshold and price > vw:
            stop = min(vw, price * 0.995)
            risk = price - stop
            if risk <= 0:
                return None
            return Signal(
                strategy=self.name, symbol=symbol, action=SignalAction.LONG,
                confidence=round(buy_pressure, 2), price_hint=price, stop_loss=stop,
                target=price + risk * self.risk_reward,
                reason=f"Buy-side volume imbalance {buy_pressure:.0%} over last "
                       f"{self.lookback} candles, price above VWAP {vw:.2f}",
            )
        sell_pressure = 1 - buy_pressure
        if sell_pressure >= self.imbalance_threshold and price < vw:
            stop = max(vw, price * 1.005)
            risk = stop - price
            if risk <= 0:
                return None
            return Signal(
                strategy=self.name, symbol=symbol, action=SignalAction.SHORT,
                confidence=round(sell_pressure, 2), price_hint=price, stop_loss=stop,
                target=price - risk * self.risk_reward,
                reason=f"Sell-side volume imbalance {sell_pressure:.0%} over last "
                       f"{self.lookback} candles, price below VWAP {vw:.2f}",
            )
        return None
