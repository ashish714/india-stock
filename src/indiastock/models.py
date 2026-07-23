from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import datetime
from enum import Enum


class Side(str, Enum):
    BUY = "BUY"
    SELL = "SELL"


class SignalAction(str, Enum):
    LONG = "LONG"
    SHORT = "SHORT"
    EXIT = "EXIT"
    HOLD = "HOLD"


@dataclass
class Signal:
    """A trading decision emitted by a strategy for one symbol."""

    strategy: str
    symbol: str
    action: SignalAction
    confidence: float  # 0..1
    reason: str
    price_hint: float | None = None
    stop_loss: float | None = None
    target: float | None = None


@dataclass
class Trade:
    """A single round-trip (or currently-open) paper/live trade."""

    id: str = field(default_factory=lambda: uuid.uuid4().hex[:10])
    strategy: str = ""
    symbol: str = ""
    side: Side = Side.BUY
    qty: int = 0
    entry_price: float = 0.0
    entry_time: datetime = field(default_factory=datetime.utcnow)
    stop_loss: float = 0.0
    target: float = 0.0
    exit_price: float | None = None
    exit_time: datetime | None = None
    status: str = "OPEN"  # OPEN | CLOSED
    mode: str = "paper"  # paper | live
    reason: str = ""
    exit_reason: str = ""
    fees: float = 0.0

    @property
    def pnl(self) -> float | None:
        if self.exit_price is None:
            return None
        direction = 1 if self.side == Side.BUY else -1
        gross = (self.exit_price - self.entry_price) * self.qty * direction
        return round(gross - self.fees, 2)

    @property
    def unrealized_pnl(self) -> float:
        return 0.0  # filled in by caller with live price when OPEN
