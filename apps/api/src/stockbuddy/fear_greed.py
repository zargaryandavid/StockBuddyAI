"""MyPortfolioBuddy's own Fear & Greed Index, calculated from public daily market closes.

It follows the idea behind CNN's well-known index: a few signals of how fearful or greedy
the US stock market is, each scored 0-100 by where today's reading sits in its own past two years,
then averaged. 0 is extreme fear, 100 extreme greed. Only market symbols are fetched, never
anything about a person. It is our own calculation, not CNN's number.
"""

from __future__ import annotations

from bisect import bisect_left
from collections.abc import Callable
from datetime import date, timedelta
from statistics import fmean
from typing import Any

# A year of trading days, for the 52-week range.
WINDOW = 252
# Each signal is ranked against its own readings over the past two years of trading days.
RANK_WINDOW = 504
# Enough calendar days for a 52-week range plus two years of readings to rank against.
HISTORY_DAYS = 1_150

# RSP is the equal-weight S&P 500: when it beats SPY, most stocks are rising, not just a few.
SYMBOLS = ["SPY", "^VIX", "TLT", "HYG", "IEF", "RSP"]

LABELS = [
    (25, "Extreme fear"),
    (45, "Fear"),
    (56, "Neutral"),
    (76, "Greed"),
    (101, "Extreme greed"),
]


def label(score: float) -> str:
    for upper, name in LABELS:
        if score < upper:
            return name
    return LABELS[-1][1]


Closes = dict[str, list[dict[str, Any]]]
Series = dict[str, float]  # date → value


def _series(rows: list[dict[str, Any]]) -> Series:
    return {
        row["date"]: float(row["close"])
        for row in rows
        if isinstance(row.get("close"), (int, float)) and row["close"] > 0
    }


def _momentum(spy: Series, days: list[str]) -> Series:
    """How far the S&P 500 is above (greed) or below (fear) its 125-day average."""
    out: Series = {}
    for i in range(124, len(days)):
        window = [spy[d] for d in days[i - 124 : i + 1]]
        out[days[i]] = spy[days[i]] / fmean(window) - 1
    return out


def _strength(spy: Series, days: list[str]) -> Series:
    """Where the S&P 500 sits between its 52-week low (fear) and high (greed)."""
    out: Series = {}
    for i in range(WINDOW - 1, len(days)):
        window = [spy[d] for d in days[i - WINDOW + 1 : i + 1]]
        low, high = min(window), max(window)
        out[days[i]] = (spy[days[i]] - low) / (high - low) if high > low else 0.5
    return out


def _volatility(vix: Series, days: list[str]) -> Series:
    """VIX against its 50-day average; a calm market (low VIX) is greed, so it is negated."""
    out: Series = {}
    for i in range(49, len(days)):
        window = [vix[d] for d in days[i - 49 : i + 1]]
        out[days[i]] = -(vix[days[i]] / fmean(window) - 1)
    return out


def _spread(risky: Series, safe: Series, days: list[str]) -> Series:
    """20-day return of the risky asset minus the safe one: chasing risk is greed."""
    out: Series = {}
    for i in range(20, len(days)):
        now, then = days[i], days[i - 20]
        out[now] = (risky[now] / risky[then]) - (safe[now] / safe[then])
    return out


def _rank(values: Series, day: str) -> float | None:
    """0-100: the share of the past two years' readings that today's reading is above."""
    ordered = sorted(d for d in values if d <= day)
    if len(ordered) < 60 or ordered[-1] != day:
        return None
    window = sorted(values[d] for d in ordered[-RANK_WINDOW:])
    return 100 * bisect_left(window, values[day]) / max(1, len(window) - 1)


SIGNALS: list[tuple[str, str, str]] = [
    ("momentum", "Market momentum", "S&P 500 vs its 125-day average"),
    ("strength", "Price strength", "S&P 500 within its 52-week range"),
    ("breadth", "Market breadth", "Equal-weight vs regular S&P 500, last 20 days"),
    ("volatility", "Volatility", "VIX vs its 50-day average"),
    ("safe_haven", "Safe haven demand", "Stocks vs Treasury bonds, last 20 days"),
    ("junk_bonds", "Junk bond demand", "High-yield vs Treasury bonds, last 20 days"),
]


def calculate(closes: Closes) -> dict[str, Any] | None:
    """Today's score, its label, each signal's score, and the score a week, month and year ago."""
    spy, vix = _series(closes.get("SPY", [])), _series(closes.get("^VIX", []))
    tlt, hyg, ief, rsp = (_series(closes.get(s, [])) for s in ("TLT", "HYG", "IEF", "RSP"))
    stock_days = sorted(spy)
    if len(stock_days) < 200:
        return None
    signals: dict[str, Series] = {
        "momentum": _momentum(spy, stock_days),
        "strength": _strength(spy, stock_days),
    }
    vix_days = sorted(vix)
    if len(vix_days) > 120:
        signals["volatility"] = _volatility(vix, vix_days)
    shared = [d for d in stock_days if d in tlt]
    if len(shared) > 120:
        signals["safe_haven"] = _spread(spy, tlt, shared)
    shared = [d for d in stock_days if d in rsp]
    if len(shared) > 120:
        signals["breadth"] = _spread(rsp, spy, shared)
    shared = [d for d in sorted(hyg) if d in ief]
    if len(shared) > 120:
        signals["junk_bonds"] = _spread(hyg, ief, shared)

    def score_on(day: str) -> tuple[float, dict[str, float]] | None:
        parts: dict[str, float] = {}
        for key, values in signals.items():
            # A signal whose market had no close that day uses its latest one before it.
            earlier = [d for d in values if d <= day]
            if earlier:
                ranked = _rank(values, max(earlier))
                if ranked is not None:
                    parts[key] = ranked
        if len(parts) < 4:
            return None
        return fmean(parts.values()), parts

    latest = stock_days[-1]
    today = score_on(latest)
    if today is None:
        return None
    score, parts = today

    def ago(days: int) -> dict[str, Any] | None:
        target = (date.fromisoformat(latest) - timedelta(days=days)).isoformat()
        earlier = [d for d in stock_days if d <= target]
        found = score_on(earlier[-1]) if earlier else None
        if found is None:
            return None
        return {"date": earlier[-1], "score": round(found[0]), "label": label(found[0])}

    return {
        "as_of": latest,
        "score": round(score),
        "label": label(score),
        "signals": [
            {
                "key": key,
                "name": name,
                "detail": detail,
                "score": round(parts[key]),
                "label": label(parts[key]),
            }
            for key, name, detail in SIGNALS
            if key in parts
        ],
        "previous_close": ago(1),
        "week_ago": ago(7),
        "month_ago": ago(30),
        "year_ago": ago(365),
    }


def fear_greed(history: Callable[[list[str], date], Closes]) -> dict[str, Any] | None:
    """Fetches the market closes it needs and calculates the index."""
    return calculate(history(SYMBOLS, date.today() - timedelta(days=HISTORY_DAYS)))
