from __future__ import annotations

from abc import ABC, abstractmethod

from indiastock.models import Side, Trade


class Broker(ABC):
    """Broker interface. Implement this against a real broker (e.g. Zerodha
    Kite Connect, Upstox, Angel One SmartAPI) to go live. Only ever plug a
    live implementation in once you hold a SEBI-compliant algo registration
    for the strategy, per the 2025 SEBI retail algo-trading framework.
    """

    @abstractmethod
    def open_trade(self, strategy: str, symbol: str, side: Side, qty: int,
                    price: float, stop_loss: float, target: float, reason: str) -> Trade:
        ...

    @abstractmethod
    def close_trade(self, trade: Trade, price: float, reason: str) -> Trade:
        ...

    @abstractmethod
    def mark_to_market(self, trade: Trade, price: float) -> float:
        """Return unrealized P&L for an open trade at the given price."""
        ...
