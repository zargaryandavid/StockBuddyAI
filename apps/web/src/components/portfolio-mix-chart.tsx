"use client";

import { useState } from "react";
import { Check, Loader2, Pencil } from "lucide-react";

import { useT } from "@/lib/i18n/client";
import { PICKABLE_KINDS, type MixGroups, type MixKind, type MixSlice } from "@/lib/portfolio-mix";

export type MixHolding = { ticker: string; name: string | null; auto: Exclude<MixKind, "cash"> };

const SIZE = 180;
const RADIUS = 80;
const HOLE = 50;

/** One donut slice from angle a to b (radians, 0 at the top, clockwise). */
function arc(a: number, b: number) {
  const c = SIZE / 2;
  // A full circle can't be drawn as one arc, so a lone slice stops just short.
  const end = b - a >= Math.PI * 2 ? b - 0.0001 : b;
  const point = (r: number, angle: number) => `${(c + r * Math.sin(angle)).toFixed(2)} ${(c - r * Math.cos(angle)).toFixed(2)}`;
  const large = end - a > Math.PI ? 1 : 0;
  return [
    `M ${point(RADIUS, a)}`,
    `A ${RADIUS} ${RADIUS} 0 ${large} 1 ${point(RADIUS, end)}`,
    `L ${point(HOLE, end)}`,
    `A ${HOLE} ${HOLE} 0 ${large} 0 ${point(HOLE, a)}`,
    "Z",
  ].join(" ");
}

/**
 * The portfolio split by kind of investment: large-cap, small-cap and international funds,
 * single stocks, bonds and cash, as a donut with a legend.
 */
export function PortfolioMixChart({
  slices,
  format,
  holdings = [],
  groups = {},
  onGroups,
}: {
  slices: MixSlice[];
  format: (value: number) => string;
  /** The portfolio's holdings with their automatic group, for the Edit list. */
  holdings?: MixHolding[];
  /** Groups chosen by hand, by symbol. */
  groups?: MixGroups;
  /** Saves new chosen groups; without it there is no Edit button. */
  onGroups?: (groups: MixGroups) => Promise<void>;
}) {
  const t = useT();
  const [active, setActive] = useState<MixKind | null>(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function choose(ticker: string, value: string) {
    if (!onGroups) return;
    const next: MixGroups = { ...groups };
    if (value === "auto") delete next[ticker];
    else next[ticker] = value as MixGroups[string];
    setSaving(ticker);
    setProblem(null);
    try {
      await onGroups(next);
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "Could not save the group");
    } finally {
      setSaving(null);
    }
  }
  const label = (kind: MixKind) => t(PICKABLE_KINDS.find((item) => item.kind === kind)?.label ?? kind);
  if (!slices.length) return null;
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  const shown = slices.find((slice) => slice.kind === active) ?? null;
  // Where each slice starts and ends, in radians clockwise from the top.
  const angles = slices.reduce<{ start: number; end: number }[]>((list, slice) => {
    const start = list.length ? list[list.length - 1].end : 0;
    return [...list, { start, end: start + (slice.value / total) * Math.PI * 2 }];
  }, []);

  return (
    <section className="panel portfolio-mix" aria-labelledby="portfolio-mix-title">
      <div className="portfolio-mix-head">
        <h2 id="portfolio-mix-title">{t("Investment mix")}</h2>
        {onGroups && holdings.length > 0 && (
          <button type="button" className="button portfolio-mix-edit" aria-expanded={editing} onClick={() => setEditing(!editing)}>
            {editing ? <Check size={14} aria-hidden="true" /> : <Pencil size={14} aria-hidden="true" />}
            {editing ? t("Done") : t("Edit groups")}
          </button>
        )}
      </div>
      <div className="portfolio-mix-body">
        <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="portfolio-mix-donut" role="img" aria-label={slices.map((slice) => `${t(slice.label)} ${slice.pct.toFixed(1)}%`).join(", ")}>
          {slices.map((slice, index) => {
            return (
              <path
                key={slice.kind}
                d={arc(angles[index].start, angles[index].end)}
                fill={slice.color}
                className={active && active !== slice.kind ? "dim" : ""}
                onPointerEnter={() => setActive(slice.kind)}
                onPointerLeave={() => setActive(null)}
              />
            );
          })}
          <text x={SIZE / 2} y={SIZE / 2 - 4} textAnchor="middle" className="portfolio-mix-center-value">
            {shown ? `${shown.pct.toFixed(1)}%` : format(total)}
          </text>
          <text x={SIZE / 2} y={SIZE / 2 + 14} textAnchor="middle" className="portfolio-mix-center-label">
            {shown ? t(shown.label) : t("Total")}
          </text>
        </svg>
        <ul className="portfolio-mix-legend">
          {slices.map((slice) => (
            <li
              key={slice.kind}
              className={active === slice.kind ? "active" : ""}
              tabIndex={0}
              title={`${t(slice.hint)}${slice.tickers.length ? ` · ${slice.tickers.join(", ")}` : ""}`}
              onPointerEnter={() => setActive(slice.kind)}
              onPointerLeave={() => setActive(null)}
              onFocus={() => setActive(slice.kind)}
              onBlur={() => setActive(null)}
            >
              <span className="portfolio-mix-swatch" style={{ background: slice.color }} aria-hidden="true" />
              <span className="portfolio-mix-name">
                {t(slice.label)}
                {slice.tickers.length > 0 && <small className="muted">{slice.tickers.join(", ")}</small>}
              </span>
              <span className="portfolio-mix-num">
                <strong>{`${slice.pct.toFixed(1)}%`}</strong>
                <small className="muted">{format(slice.value)}</small>
              </span>
            </li>
          ))}
        </ul>
      </div>
      {editing && (
        <div className="portfolio-mix-editor">
          <p className="muted">{t("Choose a group for any holding. Your choice is saved right away and used in all your portfolios.")}</p>
          <ul>
            {holdings.map((holding) => {
              const chosen = groups[holding.ticker];
              return (
                <li key={holding.ticker}>
                  <span className="portfolio-mix-holding">
                    <strong>{holding.ticker}</strong>
                    {holding.name && <small className="muted">{holding.name}</small>}
                  </span>
                  <select
                    value={chosen ?? "auto"}
                    disabled={saving === holding.ticker}
                    aria-label={t("Group for {ticker}", { ticker: holding.ticker })}
                    onChange={(event) => void choose(holding.ticker, event.target.value)}
                  >
                    <option value="auto">{t("Automatic: {group}", { group: label(holding.auto) })}</option>
                    {PICKABLE_KINDS.map((item) => (
                      <option key={item.kind} value={item.kind}>
                        {t(item.label)}
                      </option>
                    ))}
                  </select>
                  <span className="portfolio-mix-state" aria-live="polite">
                    {saving === holding.ticker ? <Loader2 size={13} className="spinning" aria-label={t("Saving…")} /> : chosen ? <small className="muted">{t("Your choice")}</small> : null}
                  </span>
                </li>
              );
            })}
          </ul>
          {problem && (
            <p className="alert" role="alert">
              {t(problem)}
            </p>
          )}
        </div>
      )}
      <p className="muted portfolio-mix-note">
        {t("Grouped from each fund's name and symbol, and each stock's listing, unless you chose a group. Bonds include the ones entered in FIRE. Hover a group to see its holdings.")}
      </p>
    </section>
  );
}
