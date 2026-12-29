import { describe, expect, it } from "vitest";

import { mixKind, portfolioMix } from "@/lib/portfolio-mix";

const fund = (ticker: string, name: string, extra = {}) => ({ ticker, name, asset_type: "ETF" as const, is_etf_index: true, ...extra });
const stock = (ticker: string, extra = {}) => ({ ticker, name: `${ticker} Inc.`, asset_type: "Common Stock" as const, ...extra });

describe("portfolio mix", () => {
  it("sorts funds into large cap, small cap, international, bonds and other", () => {
    expect(mixKind(fund("VOO", "Vanguard S&P 500 ETF"))).toBe("large_cap");
    expect(mixKind(fund("QQQ", "Invesco QQQ Trust"))).toBe("large_cap");
    expect(mixKind(fund("XLK", "Technology Select Sector SPDR Fund"))).toBe("large_cap");
    expect(mixKind(fund("VB", "Vanguard Small-Cap ETF"))).toBe("small_cap");
    expect(mixKind(fund("IWM", "iShares Russell 2000 ETF"))).toBe("small_cap");
    expect(mixKind(fund("VO", "Vanguard Mid-Cap ETF"))).toBe("small_cap");
    expect(mixKind(fund("VEA", "Vanguard FTSE Developed Markets ETF"))).toBe("international");
    expect(mixKind(fund("VXUS", "Vanguard Total International Stock ETF"))).toBe("international");
    expect(mixKind(fund("VSS", "Vanguard FTSE All-World ex-US Small-Cap ETF"))).toBe("international");
    expect(mixKind(fund("BND", "Vanguard Total Bond Market ETF"))).toBe("bonds");
    expect(mixKind(fund("SGOV", "iShares 0-3 Month Treasury Bond ETF"))).toBe("bonds");
    expect(mixKind(fund("GLD", "SPDR Gold Shares"))).toBe("other");
    expect(mixKind(fund("IBIT", "iShares Bitcoin Trust ETF"))).toBe("other");
  });

  it("does not call an equity income fund a bond fund", () => {
    expect(mixKind(fund("JEPI", "JPMorgan Equity Premium Income ETF", { investment_category: "Fixed Income" }))).toBe("large_cap");
  });

  it("counts a holding set by hand as a stock with the stocks", () => {
    expect(mixKind({ ticker: "VOO", name: "Vanguard S&P 500 ETF", asset_type: "Common Stock", is_etf_index: false })).toBe("stocks");
  });

  it("splits single stocks into US and international", () => {
    expect(mixKind(stock("AAPL"))).toBe("stocks");
    expect(mixKind(stock("TSM", { asset_type: "ADR" }))).toBe("international");
    expect(mixKind(stock("SHOP.TO", { quote_currency: "CAD" }))).toBe("international");
  });

  it("adds up slices with FIRE bonds and cash, largest first", () => {
    const slices = portfolioMix(
      [
        { position: fund("VOO", "Vanguard S&P 500 ETF"), value: 600 },
        { position: stock("AAPL"), value: 200 },
        { position: stock("MSFT"), value: 100 },
        { position: fund("BND", "Vanguard Total Bond Market ETF"), value: 50 },
      ],
      { bonds: 50, cash: 0 },
    );
    expect(slices.map((slice) => [slice.kind, slice.value, Math.round(slice.pct)])).toEqual([
      ["large_cap", 600, 60],
      ["stocks", 300, 30],
      ["bonds", 100, 10],
    ]);
    expect(slices[1].tickers).toEqual(["AAPL", "MSFT"]);
    expect(portfolioMix([])).toEqual([]);
  });

  it("puts a holding in the group chosen by hand", () => {
    const slices = portfolioMix(
      [
        { position: fund("AVUV", "Avantis U.S. Small Cap Value ETF"), value: 100 },
        { position: stock("SHOP"), value: 100 },
      ],
      { groups: { SHOP: "international", AVUV: "large_cap" } },
    );
    expect(slices.map((slice) => [slice.kind, slice.tickers])).toEqual([
      ["large_cap", ["AVUV"]],
      ["international", ["SHOP"]],
    ]);
  });
});
