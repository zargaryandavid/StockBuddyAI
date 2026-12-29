// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "@/lib/api";
import { Dashboard } from "./dashboard";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ auth: { signOut: vi.fn() } }),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...original,
    api: vi.fn().mockResolvedValue([]),
    apiUpload: vi.fn(),
  };
});

// The Watchlist badge's alert lookup has its own tests; here it must not use up the
// answers each test lines up for the portfolio requests.
vi.mock("@/lib/alerts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/alerts")>()),
  loadAlerts: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/lib/mix-groups", () => ({
  loadMixGroups: vi.fn().mockResolvedValue({}),
  saveMixGroups: vi.fn(async (groups: unknown) => groups),
}));


/** What the one-request holdings lookup answers for these quotes. */
function batch(...quotes: Array<{ ticker: string } & Record<string, unknown>>) {
  return quotes.map((quote) => ({ query: quote.ticker, data: quote }));
}

describe("Dashboard navigation", () => {
  afterEach(cleanup);

  beforeEach(() => {
    vi.mocked(api).mockReset();
    vi.mocked(api).mockResolvedValue([]);
  });

  it("opens on the Today page after sign-in, with the setup guide for a new account", async () => {
    render(<Dashboard email="owner@example.com" today="2026-10-23" />);

    expect(await screen.findByRole("heading", { name: "Today" })).toBeTruthy();
    // A greeting for the time of day on the visitor's own clock.
    expect(await screen.findByText(/^Good (morning|afternoon|evening)\.$/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Today" }).getAttribute("aria-current")).toBe("page");
    expect(await screen.findByRole("heading", { name: "Set up MyPortfolioBuddy in three steps" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Open FIRE/ }));
    expect(await screen.findByRole("heading", { name: "FIRE plan" })).toBeTruthy();
  });

  it("puts Today first, then FIRE, then Portfolio with its tools, then Settings", () => {
    render(<Dashboard initialTab="portfolio" email="owner@example.com" today="2026-10-23" />);

    const nav = screen.getByRole("navigation", { name: "Main navigation" });
    const labels = Array.from(nav.querySelectorAll("button, a")).map((item) =>
      item.textContent?.trim(),
    );
    expect(labels).toEqual([
      "Today",
      "FIRE",
      "Portfolio",
      "Analytics",
      "Transactions",
      "Growth calculator",
      "Watchlist",
      "Assets",
      "Wishlist",
      "Education",
      "Support us",
      "ShopSoon",
      "SettingsSoon",
    ]);
    const tools = within(nav).getByRole("group", { name: "Portfolio tools" });
    expect(within(tools).getAllByRole("button").map((item) => item.textContent)).toEqual([
      "Analytics",
      "Transactions",
      "Growth calculator",
      "Watchlist",
    ]);
    expect(screen.getByRole("button", { name: "Portfolio" }).getAttribute("aria-current")).toBe("page");

    const settings = screen.getByRole("button", { name: /Settings/ });
    expect(settings.getAttribute("aria-disabled")).toBe("true");
    for (const name of [/Shop/]) {
      expect(within(nav).getByRole("button", { name }).getAttribute("aria-disabled")).toBe("true");
    }
    fireEvent.click(settings);
    expect(screen.getByRole("button", { name: "Portfolio" }).getAttribute("aria-current")).toBe("page");

    fireEvent.click(within(tools).getByRole("button", { name: "Growth calculator" }));
    expect(within(tools).getByRole("button", { name: "Growth calculator" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("button", { name: "Portfolio" }).getAttribute("aria-current")).toBeNull();
    // Ask Buddy is switched off.
    expect(within(nav).queryByRole("button", { name: "Ask Buddy" })).toBeNull();
  });

  it("switches between a simple portfolio editor and the test screen", async () => {
    render(<Dashboard initialTab="portfolio" email="owner@example.com" today="2026-10-23" />);

    expect(
      screen.queryByRole("heading", { name: "My current portfolio" }),
    ).toBeNull();
    expect(
      screen.queryByText(
        "Manage holdings, purchase prices, sectors, and saved portfolios.",
      ),
    ).toBeNull();
    expect(screen.getByRole("button", { name: "Portfolio" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Analytics" })).toBeTruthy();
    expect(await screen.findByRole("button", { name: "+ Add position" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "+ Import CSV" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "+ Import screenshot" })).toBeTruthy();
    expect(screen.queryByText("Current portfolio")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Transactions" }));
    expect(
      screen.getByRole("heading", { name: "Transactions" }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Analytics" }));
    expect(
      screen.getByRole("heading", {
        name: "Add holdings to see portfolio analytics",
      }),
    ).toBeTruthy();

    // "See analytics" at the top of the Portfolio page opens Analytics.
    fireEvent.click(screen.getByRole("button", { name: "Portfolio" }));
    fireEvent.click(screen.getByRole("button", { name: "See analytics" }));
    expect(
      screen.getByRole("heading", { name: "Add holdings to see portfolio analytics" }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Portfolio" }));
    fireEvent.click(screen.getByRole("button", { name: "+ Add position" }));
    expect(screen.getByRole("dialog", { name: "Add position" })).toBeTruthy();

    expect(screen.queryByRole("button", { name: "Ask Buddy" })).toBeNull();
    expect(screen.queryByText("Know why you still own it.")).toBeNull();
    expect(screen.queryByRole("link", { name: "Admin" })).toBeNull();
  });

  it("loads persisted transaction history for the selected portfolio", async () => {
    vi.mocked(api).mockImplementation(async (path) => {
      if (path === "/api/portfolios") {
        return [
          {
            id: "portfolio-1",
            name: "Core",
            cash: 0,
            base_currency: "USD",
            portfolio_positions: [],
          },
        ] as never;
      }
      if (path === "/api/portfolios/portfolio-1/transactions") {
        return [
          {
            id: "transaction-1",
            portfolio_id: "portfolio-1",
            ticker: "AAPL",
            kind: "buy",
            quantity: 5,
            price: 130,
            transacted_at: "2026-10-23T19:00:00Z",
            created_at: "2026-10-23T19:00:00Z",
          },
        ] as never;
      }
      return [] as never;
    });

    render(<Dashboard initialTab="portfolio" email="owner@example.com" today="2026-10-23" />);
    await screen.findByText("Core");
    fireEvent.click(screen.getByRole("button", { name: "Transactions" }));

    const table = await screen.findByRole("table", {
      name: "Portfolio transaction history",
    });
    expect(within(table).getByText("AAPL")).toBeTruthy();
    expect(within(table).getByText("Buy")).toBeTruthy();
    expect(within(table).getByText("−$650.00")).toBeTruthy();
  });

  it("shows the admin studio link only for an admin", () => {
    render(
      <Dashboard initialTab="portfolio" email="admin@example.com" today="2026-10-23" role="admin" />,
    );
    expect(screen.getByRole("link", { name: "Admin" }).getAttribute("href")).toBe(
      "/admin",
    );
  });

  it("shows a clear API failure without discarding the editor", async () => {
    vi.mocked(api).mockRejectedValueOnce(new Error("Failed to fetch"));
    render(<Dashboard initialTab="portfolio" email="owner@example.com" today="2026-10-23" />);

    await waitFor(() => expect(api).toHaveBeenCalled());
    expect(screen.getByRole("alert").textContent).toContain(
      "temporarily unavailable",
    );
    expect(screen.getByDisplayValue("My portfolio")).toBeTruthy();
  });

  it("removes leading zeroes from share amounts", async () => {
    render(<Dashboard initialTab="portfolio" email="owner@example.com" today="2026-10-23" />);
    fireEvent.click(await screen.findByRole("button", { name: "+ Add position" }));
    const shares = screen.getByRole("spinbutton", { name: "New stock shares" });

    fireEvent.change(shares, { target: { value: "012" } });

    expect((shares as HTMLInputElement).value).toBe("12");
  });

  it("deletes a saved portfolio after confirmation", async () => {
    vi.mocked(api)
      .mockResolvedValueOnce([
        {
          id: "portfolio-1",
          name: "MyAmeria Portfolio",
          cash: 0,
          portfolio_positions: [{ ticker: "AAL", shares: 1 }],
        },
      ])
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce([]);
    render(<Dashboard initialTab="portfolio" email="owner@example.com" today="2026-10-23" />);

    fireEvent.click(await screen.findByRole("button", { name: "Delete MyAmeria Portfolio" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Confirm delete MyAmeria Portfolio" }),
    );

    await waitFor(() =>
      expect(api).toHaveBeenCalledWith("/api/portfolios/portfolio-1", {
        method: "DELETE",
      }),
    );
  });

  it("opens the first saved portfolio and can reset to a new one", async () => {
    vi.mocked(api).mockResolvedValueOnce([
      {
        id: "portfolio-1",
        name: "MyAmeria Portfolio",
        cash: 0,
        portfolio_positions: [],
      },
    ]);
    render(<Dashboard initialTab="portfolio" email="owner@example.com" today="2026-10-23" />);

    await screen.findByRole("button", { name: "MyAmeria Portfolio 0 holdings" });

    expect(screen.getByRole("button", { name: "Save changes" })).toBeTruthy();
    expect(screen.getByDisplayValue("MyAmeria Portfolio")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "+ Create new portfolio" }));

    expect(screen.getByRole("button", { name: "Save changes" })).toBeTruthy();
    expect(screen.getByDisplayValue("My portfolio")).toBeTruthy();
  });

  it("shows Updated on the button after a successful portfolio update", async () => {
    const portfolio = {
      id: "portfolio-1",
      name: "My portfolio",
      cash: 0,
      portfolio_positions: [{ ticker: "AAPL", shares: 1 }],
    };
    const overview = {
      ticker: "AAPL",
      name: "Apple Inc.",
      price: 120,
      growth: 5,
      sector: "Technology",
    };
    vi.mocked(api)
      .mockResolvedValueOnce([portfolio])
      .mockResolvedValueOnce(batch(overview))
      .mockResolvedValueOnce(portfolio)
      .mockResolvedValueOnce([portfolio]);
    render(<Dashboard initialTab="portfolio" email="owner@example.com" today="2026-10-23" />);

    await screen.findByText("Apple Inc.");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    // While it saves, the button says so and can't be pressed again.
    const saving = screen.getByRole("button", { name: "Saving…" });
    expect(saving).toHaveProperty("disabled", true);
    expect(await screen.findByRole("button", { name: "Updated" })).toBeTruthy();
    // Holdings already on screen are not looked up again before saving: one lookup, at load.
    expect(vi.mocked(api).mock.calls.filter(([path]) => String(path).startsWith("/api/securities/"))).toHaveLength(1);

    fireEvent.change(screen.getByRole("textbox", { name: "Cash" }), {
      target: { value: "100" },
    });
    expect(screen.getByRole("button", { name: "Save changes" })).toBeTruthy();
  });

  it("normalizes a company name to its ticker and metadata", async () => {
    vi.mocked(api)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce({
        ticker: "AAPL",
        name: "Apple Inc.",
        price: 275,
        growth: 12.5,
        growth_1y: 12.5,
        sector: "Information Technology",
        asset_type: "Common Stock",
        lifecycle_phase: "Hyper Growth",
        price_date: "2026-10-22",
        report_date: "2026-08-01",
        report_source: "SEC EDGAR",
      });
    render(<Dashboard initialTab="portfolio" email="owner@example.com" today="2026-10-23" />);

    fireEvent.click(await screen.findByRole("button", { name: "+ Add position" }));
    const stock = screen.getByRole("textbox", { name: "Ticker or company" });
    fireEvent.change(stock, { target: { value: "Apple" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: "New stock shares" }), {
      target: { value: "100" },
    });
    fireEvent.keyDown(stock, { key: "Enter" });

    expect(await screen.findByDisplayValue("AAPL")).toBeTruthy();
    expect(screen.getAllByText("Apple Inc.").length).toBeGreaterThan(0);
    expect(screen.getByText("$275.00")).toBeTruthy();
    expect(screen.getByText("2026-08-01").closest("[title]")?.getAttribute("title")).toBe("SEC EDGAR");
    fireEvent.click(screen.getByRole("button", { name: "Expand AAPL" }));
    expect(screen.getAllByText("+12.5%").length).toBeGreaterThan(0);
    expect(
      (screen.getByRole("combobox", { name: "Sector for AAPL" }) as HTMLSelectElement)
        .value,
    ).toBe("Information Technology");

    expect(screen.getByRole("spinbutton", { name: "Quantity 1" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Analytics" }));
    expect(screen.getByRole("heading", { name: "Sectors" })).toBeTruthy();
    expect(screen.getByText("Information Technology")).toBeTruthy();
    expect(screen.getAllByText("AAPL").length).toBeGreaterThan(0);
  });

  it("shows detected ETFs but excludes them from allocation limits", async () => {
    vi.mocked(api)
      .mockResolvedValueOnce([
        {
          id: "portfolio-1",
          name: "Fund portfolio",
          cash: 0,
          portfolio_positions: [{ ticker: "VOO", shares: 1, sector: "Other" }],
        },
      ])
      .mockResolvedValueOnce(batch(
        {
        ticker: "VOO",
        name: "Vanguard S&P 500 ETF",
        price: 600,
        growth: 10,
        sector: null,
        price_date: "2026-10-22",
        is_etf_index: true,
      },
      ));
    render(<Dashboard initialTab="portfolio" email="owner@example.com" today="2026-10-23" />);

    await screen.findByRole("button", { name: "Fund portfolio 1 holding" });
    fireEvent.click(screen.getByRole("button", { name: "Analytics" }));
    expect(screen.getByRole("heading", { name: "Asset types" })).toBeTruthy();
    expect(screen.queryByLabelText("Exposure View")).toBeNull();
    expect(screen.getAllByText("VOO").length).toBeGreaterThan(0);
    expect(screen.getByText("ETF / Index")).toBeTruthy();
    expect(screen.getAllByText("Excluded from risk limits").length).toBeGreaterThan(0);
  });

  it("shows holding gain or loss and sorts positions", async () => {
    vi.mocked(api)
      .mockResolvedValueOnce([
        {
          id: "portfolio-1",
          name: "Ordered portfolio",
          cash: 0,
          portfolio_positions: [
            {
              ticker: "AAPL",
              shares: 10,
              purchase_price: 100,
              sector: "Information Technology",
              display_order: 0,
            },
            {
              ticker: "MSFT",
              shares: 5,
              purchase_price: 200,
              sector: "Information Technology",
              display_order: 1,
            },
          ],
        },
      ])
      .mockResolvedValueOnce(batch(
        {
        ticker: "AAPL",
        name: "Apple Inc.",
        price: 120,
        growth: 4,
        sector: "Technology",
      },
        {
        ticker: "MSFT",
        name: "Microsoft Corp.",
        price: 180,
        growth: -2,
        sector: "Technology",
      },
      ));
    render(<Dashboard initialTab="portfolio" email="owner@example.com" today="2026-10-23" />);

    const gain = (await screen.findByText("+$200.00")).closest(".stacked-change");
    expect(gain?.textContent).toBe("+$200.00+20.0%");
    const loss = screen.getByText("-$100.00").closest(".stacked-change");
    expect(loss?.textContent).toBe("-$100.00-10.0%");
    fireEvent.click(screen.getByRole("button", { name: "Analytics" }));
    expect(screen.getByRole("heading", { name: "Gains" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Losses" })).toBeTruthy();
    expect(screen.getByText("Unrealized gain/loss")).toBeTruthy();
    expect(screen.getAllByText(/\+\$200/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/-\$100/).length).toBeGreaterThan(0);
    const gainsCard = screen.getByRole("heading", { name: "Gains" })
      .closest(".contributor-panel") as HTMLElement;
    const lossesCard = screen.getByRole("heading", { name: "Losses" })
      .closest(".contributor-panel") as HTMLElement;
    expect(within(gainsCard).getByText("AAPL")).toBeTruthy();
    expect(within(gainsCard).getByText("Apple Inc.")).toBeTruthy();
    expect(within(lossesCard).getByText("MSFT")).toBeTruthy();
    expect(within(lossesCard).getByText("Microsoft Corp.")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Portfolio" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Sort Market value largest to smallest" }),
    );
    expect(
      screen
        .getAllByRole("textbox", { name: /Ticker/ })
        .map((input) => (input as HTMLInputElement).value),
    ).toEqual(["AAPL", "MSFT"]);
  });

  it("shows analysts' 1-year target per stock and what each position would be worth", async () => {
    vi.mocked(api).mockImplementation(async (path: string) => {
      if (path === "/api/portfolios") {
        return [{ id: "p1", name: "Targets", cash: 0, portfolio_positions: [
          { ticker: "AAPL", shares: 10, purchase_price: 150, display_order: 0 },
          { ticker: "VOO", shares: 2, purchase_price: 400, display_order: 1 },
        ] }];
      }
      if (path === "/api/securities/resolve-batch") {
        return batch({ ticker: "AAPL", name: "Apple", price: 200, sector: "Technology" }, { ticker: "VOO", name: "Vanguard S&P 500", price: 500, sector: "Funds", is_etf_index: true });
      }
      if (path.startsWith("/api/securities/targets")) {
        expect(path).toBe("/api/securities/targets?tickers=AAPL%2CVOO");
        return { configured: true, targets: { AAPL: { target: 250, high: 300, low: 180 }, VOO: null } };
      }
      return null;
    });
    render(<Dashboard initialTab="portfolio" email="owner@example.com" today="2026-10-23" />);
    await screen.findAllByText("Apple");
    expect(screen.getByRole("button", { name: "Sort 1Y target largest to smallest" })).toBeTruthy();

    // AAPL: target $250 is +25.0% from $200; 10 shares → $2,500, +$500 over today's $2,000.
    const targetCell = (await screen.findByText("$250.00", {}, { timeout: 3000 })).closest("[role=cell]") as HTMLElement;
    expect(targetCell.textContent).toContain("+25.0%");
    expect(targetCell.getAttribute("title")).toMatch(/Analysts' average 1-year price target/);
    const valueCell = screen.getByText("$2,500.00").closest("[role=cell]") as HTMLElement;
    expect(valueCell.textContent).toContain("+$500.00");
    expect(screen.queryByRole("note")).toBeNull(); // forecasts are connected, so no setup note
    // A fund has no analyst target, so both cells show a dash.
    expect(screen.getAllByTitle("No analyst target for this holding")[0].textContent).toBe("—");
  });

  it("accepts an average purchase price with many decimals, as buys and sells leave it", async () => {
    vi.mocked(api)
      .mockResolvedValueOnce([
        {
          id: "portfolio-1",
          name: "Averaged",
          cash: 0,
          portfolio_positions: [{ ticker: "SPCX", shares: 52, purchase_price: 147.420769, display_order: 0 }],
        },
      ])
      .mockResolvedValueOnce(batch({ ticker: "SPCX", name: "Space Co", price: 133.35, sector: "Industrials" }));
    render(<Dashboard initialTab="portfolio" email="owner@example.com" today="2026-10-23" />);
    await screen.findAllByText("Space Co");
    const price = screen.getByRole("spinbutton", { name: "Purchase price 1" }) as HTMLInputElement;
    expect(price.value).toBe("147.420769");
    expect(price.checkValidity()).toBe(true);
  });

  it("sorts every requested holding column in both directions", async () => {
    vi.mocked(api)
      .mockResolvedValueOnce([
        {
          id: "portfolio-1",
          name: "Sortable portfolio",
          cash: 0,
          portfolio_positions: [
            { ticker: "CCC", shares: 10, purchase_price: 10, display_order: 0 },
            { ticker: "AAA", shares: 5, purchase_price: 90, display_order: 1 },
            { ticker: "BBB", shares: 2, purchase_price: 400, display_order: 2 },
          ],
        },
      ])
      .mockResolvedValueOnce(batch(
        {
        ticker: "CCC",
        name: "Company C",
        price: 20,
        growth: 5,
        growth_1m: 30,
        growth_6m: -10,
        growth_1y: 5,
        sector: "Technology",
      },
        {
        ticker: "AAA",
        name: "Company A",
        price: 100,
        growth: -5,
        growth_1m: 10,
        growth_6m: 20,
        growth_1y: -5,
        sector: "Technology",
      },
        {
        ticker: "BBB",
        name: "Company B",
        price: 300,
        growth: 30,
        growth_1m: -5,
        growth_6m: 5,
        growth_1y: 30,
        sector: "Technology",
      },
      ));
    render(<Dashboard initialTab="portfolio" email="owner@example.com" today="2026-10-23" />);
    await screen.findAllByText("Company A");

    const tickerOrder = () =>
      screen
        .getAllByRole("textbox", { name: /Ticker/ })
        .map((input) => (input as HTMLInputElement).value);
    const sortAndExpect = (buttonName: string, expected: string[]) => {
      fireEvent.click(screen.getByRole("button", { name: buttonName }));
      expect(tickerOrder()).toEqual(expected);
    };

    sortAndExpect("Sort Symbol and company A to Z", ["AAA", "BBB", "CCC"]);
    sortAndExpect("Sort Symbol and company Z to A", ["CCC", "BBB", "AAA"]);
    sortAndExpect("Sort Symbol and company A to Z", ["AAA", "BBB", "CCC"]);
    sortAndExpect("Sort Market value largest to smallest", ["BBB", "AAA", "CCC"]);
    sortAndExpect("Sort Market value smallest to largest", ["CCC", "AAA", "BBB"]);
    sortAndExpect("Sort Portfolio weight largest to smallest", ["BBB", "AAA", "CCC"]);
    sortAndExpect("Sort Portfolio weight smallest to largest", ["CCC", "AAA", "BBB"]);
    sortAndExpect("Sort Unrealized gain/loss largest to smallest", ["CCC", "AAA", "BBB"]);
    sortAndExpect("Sort Unrealized gain/loss smallest to largest", ["BBB", "AAA", "CCC"]);
  });

  it("renders the compact primary row, responsive card structure, and explained warnings", async () => {
    vi.mocked(api)
      .mockResolvedValueOnce([
        {
          id: "portfolio-1",
          name: "Concentrated",
          cash: 0,
          portfolio_positions: [
            {
              ticker: "NVDA",
              shares: 10,
              purchase_price: 80,
              asset_type: "Common Stock",
              sector: "Information Technology",
            },
          ],
        },
      ])
      .mockResolvedValueOnce(batch(
        {
        ticker: "NVDA",
        name: "NVIDIA Corporation",
        price: 100,
        day_change: 2,
        day_change_percent: 2,
        growth_1m: 4,
        sector: "Information Technology",
        industry: "Semiconductors",
        asset_type: "Common Stock",
        lifecycle_phase: "Hyper Growth",
        price_date: "2026-10-22",
        report_date: "2026-08-01",
        report_source: "SEC EDGAR",
      },
      ));
    render(<Dashboard initialTab="portfolio" email="owner@example.com" today="2026-10-23" />);

    const status = await screen.findByRole("button", { name: "Review" });
    expect(status.getAttribute("title")).toContain(
      "Position limit exceeded: NVDA represents 100.0%",
    );
    expect(document.querySelector(".holding-record")).toBeTruthy();
    expect(screen.getByText("Total portfolio value")).toBeTruthy();
    expect(screen.getByText("Today’s gain/loss")).toBeTruthy();
    expect(screen.getByText("Purchase price")).toBeTruthy();
    expect(screen.getByText("Report date")).toBeTruthy();
    expect(screen.getByText("2026-08-01").closest("[title]")?.getAttribute("title")).toBe("SEC EDGAR");
    expect(screen.getByRole("button", { name: "Sort 1M largest to smallest" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sort 6M largest to smallest" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sort 1Y largest to smallest" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sort Day largest to smallest" })).toBeTruthy();
    expect(screen.getAllByText("+4.0%").length).toBeGreaterThan(0);
    const today = screen.getByText("Today’s gain/loss").closest(".summary-card");
    expect(today?.querySelector("strong")?.textContent).toBe("+$20.00");
    expect(today?.querySelector("small")?.textContent).toBe("+2.0%");
    expect(screen.queryByText("Semiconductors")).toBeNull();

    const lifecycleVisibility = screen.getByRole("button", {
      name: "Lifecycle phase",
    });
    const statusVisibility = screen.getByRole("button", {
      name: "MyPortfolioBuddy status",
    });
    expect(lifecycleVisibility.getAttribute("aria-pressed")).toBe("false");
    expect(statusVisibility.getAttribute("aria-pressed")).toBe("false");
    expect(document.querySelector(".holdings-table")?.className).toContain(
      "hide-lifecycle",
    );
    expect(document.querySelector(".holdings-table")?.className).toContain(
      "hide-stockbuddy-status",
    );
    fireEvent.click(lifecycleVisibility);
    fireEvent.click(statusVisibility);
    expect(lifecycleVisibility.getAttribute("aria-pressed")).toBe("true");
    expect(statusVisibility.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "Actions for NVDA" }));
    // Ask Buddy is switched off, so its "Analyze position" shortcut is hidden too.
    expect(screen.queryByRole("button", { name: "Analyze position" })).toBeNull();
    expect(screen.getByRole("button", { name: "Add transaction" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove position" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit Position" })).toBeNull();
    expect(screen.queryByRole("button", { name: "View Details" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add Note" })).toBeNull();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("button", { name: "Add transaction" })).toBeNull();

    const expandNvda = screen.getByRole("button", { name: "Expand NVDA" });
    expect(expandNvda.closest('[role="row"]')?.className).toContain("gain-up");
    fireEvent.click(expandNvda);
    expect(screen.getByRole("button", { name: "Collapse NVDA" })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Asset type for NVDA" })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Sector for NVDA" })).toBeTruthy();
    expect(screen.getByText("Semiconductors")).toBeTruthy();
    expect(screen.queryByText("1-month return")).toBeNull();
    expect(screen.queryByText("Price timestamp")).toBeNull();
    expect(screen.queryByText("Lifecycle evidence")).toBeNull();
    expect(screen.queryByText("User notes")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Actions for NVDA" }));
    fireEvent.click(screen.getByRole("button", { name: "Add transaction" }));
    // The full form opens on NVDA, with every holding in the list and today's price filled in.
    const form = screen.getByRole("dialog", { name: "Record transaction" });
    const stock = within(form).getByRole("combobox", { name: "Stock" }) as HTMLSelectElement;
    expect(stock.value).toBe("NVDA");
    expect(stock.options.length).toBeGreaterThan(1);
    expect(within(form).getByLabelText("Price per share (USD)")).toHaveProperty("value", "100");
    fireEvent.click(within(form).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog", { name: "Record transaction" })).toBeNull();
  });

  it("shows at once and fills in the account's role and settings from the browser", async () => {
    vi.mocked(api).mockImplementation(async (path: string) => {
      if (path === "/api/me") return { email: "admin@example.com", role: "admin" };
      if (path === "/api/settings") return { max_position_pct: 0.2 };
      return [];
    });
    render(<Dashboard email="admin@example.com" today="2026-10-27" loadAccount />);
    expect(screen.getByRole("heading", { name: "Today" })).toBeTruthy();
    // The Admin link appears once the role has loaded.
    expect(await screen.findByRole("link", { name: /Admin/ })).toBeTruthy();
  });

  it("starts a brand-new account with no made-up money", async () => {
    render(<Dashboard initialTab="fire" email="new@example.com" today="2026-10-27" />);

    const card = (await screen.findByText("Current assets")).parentElement as HTMLElement;
    await waitFor(() => expect(card.textContent).toContain("$0.00"));
    expect(document.body.textContent).not.toContain("10,000");

    fireEvent.click(screen.getByRole("button", { name: "Portfolio" }));
    expect(document.body.textContent).not.toContain("10,000");
    // The cash numbers sit behind the (i) beside the Cash title.
    expect(screen.queryByText(/Target 5%: \$0\.00/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "About the cash target" }));
    expect(screen.getByText(/Target 5%: \$0\.00/)).toBeTruthy();
  });

  it("shows a confirmation only on the page it was made on, for a few seconds", async () => {
    const { container } = render(<Dashboard initialTab="portfolio" email="owner@example.com" today="2026-10-23" />);
    fireEvent.click(await screen.findByRole("button", { name: "+ Import CSV" }));
    const input = container.querySelector<HTMLInputElement>('.file-drop input[type="file"]')!;
    const file = new File(["ticker,shares\nAAPL,5.48\n"], "holdings.csv", { type: "text/csv" });
    Object.defineProperty(file, "text", { value: () => Promise.resolve("ticker,shares\nAAPL,5.48\n") });
    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByText(/Confirm the preview before importing/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    expect(screen.queryByText(/Confirm the preview before importing/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Portfolio" }));
    // Still within its few seconds, it shows again on its own page, then goes away.
    await waitFor(() => expect(screen.queryByText(/Confirm the preview before importing/)).toBeNull(), { timeout: 7_000 });
  }, 10_000);

  it("shows Save beside Cash after a change, and asks Save or Ignore before leaving the page", async () => {
    const portfolio = { id: "portfolio-1", name: "My portfolio", cash: 0, portfolio_positions: [{ ticker: "AAPL", shares: 1 }] };
    const overview = { ticker: "AAPL", name: "Apple Inc.", price: 120, growth: 5, sector: "Technology" };
    vi.mocked(api).mockImplementation(async (path: string) => {
      if (path === "/api/portfolios") return [portfolio];
      if (path.startsWith("/api/securities/resolve-batch")) return batch(overview);
      if (path === "/api/portfolios/portfolio-1") return portfolio;
      return [];
    });
    render(<Dashboard initialTab="portfolio" email="owner@example.com" today="2026-10-23" />);
    await screen.findByText("Apple Inc.");
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();

    fireEvent.change(screen.getByRole("textbox", { name: "Cash" }), { target: { value: "500" } });
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();

    // Ignore: the edit is dropped and the other page opens.
    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    const dialog = await screen.findByRole("dialog", { name: "You have unsaved portfolio changes" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Ignore" }));
    expect(await screen.findByRole("heading", { name: "Today" })).toBeTruthy();
    expect(vi.mocked(api).mock.calls.some(([path, init]) => path === "/api/portfolios/portfolio-1" && init?.method === "PUT")).toBe(false);

    // Save: the change is saved first, then the other page opens.
    fireEvent.click(screen.getByRole("button", { name: "Portfolio" }));
    await waitFor(() => expect((screen.getByRole("textbox", { name: "Cash" }) as HTMLInputElement).value).toBe("0"));
    fireEvent.change(screen.getByRole("textbox", { name: "Cash" }), { target: { value: "700" } });
    fireEvent.click(screen.getByRole("button", { name: "Wishlist" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(vi.mocked(api).mock.calls.some(([path, init]) => path === "/api/portfolios/portfolio-1" && init?.method === "PUT")).toBe(true),
    );
    expect(await screen.findByRole("heading", { name: "Wishlist" })).toBeTruthy();
  }, 15_000);
});
