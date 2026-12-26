import type { Page, Request } from "@playwright/test";
import { expect, test } from "./fixtures";

const row = (page: Page, symbol: string) => page.getByRole("button", { name: new RegExp(`^${symbol}\\b`) });
const remove = (page: Page, symbol: string) => page.getByRole("button", { name: `Remove ${symbol} from watchlist` });

function recordAccountRequests(page: Page) {
    const seen: Request[] = [];
    page.on("request", (r) => {
        if (new URL(r.url()).pathname === "/api/account/watchlist") seen.push(r);
    });
    return () => seen.map((r) => r.method());
}

test("a signed-out reader edits the watchlist on this device without account writes", async ({ page }) => {
    const methods = recordAccountRequests(page);
    await page.goto("/stocks");
    await expect(page.getByRole("button", { name: "Sign in with GitHub to sync" })).toBeVisible();
    await expect(row(page, "MSFT")).toBeVisible();

    await remove(page, "MSFT").click();
    await expect(row(page, "MSFT")).toHaveCount(0);

    await page.reload();
    await expect(page.getByRole("button", { name: "Sign in with GitHub to sync" })).toBeVisible();
    await expect(row(page, "AAPL")).toBeVisible();
    await expect(row(page, "MSFT")).toHaveCount(0);

    await page.getByLabel("Add to watchlist").selectOption("MSFT");
    await expect(row(page, "MSFT")).toBeVisible();
    expect(methods()).toEqual(["GET", "GET"]);
});

test("a signed-in reader's local list merges once and edits save to the account", async ({ page }) => {
    const writes: Array<{ method: string; symbols: string[] }> = [];
    let stored = ["GOOGL"];
    await page.route("**/api/account/watchlist", async (route) => {
        const req = route.request();
        if (req.method() === "GET") {
            return route.fulfill({ json: { signedIn: true, user: { id: "github:1", name: "Ada" }, symbols: stored } });
        }
        const { symbols } = req.postDataJSON() as { symbols: string[] };
        writes.push({ method: req.method(), symbols });
        stored = req.method() === "POST" ? [...stored, ...symbols.filter((s) => !stored.includes(s))] : symbols;
        return route.fulfill({ json: { symbols: stored } });
    });

    await page.addInitScript(() => {
        if (!sessionStorage.getItem("seeded")) {
            localStorage.setItem("watchlist:symbols:v1", JSON.stringify(["AAPL"]));
            sessionStorage.setItem("seeded", "1");
        }
    });
    await page.goto("/stocks");
    await expect(page.getByText("Synced as Ada")).toBeVisible();
    await expect(row(page, "GOOGL")).toBeVisible();
    await expect(row(page, "AAPL")).toBeVisible();
    await expect(row(page, "MSFT")).toHaveCount(0);
    expect(writes).toEqual([{ method: "POST", symbols: ["AAPL"] }]);

    await page.reload();
    await expect(row(page, "AAPL")).toBeVisible();
    expect(writes).toHaveLength(1);

    const put = page.waitForRequest((r) => r.method() === "PUT" && r.url().endsWith("/api/account/watchlist"));
    await remove(page, "GOOGL").click();
    await put;
    await expect(row(page, "GOOGL")).toHaveCount(0);
    expect(writes[1]).toEqual({ method: "PUT", symbols: ["AAPL"] });
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
});
