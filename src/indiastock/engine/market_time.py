from __future__ import annotations

from datetime import datetime, time as dtime

from indiastock.config import Config


def is_market_open(config: Config, now: datetime | None = None) -> bool:
    tz = config.market_hours.tz
    now = now.astimezone(tz) if now else datetime.now(tz)
    if now.weekday() >= 5:  # Sat/Sun
        return False
    open_h, open_m = map(int, config.market_hours.open.split(":"))
    close_h, close_m = map(int, config.market_hours.close.split(":"))
    return dtime(open_h, open_m) <= now.time() <= dtime(close_h, close_m)
