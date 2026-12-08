"use client";

import { useEffect, useState } from "react";
import { Gauge } from "lucide-react";

import { api } from "@/lib/api";
import { useT } from "@/lib/i18n/client";

type Reading = { date: string; score: number; label: string };
type Signal = { key: string; name: string; detail: string; score: number; label: string };
export type FearGreed = {
  as_of: string;
  score: number;
  label: string;
  signals: Signal[];
  previous_close: Reading | null;
  week_ago: Reading | null;
  month_ago: Reading | null;
  year_ago: Reading | null;
};

const CNN_URL = "https://www.cnn.com/markets/fear-and-greed";

/** Red for fear, grey for neutral, green for greed. */
export function moodColor(score: number) {
  if (score < 25) return "#b91c1c";
  if (score < 45) return "#ea580c";
  if (score < 56) return "#6b7280";
  if (score < 76) return "#16a34a";
  return "#166534";
}

// The gauge: a half circle from 0 (left) to 100 (right).
const CX = 120;
const CY = 112;
const R = 92;
const point = (score: number, radius = R) => {
  const angle = Math.PI * (1 - score / 100);
  return [CX + radius * Math.cos(angle), CY - radius * Math.sin(angle)] as const;
};
const BANDS: [number, number][] = [
  [0, 25],
  [25, 45],
  [45, 56],
  [56, 76],
  [76, 100],
];

function arc(from: number, to: number) {
  const [x1, y1] = point(from);
  const [x2, y2] = point(to);
  return `M${x1.toFixed(1)},${y1.toFixed(1)} A${R},${R} 0 0 1 ${x2.toFixed(1)},${y2.toFixed(1)}`;
}

function Dial({ score, label }: { score: number; label: string }) {
  const [nx, ny] = point(score, R - 22);
  return (
    <svg viewBox="0 0 240 132" className="fear-greed-dial" role="img" aria-label={`${score} — ${label}`}>
      {BANDS.map(([from, to]) => (
        <path key={from} d={arc(from + 0.6, to - 0.6)} stroke={moodColor(from)} strokeWidth={16} fill="none" opacity={0.85} />
      ))}
      <line x1={CX} y1={CY} x2={nx} y2={ny} stroke="var(--ink)" strokeWidth={3} strokeLinecap="round" />
      <circle cx={CX} cy={CY} r={6} fill="var(--ink)" />
      <text x={point(0)[0]} y={CY + 18} textAnchor="middle" className="fear-greed-tick">0</text>
      <text x={point(100)[0]} y={CY + 18} textAnchor="middle" className="fear-greed-tick">100</text>
    </svg>
  );
}

/**
 * MyPortfolioBuddy's own Fear & Greed Index for the US stock market, calculated each day from
 * public market closes in the way CNN describes its index.
 */
export function FearGreedCard() {
  const t = useT();
  const [data, setData] = useState<FearGreed | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    api<FearGreed>("/api/market/fear-greed")
      .then((result) => {
        if (!active) return;
        if (result && Array.isArray(result.signals)) setData(result);
        else setFailed(true);
      })
      .catch(() => active && setFailed(true));
    return () => {
      active = false;
    };
  }, []);

  const history: [string, Reading | null][] = data
    ? [
        [t("Previous close"), data.previous_close],
        [t("1 week ago"), data.week_ago],
        [t("1 month ago"), data.month_ago],
        [t("1 year ago"), data.year_ago],
      ]
    : [];

  return (
    <article className="panel fear-greed" aria-labelledby="fear-greed-title">
      <div className="today-section-heading">
        <h2 id="fear-greed-title">
          <Gauge size={17} aria-hidden="true" />
          {t("Fear & Greed Index")}
        </h2>
      </div>
      {failed ? (
        <p className="muted">{t("The Fear & Greed Index is unavailable right now")}</p>
      ) : !data ? (
        <p className="muted">{t("Loading…")}</p>
      ) : (
        <>
          <div className="fear-greed-body">
            <div className="fear-greed-now">
              <Dial score={data.score} label={t(data.label)} />
              <strong className="fear-greed-score" style={{ color: moodColor(data.score) }}>
                {data.score}
              </strong>
              <span className="fear-greed-label" style={{ color: moodColor(data.score) }}>
                {t(data.label)}
              </span>
              <span className="muted">{t("US stock market, {date}", { date: data.as_of })}</span>
            </div>
            <ul className="fear-greed-history" aria-label={t("Earlier readings")}>
              {history.map(([name, reading]) => (
                <li key={name}>
                  <span>{name}</span>
                  {reading ? (
                    <span>
                      <span className="muted">{t(reading.label)}</span>{" "}
                      <strong className="fear-greed-chip" style={{ background: moodColor(reading.score) }}>
                        {reading.score}
                      </strong>
                    </span>
                  ) : (
                    <span className="muted">—</span>
                  )}
                </li>
              ))}
            </ul>
            <ul className="fear-greed-signals" aria-label={t("What goes into it")}>
              {data.signals.map((signal) => (
                <li key={signal.key}>
                  <div>
                    <strong>{t(signal.name)}</strong>
                    <span className="muted">{t(signal.detail)}</span>
                  </div>
                  <div className="fear-greed-bar" role="img" aria-label={`${signal.score} — ${t(signal.label)}`}>
                    <span style={{ width: `${Math.max(3, signal.score)}%`, background: moodColor(signal.score) }} />
                  </div>
                  <span className="fear-greed-signal-label" style={{ color: moodColor(signal.score) }}>
                    {t(signal.label)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <p className="muted fear-greed-note">
            {t("Our own daily calculation from public market data, following the method behind CNN's index; it can differ from CNN's number. Not investment advice.")}{" "}
            <a href={CNN_URL} target="_blank" rel="noreferrer">
              {t("See CNN's Fear & Greed Index")}
            </a>
          </p>
        </>
      )}
    </article>
  );
}
