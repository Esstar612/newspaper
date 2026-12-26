import { describe, expect, it } from "vitest";
import { accountsEnabled, mergeSymbols, normalizeSymbols } from "@/lib/accounts";

const full = { AUTH_SECRET: "s", AUTH_GITHUB_ID: "id", AUTH_GITHUB_SECRET: "secret" };

describe("accountsEnabled", () => {
    it("is on only when every auth variable is set", () => {
        expect(accountsEnabled(full)).toBe(true);
        expect(accountsEnabled({})).toBe(false);
        expect(accountsEnabled({ ...full, AUTH_SECRET: "" })).toBe(false);
        expect(accountsEnabled({ ...full, AUTH_GITHUB_ID: undefined })).toBe(false);
        expect(accountsEnabled({ ...full, AUTH_GITHUB_SECRET: "" })).toBe(false);
    });
});

describe("normalizeSymbols", () => {
    it("keeps tracked symbols once, in order", () => {
        expect(normalizeSymbols(["MSFT", "NOPE", "AAPL", "MSFT", 3, null, "BRK.A"])).toEqual(["MSFT", "AAPL", "BRK.A"]);
    });
});

describe("mergeSymbols", () => {
    it("keeps the account order and appends local additions", () => {
        expect(mergeSymbols(["TSLA", "AAPL"], ["AAPL", "V", "TSLA", "META"])).toEqual(["TSLA", "AAPL", "V", "META"]);
    });

    it("takes the local list when the account has none", () => {
        expect(mergeSymbols(null, ["V", "AAPL"])).toEqual(["V", "AAPL"]);
    });
});
