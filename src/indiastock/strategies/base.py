from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field

import pandas as pd

from indiastock.data.market_data import PreviousDay
from indiastock.data.news_feed import Headline
from indiastock.models import Signal


@dataclass
class MarketContext:
    """Everything a strategy might need for one evaluation cycle, built once
    per poll by the engine and shared across all bots (cheap to pass around,
    avoids every bot re-fetching the same data)."""

    intraday: dict[str, pd.DataFrame] = field(default_factory=dict)
    prev_day: dict[str, PreviousDay] = field(default_factory=dict)
    pivots: dict[str, dict[str, float]] = field(default_factory=dict)
    opening_range: dict[str, tuple[float, float]] = field(default_factory=dict)
    international: dict[str, float] = field(default_factory=dict)
    headlines: list[Headline] = field(default_factory=list)
    overall_sentiment: float = 0.0

    def international_bias(self) -> float:
        """Aggregate overnight international signal into one score in [-1, 1].
        Positive = risk-on (US/Asia up, crude/dollar benign) => bullish bias
        for Indian markets at the open; negative = risk-off.
        """
        if not self.international:
            return 0.0
        weights = {
            "sp500": 0.3, "dow": 0.15, "nasdaq": 0.2, "nikkei": 0.15,
            "hangseng": 0.1, "ftse": 0.1, "crude_oil": -0.05, "usdinr": -0.1,
        }
        total_w = 0.0
        score = 0.0
        for label, chg in self.international.items():
            w = weights.get(label, 0.05)
            # clip each market's % move to +/-3% before weighting so one
            # outlier move doesn't dominate the composite
            score += w * max(-3.0, min(3.0, chg))
            total_w += abs(w)
        if total_w == 0:
            return 0.0
        normalized = score / total_w  # roughly in %, clip to [-1, 1]-ish scale
        return round(max(-1.0, min(1.0, normalized / 1.5)), 3)


class BaseStrategy(ABC):
    name: str = "base"

    def __init__(self, config):
        self.config = config

    @abstractmethod
    def evaluate(self, symbol: str, ctx: MarketContext) -> Signal | None:
        """Return a Signal if this strategy wants to act on `symbol`, else None."""
        ...

    def _hold(self) -> None:
        return None
