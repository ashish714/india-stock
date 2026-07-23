from indiastock.broker.paper_broker import PaperBroker
from indiastock.models import Side


def test_open_and_close_long_trade_profit():
    broker = PaperBroker()
    trade = broker.open_trade(
        strategy="orb_breakout", symbol="RELIANCE.NS", side=Side.BUY, qty=10,
        price=1000.0, stop_loss=990.0, target=1020.0, reason="test",
    )
    assert trade.status == "OPEN"
    assert trade.entry_price > 1000.0  # slippage pushes buy fill up

    broker.close_trade(trade, price=1020.0, reason="target")
    assert trade.status == "CLOSED"
    assert trade.pnl is not None
    assert trade.pnl > 0  # bought low, sold high, net of fees


def test_open_and_close_short_trade_loss():
    broker = PaperBroker()
    trade = broker.open_trade(
        strategy="mean_reversion", symbol="TCS.NS", side=Side.SELL, qty=5,
        price=3500.0, stop_loss=3550.0, target=3400.0, reason="test",
    )
    broker.close_trade(trade, price=3560.0, reason="stop-loss")
    assert trade.pnl is not None
    assert trade.pnl < 0  # shorted then price rose against us


def test_mark_to_market_matches_direction():
    broker = PaperBroker()
    trade = broker.open_trade(
        strategy="gap_and_go", symbol="INFY.NS", side=Side.BUY, qty=10,
        price=1500.0, stop_loss=1480.0, target=1540.0, reason="test",
    )
    mtm_up = broker.mark_to_market(trade, 1520.0)
    mtm_down = broker.mark_to_market(trade, 1480.0)
    assert mtm_up > 0
    assert mtm_down < 0
