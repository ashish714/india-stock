from indiastock.strategies.base import BaseStrategy, MarketContext
from indiastock.strategies.orb_breakout import ORBBreakoutStrategy
from indiastock.strategies.mean_reversion import MeanReversionStrategy
from indiastock.strategies.order_flow_imbalance import OrderFlowImbalanceStrategy
from indiastock.strategies.news_sentiment import NewsSentimentStrategy
from indiastock.strategies.gap_and_go import GapAndGoStrategy

ALL_STRATEGIES: dict[str, type[BaseStrategy]] = {
    "orb_breakout": ORBBreakoutStrategy,
    "mean_reversion": MeanReversionStrategy,
    "order_flow_imbalance": OrderFlowImbalanceStrategy,
    "news_sentiment": NewsSentimentStrategy,
    "gap_and_go": GapAndGoStrategy,
}

__all__ = ["BaseStrategy", "MarketContext", "ALL_STRATEGIES"]
