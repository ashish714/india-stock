from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field

from indiastock.config import Config


@dataclass
class RiskManager:
    """Enforces the ₹1000/day goal responsibly:
    - sizes positions off a fixed % risk-per-trade (distance to stop-loss)
    - stops ALL bots for the day once daily_target profit is hit (lock in the win)
    - stops ALL bots for the day once max_daily_loss is hit (capital preservation)
    - caps trades per bot per day to avoid overtrading
    """

    config: Config
    realized_pnl: float = 0.0
    trades_today: dict[str, int] = field(default_factory=lambda: defaultdict(int))
    halted: bool = False
    halt_reason: str = ""

    def position_size(self, entry: float, stop_loss: float) -> int:
        risk_amount = self.config.capital * (self.config.risk_per_trade_pct / 100)
        per_share_risk = abs(entry - stop_loss)
        if per_share_risk <= 0:
            return 0
        qty = int(risk_amount // per_share_risk)
        # never let a single position exceed 20% of total capital in turnover
        max_by_capital = int((self.config.capital * 0.2) // entry) if entry > 0 else 0
        return max(0, min(qty, max_by_capital))

    def can_trade(self, strategy: str) -> tuple[bool, str]:
        if self.halted:
            return False, self.halt_reason
        if self.trades_today[strategy] >= self.config.max_trades_per_bot_per_day:
            return False, f"{strategy} hit max trades/day"
        return True, ""

    def record_close(self, strategy: str, pnl: float) -> None:
        self.realized_pnl = round(self.realized_pnl + pnl, 2)
        self.trades_today[strategy] += 1
        if self.realized_pnl >= self.config.daily_target:
            self.halted = True
            self.halt_reason = (
                f"Daily target of Rs.{self.config.daily_target:.0f} reached "
                f"(Rs.{self.realized_pnl:.2f}) - trading halted for today"
            )
        elif self.realized_pnl <= -self.config.max_daily_loss:
            self.halted = True
            self.halt_reason = (
                f"Max daily loss of Rs.{self.config.max_daily_loss:.0f} hit "
                f"(Rs.{self.realized_pnl:.2f}) - trading halted for today"
            )

    def reset_day(self) -> None:
        self.realized_pnl = 0.0
        self.trades_today.clear()
        self.halted = False
        self.halt_reason = ""
