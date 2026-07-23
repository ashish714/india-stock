from __future__ import annotations

import logging
import time as time_mod
from datetime import datetime, timezone

from indiastock.broker.paper_broker import PaperBroker
from indiastock.config import Config
from indiastock.data import market_data, news_feed
from indiastock.engine.market_time import is_market_open
from indiastock.models import Side, SignalAction, Trade
from indiastock.risk.manager import RiskManager
from indiastock.storage.db import TradeStore
from indiastock.strategies import ALL_STRATEGIES, MarketContext

log = logging.getLogger("indiastock.runner")

INTRADAY_INTERVAL = "5m"
INTRADAY_PERIOD = "5d"


class LiveRunner:
    """Orchestrates all enabled bots in PAPER mode during NSE market hours.

    Swap `self.broker` for a real Broker implementation to go live - nothing
    else in this class needs to change since strategies only ever see a
    MarketContext and emit Signals.
    """

    def __init__(self, config: Config, broker=None, store: TradeStore | None = None):
        self.config = config
        self.broker = broker or PaperBroker()
        self.risk = RiskManager(config)
        self.store = store or TradeStore(config.db_full_path)
        self.strategies = [
            cls(config)
            for name, cls in ALL_STRATEGIES.items()
            if config.strategies.get(name, True)
        ]
        self._last_day: str | None = None

    def build_context(self) -> MarketContext:
        ctx = MarketContext()
        for symbol in self.config.watchlist:
            try:
                df = market_data.get_intraday(symbol, period=INTRADAY_PERIOD, interval=INTRADAY_INTERVAL)
                if df.empty:
                    continue
                ctx.intraday[symbol] = df
                prev = market_data.get_previous_day(symbol)
                if prev:
                    ctx.prev_day[symbol] = prev
                    ctx.pivots[symbol] = market_data.classic_pivots(prev)
                rng = market_data.opening_range(symbol)
                if rng:
                    ctx.opening_range[symbol] = rng
            except Exception as exc:  # keep the bot loop alive on data hiccups
                log.warning("data fetch failed for %s: %s", symbol, exc)

        try:
            ctx.international = market_data.international_snapshot(self.config.international_symbols)
        except Exception as exc:
            log.warning("international snapshot failed: %s", exc)

        try:
            ctx.headlines = news_feed.fetch_headlines(self.config.news_feeds)
            ctx.overall_sentiment = news_feed.aggregate_sentiment(ctx.headlines)
        except Exception as exc:
            log.warning("news fetch failed: %s", exc)

        return ctx

    def _maybe_reset_day(self) -> None:
        today = time_mod.strftime("%Y-%m-%d")
        if self._last_day != today:
            self.risk.reset_day()
            self._last_day = today

    def _last_price(self, ctx: MarketContext, symbol: str) -> float | None:
        df = ctx.intraday.get(symbol)
        if df is None or df.empty:
            return None
        return float(df["Close"].iloc[-1])

    def manage_open_positions(self, ctx: MarketContext, force_close: bool = False) -> None:
        for trade in list(self.broker.trades.values()):
            if trade.status != "OPEN":
                continue
            price = self._last_price(ctx, trade.symbol)
            if price is None:
                continue
            hit_stop = (trade.side == Side.BUY and price <= trade.stop_loss) or (
                trade.side == Side.SELL and price >= trade.stop_loss
            )
            hit_target = (trade.side == Side.BUY and price >= trade.target) or (
                trade.side == Side.SELL and price <= trade.target
            )
            if force_close or hit_stop or hit_target:
                reason = "EOD square-off" if force_close else ("stop-loss" if hit_stop else "target")
                self.broker.close_trade(trade, price, reason)
                self.risk.record_close(trade.strategy, trade.pnl or 0.0)
                self.store.upsert(trade)

    def _open_position_exists(self, symbol: str, strategy: str) -> bool:
        return any(
            t.symbol == symbol and t.strategy == strategy and t.status == "OPEN"
            for t in self.broker.trades.values()
        )

    def _persist_state(self) -> None:
        self.store.set_state({
            "realized_pnl": self.risk.realized_pnl,
            "halted": self.risk.halted,
            "halt_reason": self.risk.halt_reason,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        })

    def run_once(self) -> None:
        self._maybe_reset_day()
        if not is_market_open(self.config):
            log.info("market closed - skipping cycle")
            self._persist_state()
            return

        ctx = self.build_context()
        self.manage_open_positions(ctx)

        for strategy in self.strategies:
            ok, why = self.risk.can_trade(strategy.name)
            if not ok:
                continue
            for symbol in self.config.watchlist:
                price = self._last_price(ctx, symbol)
                if price is None or price < self.config.min_price:
                    continue
                if self._open_position_exists(symbol, strategy.name):
                    continue
                signal = strategy.evaluate(symbol, ctx)
                if signal is None or signal.action not in (SignalAction.LONG, SignalAction.SHORT):
                    continue
                qty = self.risk.position_size(signal.price_hint or price, signal.stop_loss or price)
                if qty <= 0:
                    continue
                side = Side.BUY if signal.action == SignalAction.LONG else Side.SELL
                trade = self.broker.open_trade(
                    strategy=signal.strategy, symbol=signal.symbol, side=side, qty=qty,
                    price=signal.price_hint or price, stop_loss=signal.stop_loss or price,
                    target=signal.target or price, reason=signal.reason,
                )
                self.store.upsert(trade)
                log.info("OPENED %s %s x%d @ %.2f (%s)", side.value, symbol, qty, trade.entry_price, signal.strategy)

        self._persist_state()

    def run_forever(self) -> None:
        log.info("india-stock runner starting (paper mode, watchlist=%s)", self.config.watchlist)
        while True:
            try:
                self.run_once()
            except Exception:
                log.exception("cycle failed")
            time_mod.sleep(self.config.poll_interval_seconds)
