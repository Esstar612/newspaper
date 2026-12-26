// @vitest-environment jsdom
import "../setup.dom";
import { describe, expect, it } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { server } from "../msw";
import { SYMBOL_LIST } from "@/lib/stocks";
import { useWatchlist } from "@/lib/useWatchlist";

const LOCAL_KEY = "watchlist:symbols:v1";
const ADA = { id: "github:42", name: "Ada" };

type Write = { method: string; symbols: string[] };

function account(initial: { signedIn: boolean; symbols?: string[] | null }) {
    const writes: Write[] = [];
    let stored = initial.symbols ?? null;
    server.use(
        http.get("*/api/account/watchlist", () =>
            HttpResponse.json(initial.signedIn ? { signedIn: true, user: ADA, symbols: stored } : { signedIn: false })
        ),
        http.put("*/api/account/watchlist", async ({ request }) => {
            const { symbols } = (await request.json()) as { symbols: string[] };
            writes.push({ method: "PUT", symbols });
            stored = symbols;
            return HttpResponse.json({ symbols });
        }),
        http.post("*/api/account/watchlist", async ({ request }) => {
            const { symbols } = (await request.json()) as { symbols: string[] };
            writes.push({ method: "POST", symbols });
            stored = [...(stored ?? []), ...symbols.filter((s) => !(stored ?? []).includes(s))];
            return HttpResponse.json({ symbols: stored });
        })
    );
    return writes;
}

describe("useWatchlist", () => {
    it("does nothing with accounts off: every symbol, no request", async () => {
        localStorage.setItem(LOCAL_KEY, JSON.stringify(["AAPL"]));
        const { result } = renderHook(() => useWatchlist(false));
        await act(async () => {});
        expect(result.current.symbols).toEqual([...SYMBOL_LIST]);
        expect(result.current.checked).toBe(false);
    });

    it("keeps a signed-out reader's edits on this device only", async () => {
        const writes = account({ signedIn: false });
        const { result } = renderHook(() => useWatchlist(true));
        await waitFor(() => expect(result.current.checked).toBe(true));
        expect(result.current.reader).toBeNull();
        expect(result.current.symbols).toEqual([...SYMBOL_LIST]);

        act(() => result.current.remove("AAPL"));
        expect(result.current.symbols).not.toContain("AAPL");
        expect(JSON.parse(localStorage.getItem(LOCAL_KEY)!)).toEqual(SYMBOL_LIST.filter((s) => s !== "AAPL"));
        expect(writes).toEqual([]);
    });

    it("reads a saved local list when signed out, and an empty list stays empty", async () => {
        account({ signedIn: false });
        localStorage.setItem(LOCAL_KEY, JSON.stringify(["V", "NOPE", "MSFT"]));
        const first = renderHook(() => useWatchlist(true));
        await waitFor(() => expect(first.result.current.checked).toBe(true));
        expect(first.result.current.symbols).toEqual(["V", "MSFT"]);
        first.unmount();

        localStorage.setItem(LOCAL_KEY, "[]");
        const second = renderHook(() => useWatchlist(true));
        await waitFor(() => expect(second.result.current.checked).toBe(true));
        expect(second.result.current.symbols).toEqual([]);
    });

    it("merges the local list into the account once per device", async () => {
        const writes = account({ signedIn: true, symbols: ["TSLA"] });
        localStorage.setItem(LOCAL_KEY, JSON.stringify(["V", "TSLA"]));

        const first = renderHook(() => useWatchlist(true));
        await waitFor(() => expect(first.result.current.checked).toBe(true));
        expect(first.result.current.reader).toEqual(ADA);
        expect(first.result.current.symbols).toEqual(["TSLA", "V"]);
        expect(writes).toEqual([{ method: "POST", symbols: ["V", "TSLA"] }]);
        first.unmount();

        const second = renderHook(() => useWatchlist(true));
        await waitFor(() => expect(second.result.current.checked).toBe(true));
        expect(second.result.current.symbols).toEqual(["TSLA", "V"]);
        expect(writes).toHaveLength(1);
    });

    it("does not merge when this device never saved a list", async () => {
        const writes = account({ signedIn: true, symbols: ["META"] });
        const { result } = renderHook(() => useWatchlist(true));
        await waitFor(() => expect(result.current.checked).toBe(true));
        expect(result.current.symbols).toEqual(["META"]);
        expect(writes).toEqual([]);
    });

    it("shows every symbol for an account with no saved list", async () => {
        account({ signedIn: true, symbols: null });
        const { result } = renderHook(() => useWatchlist(true));
        await waitFor(() => expect(result.current.checked).toBe(true));
        expect(result.current.symbols).toEqual([...SYMBOL_LIST]);
    });

    it("saves signed-in edits to the account and leaves the local list alone", async () => {
        const writes = account({ signedIn: true, symbols: ["AAPL", "MSFT"] });
        const { result } = renderHook(() => useWatchlist(true));
        await waitFor(() => expect(result.current.checked).toBe(true));

        act(() => result.current.add("V"));
        await waitFor(() => expect(writes).toEqual([{ method: "PUT", symbols: ["AAPL", "MSFT", "V"] }]));
        act(() => result.current.remove("AAPL"));
        await waitFor(() => expect(writes).toHaveLength(2));
        expect(writes[1]).toEqual({ method: "PUT", symbols: ["MSFT", "V"] });
        expect(localStorage.getItem(LOCAL_KEY)).toBeNull();
    });

    it("says so when a save fails", async () => {
        account({ signedIn: true, symbols: ["AAPL"] });
        server.use(http.put("*/api/account/watchlist", () => HttpResponse.json({ error: "Database down" }, { status: 500 })));
        const { result } = renderHook(() => useWatchlist(true));
        await waitFor(() => expect(result.current.checked).toBe(true));
        act(() => result.current.add("V"));
        await waitFor(() => expect(result.current.syncError).toBe("Database down"));
        expect(result.current.symbols).toEqual(["AAPL", "V"]);
    });
});
