from indiastock.config import Config
from indiastock.risk.manager import RiskManager


def make_config(**overrides):
    cfg = Config(capital=100_000, daily_target=1000, max_daily_loss=600,
                 risk_per_trade_pct=1.0, max_trades_per_bot_per_day=4)
    for k, v in overrides.items():
        setattr(cfg, k, v)
    return cfg


def test_position_size_respects_risk_amount():
    risk = RiskManager(make_config())
    qty = risk.position_size(entry=100, stop_loss=98)
    # risk_amount = 1% of 100_000 = 1000; per-share risk = 2 -> qty 500
    # capped at 20% of capital / price = 20_000/100 = 200
    assert qty == 200


def test_position_size_zero_when_no_stop_distance():
    risk = RiskManager(make_config())
    assert risk.position_size(entry=100, stop_loss=100) == 0


def test_halts_on_daily_target():
    risk = RiskManager(make_config())
    risk.record_close("orb_breakout", 1100)
    assert risk.halted is True
    assert "target" in risk.halt_reason.lower()
    ok, _ = risk.can_trade("orb_breakout")
    assert ok is False


def test_halts_on_max_daily_loss():
    risk = RiskManager(make_config())
    risk.record_close("mean_reversion", -650)
    assert risk.halted is True
    assert "loss" in risk.halt_reason.lower()


def test_max_trades_per_bot_per_day():
    risk = RiskManager(make_config(max_trades_per_bot_per_day=2))
    risk.record_close("gap_and_go", 50)
    risk.record_close("gap_and_go", -20)
    ok, reason = risk.can_trade("gap_and_go")
    assert ok is False
    assert "max trades" in reason


def test_reset_day_clears_state():
    risk = RiskManager(make_config())
    risk.record_close("orb_breakout", 1200)
    assert risk.halted
    risk.reset_day()
    assert not risk.halted
    assert risk.realized_pnl == 0
    ok, _ = risk.can_trade("orb_breakout")
    assert ok is True
