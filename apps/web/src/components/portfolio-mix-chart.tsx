"use client";

import { useState } from "react";

import { useT } from "@/lib/i18n/client";
import type { MixKind, MixSlice } from "@/lib/portfolio-mix";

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
export function PortfolioMixChart({ slices, format }: { slices: MixSlice[]; format: (value: number) => string }) {
  const t = useT();
  const [active, setActive] = useState<MixKind | null>(null);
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
      <h2 id="portfolio-mix-title">{t("Investment mix")}</h2>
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
      <p className="muted portfolio-mix-note">
        {t("Grouped from each fund's name and symbol, and each stock's listing. Bonds include the ones entered in FIRE. Hover a group to see its holdings.")}
      </p>
    </section>
  );
}
