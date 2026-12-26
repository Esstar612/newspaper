// @vitest-environment jsdom
import "../setup.dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { server } from "../msw";
import { makeQuote } from "../fixtures/quotes";

vi.mock("@/app/stocks/actions", () => ({ signInWithGitHub: vi.fn(), signOutReader: vi.fn() }));
vi.mock("@/components/PriceChart", () => ({ PriceChart: () => null }));

const { default: StocksView } = await import("@/app/stocks/StocksView");

const QUOTES = ["AAPL", "MSFT", "V"].map((s) => makeQuote(s));
let accountRequests = 0;

beforeEach(() => {
    accountRequests = 0;
    server.use(
        http.get("*/api/stocks/watchlist", () => HttpResponse.json({ quotes: QUOTES, stale: false })),
        http.get("*/api/stocks/:symbol/candles", () => HttpResponse.json({ points: [], asOf: null })),
        http.get("*/api/currencies", () => HttpResponse.json({ codes: ["USD"] })),
        http.get("*/api/account/watchlist", () => {
            accountRequests++;
            return HttpResponse.json({ signedIn: false });
        })
    );
});

const row = (symbol: string) => screen.getByRole("button", { name: new RegExp(`^${symbol}${symbol} Inc`) });
const rowOrder = () =>
    screen
        .getAllByRole("button", { name: / Inc\./ })
        .map((b) => b.querySelector("span span")?.textContent);

describe("StocksView", () => {
    it("with accounts off shows every quote and no account controls", async () => {
        render(<StocksView accounts={false} />);
        await waitFor(() => expect(row("AAPL")).toBeInTheDocument());
        expect(row("V")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: /sign in/i })).toBeNull();
        expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
        expect(screen.queryByLabelText("Add to watchlist")).toBeNull();
        expect(accountRequests).toBe(0);
    });

    it("with accounts on lets a signed-out reader remove and re-add a symbol", async () => {
        const user = userEvent.setup();
        render(<StocksView accounts />);
        expect(await screen.findByRole("button", { name: "Sign in with GitHub to sync" })).toBeInTheDocument();
        await waitFor(() => expect(row("MSFT")).toBeInTheDocument());

        await user.click(screen.getByRole("button", { name: "Remove MSFT from watchlist" }));
        expect(rowOrder()).toEqual(["AAPL", "V"]);

        await user.selectOptions(screen.getByLabelText("Add to watchlist"), "MSFT");
        expect(row("MSFT")).toBeInTheDocument();
        expect(rowOrder()).toEqual(["AAPL", "V", "MSFT"]);
        expect(JSON.parse(localStorage.getItem("watchlist:symbols:v1")!)).toEqual(expect.arrayContaining(["AAPL", "V", "MSFT"]));
    });

    it("shows an empty state when every symbol is removed", async () => {
        localStorage.setItem("watchlist:symbols:v1", "[]");
        render(<StocksView accounts />);
        expect(await screen.findByText("Your watchlist is empty. Add a symbol below.")).toBeInTheDocument();
    });
});
