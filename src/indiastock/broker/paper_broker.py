from __future__ import annotations

from datetime import datetime, timezone

from indiastock.broker.base import Broker
from indiastock.models import Side, Trade

# Approximate NSE intraday-equity cost model (illustrative, not exact):
# brokerage: lower of flat fee or % of turnover, per leg
# STT (sell side only for intraday), exchange txn charges, SEBI fee, GST, stamp duty
FLAT_FEE = 20.0
PCT_FEE = 0.0003
STT_PCT = 0.00025
GST_PCT = 0.18
SLIPPAGE_BPS = 5  # 0.05% adverse slippage assumed on fill


class PaperBroker(Broker):
    """Simulated broker: fills instantly at (price +/- slippage), tracks fees."""

    def __init__(self):
        self.trades: dict[str, Trade] = {}

    def _brokerage_leg(self, turnover: float) -> float:
        pct = turnover * PCT_FEE
        base = min(FLAT_FEE, pct) if pct > 0 else FLAT_FEE
        gst = base * GST_PCT
        return round(base + gst, 2)

    def _slip(self, price: float, side: Side, entering: bool) -> float:
        adverse = (side == Side.BUY) == entering  # buying-in / selling-out both pay up
        factor = 1 + SLIPPAGE_BPS / 10_000 if adverse else 1 - SLIPPAGE_BPS / 10_000
        return round(price * factor, 2)

    def open_trade(self, strategy: str, symbol: str, side: Side, qty: int,
                    price: float, stop_loss: float, target: float, reason: str) -> Trade:
        fill = self._slip(price, side, entering=True)
        fee = self._brokerage_leg(fill * qty)
        trade = Trade(
            strategy=strategy,
            symbol=symbol,
            side=side,
            qty=qty,
            entry_price=fill,
            entry_time=datetime.now(timezone.utc),
            stop_loss=stop_loss,
            target=target,
            status="OPEN",
            mode="paper",
            reason=reason,
            fees=fee,
        )
        self.trades[trade.id] = trade
        return trade

    def close_trade(self, trade: Trade, price: float, reason: str) -> Trade:
        fill = self._slip(price, trade.side, entering=False)
        exit_turnover = fill * trade.qty
        exit_fee = self._brokerage_leg(exit_turnover)
        stt = round(exit_turnover * STT_PCT, 2)
        trade.exit_price = fill
        trade.exit_time = datetime.now(timezone.utc)
        trade.status = "CLOSED"
        trade.exit_reason = reason
        trade.fees = round(trade.fees + exit_fee + stt, 2)
        return trade

    def mark_to_market(self, trade: Trade, price: float) -> float:
        direction = 1 if trade.side == Side.BUY else -1
        return round((price - trade.entry_price) * trade.qty * direction, 2)
