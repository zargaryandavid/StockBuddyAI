"use client";

import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bell, BellRing, Loader2, Plus, RotateCcw, Trash2, X } from "lucide-react";

import { FutureAllocation } from "@/components/future-allocation";
import { WatchlistChart, type RangeKey } from "@/components/watchlist-chart";
import {
  ALERT_KINDS,
  createAlert,
  deleteAlert,
  describeAlert,
  loadAlerts,
  markAlertsSeen,
  rearmAlert,
  suggestedThreshold,
  unseenCount,
  type AlertKind,
  type PriceAlert,
} from "@/lib/alerts";
import { industryOf } from "@/lib/allocation";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n/client";
import { money } from "@/lib/portfolio-metrics";
import { loadTargets, type Targets } from "@/lib/targets";
import type { Quote } from "@/lib/today";

type ResolveResult = { query: string; data?: Quote; error?: string };

const PERIOD_LABEL: Record<RangeKey, string> = {
  "1M": "1 month",
  "6M": "6 months",
  "1Y": "1 year",
  "5Y": "5 years",
};

function signedPct(value: number | null | undefined, digits = 1) {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(digits)}%`;
}

const usd = (value: number | null | undefined) => (value == null || !Number.isFinite(value) ? "—" : money(value, "USD"));
const tone = (value: number | null | undefined) => (value == null || !Number.isFinite(value) ? "" : value >= 0 ? "positive" : "negative");

/**
 * The stocks a person watches: price, today's move, the chart period's move and analysts' 1-year
 * target, with price alerts on each. The budget planner lives in its own tab.
 */
export function Watchlist({ today, onUnseen }: { today: string; onUnseen?: (count: number) => void }) {
  const t = useT();
  const [tab, setTab] = useState<"watch" | "plan">("watch");
  const [tickers, setTickers] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState("");
  const [quotes, setQuotes] = useState<Map<string, Quote>>(new Map());
  const [notFound, setNotFound] = useState<Set<string>>(new Set());
  const looked = useRef(new Set<string>());
  const [alerts, setAlerts] = useState<PriceAlert[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [range, setRange] = useState<RangeKey>("1Y");
  const [rangeChanges, setRangeChanges] = useState<Record<string, number>>({});
  const [targets, setTargets] = useState<Targets>({});
  const [analyzing, setAnalyzing] = useState<Set<string>>(new Set());

  useEffect(() => {
    let active = true;
    api<{ tickers: string[] }>("/api/watchlist")
      .then((list) => active && setTickers(Array.isArray(list?.tickers) ? list.tickers : []))
      .catch((cause: unknown) => {
        if (!active) return;
        setTickers([]);
        setError(cause instanceof Error ? cause.message : "Could not load your watchlist");
      });
    loadAlerts()
      .then((rows) => active && setAlerts(rows))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => onUnseen?.(unseenCount(alerts)), [alerts, onUnseen]);

  // Prices, names and past moves, looked up once per symbol.
  const key = (tickers ?? []).join(",");
  useEffect(() => {
    const wanted = (tickers ?? []).filter((ticker) => !looked.current.has(ticker));
    if (!wanted.length) return;
    wanted.forEach((ticker) => looked.current.add(ticker));
    api<ResolveResult[]>("/api/securities/resolve-batch", {
      method: "POST",
      body: JSON.stringify({ queries: wanted, base_currency: "USD" }),
    })
      .then((answers) => {
        setQuotes((current) => {
          const next = new Map(current);
          for (const answer of answers ?? []) if (answer.data) next.set(answer.query.toUpperCase(), answer.data);
          return next;
        });
        setNotFound((current) => {
          const next = new Set(current);
          for (const answer of answers ?? []) if (!answer.data) next.add(answer.query.toUpperCase());
          return next;
        });
      })
      .catch(() => wanted.forEach((ticker) => looked.current.delete(ticker)));
    // The key changes exactly when the symbols do.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    if (!key) return;
    let active = true;
    const timer = window.setTimeout(() => {
      loadTargets(
        key.split(","),
        (state) => {
          setTargets((current) => ({ ...current, ...state.targets }));
          setAnalyzing(state.analyzing);
        },
        () => active,
      ).catch(() => undefined);
    }, 600);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [key]);

  const save = useCallback(async (next: string[]) => {
    setTickers(next);
    setError(null);
    try {
      await api("/api/watchlist", { method: "PUT", body: JSON.stringify({ tickers: next }) });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save your watchlist");
    }
  }, []);

  function add(event: FormEvent) {
    event.preventDefault();
    const symbols = adding
      .toUpperCase()
      .split(/[\s,]+/)
      .map((symbol) => symbol.trim())
      .filter(Boolean);
    if (!symbols.length || !tickers) return;
    const next = [...tickers];
    for (const symbol of symbols) if (!next.includes(symbol) && next.length < 60) next.push(symbol);
    setAdding("");
    void save(next);
  }

  function remove(ticker: string) {
    if (!tickers) return;
    if (open === ticker) setOpen(null);
    void save(tickers.filter((item) => item !== ticker));
  }

  const fired = alerts.filter((alert) => alert.status === "triggered" && !alert.seen_at);
  const byTicker = useMemo(() => {
    const map = new Map<string, PriceAlert[]>();
    for (const alert of alerts) map.set(alert.ticker, [...(map.get(alert.ticker) ?? []), alert]);
    return map;
  }, [alerts]);

  async function seen() {
    const now = new Date().toISOString();
    setAlerts((current) => current.map((alert) => (alert.status === "triggered" && !alert.seen_at ? { ...alert, seen_at: now } : alert)));
    await markAlertsSeen().catch(() => undefined);
  }

  return (
    <section className="watchlist-page" aria-labelledby="watchlist-title">
      <div className="page-heading watchlist-heading">
        <div>
          <h1 id="watchlist-title">{t("Watchlist")}</h1>
          <p className="page-subtitle">{t("Follow the stocks you care about and get an alert when something happens.")}</p>
        </div>
        <div className="segmented" role="tablist" aria-label={t("Watchlist views")}>
          <button type="button" role="tab" aria-selected={tab === "watch"} className={tab === "watch" ? "active" : ""} onClick={() => setTab("watch")}>
            {t("Watchlist")}
          </button>
          <button type="button" role="tab" aria-selected={tab === "plan"} className={tab === "plan" ? "active" : ""} onClick={() => setTab("plan")}>
            {t("Plan a purchase")}
          </button>
        </div>
      </div>

      {tab === "plan" ? (
        <FutureAllocation today={today} embedded />
      ) : (
        <>
          {fired.length > 0 && (
            <div className="watch-fired" role="status">
              <BellRing size={18} aria-hidden="true" />
              <div>
                <strong>{fired.length === 1 ? t("1 alert fired") : t("{count} alerts fired", { count: fired.length })}</strong>
                <ul>
                  {fired.map((alert) => (
                    <li key={alert.id}>
                      <strong>{alert.ticker}</strong> · {describeAlert(alert, t)}
                      {alert.triggered_price != null && ` · ${t("at {price}", { price: usd(alert.triggered_price) })}`}
                      {alert.triggered_at && <span className="muted"> · {new Date(alert.triggered_at).toLocaleString()}</span>}
                    </li>
                  ))}
                </ul>
              </div>
              <button type="button" className="button" onClick={() => void seen()}>
                {t("Got it")}
              </button>
            </div>
          )}

          <form className="watch-add panel" onSubmit={add}>
            <label htmlFor="watch-add-input" className="sr-only">
              {t("Add a stock")}
            </label>
            <input
              id="watch-add-input"
              value={adding}
              onChange={(event) => setAdding(event.target.value.toUpperCase())}
              placeholder={t("Add a stock: type a symbol, e.g. NVDA or VOO")}
              maxLength={80}
              autoComplete="off"
              spellCheck={false}
            />
            <button type="submit" className="button primary" disabled={!adding.trim() || tickers == null || tickers.length >= 60}>
              <Plus size={15} aria-hidden="true" /> {t("Add")}
            </button>
          </form>

          {tickers == null ? (
            <p className="muted">
              <Loader2 size={15} className="spinning" aria-hidden="true" /> {t("Loading your watchlist…")}
            </p>
          ) : tickers.length === 0 ? (
            <article className="panel watch-empty">
              <Bell size={22} aria-hidden="true" />
              <p>{t("Your watchlist is empty. Add a stock above to follow its price and set alerts.")}</p>
            </article>
          ) : (
            <>
              <WatchlistChart tickers={tickers} today={today} range={range} onRange={setRange} onChanges={setRangeChanges} />
              <article className="panel watch-list" aria-label={t("Watched stocks")}>
                <div className="watch-row watch-head" aria-hidden="true">
                  <span>{t("Stock")}</span>
                  <span>{t("Price")}</span>
                  <span>{t("Today")}</span>
                  <span>{t(PERIOD_LABEL[range])}</span>
                  <span>{t("1Y forecast")}</span>
                  <span>{t("Alerts")}</span>
                  <span />
                </div>
                {tickers.map((ticker) => {
                  const quote = quotes.get(ticker);
                  const { sector, industry } = industryOf(quote as Parameters<typeof industryOf>[0]);
                  const name = quote?.company_name ?? quote?.name ?? null;
                  const price = quote?.price ?? null;
                  const day = quote?.day_change_percent ?? null;
                  const period =
                    rangeChanges[ticker] ??
                    (range === "1M" ? quote?.growth_1m : range === "6M" ? quote?.growth_6m : range === "1Y" ? quote?.growth_1y : null) ??
                    null;
                  const target = targets[ticker]?.target ?? null;
                  const upside = target != null && price ? (target / price - 1) * 100 : null;
                  const own = byTicker.get(ticker) ?? [];
                  const activeCount = own.filter((alert) => alert.status === "active").length;
                  const firedHere = own.some((alert) => alert.status === "triggered" && !alert.seen_at);
                  const isOpen = open === ticker;
                  return (
                    <div key={ticker} className={`watch-item${isOpen ? " open" : ""}`}>
                      <div className="watch-row">
                        <span className="watch-stock">
                          <strong>{ticker}</strong>
                          <small className={notFound.has(ticker) ? "negative" : "muted"}>
                            {notFound.has(ticker) ? t("Not found. Check the symbol.") : name ?? t("Looking up…")}
                          </small>
                          {(sector || industry) && <small className="muted watch-industry">{[sector, industry].filter(Boolean).map((part) => t(part as string)).join(" · ")}</small>}
                        </span>
                        <span className="watch-num" data-label={t("Price")}>
                          <strong>{usd(price)}</strong>
                        </span>
                        <span className={`watch-num ${tone(day)}`} data-label={t("Today")}>
                          {signedPct(day, 2)}
                        </span>
                        <span className={`watch-num ${tone(period)}`} data-label={t(PERIOD_LABEL[range])}>
                          {signedPct(period)}
                        </span>
                        <span className="watch-num" data-label={t("1Y forecast")} title={t("Analysts' average 1-year price target. An estimate, not a promise.")}>
                          {target == null ? (
                            analyzing.has(ticker) ? (
                              <span className="muted">
                                <Loader2 size={12} className="spinning" aria-hidden="true" /> {t("Analyzing…")}
                              </span>
                            ) : (
                              <span className="muted">—</span>
                            )
                          ) : (
                            <>
                              <strong>
                                {targets[ticker]?.approximate ? "≈ " : ""}
                                {usd(target)}
                              </strong>
                              <small className={tone(upside)}>{signedPct(upside)}</small>
                            </>
                          )}
                        </span>
                        <span className="watch-bell-cell">
                          <button
                            type="button"
                            className={`watch-bell${activeCount ? " armed" : ""}${firedHere ? " fired" : ""}`}
                            aria-expanded={isOpen}
                            aria-label={t("Alerts for {ticker}", { ticker })}
                            onClick={() => setOpen(isOpen ? null : ticker)}
                          >
                            {firedHere ? <BellRing size={15} aria-hidden="true" /> : <Bell size={15} aria-hidden="true" />}
                            {activeCount > 0 ? activeCount : t("Set")}
                          </button>
                        </span>
                        <span className="watch-remove-cell">
                          <button type="button" className="icon-only" aria-label={t("Remove {ticker}", { ticker })} onClick={() => remove(ticker)}>
                            <X size={15} aria-hidden="true" />
                          </button>
                        </span>
                      </div>
                      {isOpen && (
                        <AlertPanel
                          ticker={ticker}
                          price={price}
                          alerts={own}
                          onChange={(next) => setAlerts(next)}
                          all={alerts}
                        />
                      )}
                    </div>
                  );
                })}
              </article>
            </>
          )}
          {error && (
            <p className="alert" role="alert">
              {t(error)}
            </p>
          )}
          <p className="muted watch-note">
            {t("Prices are Yahoo Finance's, about 15 minutes delayed. Alerts are checked every 15 minutes while US markets are open, shown here and emailed to you. This is information, not advice.")}
          </p>
        </>
      )}
    </section>
  );
}

/** A stock's alerts: what's set, what fired, and a form to add one. */
function AlertPanel({
  ticker,
  price,
  alerts,
  all,
  onChange,
}: {
  ticker: string;
  price: number | null;
  alerts: PriceAlert[];
  all: PriceAlert[];
  onChange: (alerts: PriceAlert[]) => void;
}) {
  const t = useT();
  const [kind, setKind] = useState<AlertKind>("above");
  const [value, setValue] = useState<string>(() => String(suggestedThreshold("above", price) || ""));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const unit = ALERT_KINDS.find((item) => item.kind === kind)?.unit ?? "$";
  const threshold = Number(value);
  const valid = Number.isFinite(threshold) && threshold > 0 && (unit === "$" || threshold < 100);
  // An above/below level the price is already past would fire at the next check.
  const already =
    valid && price != null && ((kind === "above" && price >= threshold) || (kind === "below" && price <= threshold));

  async function run(action: () => Promise<PriceAlert[]>) {
    setBusy(true);
    setProblem(null);
    try {
      onChange(await action());
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "Could not save the alert");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="watch-alerts">
      {alerts.length > 0 && (
        <ul className="watch-alert-list">
          {alerts.map((alert) => (
            <li key={alert.id} className={alert.status}>
              <span className="watch-alert-what">
                {alert.status === "triggered" ? <BellRing size={14} aria-hidden="true" /> : <Bell size={14} aria-hidden="true" />}
                {describeAlert(alert, t)}
              </span>
              <span className="muted watch-alert-state">
                {alert.status === "active"
                  ? t("Watching")
                  : t("Fired at {price} on {date}", {
                      price: usd(alert.triggered_price),
                      date: alert.triggered_at ? new Date(alert.triggered_at).toLocaleDateString() : "",
                    })}
                {alert.status === "triggered" && alert.email_error ? ` · ${t("email not sent")}` : ""}
              </span>
              <span className="watch-alert-actions">
                {alert.status === "triggered" && (
                  <button
                    type="button"
                    className="text-button"
                    disabled={busy}
                    onClick={() => void run(async () => {
                      const fresh = await rearmAlert(alert.id);
                      return all.map((item) => (item.id === alert.id ? fresh : item));
                    })}
                  >
                    <RotateCcw size={13} aria-hidden="true" /> {t("Set again")}
                  </button>
                )}
                <button
                  type="button"
                  className="icon-only"
                  aria-label={t("Delete alert")}
                  disabled={busy}
                  onClick={() => void run(async () => {
                    await deleteAlert(alert.id);
                    return all.filter((item) => item.id !== alert.id);
                  })}
                >
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <form
        className="watch-alert-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!valid) return;
          void run(async () => [await createAlert(ticker, kind, threshold), ...all]);
        }}
      >
        <span className="watch-alert-label">{t("Alert me when {ticker}", { ticker })}</span>
        <select
          value={kind}
          aria-label={t("Alert type")}
          onChange={(event) => {
            const next = event.target.value as AlertKind;
            setKind(next);
            setValue(String(suggestedThreshold(next, price) || ""));
          }}
        >
          {ALERT_KINDS.map((item) => (
            <option key={item.kind} value={item.kind}>
              {t(item.label)}
            </option>
          ))}
        </select>
        <span className="watch-alert-value">
          {unit === "$" && <span aria-hidden="true">$</span>}
          <input
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            value={value}
            aria-label={unit === "$" ? t("Price in US dollars") : t("Percent")}
            onChange={(event) => setValue(event.target.value)}
          />
          {unit === "%" && <span aria-hidden="true">%</span>}
        </span>
        <button type="submit" className="button primary" disabled={!valid || busy}>
          {busy ? <Loader2 size={14} className="spinning" aria-hidden="true" /> : <Bell size={14} aria-hidden="true" />}
          {t("Add alert")}
        </button>
        {price != null && <small className="muted watch-alert-hint">{t("Now {price}", { price: usd(price) })}</small>}
        {already && <small className="negative watch-alert-hint">{t("The price is already past this level, so it will fire at the next check.")}</small>}
      </form>
      {problem && (
        <p className="alert" role="alert">
          {t(problem)}
        </p>
      )}
    </div>
  );
}
