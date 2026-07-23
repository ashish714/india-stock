#!/usr/bin/env python3
"""Entry point for india-stock.

Usage:
    python run.py bots          # start all enabled bots in paper mode (market hours only)
    python run.py dashboard     # start the web dashboard on http://localhost:8787
    python run.py backtest      # run a historical backtest and print a summary
"""
from __future__ import annotations

import argparse
import logging
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent / "src"))

from indiastock.config import Config  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description="india-stock day-trading bots")
    parser.add_argument("command", choices=["bots", "dashboard", "backtest"])
    parser.add_argument("--config", default=None, help="path to config.yaml")
    parser.add_argument("--port", type=int, default=8787, help="dashboard port")
    parser.add_argument("--days", default="60d", help="backtest lookback period, e.g. 30d/60d")
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    config = Config.load(args.config)

    if args.command == "bots":
        from indiastock.engine.runner import LiveRunner
        LiveRunner(config).run_forever()
    elif args.command == "dashboard":
        import uvicorn
        from indiastock.dashboard.server import create_app
        uvicorn.run(create_app(config), host="0.0.0.0", port=args.port)
    elif args.command == "backtest":
        from indiastock.engine.backtester import Backtester
        report = Backtester(config, period=args.days).run()
        print(report.summary())


if __name__ == "__main__":
    main()
