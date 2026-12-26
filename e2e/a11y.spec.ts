import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, QUOTES, test } from "./fixtures";

const WCAG_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

const answer = {
    segments: [{ text: "Business story 01 was the top story", cites: [1] }, { text: ".", cites: [] }],
    sources: [
        { n: 1, url: "https://example.com/story-01", title: "Business story 01", source: "BBC", publishedAt: "2026-09-28T11:00:00.000Z", imageUrl: "" },
    ],
    related: [],
    refused: false,
    truncated: false,
};

async function expectNoViolations(page: Page) {
    const { violations } = await new AxeBuilder({ page }).withTags(WCAG_AA).analyze();
    const found = violations.map((v) => ({ rule: v.id, impact: v.impact, nodes: v.nodes.map((n) => n.target.join(" ")) }));
    expect(found, "axe WCAG 2.1 AA violations").toEqual([]);
}

const states: Array<[string, (page: Page) => Promise<void>]> = [
    [
        "front page",
        async (page) => {
            await page.goto("/");
            await expect(page.getByRole("article")).toHaveCount(22);
            await expect(page.getByRole("region", { name: "Markets" }).getByRole("link", { name: /AAPL/ })).toBeVisible();
        },
    ],
    [
        "news, Ask combobox closed",
        async (page) => {
            await page.goto("/news?category=business");
            await expect(page.getByText(/^20 articles · Newest story /)).toBeVisible();
        },
    ],
    [
        "news, Ask combobox open",
        async (page) => {
            await page.goto("/news?category=business");
            await page.getByRole("combobox", { name: "Search headlines or ask a question" }).fill("rates");
            await expect(page.getByRole("option", { name: /Business story 01/ })).toBeVisible();
        },
    ],
    [
        "news, answer shown",
        async (page) => {
            await page.route("**/api/ask", (route) => route.fulfill({ json: answer }));
            await page.goto("/news?category=business");
            const box = page.getByRole("combobox", { name: "Search headlines or ask a question" });
            await box.fill("rates");
            await box.press("Escape");
            await box.press("Enter");
            await expect(page.getByRole("region", { name: "Answer" }).getByText(/top story/)).toBeVisible();
        },
    ],
    [
        "stocks, signed out",
        async (page) => {
            await page.goto("/stocks");
            await expect(page.getByRole("button", { name: "Sign in with GitHub to sync" })).toBeVisible();
            await expect(page.locator(".recharts-area-curve").first()).toHaveAttribute("d", /\S/);
        },
    ],
    [
        "stocks, signed in",
        async (page) => {
            await page.route("**/api/account/watchlist", (route) =>
                route.fulfill({ json: { signedIn: true, user: { id: "github:1", name: "Ada" }, symbols: ["AAPL", "MSFT"] } })
            );
            await page.goto("/stocks");
            await expect(page.getByText("Synced as Ada")).toBeVisible();
            await expect(page.locator(".recharts-area-curve").first()).toHaveAttribute("d", /\S/);
        },
    ],
    [
        "weather, before a search, location declined",
        async (page) => {
            await page.addInitScript(() => {
                navigator.geolocation.getCurrentPosition = (_, fail) =>
                    fail?.({ code: 1, message: "User denied Geolocation", PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError);
            });
            await page.goto("/weather");
            await expect(page.getByText("Search for a city", { exact: true })).toBeVisible();
            await expect(page.getByRole("button", { name: "My location" })).toBeEnabled();
        },
    ],
    [
        "weather, city suggestions open",
        async (page) => {
            await page.goto("/weather");
            await page.getByRole("combobox", { name: "City" }).fill("Lon");
            await expect(page.getByRole("option", { name: "London, GB", exact: true })).toBeVisible();
        },
    ],
    [
        "weather, conditions and forecast",
        async (page) => {
            await page.goto("/weather");
            await page.getByRole("combobox", { name: "City" }).fill("Lon");
            await page.getByRole("option", { name: "London, GB", exact: true }).click();
            for (const name of ["Temperature forecast", "Humidity trend", "Conditions breakdown"]) {
                await expect(page.getByRole("heading", { name })).toBeVisible();
            }
            for (const name of ["Temperature forecast", "Humidity trend"]) {
                const chart = page.locator("div").filter({ has: page.getByRole("heading", { name }) }).last();
                await expect(chart.locator(".recharts-cartesian-axis-tick-value").first()).toBeVisible();
            }
            await expect(page.locator("svg text").filter({ hasText: "Clouds (100.0%)" })).toBeVisible();
        },
    ],
    [
        "weather, error banner",
        async (page) => {
            await page.route(/\/api\/weather\?/, (route) => route.fulfill({ status: 500, json: { error: "Weather provider failed" } }));
            await page.goto("/weather");
            const box = page.getByRole("combobox", { name: "City" });
            await box.fill("London");
            await box.press("Enter");
            await expect(page.getByRole("alert").filter({ hasText: "Could not load weather" })).toBeVisible();
        },
    ],
    [
        "stocks, last known prices warning",
        async (page) => {
            await page.route("**/api/stocks/watchlist", (route) => route.fulfill({ json: { quotes: QUOTES, stale: true } }));
            await page.goto("/stocks");
            await expect(page.getByText("Showing last known prices")).toBeVisible();
            await expect(page.locator(".recharts-area-curve").first()).toHaveAttribute("d", /\S/);
        },
    ],
];

for (const theme of ["light", "dark"] as const) {
    test.describe(`${theme} theme`, () => {
        test.use({ colorScheme: theme });

        for (const [name, reach] of states) {
            test(`${name} has no WCAG 2.1 AA violations`, async ({ page }) => {
                await reach(page);
                if (theme === "light") await expect(page.locator("html")).toHaveClass(/\blight\b/);
                else await expect(page.locator("html")).not.toHaveClass(/\blight\b/);
                await expectNoViolations(page);
            });
        }
    });
}
