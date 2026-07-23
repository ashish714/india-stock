from __future__ import annotations

from indiastock.data.news_feed import symbol_relevant_headlines
from indiastock.models import Signal, SignalAction
from indiastock.strategies.base import BaseStrategy, MarketContext


class NewsSentimentStrategy(BaseStrategy):
    """Combines broad international/domestic news sentiment with any
    stock-specific headlines to bias intraday direction. Conservative by
    design: only acts when sentiment is unambiguous and the price is
    already confirming the same direction (avoids trading news alone)."""

    name = "news_sentiment"
    sentiment_threshold = 0.25
    risk_reward = 1.3

    def evaluate(self, symbol: str, ctx: MarketContext) -> Signal | None:
        df = ctx.intraday.get(symbol)
        if df is None or len(df) < 6:
            return None

        stock_news = symbol_relevant_headlines(ctx.headlines, symbol)
        if stock_news:
            stock_sentiment = sum(h.sentiment for h in stock_news) / len(stock_news)
        else:
            stock_sentiment = 0.0

        combined = 0.6 * ctx.overall_sentiment + 0.4 * stock_sentiment
        price = float(df["Close"].iloc[-1])
        momentum = price - float(df["Close"].iloc[-6])

        if combined >= self.sentiment_threshold and momentum > 0:
            stop = price * 0.994
            risk = price - stop
            return Signal(
                strategy=self.name, symbol=symbol, action=SignalAction.LONG,
                confidence=min(0.5 + abs(combined) / 2, 0.85), price_hint=price,
                stop_loss=stop, target=price + risk * self.risk_reward,
                reason=f"Market mood score {combined:+.2f} (news) with confirming upward "
                       f"momentum ({len(stock_news)} stock-specific headlines)",
            )
        if combined <= -self.sentiment_threshold and momentum < 0:
            stop = price * 1.006
            risk = stop - price
            return Signal(
                strategy=self.name, symbol=symbol, action=SignalAction.SHORT,
                confidence=min(0.5 + abs(combined) / 2, 0.85), price_hint=price,
                stop_loss=stop, target=price - risk * self.risk_reward,
                reason=f"Market mood score {combined:+.2f} (news) with confirming downward "
                       f"momentum ({len(stock_news)} stock-specific headlines)",
            )
        return None
