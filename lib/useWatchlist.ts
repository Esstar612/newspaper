"use client";

import { useCallback, useEffect, useState } from "react";
import { SYMBOL_LIST } from "@/lib/stocks";
import { normalizeSymbols } from "@/lib/accounts";

const LOCAL_KEY = "watchlist:symbols:v1";
const mergedKey = (userId: string) => `watchlist:merged:${userId}`;

export type Reader = { id: string; name: string };

type AccountResponse = { signedIn: false } | { signedIn: true; user: Reader; symbols: string[] | null };

function readLocal(): string[] | null {
    try {
        const raw = localStorage.getItem(LOCAL_KEY);
        if (!raw) return null;
        const parsed: unknown = JSON.parse(raw);
        return Array.isArray(parsed) ? normalizeSymbols(parsed) : null;
    } catch {
        return null;
    }
}

function store(key: string, value: string): boolean {
    try {
        localStorage.setItem(key, value);
        return true;
    } catch {
        return false;
    }
}

function hasMerged(userId: string): boolean {
    try {
        return localStorage.getItem(mergedKey(userId)) === "1";
    } catch {
        return false;
    }
}

async function send(method: "PUT" | "POST", symbols: string[]): Promise<string[]> {
    const res = await fetch("/api/account/watchlist", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ symbols }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !Array.isArray(data?.symbols)) throw new Error(data?.error || `HTTP ${res.status}`);
    return normalizeSymbols(data.symbols);
}

export function useWatchlist(enabled: boolean) {
    const [symbols, setSymbols] = useState<string[]>([...SYMBOL_LIST]);
    const [reader, setReader] = useState<Reader | null>(null);
    const [checked, setChecked] = useState(false);
    const [syncError, setSyncError] = useState("");

    useEffect(() => {
        if (!enabled) return;
        let cancelled = false;
        const local = readLocal();
        if (local) setSymbols(local);

        (async () => {
            try {
                const res = await fetch("/api/account/watchlist", { cache: "no-store" });
                if (!res.ok) throw new Error(`Could not load your account (HTTP ${res.status})`);
                const data = (await res.json()) as AccountResponse;
                if (cancelled || !data.signedIn) return;
                setReader(data.user);
                let next = data.symbols;
                if (local && !hasMerged(data.user.id)) {
                    next = await send("POST", local);
                    store(mergedKey(data.user.id), "1");
                }
                if (!cancelled) setSymbols(next ?? [...SYMBOL_LIST]);
            } catch (e) {
                if (!cancelled) setSyncError(e instanceof Error ? e.message : "Could not sync the watchlist");
            } finally {
                if (!cancelled) setChecked(true);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [enabled]);

    const update = useCallback(
        (next: string[]) => {
            const clean = normalizeSymbols(next);
            setSymbols(clean);
            setSyncError("");
            if (!reader) {
                store(LOCAL_KEY, JSON.stringify(clean));
                return;
            }
            send("PUT", clean).catch((e) =>
                setSyncError(e instanceof Error ? e.message : "Could not save the watchlist")
            );
        },
        [reader]
    );

    const add = useCallback((symbol: string) => update([...symbols, symbol]), [symbols, update]);
    const remove = useCallback((symbol: string) => update(symbols.filter((s) => s !== symbol)), [symbols, update]);

    return { symbols, reader, checked, syncError, add, remove };
}

export type UseWatchlist = ReturnType<typeof useWatchlist>;
