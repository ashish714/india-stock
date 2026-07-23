from __future__ import annotations

from dataclasses import dataclass, field

import pandas as pd

from indiastock.broker.paper_broker import PaperBroker
from indiastock.config import Config
from indiastock.data import market_data
from indiastock.data.market_data import PreviousDay
from indiastock.models import Side, SignalAction
from indiastock.risk.manager import RiskManager
from indiastock.strategies import ALL_STRATEGIES, MarketContext

INTERVAL = "5m"
OPENING_BARS = 3


@dataclass
class DayResult:
    date: str
    pnl: float
    trades: int
    target_hit: bool


@dataclass
class BacktestReport:
    days: list[DayResult] = field(default_factory=list)
    per_strategy: dict[str, dict] = field(default_factory=dict)
    total_trades: int = 0
    total_pnl: float = 0.0
    win_rate: float = 0.0
    daily_target: float = 1000.0

    def summary(self) -> str:
        good_days = sum(1 for d in self.days if d.target_hit)
        lines = [
            f"Backtest over {len(self.days)} trading day(s), {self.total_trades} trade(s)",
            f"Total P&L: Rs.{self.total_pnl:.2f}  |  Win rate: {self.win_rate:.0%}",
            f"Days hitting Rs.{self.daily_target:.0f} target: {good_days}/{len(self.days)}",
            "",
            "By strategy:",
        ]
        for name, s in self.per_strategy.items():
            lines.append(
                f"  {name:22s} trades={s['trades']:>3d}  win_rate={s['win_rate']:.0%}  "
                f"pnl=Rs.{s['pnl']:.2f}  avg=Rs.{s['avg']:.2f}"
            )
        return "\n".join(lines)


class Backtester:
    """Replays historical 5-minute candles (Yahoo Finance keeps ~60 days of
    5m history) through every enabled strategy, day by day, sharing one
    RiskManager across symbols so the daily target/circuit-breaker behaves
    exactly as it would live. News/international context isn't reconstructed
    historically (free feeds have no such archive), so `news_sentiment` and
    the international-bias half of `gap_and_go` are effectively neutral in
    backtests - price/volume-only strategies are the reliable signal here.
    """

    def __init__(self, config: Config, symbols: list[str] | None = None, period: str = "60d"):
        self.config = config
        self.symbols = symbols or config.watchlist
        self.period = period
        self.strategies = [
            cls(config)
            for name, cls in ALL_STRATEGIES.items()
            if config.strategies.get(name, True)
        ]

    def _prev_day_map(self, daily: pd.DataFrame) -> dict:
        out = {}
        for i in range(1, len(daily)):
            date = daily.index[i].date()
            prev = daily.iloc[i - 1]
            out[date] = PreviousDay(
                high=float(prev["High"]), low=float(prev["Low"]),
                close=float(prev["Close"]), open=float(prev["Open"]),
                volume=float(prev["Volume"]),
            )
        return out

    def run(self) -> BacktestReport:
        broker = PaperBroker()
        risk = RiskManager(self.config)

        intraday: dict[str, pd.DataFrame] = {}
        prev_day_maps: dict[str, dict] = {}
        for symbol in self.symbols:
            df = market_data.get_intraday(symbol, period=self.period, interval=INTERVAL)
            if df.empty:
                continue
            intraday[symbol] = df
            daily = market_data.get_daily_history(symbol, period="90d")
            prev_day_maps[symbol] = self._prev_day_map(daily)

        all_dates = sorted({ts.date() for df in intraday.values() for ts in df.index})

        report = BacktestReport()
        stats: dict[str, dict] = {
            s.name: {"trades": 0, "wins": 0, "pnl": 0.0} for s in self.strategies
        }

        for date in all_dates:
            risk.reset_day()
            open_by_key: dict[tuple, object] = {}
            day_frames = {
                sym: df[df.index.map(lambda ts: ts.date()) == date]
                for sym, df in intraday.items()
            }
            day_frames = {sym: d for sym, d in day_frames.items() if len(d) > OPENING_BARS}
            if not day_frames:
                continue
            max_bars = max(len(d) for d in day_frames.values())
            day_trades_count = 0

            for j in range(OPENING_BARS, max_bars):
                for symbol, day_df in day_frames.items():
                    if j >= len(day_df):
                        continue
                    slice_df = day_df.iloc[: j + 1]
                    prev = prev_day_maps.get(symbol, {}).get(date)
                    ctx = MarketContext(
                        intraday={symbol: slice_df},
                        prev_day={symbol: prev} if prev else {},
                        pivots={symbol: market_data.classic_pivots(prev)} if prev else {},
                        opening_range={
                            symbol: (
                                float(day_df["High"].iloc[:OPENING_BARS].max()),
                                float(day_df["Low"].iloc[:OPENING_BARS].min()),
                            )
                        },
                        international={},
                        headlines=[],
                        overall_sentiment=0.0,
                    )
                    bar = day_df.iloc[j]
                    price = float(bar["Close"])

                    # manage any open position on this bar (stop/target touch)
                    for strat in self.strategies:
                        key = (symbol, strat.name)
                        trade = open_by_key.get(key)
                        if trade is None:
                            continue
                        hi, lo = float(bar["High"]), float(bar["Low"])
                        hit_stop = (
                            (trade.side == Side.BUY and lo <= trade.stop_loss)
                            or (trade.side == Side.SELL and hi >= trade.stop_loss)
                        )
                        hit_target = (
                            (trade.side == Side.BUY and hi >= trade.target)
                            or (trade.side == Side.SELL and lo <= trade.target)
                        )
                        if hit_stop or hit_target:
                            exit_price = trade.stop_loss if hit_stop else trade.target
                            broker.close_trade(trade, exit_price, "stop-loss" if hit_stop else "target")
                            pnl = trade.pnl or 0.0
                            risk.record_close(strat.name, pnl)
                            stats[strat.name]["trades"] += 1
                            stats[strat.name]["pnl"] += pnl
                            if pnl > 0:
                                stats[strat.name]["wins"] += 1
                            day_trades_count += 1
                            del open_by_key[key]

                    for strat in self.strategies:
                        key = (symbol, strat.name)
                        if key in open_by_key:
                            continue
                        ok, _ = risk.can_trade(strat.name)
                        if not ok:
                            continue
                        signal = strat.evaluate(symbol, ctx)
                        if signal is None or signal.action not in (SignalAction.LONG, SignalAction.SHORT):
                            continue
                        qty = risk.position_size(signal.price_hint or price, signal.stop_loss or price)
                        if qty <= 0:
                            continue
                        side = Side.BUY if signal.action == SignalAction.LONG else Side.SELL
                        trade = broker.open_trade(
                            strategy=signal.strategy, symbol=symbol, side=side, qty=qty,
                            price=signal.price_hint or price, stop_loss=signal.stop_loss or price,
                            target=signal.target or price, reason=signal.reason,
                        )
                        open_by_key[key] = trade

            # force-close anything still open at end of day (intraday-only bots)
            for (symbol, strat_name), trade in list(open_by_key.items()):
                last_close = float(day_frames[symbol]["Close"].iloc[-1])
                broker.close_trade(trade, last_close, "EOD square-off")
                pnl = trade.pnl or 0.0
                risk.record_close(strat_name, pnl)
                stats[strat_name]["trades"] += 1
                stats[strat_name]["pnl"] += pnl
                if pnl > 0:
                    stats[strat_name]["wins"] += 1
                day_trades_count += 1

            report.days.append(
                DayResult(
                    date=str(date), pnl=risk.realized_pnl, trades=day_trades_count,
                    target_hit=risk.realized_pnl >= self.config.daily_target,
                )
            )

        total_trades = sum(s["trades"] for s in stats.values())
        total_wins = sum(s["wins"] for s in stats.values())
        report.daily_target = self.config.daily_target
        report.total_trades = total_trades
        report.total_pnl = round(sum(s["pnl"] for s in stats.values()), 2)
        report.win_rate = round(total_wins / total_trades, 3) if total_trades else 0.0
        report.per_strategy = {
            name: {
                "trades": s["trades"],
                "win_rate": round(s["wins"] / s["trades"], 3) if s["trades"] else 0.0,
                "pnl": round(s["pnl"], 2),
                "avg": round(s["pnl"] / s["trades"], 2) if s["trades"] else 0.0,
            }
            for name, s in stats.items()
        }
        return report
