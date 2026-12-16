"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownRight, ArrowUpRight, LayoutGrid } from "lucide-react";

import { ShimmerLines } from "@/components/shimmer";
import { useT } from "@/lib/i18n/client";
import { money, signedMoney } from "@/lib/portfolio-metrics";
import { HIDDEN_AMOUNT } from "@/lib/privacy";
import { holdingsDayTotal, type HoldingTile } from "@/lib/today";
import { changeColor, squarify, type Box } from "@/lib/treemap";

/** Height of a sector's name strip above its boxes, in pixels. */
const HEADER = 18;
/** Space between sectors. */
const GAP = 3;

type Placed = { tile: HoldingTile; box: Box };

/**
 * How to write a ticker inside a box: the biggest font (8–30px) that fits across, or up the
 * side when the box is tall and narrow, so even the smallest box shows its name.
 */
export function tickerFit(ticker: string, width: number, height: number) {
  const chars = Math.max(2, ticker.length);
  const across = Math.min(30, (width - 4) / (chars * 0.68), (height - 2) * 0.72);
  const upright = Math.min(30, (height - 4) / (chars * 0.68), (width - 2) * 0.72);
  const vertical = upright > across * 1.25;
  return { size: Math.max(8, Math.floor(vertical ? upright : across)), vertical };
}
type SectorBox = { name: string; box: Box; tiles: Placed[] };

/** Lays out sectors by total value, then each sector's holdings inside it. */
function layout(tiles: HoldingTile[], width: number, height: number): SectorBox[] {
  const groups = new Map<string, HoldingTile[]>();
  for (const tile of tiles) groups.set(tile.sector, [...(groups.get(tile.sector) ?? []), tile]);
  const sectors = [...groups.entries()]
    .map(([name, items]) => ({ name, items, total: items.reduce((sum, item) => sum + item.value, 0) }))
    .sort((a, b) => b.total - a.total);
  // One sector needs no name strip; the card's title says it all.
  const labelled = sectors.length > 1;
  const outer = squarify(
    sectors.map((sector) => sector.total),
    { x: 0, y: 0, width, height },
  );
  return sectors.map((sector, index) => {
    const box = outer[index];
    const top = labelled && box.height > HEADER * 2.2 ? HEADER : 0;
    const inner = {
      x: box.x + GAP / 2,
      y: box.y + GAP / 2 + top,
      width: Math.max(0, box.width - GAP),
      height: Math.max(0, box.height - GAP - top),
    };
    const boxes = squarify(
      sector.items.map((item) => item.value),
      inner,
    );
    return {
      name: top ? sector.name : "",
      box,
      tiles: sector.items.map((tile, at) => ({ tile, box: boxes[at] })),
    };
  });
}

/** A heat map of the holdings: box size is what each is worth, colour is today's move. */
export function HoldingsHeatmap({
  tiles,
  currency,
  hidden,
  onOpen,
}: {
  /** Null while prices load. */
  tiles: HoldingTile[] | null;
  currency: string;
  hidden: boolean;
  /** Opens the holdings; left out on shared pages. */
  onOpen?: () => void;
}) {
  const t = useT();
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  // The box under the pointer (or keyboard focus) and where to show its details card.
  const [hover, setHover] = useState<{ tile: HoldingTile; x: number; y: number } | null>(null);

  // Re-lays out the boxes whenever the card changes width (window resize, phone rotation).
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const measure = () => setWidth(element.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [tiles]);

  // Wide screens get a wide map; phones a taller one so boxes stay readable.
  const height = width ? Math.round(Math.min(440, Math.max(240, width < 640 ? width * 0.95 : width * 0.42))) : 0;
  const sectors = useMemo(
    () => (tiles?.length && width ? layout(tiles, width, height) : []),
    [tiles, width, height],
  );
  const total = useMemo(() => (tiles?.length ? holdingsDayTotal(tiles) : null), [tiles]);
  const pct = (value: number | null) => (value == null ? "—" : `${value > 0 ? "+" : ""}${value.toFixed(2)}%`);
  const amount = (value: number) => (hidden ? HIDDEN_AMOUNT : money(value, currency));
  const signedAmount = (value: number) => (hidden ? HIDDEN_AMOUNT : signedMoney(value, currency));
  const point = (event: { clientX: number; clientY: number }) => {
    const rect = frame.current?.getBoundingClientRect();
    return rect ? { x: event.clientX - rect.left, y: event.clientY - rect.top } : { x: 0, y: 0 };
  };

  return (
    <article className="panel holdings-heatmap" aria-labelledby="heatmap-title">
      <div className="heatmap-heading">
        <h2 id="heatmap-title">
          <LayoutGrid size={17} aria-hidden="true" />
          {t("Your holdings today")}
        </h2>
        {total && (
          <span
            className={`heatmap-total ${total.change >= 0 ? "positive" : "negative"}`}
            aria-label={t("All holdings today: {amount} ({percent})", {
              amount: hidden ? HIDDEN_AMOUNT : signedMoney(total.change, currency),
              percent: pct(total.pct),
            })}
          >
            <strong>{hidden ? HIDDEN_AMOUNT : signedMoney(total.change, currency)}</strong>
            <span>{pct(total.pct)}</span>
          </span>
        )}
        <span className="heatmap-legend" aria-hidden="true">
          <span>−3%</span>
          <span className="heatmap-scale" />
          <span>+3%</span>
        </span>
      </div>
      {tiles == null ? (
        <ShimmerLines label={t("Loading prices…")} lines={4} />
      ) : tiles.length === 0 ? (
        <p className="muted">{t("No price moves to show yet. Add holdings in Portfolio to see them here.")}</p>
      ) : (
        <div ref={frame} className="heatmap-frame" style={{ height: height || undefined }}>
          {sectors.map((sector) => (
            <div key={sector.name || sector.tiles[0]?.tile.ticker} className="heatmap-sector">
              {sector.name && (
                <span
                  className="heatmap-sector-name"
                  style={{ left: sector.box.x + 4, top: sector.box.y + 2, width: sector.box.width - 8 }}
                >
                  {t(sector.name)}
                </span>
              )}
              {sector.tiles.map(({ tile, box }) => {
                const fit = tickerFit(tile.ticker, box.width, box.height);
                const showPct = !fit.vertical && box.height > fit.size * 2.3 && box.width > 40;
                const gain = tile.cost == null ? null : tile.value - tile.cost;
                const label = [
                  `${tile.ticker}${tile.name ? ` · ${tile.name}` : ""}`,
                  `${t("Today")}: ${pct(tile.pct)}`,
                  `${t("Your money")}: ${hidden || tile.impact == null ? HIDDEN_AMOUNT : signedMoney(tile.impact, currency)}`,
                  `${t("Worth")}: ${amount(tile.value)}`,
                  ...(gain == null ? [] : [`${t("Total gain")}: ${signedAmount(gain)}`]),
                ].join(", ");
                return (
                  <button
                    key={tile.ticker}
                    type="button"
                    className={`heatmap-tile${onOpen ? "" : " static"}${fit.vertical ? " vertical" : ""}`}
                    style={{
                      left: box.x,
                      top: box.y,
                      width: Math.max(0, box.width - 2),
                      height: Math.max(0, box.height - 2),
                      background: changeColor(tile.pct),
                    }}
                    aria-label={label}
                    onClick={onOpen}
                    onPointerMove={(event) => event.pointerType === "mouse" && setHover({ tile, ...point(event) })}
                    onPointerLeave={() => setHover(null)}
                    onFocus={() => setHover({ tile, x: box.x + box.width / 2, y: box.y + box.height / 2 })}
                    onBlur={() => setHover(null)}
                  >
                    <strong style={{ fontSize: fit.size }}>{tile.ticker}</strong>
                    {showPct && <span style={{ fontSize: Math.max(10, fit.size * 0.62) }}>{pct(tile.pct)}</span>}
                  </button>
                );
              })}
            </div>
          ))}
          {hover && (
            <HeatmapDetails
              tile={hover.tile}
              x={hover.x}
              y={hover.y}
              frameWidth={width}
              frameHeight={height}
              currency={currency}
              hidden={hidden}
            />
          )}
        </div>
      )}
    </article>
  );
}

/** The card shown over a box on hover: today's move, prices, total gain or loss, and the amount held. */
function HeatmapDetails({
  tile,
  x,
  y,
  frameWidth,
  frameHeight,
  currency,
  hidden,
}: {
  tile: HoldingTile;
  x: number;
  y: number;
  frameWidth: number;
  frameHeight: number;
  currency: string;
  hidden: boolean;
}) {
  const t = useT();
  const hide = (text: string) => (hidden ? HIDDEN_AMOUNT : text);
  const pct = (value: number | null) => (value == null ? "" : `${value > 0 ? "+" : ""}${value.toFixed(2)}%`);
  const tone = (value: number | null) => (value == null ? "" : value >= 0 ? "positive" : "negative");
  const averageCost = tile.cost == null || tile.shares <= 0 ? null : tile.cost / tile.shares;
  const gain = tile.cost == null ? null : tile.value - tile.cost;
  const gainPct = gain == null || !tile.cost ? null : (gain / tile.cost) * 100;
  const shares = tile.shares.toLocaleString("en-US", { maximumFractionDigits: 4 });
  // Keep the card inside the map: to the left of the pointer near the right edge, above it near the bottom.
  const CARD_WIDTH = 280;
  const CARD_HEIGHT = 190;
  const left = x + 14 + CARD_WIDTH > frameWidth ? Math.max(4, x - 14 - CARD_WIDTH) : x + 14;
  const top = y + 14 + CARD_HEIGHT > frameHeight ? Math.max(4, y - 14 - CARD_HEIGHT) : y + 14;
  const Arrow = tile.pct == null ? null : tile.pct >= 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <div className="heatmap-details" role="tooltip" style={{ left, top, width: CARD_WIDTH }}>
      <div className="heatmap-details-head">
        <strong>{tile.ticker}</strong>
        {tile.name && <span className="muted">{tile.name}</span>}
      </div>
      <div className={`heatmap-details-today ${tone(tile.pct)}`}>
        {Arrow && <Arrow size={16} aria-hidden="true" />}
        <strong>{tile.dayChange == null ? "—" : signedMoney(tile.dayChange, currency)}</strong>
        <span>{pct(tile.pct)}</span>
        <span className="muted">{t("today, per share")}</span>
      </div>
      <dl>
        <dt>{t("Current price")}</dt>
        <dd>{money(tile.price, currency)}</dd>
        <dt>{t("Your purchase price")}</dt>
        <dd>{averageCost == null ? "—" : money(averageCost, currency)}</dd>
        <dt>{t("Today on your shares")}</dt>
        <dd className={tone(tile.impact)}>{tile.impact == null ? "—" : hide(signedMoney(tile.impact, currency))}</dd>
        <dt>{t("Total gain / loss")}</dt>
        <dd className={tone(gain)}>
          {gain == null ? "—" : `${hide(signedMoney(gain, currency))} (${pct(gainPct)})`}
        </dd>
        <dt>{t("Your amount")}</dt>
        <dd>
          {hide(money(tile.value, currency))}
          <span className="muted"> · {hidden ? HIDDEN_AMOUNT : t("{count} shares", { count: shares })}</span>
        </dd>
      </dl>
    </div>
  );
}
