import { api } from "@/lib/api";
import type { Translate } from "@/lib/i18n/core";

export type AlertKind = "above" | "below" | "day_move" | "drop_from_high";

export type PriceAlert = {
  id: string;
  ticker: string;
  kind: AlertKind;
  threshold: number;
  peak: number | null;
  status: "active" | "triggered";
  triggered_at: string | null;
  triggered_price: number | null;
  seen_at: string | null;
  emailed_at: string | null;
  email_error: string | null;
  created_at: string;
};

export const ALERT_KINDS: { kind: AlertKind; label: string; unit: "$" | "%" }[] = [
  { kind: "above", label: "Price goes above", unit: "$" },
  { kind: "below", label: "Price falls below", unit: "$" },
  { kind: "day_move", label: "Moves in one day by", unit: "%" },
  { kind: "drop_from_high", label: "Falls from its high by", unit: "%" },
];

/** A starting value for a new alert, from today's price. */
export function suggestedThreshold(kind: AlertKind, price: number | null) {
  if (kind === "day_move") return 5;
  if (kind === "drop_from_high") return 10;
  if (price == null || !(price > 0)) return 0;
  const level = kind === "above" ? price * 1.1 : price * 0.9;
  return Number(level.toFixed(level >= 100 ? 0 : 2));
}

/** The alert in words, e.g. "Price goes above $200". */
export function describeAlert(alert: Pick<PriceAlert, "kind" | "threshold">, t: Translate) {
  const value = Number(alert.threshold);
  const dollars = `$${value.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  switch (alert.kind) {
    case "above":
      return t("Price goes above {price}", { price: dollars });
    case "below":
      return t("Price falls below {price}", { price: dollars });
    case "day_move":
      return t("Moves {pct}% or more in one day", { pct: value });
    default:
      return t("Falls {pct}% from its high", { pct: value });
  }
}

/** Fired alerts not seen yet: the number on the Watchlist badge. */
export function unseenCount(alerts: PriceAlert[]) {
  return alerts.filter((alert) => alert.status === "triggered" && !alert.seen_at).length;
}

export const loadAlerts = () => api<PriceAlert[]>("/api/alerts").then((rows) => (Array.isArray(rows) ? rows : []));

export const createAlert = (ticker: string, kind: AlertKind, threshold: number) =>
  api<PriceAlert>("/api/alerts", { method: "POST", body: JSON.stringify({ ticker, kind, threshold }) });

export const deleteAlert = (id: string) => api<void>(`/api/alerts/${id}`, { method: "DELETE" });

export const rearmAlert = (id: string) => api<PriceAlert>(`/api/alerts/${id}/rearm`, { method: "POST" });

export const markAlertsSeen = () => api<{ ok: boolean }>("/api/alerts/seen", { method: "POST" });
