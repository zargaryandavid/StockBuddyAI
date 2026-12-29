import { describe, expect, it } from "vitest";

import { describeAlert, suggestedThreshold, unseenCount, type PriceAlert } from "@/lib/alerts";
import { translate } from "@/lib/i18n/core";

const t = (text: string, vars?: Record<string, string | number>) => translate("en", text, vars);

const alert = (patch: Partial<PriceAlert>): PriceAlert => ({
  id: "1",
  ticker: "NVDA",
  kind: "above",
  threshold: 200,
  peak: null,
  status: "active",
  triggered_at: null,
  triggered_price: null,
  seen_at: null,
  emailed_at: null,
  email_error: null,
  created_at: "2026-12-29T00:00:00Z",
  ...patch,
});

describe("price alerts", () => {
  it("describes each kind in words", () => {
    expect(describeAlert({ kind: "above", threshold: 200 }, t)).toBe("Price goes above $200");
    expect(describeAlert({ kind: "below", threshold: 150.5 }, t)).toBe("Price falls below $150.5");
    expect(describeAlert({ kind: "day_move", threshold: 5 }, t)).toBe("Moves 5% or more in one day");
    expect(describeAlert({ kind: "drop_from_high", threshold: 10 }, t)).toBe("Falls 10% from its high");
  });

  it("suggests a level 10% away from today's price, or a typical percent", () => {
    expect(suggestedThreshold("above", 180)).toBe(198);
    expect(suggestedThreshold("below", 50)).toBe(45);
    expect(suggestedThreshold("above", null)).toBe(0);
    expect(suggestedThreshold("day_move", 180)).toBe(5);
    expect(suggestedThreshold("drop_from_high", 180)).toBe(10);
  });

  it("counts only fired alerts not seen yet", () => {
    const rows = [
      alert({}),
      alert({ id: "2", status: "triggered" }),
      alert({ id: "3", status: "triggered", seen_at: "2026-12-29T01:00:00Z" }),
    ];
    expect(unseenCount(rows)).toBe(1);
  });
});
