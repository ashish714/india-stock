import pandas as pd

from indiastock.config import Config
from indiastock.data.market_data import PreviousDay
from indiastock.models import SignalAction
from indiastock.strategies.base import MarketContext
from indiastock.strategies.orb_breakout import ORBBreakoutStrategy
from indiastock.strategies.gap_and_go import GapAndGoStrategy


def make_config():
    return Config(capital=100_000, daily_target=1000, max_daily_loss=600, risk_per_trade_pct=1.0)


def candles(prices, volumes, start="2026-07-23 09:15", freq="5min"):
    idx = pd.date_range(start=start, periods=len(prices), freq=freq, tz="Asia/Kolkata")
    df = pd.DataFrame({
        "Open": prices, "High": [p * 1.001 for p in prices],
        "Low": [p * 0.999 for p in prices], "Close": prices, "Volume": volumes,
    }, index=idx)
    return df


def test_orb_breakout_triggers_long_on_breakout_with_volume():
    strat = ORBBreakoutStrategy(make_config())
    prices = [100, 100.2, 99.8] + [103] * 5
    volumes = [1000, 1000, 1000] + [3000] * 5
    df = candles(prices, volumes)
    ctx = MarketContext(intraday={"TEST.NS": df}, opening_range={"TEST.NS": (100.2, 99.8)})

    signal = strat.evaluate("TEST.NS", ctx)
    assert signal is not None
    assert signal.action == SignalAction.LONG
    assert signal.stop_loss == 99.8


def test_orb_breakout_no_signal_without_volume_confirmation():
    strat = ORBBreakoutStrategy(make_config())
    prices = [100, 100.2, 99.8] + [103] * 5
    volumes = [1000, 1000, 1000] + [1000] * 5  # no volume surge
    df = candles(prices, volumes)
    ctx = MarketContext(intraday={"TEST.NS": df}, opening_range={"TEST.NS": (100.2, 99.8)})

    assert strat.evaluate("TEST.NS", ctx) is None


def test_gap_and_go_long_on_gap_up_with_positive_bias():
    strat = GapAndGoStrategy(make_config())
    prices = [102, 102.5, 103, 103.5]
    volumes = [1000] * 4
    df = candles(prices, volumes)
    prev = PreviousDay(high=101, low=98, close=100, open=99, volume=100000)
    ctx = MarketContext(
        intraday={"TEST.NS": df}, prev_day={"TEST.NS": prev},
        international={"sp500": 1.5, "nasdaq": 1.8, "nikkei": 1.0},
    )

    signal = strat.evaluate("TEST.NS", ctx)
    assert signal is not None
    assert signal.action == SignalAction.LONG


def test_gap_and_go_no_signal_on_small_gap():
    strat = GapAndGoStrategy(make_config())
    prices = [100.1, 100.2, 100.1, 100.2]
    volumes = [1000] * 4
    df = candles(prices, volumes)
    prev = PreviousDay(high=101, low=98, close=100, open=99, volume=100000)
    ctx = MarketContext(intraday={"TEST.NS": df}, prev_day={"TEST.NS": prev}, international={"sp500": 1.5})

    assert strat.evaluate("TEST.NS", ctx) is None
