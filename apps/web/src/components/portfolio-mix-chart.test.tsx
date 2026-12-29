// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PortfolioMixChart } from "@/components/portfolio-mix-chart";
import { portfolioMix } from "@/lib/portfolio-mix";

describe("PortfolioMixChart", () => {
  afterEach(cleanup);

  it("lets a holding be moved to another group, or back to automatic", async () => {
    const slices = portfolioMix([{ position: { ticker: "SHOP", name: "Shopify", asset_type: "Common Stock" }, value: 100 }]);
    const onGroups = vi.fn().mockResolvedValue(undefined);
    const { rerender } = render(
      <PortfolioMixChart slices={slices} format={String} holdings={[{ ticker: "SHOP", name: "Shopify", auto: "stocks" }]} onGroups={onGroups} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Edit groups" }));
    const select = screen.getByRole("combobox", { name: "Group for SHOP" });
    expect((select as HTMLSelectElement).value).toBe("auto");
    expect(screen.getByRole("option", { name: "Automatic: Individual stocks" })).toBeTruthy();

    fireEvent.change(select, { target: { value: "international" } });
    await waitFor(() => expect(onGroups).toHaveBeenCalledWith({ SHOP: "international" }));

    rerender(
      <PortfolioMixChart slices={slices} format={String} holdings={[{ ticker: "SHOP", name: "Shopify", auto: "stocks" }]} groups={{ SHOP: "international" }} onGroups={onGroups} />,
    );
    expect(screen.getByText("Your choice")).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox", { name: "Group for SHOP" }), { target: { value: "auto" } });
    await waitFor(() => expect(onGroups).toHaveBeenLastCalledWith({}));
  });

  it("has no Edit button when groups can't be saved", () => {
    const slices = portfolioMix([{ position: { ticker: "AAPL", asset_type: "Common Stock" }, value: 1 }]);
    render(<PortfolioMixChart slices={slices} format={String} />);
    expect(screen.queryByRole("button", { name: "Edit groups" })).toBeNull();
  });
});
