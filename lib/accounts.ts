import { SYMBOL_LIST } from "@/lib/stocks";

const TRACKED = new Set<string>(SYMBOL_LIST);

export function accountsEnabled(env: Record<string, string | undefined> = process.env): boolean {
    return Boolean(env.AUTH_SECRET && env.AUTH_GITHUB_ID && env.AUTH_GITHUB_SECRET);
}

export function normalizeSymbols(input: readonly unknown[]): string[] {
    const out: string[] = [];
    for (const s of input) {
        if (typeof s === "string" && TRACKED.has(s) && !out.includes(s)) out.push(s);
    }
    return out;
}

export function mergeSymbols(account: readonly string[] | null, local: readonly string[]): string[] {
    return normalizeSymbols([...(account ?? []), ...local]);
}
