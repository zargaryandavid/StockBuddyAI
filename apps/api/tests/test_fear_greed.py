from datetime import date, timedelta

from stockbuddy.fear_greed import calculate, label


def _bars(values: list[float]) -> list[dict]:
    start = date(2025, 1, 1)
    return [
        {"date": (start + timedelta(days=i)).isoformat(), "close": value}
        for i, value in enumerate(values)
    ]


def _market(stock: list[float], vix: list[float], equal_weight: list[float] | None = None) -> dict:
    flat = [100.0] * len(stock)
    return {
        "SPY": _bars(stock),
        "^VIX": _bars(vix),
        "TLT": _bars(flat),
        "HYG": _bars(stock),
        "IEF": _bars(flat),
        "RSP": _bars(equal_weight or stock),
    }


def test_labels_follow_the_usual_bands():
    assert [label(v) for v in (0, 24, 25, 44, 45, 55, 56, 75, 76, 100)] == [
        "Extreme fear",
        "Extreme fear",
        "Fear",
        "Fear",
        "Neutral",
        "Neutral",
        "Greed",
        "Greed",
        "Extreme greed",
        "Extreme greed",
    ]


def test_a_steady_rally_with_calm_volatility_is_greed():
    days = 500
    stock = [100 * 1.001**i for i in range(days)]
    stock[-20:] = [stock[-21] * 1.004 ** (i + 1) for i in range(20)]  # a strong last month
    vix = [20.0] * (days - 20) + [20.0 - 0.3 * (i + 1) for i in range(20)]
    # Most stocks join in: the equal-weight index gains a little more each day.
    equal_weight = [value * (1.002 ** max(0, i - (days - 20))) for i, value in enumerate(stock)]
    result = calculate(_market(stock, vix, equal_weight))
    assert result is not None
    assert result["score"] >= 76 and result["label"] == "Extreme greed"
    assert {s["key"] for s in result["signals"]} == {
        "momentum",
        "strength",
        "breadth",
        "volatility",
        "safe_haven",
        "junk_bonds",
    }
    assert result["week_ago"] and result["year_ago"]


def test_a_sharp_selloff_with_rising_volatility_is_fear():
    days = 500
    stock = [100 * 1.001**i for i in range(days)]
    stock[-20:] = [stock[-21] * 0.985 ** (i + 1) for i in range(20)]
    vix = [15.0] * (days - 20) + [15.0 + 1.0 * (i + 1) for i in range(20)]
    result = calculate(_market(stock, vix))
    assert result is not None
    assert result["score"] <= 24 and result["label"] == "Extreme fear"


def test_too_little_history_gives_no_index():
    assert calculate(_market([100.0] * 50, [20.0] * 50)) is None
    assert calculate({}) is None
