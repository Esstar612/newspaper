import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const state = vi.hoisted(() => ({
    session: null as null | { user: { id?: string; name?: string | null } },
    docs: new Map<string, string[]>(),
    connectDB: vi.fn(),
}));

vi.mock("@/auth", () => ({ auth: () => Promise.resolve(state.session), handlers: {} }));
vi.mock("@/lib/db", () => ({ connectDB: state.connectDB }));
vi.mock("@/models/ReaderWatchlist", () => ({
    ReaderWatchlist: {
        findOne: ({ userId }: { userId: string }) => ({
            lean: () => Promise.resolve(state.docs.has(userId) ? { userId, symbols: state.docs.get(userId) } : null),
        }),
        updateOne: ({ userId }: { userId: string }, update: { $set: { symbols: string[] } }) => {
            state.docs.set(userId, update.$set.symbols);
            return Promise.resolve({ acknowledged: true });
        },
    },
}));

const { GET, PUT, POST } = await import("@/app/api/account/watchlist/route");

const URL = "http://localhost/api/account/watchlist";
const body = (payload: unknown, contentType = "application/json") =>
    new NextRequest(URL, {
        method: "PUT",
        headers: { "content-type": contentType },
        body: typeof payload === "string" ? payload : JSON.stringify(payload),
    });

const ENV = { AUTH_SECRET: "s", AUTH_GITHUB_ID: "id", AUTH_GITHUB_SECRET: "secret" };

beforeEach(() => {
    for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
    state.session = null;
    state.docs.clear();
    state.connectDB.mockReset();
});

afterEach(() => vi.unstubAllEnvs());

const signIn = () => (state.session = { user: { id: "42", name: "Ada" } });

describe("/api/account/watchlist", () => {
    it("is 404 with accounts off and never touches the database", async () => {
        vi.stubEnv("AUTH_SECRET", "");
        signIn();
        expect((await GET()).status).toBe(404);
        expect((await PUT(body({ symbols: ["AAPL"] }))).status).toBe(404);
        expect((await POST(body({ symbols: ["AAPL"] }))).status).toBe(404);
        expect(state.connectDB).not.toHaveBeenCalled();
    });

    it("reports a signed-out reader without a database call", async () => {
        const res = await GET();
        expect(res.status).toBe(200);
        expect(res.headers.get("cache-control")).toBe("private, no-store");
        expect(await res.json()).toEqual({ signedIn: false });
        expect(state.connectDB).not.toHaveBeenCalled();
    });

    it("refuses writes from a signed-out reader", async () => {
        expect((await PUT(body({ symbols: ["AAPL"] }))).status).toBe(401);
        expect(state.docs.size).toBe(0);
    });

    it("returns null symbols for a reader with no saved list", async () => {
        signIn();
        expect(await (await GET()).json()).toEqual({ signedIn: true, user: { id: "github:42", name: "Ada" }, symbols: null });
    });

    it("replaces the list on PUT, keeping only tracked symbols", async () => {
        signIn();
        const res = await PUT(body({ symbols: ["V", "NOPE", "AAPL", "V"] }));
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ symbols: ["V", "AAPL"] });
        expect(state.docs.get("github:42")).toEqual(["V", "AAPL"]);
        expect((await (await GET()).json()).symbols).toEqual(["V", "AAPL"]);
    });

    it("merges on POST, account order first", async () => {
        signIn();
        state.docs.set("github:42", ["TSLA", "AAPL"]);
        const res = await POST(body({ symbols: ["AAPL", "META"] }));
        expect(await res.json()).toEqual({ symbols: ["TSLA", "AAPL", "META"] });
        expect(state.docs.get("github:42")).toEqual(["TSLA", "AAPL", "META"]);
    });

    it("rejects bodies that are not a JSON symbols array", async () => {
        signIn();
        expect((await PUT(body({ symbols: "AAPL" }))).status).toBe(400);
        expect((await PUT(body({ symbols: ["AAPL", 3] }))).status).toBe(400);
        expect((await PUT(body("not json"))).status).toBe(400);
        expect((await PUT(body({ symbols: ["AAPL"] }, "text/plain"))).status).toBe(400);
        expect((await PUT(body({ symbols: Array(50).fill("AAPL") }))).status).toBe(400);
        expect(state.docs.size).toBe(0);
    });
});

describe("/api/auth/[...nextauth]", () => {
    it("is 404 with accounts off", async () => {
        vi.stubEnv("AUTH_GITHUB_ID", "");
        const { GET: authGet, POST: authPost } = await import("@/app/api/auth/[...nextauth]/route");
        expect((await authGet(new NextRequest("http://localhost/api/auth/session"))).status).toBe(404);
        expect((await authPost(new NextRequest("http://localhost/api/auth/signin/github", { method: "POST" }))).status).toBe(404);
    });
});
