"""News headline fetching + lightweight lexicon sentiment.

Deliberately avoids heavyweight NLP dependencies (transformers/nltk corpora)
so the bot works offline-friendly with only `feedparser`. RSS feeds are
free and need no API key. Sentiment is a simple bag-of-words polarity score
in [-1, 1]; it's a crude proxy for market mood, not investment advice.
"""
from __future__ import annotations

import time
from dataclasses import dataclass

import feedparser

_CACHE: dict[str, tuple[float, list]] = {}
_TTL = 300  # seconds

POSITIVE_WORDS = {
    "rally", "surge", "soar", "gain", "gains", "jump", "jumps", "boost", "record",
    "growth", "beat", "beats", "upgrade", "upgraded", "bullish", "recovery",
    "rebound", "strong", "outperform", "optimism", "high", "highs", "rise",
    "rises", "rising", "profit", "profits", "expansion", "cut rates", "stimulus",
    "buyback", "positive",
}

NEGATIVE_WORDS = {
    "crash", "plunge", "plunges", "slump", "fall", "falls", "falling", "drop",
    "drops", "selloff", "sell-off", "recession", "inflation", "downgrade",
    "downgraded", "bearish", "loss", "losses", "war", "conflict", "tariff",
    "tariffs", "default", "layoffs", "shutdown", "crisis", "weak", "low", "lows",
    "decline", "volatility", "fear", "sanctions", "deficit", "negative",
}


@dataclass
class Headline:
    source: str
    title: str
    published: str
    sentiment: float


def _fetch_feed(url: str):
    def _do():
        parsed = feedparser.parse(url)
        return list(parsed.entries[:15])

    now = time.time()
    hit = _CACHE.get(url)
    if hit and now - hit[0] < _TTL:
        return hit[1]
    try:
        entries = _do()
    except Exception:
        entries = []
    _CACHE[url] = (now, entries)
    return entries


def score_text(text: str) -> float:
    words = {w.strip(".,!?()").lower() for w in text.split()}
    pos = len(words & POSITIVE_WORDS)
    neg = len(words & NEGATIVE_WORDS)
    if pos + neg == 0:
        return 0.0
    return round((pos - neg) / (pos + neg), 3)


def fetch_headlines(feeds: list[dict]) -> list[Headline]:
    out: list[Headline] = []
    for feed in feeds:
        for entry in _fetch_feed(feed["url"]):
            title = getattr(entry, "title", "")
            if not title:
                continue
            out.append(
                Headline(
                    source=feed["name"],
                    title=title,
                    published=getattr(entry, "published", ""),
                    sentiment=score_text(title),
                )
            )
    return out


def aggregate_sentiment(headlines: list[Headline]) -> float:
    """Overall market-mood score in [-1, 1], averaged across headlines."""
    if not headlines:
        return 0.0
    return round(sum(h.sentiment for h in headlines) / len(headlines), 3)


def symbol_relevant_headlines(headlines: list[Headline], symbol: str) -> list[Headline]:
    name = symbol.split(".")[0].replace("&", "").lower()
    return [h for h in headlines if name in h.title.lower()]
