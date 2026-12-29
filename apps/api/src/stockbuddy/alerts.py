"""The watchlist and its price alerts.

A person watches symbols and sets alerts on them: the price goes above or below a level, moves
a lot in one day, or falls a percent from its high since the alert was set. Every 15 minutes
while US markets are open the database's scheduler calls /api/cron/alerts, which checks every
active alert against Yahoo Finance's latest (about 15 minutes delayed) daily prices. An alert
fires once: it is shown in the app and emailed to its owner, then waits to be set again.
"""

from __future__ import annotations

import asyncio
import logging
import re
import smtplib
from collections import defaultdict
from datetime import UTC, date, datetime, timedelta
from email.message import EmailMessage
from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator

from stockbuddy.net_worth import _token, _user

logger = logging.getLogger(__name__)

router = APIRouter()

_TICKER = re.compile(r"^[A-Z0-9.^=-]{1,15}$")
MAX_WATCHED = 60
MAX_ACTIVE_ALERTS = 50
Kind = Literal["above", "below", "day_move", "drop_from_high"]
_ALERT_FIELDS = (
    "id,ticker,kind,threshold,peak,status,triggered_at,triggered_price,seen_at,"
    "emailed_at,email_error,created_at"
)


def _symbol(value: str) -> str:
    ticker = value.strip().upper()
    if not _TICKER.match(ticker):
        raise ValueError("Use a market symbol such as VOO")
    return ticker


class WatchlistInput(BaseModel):
    tickers: list[str] = Field(default_factory=list, max_length=MAX_WATCHED)

    @field_validator("tickers")
    @classmethod
    def symbols(cls, values: list[str]) -> list[str]:
        seen: list[str] = []
        for value in values:
            ticker = _symbol(value)
            if ticker not in seen:
                seen.append(ticker)
        return seen


class AlertInput(BaseModel):
    ticker: str
    kind: Kind
    threshold: float = Field(gt=0, lt=1e12)

    @field_validator("ticker")
    @classmethod
    def symbol(cls, value: str) -> str:
        return _symbol(value)

    @field_validator("threshold")
    @classmethod
    def sensible(cls, value: float, info: Any) -> float:
        kind = info.data.get("kind")
        if kind in ("day_move", "drop_from_high") and value >= 100:
            raise ValueError("Use a percent below 100")
        return value


# --- Checking -------------------------------------------------------------------------------


def evaluate(alert: dict[str, Any], bars: list[dict[str, Any]]) -> dict[str, Any]:
    """Whether an alert fires on these daily closes (oldest first, the last one is the latest).

    Returns {"fired": bool, "price": latest price | None, "peak": new peak | None}.
    """
    closes = [
        bar for bar in bars if isinstance(bar.get("close"), (int, float)) and bar["close"] > 0
    ]
    if not closes:
        return {"fired": False, "price": None, "peak": alert.get("peak")}
    price = float(closes[-1]["close"])
    threshold = float(alert["threshold"])
    kind = alert["kind"]
    peak = alert.get("peak")
    fired = False
    if kind == "above":
        fired = price >= threshold
    elif kind == "below":
        fired = price <= threshold
    elif kind == "day_move":
        # Only a day's move from after the alert was set counts, not one already over.
        created = str(alert.get("created_at") or "")[:10]
        if len(closes) >= 2 and str(closes[-1]["date"])[:10] >= created:
            previous = float(closes[-2]["close"])
            fired = abs(price / previous - 1) * 100 >= threshold
    elif kind == "drop_from_high":
        peak = max(float(peak), price) if peak is not None else price
        fired = price <= peak * (1 - threshold / 100)
    return {"fired": fired, "price": price, "peak": peak}


def describe(alert: dict[str, Any]) -> str:
    """The alert in words, e.g. "NVDA goes above $200.00"."""
    ticker, kind, threshold = alert["ticker"], alert["kind"], float(alert["threshold"])
    if kind == "above":
        return f"{ticker} goes above ${threshold:,.2f}"
    if kind == "below":
        return f"{ticker} falls below ${threshold:,.2f}"
    if kind == "day_move":
        return f"{ticker} moves {threshold:g}% or more in a day"
    return f"{ticker} falls {threshold:g}% from its high"


def alert_email(email: str, fired: list[dict[str, Any]], sender: str, site: str) -> EmailMessage:
    """One plain email listing every alert of one person that just fired."""
    message = EmailMessage()
    names = ", ".join(sorted({alert["ticker"] for alert in fired}))
    message["Subject"] = f"Price alert: {names}"
    message["From"] = sender
    message["To"] = email
    lines = [f"• {describe(alert)}: now ${float(alert['triggered_price']):,.2f}" for alert in fired]
    message.set_content(
        "\n".join(
            [
                "Your MyPortfolioBuddy price alert fired:",
                "",
                *lines,
                "",
                "Prices are Yahoo Finance's, about 15 minutes delayed. Each alert fires once;",
                "set it again from your Watchlist if you want to keep watching.",
                "",
                f"Open your Watchlist: {site}",
                "",
                "This is information, not investment advice.",
            ]
        )
    )
    return message


class AlertService:
    """Checks every active alert, fires the ones whose condition is met, and emails owners."""

    def __init__(self, settings: Any, repository: Any, market: Any, mailer: Any) -> None:
        self.settings = settings
        self.repository = repository
        self.market = market
        self.mailer = mailer

    async def check(self) -> dict[str, int]:
        db = self.repository.db
        active = await db.rest(
            "GET",
            "price_alerts",
            params={
                "select": f"{_ALERT_FIELDS},user_id,email",
                "status": "eq.active",
                "limit": "2000",
            },
        )
        if not active:
            return {"checked": 0, "fired": 0, "emailed": 0}
        tickers = sorted({alert["ticker"] for alert in active})
        start = date.today() - timedelta(days=10)
        history = await asyncio.to_thread(self.market.close_history, tickers, start)
        now = datetime.now(UTC).isoformat()
        fired_by_email: dict[str, list[dict[str, Any]]] = defaultdict(list)
        fired = 0
        for alert in active:
            result = evaluate(alert, history.get(alert["ticker"], []))
            if result["fired"]:
                fired += 1
                alert = {**alert, "triggered_price": result["price"]}
                await db.rest(
                    "PATCH",
                    "price_alerts",
                    params={"id": f"eq.{alert['id']}", "status": "eq.active"},
                    json={
                        "status": "triggered",
                        "triggered_at": now,
                        "triggered_price": round(result["price"], 4),
                        "peak": result["peak"],
                        "seen_at": None,
                    },
                    prefer="return=minimal",
                )
                fired_by_email[alert["email"]].append(alert)
            elif alert["kind"] == "drop_from_high" and result["peak"] != alert.get("peak"):
                await db.rest(
                    "PATCH",
                    "price_alerts",
                    params={"id": f"eq.{alert['id']}"},
                    json={"peak": round(float(result["peak"]), 4)},
                    prefer="return=minimal",
                )
        emailed = 0
        if fired_by_email and self.settings.email_enabled:
            for email, alerts in fired_by_email.items():
                ids = ",".join(alert["id"] for alert in alerts)
                try:
                    message = alert_email(
                        email, alerts, self.settings.smtp_from, self.settings.web_origin
                    )
                    await asyncio.to_thread(self.mailer.send, message)
                    patch: dict[str, Any] = {"emailed_at": now, "email_error": None}
                    emailed += 1
                except (OSError, smtplib.SMTPException) as exc:
                    logger.warning("Price alert email could not be sent: %s", exc)
                    patch = {"email_error": str(exc)[:500]}
                await db.rest(
                    "PATCH",
                    "price_alerts",
                    params={"id": f"in.({ids})"},
                    json=patch,
                    prefer="return=minimal",
                )
        return {"checked": len(active), "fired": fired, "emailed": emailed}


# --- Endpoints ------------------------------------------------------------------------------


@router.get("/api/watchlist")
async def get_watchlist(
    request: Request,
    token: Annotated[str, Depends(_token)],
    _user_id: Annotated[UUID, Depends(_user)],
) -> dict[str, Any]:
    db = request.app.state.repository.db
    rows = await db.rest(
        "GET", "watchlists", token=token, params={"select": "tickers", "limit": "1"}
    )
    if rows:
        return {"tickers": rows[0]["tickers"] or [], "saved": True}
    # Never saved: start from the symbols in the purchase plan.
    plans = await db.rest(
        "GET", "allocation_plans", token=token, params={"select": "items", "limit": "1"}
    )
    tickers: list[str] = []
    for item in (plans[0].get("items") if plans else None) or []:
        ticker = str(item.get("ticker") or "").strip().upper()
        if ticker and _TICKER.match(ticker) and ticker not in tickers:
            tickers.append(ticker)
    return {"tickers": tickers[:MAX_WATCHED], "saved": False}


@router.put("/api/watchlist")
async def save_watchlist(
    watchlist: WatchlistInput,
    request: Request,
    token: Annotated[str, Depends(_token)],
    user_id: Annotated[UUID, Depends(_user)],
) -> dict[str, Any]:
    rows = await request.app.state.repository.db.rest(
        "POST",
        "watchlists",
        token=token,
        params={"on_conflict": "user_id"},
        json={
            "user_id": str(user_id),
            "tickers": watchlist.tickers,
            "updated_at": datetime.now(UTC).isoformat(),
        },
        prefer="resolution=merge-duplicates,return=representation",
    )
    return {"tickers": rows[0]["tickers"] if rows else watchlist.tickers, "saved": True}


@router.get("/api/alerts")
async def list_alerts(
    request: Request,
    token: Annotated[str, Depends(_token)],
    _user_id: Annotated[UUID, Depends(_user)],
) -> list[dict[str, Any]]:
    return await request.app.state.repository.db.rest(
        "GET",
        "price_alerts",
        token=token,
        params={"select": _ALERT_FIELDS, "order": "created_at.desc", "limit": "200"},
    )


@router.post("/api/alerts", status_code=201)
async def create_alert(
    alert: AlertInput,
    request: Request,
    token: Annotated[str, Depends(_token)],
    user_id: Annotated[UUID, Depends(_user)],
) -> dict[str, Any]:
    db = request.app.state.repository.db
    active = await db.rest(
        "GET",
        "price_alerts",
        token=token,
        params={"select": "id", "status": "eq.active", "limit": str(MAX_ACTIVE_ALERTS + 1)},
    )
    if len(active) >= MAX_ACTIVE_ALERTS:
        raise HTTPException(
            status_code=422, detail=f"You can have up to {MAX_ACTIVE_ALERTS} alerts at a time"
        )
    rows = await db.rest(
        "POST",
        "price_alerts",
        token=token,
        params={"select": _ALERT_FIELDS},
        json={
            "user_id": str(user_id),
            "ticker": alert.ticker,
            "kind": alert.kind,
            "threshold": alert.threshold,
        },
        prefer="return=representation",
    )
    return rows[0]


async def _own_alert(request: Request, token: str, alert_id: UUID) -> dict[str, Any]:
    rows = await request.app.state.repository.db.rest(
        "GET",
        "price_alerts",
        token=token,
        params={"select": _ALERT_FIELDS, "id": f"eq.{alert_id}", "limit": "1"},
    )
    if not rows:
        raise HTTPException(status_code=404, detail="Alert not found")
    return rows[0]


@router.delete("/api/alerts/{alert_id}", status_code=204)
async def delete_alert(
    alert_id: UUID,
    request: Request,
    token: Annotated[str, Depends(_token)],
    _user_id: Annotated[UUID, Depends(_user)],
) -> None:
    await _own_alert(request, token, alert_id)
    await request.app.state.repository.db.rest(
        "DELETE",
        "price_alerts",
        token=token,
        params={"id": f"eq.{alert_id}"},
        prefer="return=minimal",
    )


@router.post("/api/alerts/{alert_id}/rearm")
async def rearm_alert(
    alert_id: UUID,
    request: Request,
    token: Annotated[str, Depends(_token)],
    user_id: Annotated[UUID, Depends(_user)],
) -> dict[str, Any]:
    """Sets a fired alert again, from today's price."""
    await _own_alert(request, token, alert_id)
    # The firing fields are the server's own, so this one write uses the service role,
    # limited to this person's alert.
    rows = await request.app.state.repository.db.rest(
        "PATCH",
        "price_alerts",
        params={"id": f"eq.{alert_id}", "user_id": f"eq.{user_id}", "select": _ALERT_FIELDS},
        json={
            "status": "active",
            "triggered_at": None,
            "triggered_price": None,
            "seen_at": None,
            "emailed_at": None,
            "email_error": None,
            "peak": None,
            "created_at": datetime.now(UTC).isoformat(),
        },
        prefer="return=representation",
    )
    return rows[0]


@router.post("/api/alerts/seen")
async def mark_alerts_seen(
    request: Request,
    token: Annotated[str, Depends(_token)],
    _user_id: Annotated[UUID, Depends(_user)],
) -> dict[str, Any]:
    """Marks every fired alert as seen, which clears the badge."""
    await request.app.state.repository.db.rest(
        "PATCH",
        "price_alerts",
        token=token,
        params={"status": "eq.triggered", "seen_at": "is.null"},
        json={"seen_at": datetime.now(UTC).isoformat()},
        prefer="return=minimal",
    )
    return {"ok": True}
