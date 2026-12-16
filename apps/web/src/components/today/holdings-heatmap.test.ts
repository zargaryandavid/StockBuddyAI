import { describe, expect, it } from "vitest";

import { tickerFit } from "./holdings-heatmap";

describe("tickerFit", () => {
  it("uses a big font across a big box", () => {
    expect(tickerFit("VOO", 400, 500)).toEqual({ size: 30, vertical: false });
  });

  it("writes up the side of a tall, narrow box", () => {
    const fit = tickerFit("PCY", 30, 400);
    expect(fit.vertical).toBe(true);
    expect(fit.size).toBeGreaterThanOrEqual(20);
  });

  it("shrinks the font so a ticker fits across a narrow box", () => {
    // The box that cut "PCY" off: about 60px wide.
    const fit = tickerFit("PCY", 60, 400);
    expect(fit.vertical).toBe(false);
    expect(fit.size * 0.68 * 3).toBeLessThanOrEqual(56);
  });

  it("still names the smallest boxes, at least 8px", () => {
    expect(tickerFit("RKLB", 30, 14).size).toBe(8);
    expect(tickerFit("XE", 100, 18).vertical).toBe(false);
  });
});
