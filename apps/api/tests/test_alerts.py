import asyncio
from types import SimpleNamespace

import pytest
from pydantic import ValidationError

from stockbuddy.alerts import (
    AlertInput,
    AlertService,
    WatchlistInput,
    alert_email,
    describe,
    evaluate,
)


def _bars(*closes: float, last_day: str = "2026-12-29") -> list[dict]:
    days = [f"2026-12-{29 - len(closes) + 1 + i:02d}" for i in range(len(closes))]
    days[-1] = last_day
    return [{"date": day, "close": close} for day, close in zip(days, closes, strict=True)]


def _alert(kind: str, threshold: float, **extra) -> dict:
    return {
        "id": "a1",
        "ticker": "NVDA",
        "kind": kind,
        "threshold": threshold,
        "peak": None,
        "created_at": "2026-12-28T10:00:00+00:00",
        **extra,
    }


def test_above_and_below_fire_at_the_level():
    assert evaluate(_alert("above", 200), _bars(190, 200))["fired"] is True
    assert evaluate(_alert("above", 200), _bars(190, 199.99))["fired"] is False
    assert evaluate(_alert("below", 150), _bars(160, 150))["fired"] is True
    assert evaluate(_alert("below", 150), _bars(160, 151))["fired"] is False
    assert evaluate(_alert("below", 150), _bars(160, 151))["price"] == 151


def test_a_big_day_up_or_down_fires():
    assert evaluate(_alert("day_move", 5), _bars(100, 105.5))["fired"] is True
    assert evaluate(_alert("day_move", 5), _bars(100, 94))["fired"] is True
    assert evaluate(_alert("day_move", 5), _bars(100, 103))["fired"] is False


def test_a_big_day_from_before_the_alert_does_not_fire():
    # The latest close is from the day before the alert was set (a weekend, say).
    bars = _bars(100, 110, last_day="2026-12-26")
    assert evaluate(_alert("day_move", 5), bars)["fired"] is False


def test_drop_from_high_tracks_the_peak():
    first = evaluate(_alert("drop_from_high", 10), _bars(100, 120))
    assert first == {"fired": False, "price": 120.0, "peak": 120.0}
    # Later: 107 is 10.8% under the 120 high.
    later = evaluate(_alert("drop_from_high", 10, peak=120.0), _bars(110, 107))
    assert later["fired"] is True and later["peak"] == 120.0
    assert evaluate(_alert("drop_from_high", 10, peak=120.0), _bars(110, 109))["fired"] is False


def test_no_prices_never_fires():
    assert evaluate(_alert("above", 1), [])["fired"] is False
    assert evaluate(_alert("day_move", 1), _bars(100))["fired"] is False


def test_descriptions_and_email():
    assert describe(_alert("above", 200)) == "NVDA goes above $200.00"
    assert describe(_alert("below", 150.5)) == "NVDA falls below $150.50"
    assert describe(_alert("day_move", 5)) == "NVDA moves 5% or more in a day"
    assert describe(_alert("drop_from_high", 10)) == "NVDA falls 10% from its high"
    message = alert_email(
        "me@example.com",
        [{**_alert("above", 200), "triggered_price": 201.35}],
        "MyPortfolioBuddy <bot@example.com>",
        "https://www.myportfoliobuddy.com",
    )
    assert message["To"] == "me@example.com"
    assert message["Subject"] == "Price alert: NVDA"
    body = message.get_content()
    assert "NVDA goes above $200.00: now $201.35" in body
    assert "https://www.myportfoliobuddy.com" in body


def test_inputs_are_checked():
    assert AlertInput(ticker=" nvda ", kind="above", threshold=200).ticker == "NVDA"
    with pytest.raises(ValidationError):
        AlertInput(ticker="NVDA", kind="day_move", threshold=150)
    with pytest.raises(ValidationError):
        AlertInput(ticker="NVDA", kind="above", threshold=0)
    with pytest.raises(ValidationError):
        AlertInput(ticker="not a symbol", kind="above", threshold=1)
    assert WatchlistInput(tickers=["voo", "VOO", "nvda"]).tickers == ["VOO", "NVDA"]


class FakeDb:
    def __init__(self, active: list[dict]) -> None:
        self.active = active
        self.patches: list[tuple[dict, dict]] = []

    async def rest(self, method, table, *, token=None, params=None, json=None, prefer=None):
        assert table == "price_alerts" and token is None  # the server's own check
        if method == "GET":
            return self.active
        self.patches.append((params, json))
        return []


class FakeMailer:
    def __init__(self) -> None:
        self.sent = []

    def send(self, message) -> None:
        self.sent.append(message)


def test_check_fires_emails_once_per_person_and_keeps_peaks():
    active = [
        {**_alert("above", 200), "id": "1", "email": "a@example.com"},
        {**_alert("below", 50), "id": "2", "ticker": "TSLA", "email": "a@example.com"},
        {**_alert("drop_from_high", 10), "id": "3", "email": "b@example.com"},
        {**_alert("below", 10), "id": "4", "email": "b@example.com"},
    ]
    db = FakeDb(active)
    mailer = FakeMailer()
    market = SimpleNamespace(
        close_history=lambda tickers, start: {
            "NVDA": _bars(190, 205),
            "TSLA": _bars(60, 45),
        }
    )
    settings = SimpleNamespace(
        email_enabled=True, smtp_from="bot@example.com", web_origin="https://x.test"
    )
    service = AlertService(settings, SimpleNamespace(db=db), market, mailer)

    result = asyncio.run(service.check())

    assert result == {"checked": 4, "fired": 2, "emailed": 1}
    fired_ids = [params["id"] for params, body in db.patches if body.get("status") == "triggered"]
    assert fired_ids == ["eq.1", "eq.2"]
    # The drop-from-high alert remembers today's price as its first peak.
    assert ({"id": "eq.3"}, {"peak": 205.0}) in db.patches
    assert len(mailer.sent) == 1 and mailer.sent[0]["Subject"] == "Price alert: NVDA, TSLA"
    assert (
        {"id": "in.(1,2)"},
        {"emailed_at": db.patches[-1][1]["emailed_at"], "email_error": None},
    ) in db.patches


def test_check_without_email_still_fires():
    db = FakeDb([{**_alert("above", 1), "email": "a@example.com"}])
    market = SimpleNamespace(close_history=lambda tickers, start: {"NVDA": _bars(1, 2)})
    settings = SimpleNamespace(email_enabled=False, smtp_from="", web_origin="")
    result = asyncio.run(
        AlertService(settings, SimpleNamespace(db=db), market, FakeMailer()).check()
    )
    assert result == {"checked": 1, "fired": 1, "emailed": 0}
