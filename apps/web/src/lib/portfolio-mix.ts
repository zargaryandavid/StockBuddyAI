import type { Position } from "@/lib/portfolio";

/** The kinds of investment the Portfolio pie chart splits holdings into. */
export type MixKind = "large_cap" | "small_cap" | "international" | "stocks" | "bonds" | "other" | "cash";

export const MIX_KINDS: { kind: MixKind; label: string; color: string; hint: string }[] = [
  { kind: "large_cap", label: "Large-cap funds", color: "#1b2b4b", hint: "US funds of big companies, e.g. S&P 500, total market, Nasdaq-100" },
  { kind: "small_cap", label: "Small & mid-cap funds", color: "#4f7cc4", hint: "US funds of smaller companies, e.g. Russell 2000, S&P 600, mid-cap" },
  { kind: "international", label: "International", color: "#2e8b57", hint: "Funds outside the US and foreign stocks (ADRs or priced in another currency)" },
  { kind: "stocks", label: "Individual stocks", color: "#c9a84c", hint: "Shares of single US companies" },
  { kind: "bonds", label: "Bonds", color: "#8b5cf6", hint: "Bond funds in this portfolio and the bonds entered in FIRE" },
  { kind: "other", label: "Other funds", color: "#9ca3af", hint: "Commodity, crypto and theme funds" },
  { kind: "cash", label: "Cash", color: "#d1d5db", hint: "Cash held in this portfolio" },
];

const FUND_TYPES = new Set(["ETF", "Mutual Fund", "Closed-End Fund", "Trust", "Index"]);

const BOND_TICKERS = new Set(["BND", "AGG", "BNDX", "TLT", "IEF", "SHY", "SGOV", "BIL", "TIP", "SCHZ", "VGIT", "VGSH", "VGLT", "VTIP", "BSV", "BIV", "BLV", "VCIT", "VCSH", "LQD", "HYG", "JNK", "MUB", "VTEB", "GOVT", "SCHO", "SCHR", "IUSB", "FBND", "USFR", "TFLO"]);
const BOND_WORDS = ["bond", "treasury", "treasuries", "fixed income", "aggregate", "t-bill", "municipal", "tips", "corporate debt"];

const INTERNATIONAL_TICKERS = new Set(["VXUS", "VEA", "VWO", "IEFA", "IEMG", "EFA", "EEM", "IXUS", "SCHF", "SCHE", "SPDW", "SPEM", "VEU", "ACWX", "VT", "ACWI", "VSS", "SCZ", "VGK", "VPL", "EWJ", "FXI", "MCHI", "INDA", "AVDV", "AVDE", "AVEM", "IDEV", "VIGI", "VYMI"]);
const INTERNATIONAL_WORDS = ["international", "intl", "global", "world", "emerging", "developed markets", "ex-us", "ex us", "foreign", "eafe", "europe", "pacific", "japan", "china", "india", "asia"];

const SMALL_TICKERS = new Set(["VB", "VBR", "VBK", "IJR", "IWM", "VTWO", "SCHA", "AVUV", "VXF", "VO", "VOE", "VOT", "IJH", "MDY", "IWR", "SCHM", "SLY", "SPSM", "SPMD", "IJS", "IJT", "IWN", "IWO", "XMHQ", "CALF"]);
const SMALL_WORDS = ["small cap", "small-cap", "smallcap", "mid cap", "mid-cap", "midcap", "russell 2000", "s&p 600", "s&p 400", "extended market", "completion"];

const OTHER_WORDS = ["gold", "silver", "commodity", "commodities", "oil", "bitcoin", "ether", "crypto", "digital asset", "innovation", "genomic", "robotics", "clean energy", "thematic"];

const has = (text: string, words: string[]) => words.some((word) => text.includes(word));

/** Which slice of the pie one holding belongs to. */
export function mixKind(position: Pick<Position, "ticker" | "name" | "company_name" | "asset_type" | "is_etf_index" | "quote_currency" | "currency">): Exclude<MixKind, "cash"> {
  const ticker = position.ticker.trim().toUpperCase();
  const name = `${position.company_name ?? ""} ${position.name ?? ""}`.toLowerCase();
  const fund = Boolean(position.is_etf_index) || FUND_TYPES.has(position.asset_type ?? "");

  if (fund) {
    if (BOND_TICKERS.has(ticker) || has(name, BOND_WORDS)) return "bonds";
    if (INTERNATIONAL_TICKERS.has(ticker) || has(name, INTERNATIONAL_WORDS)) return "international";
    if (has(name, OTHER_WORDS)) return "other";
    if (SMALL_TICKERS.has(ticker) || has(name, SMALL_WORDS)) return "small_cap";
    return "large_cap";
  }
  const currency = (position.quote_currency ?? position.currency ?? "USD").toUpperCase();
  if (position.asset_type === "ADR" || currency !== "USD") return "international";
  return "stocks";
}

/** Groups a person chose by hand, by symbol; they win over the automatic group. */
export type MixGroups = Record<string, Exclude<MixKind, "cash">>;

/** The groups a person can pick for a holding (cash is not a holding). */
export const PICKABLE_KINDS = MIX_KINDS.filter((item) => item.kind !== "cash");

export type MixSlice = { kind: MixKind; label: string; color: string; hint: string; value: number; pct: number; tickers: string[] };

/** The pie's slices, largest first; empty kinds are left out. */
export function portfolioMix(
  holdings: { position: Parameters<typeof mixKind>[0]; value: number }[],
  extra: { bonds?: number; cash?: number; groups?: MixGroups } = {},
): MixSlice[] {
  const totals = new Map<MixKind, { value: number; tickers: string[] }>();
  const add = (kind: MixKind, value: number, ticker?: string) => {
    if (!(value > 0)) return;
    const entry = totals.get(kind) ?? { value: 0, tickers: [] };
    entry.value += value;
    if (ticker && !entry.tickers.includes(ticker)) entry.tickers.push(ticker);
    totals.set(kind, entry);
  };
  for (const { position, value } of holdings) {
    const ticker = position.ticker.toUpperCase();
    add(extra.groups?.[ticker] ?? mixKind(position), value, ticker);
  }
  add("bonds", extra.bonds ?? 0);
  add("cash", extra.cash ?? 0);
  const sum = [...totals.values()].reduce((total, entry) => total + entry.value, 0);
  if (!(sum > 0)) return [];
  return MIX_KINDS.filter((item) => totals.has(item.kind))
    .map((item) => {
      const entry = totals.get(item.kind)!;
      return { ...item, value: entry.value, pct: (entry.value / sum) * 100, tickers: entry.tickers };
    })
    .sort((a, b) => b.value - a.value);
}
