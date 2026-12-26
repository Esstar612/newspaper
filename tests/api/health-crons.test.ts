import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CronRecord } from "@/lib/cron-health";
import { paidBucket } from "@/lib/rate-limit";

const db = vi.hoisted(() => ({
    connectDB: vi.fn(),
    records: [] as CronRecord[],
    select: vi.fn(),
    usage: [] as Array<{ key: string; n: number }>,
    usageQuery: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ connectDB: db.connectDB }));
vi.mock("@/models/AskUsage", () => ({
    AskUsage: {
        find: (filter: { key: { $in: string[] } }) => ({
            select: (fields: unknown) => {
                db.usageQuery(filter, fields);
                return {
                    lean: () =>
                        Promise.resolve(db.usage.filter((u) => filter.key.$in.includes(u.key)).map(({ n }) => ({ n }))),
                };
            },
        }),
    },
}));
vi.mock("@/models/CronRun", () => ({
    CronRun: {
        find: () => ({
            select: (fields: unknown) => {
                db.select(fields);
                return { lean: () => Promise.resolve(db.records) };
            },
        }),
    },
}));

const { GET } = await import("@/app/api/health/crons/route");

const JOBS = ["ingest-news", "sync-vectors", "refresh-candles", "cleanup-old-news"];
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000);
const allFresh = (): CronRecord[] =>
    JOBS.map((job) => ({
        job,
        startedAt: hoursAgo(2),
        finishedAt: hoursAgo(2),
        status: "ok",
        archive: job === "cleanup-old-news" ? "ok" : null,
    }));

beforeEach(() => {
    db.connectDB.mockReset().mockResolvedValue(undefined);
    db.select.mockReset();
    db.records = allFresh();
    db.usage = [];
    db.usageQuery.mockReset();
});

const paidKeyHoursAgo = (h: number) => paidBucket(hoursAgo(h)).key;

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

const midHour = () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-26T12:30:00Z"));
};

describe("GET /api/health/crons", () => {
    it("returns 200 and ok when every job is fresh and ok", async () => {
        const res = await GET();
        const body = await res.json();
        expect(res.status).toBe(200);
        expect(res.headers.get("cache-control")).toBe("no-store");
        expect(body.ok).toBe(true);
        expect(Object.keys(body).sort()).toEqual(["ask", "checkedAt", "jobs", "ok"]);
        expect(body.ask).toEqual({ healthy: true, count: 0, limit: 200, windowHours: 24 });
        expect(body.jobs).toHaveLength(4);
        for (const job of body.jobs) {
            expect(Object.keys(job).every((k) => ["job", "healthy", "ageHours", "status", "archive", "emptyFeeds", "windowHours", "note"].includes(k))).toBe(true);
            expect(job).toMatchObject({ healthy: true, ageHours: 2, status: "ok", windowHours: 25 });
        }
        expect(db.select).toHaveBeenCalledWith({ _id: 0, job: 1, startedAt: 1, finishedAt: 1, status: 1, archive: 1, feeds: 1 });
        const [filter, fields] = db.usageQuery.mock.calls[0];
        expect(fields).toEqual({ _id: 0, n: 1 });
        expect((filter as { key: { $in: string[] } }).key.$in).toHaveLength(24);
    });

    it("returns 503 when one job is late", async () => {
        db.records = allFresh().map((r) => (r.job === "refresh-candles" ? { ...r, startedAt: hoursAgo(26), finishedAt: hoursAgo(26) } : r));
        const res = await GET();
        const body = await res.json();
        expect(res.status).toBe(503);
        expect(body.ok).toBe(false);
        expect(body.jobs.find((j: { job: string }) => j.job === "refresh-candles")).toMatchObject({
            healthy: false,
            ageHours: 26,
        });
    });

    it("sums the paid buckets of the last 24 hours, written with the Ask route's keys, and ignores the rest", async () => {
        midHour();
        db.usage = [
            { key: paidKeyHoursAgo(0), n: 120 },
            { key: paidKeyHoursAgo(23), n: 80 },
            { key: paidKeyHoursAgo(24), n: 500 },
            { key: "day:2026-12-26", n: 900 },
        ];
        const res = await GET();
        expect(res.status).toBe(200);
        expect((await res.json()).ask).toEqual({ healthy: true, count: 200, limit: 200, windowHours: 24 });
    });

    it("returns 503 above 200 paid questions while every job is healthy", async () => {
        midHour();
        db.usage = [
            { key: paidKeyHoursAgo(0), n: 1 },
            { key: paidKeyHoursAgo(5), n: 200 },
        ];
        const res = await GET();
        const body = await res.json();
        expect(res.status).toBe(503);
        expect(body).toMatchObject({ ok: false, ask: { healthy: false, count: 201, limit: 200 } });
        expect(body.jobs.every((j: { healthy: boolean }) => j.healthy)).toBe(true);
    });

    it("returns 503 naming a feed that returned nothing in the window", async () => {
        db.records = allFresh().map((r) =>
            r.job === "ingest-news"
                ? {
                      ...r,
                      feeds: {
                          "bbc-sport:sports": { source: "BBC Sport", category: "sports", reportedAt: hoursAgo(2) },
                          "bbc-news:world": { source: "BBC News", category: "world", reportedAt: hoursAgo(2), itemsAt: hoursAgo(2) },
                      },
                  }
                : r
        );
        const res = await GET();
        const body = await res.json();
        expect(res.status).toBe(503);
        expect(body.jobs.find((j: { job: string }) => j.job === "ingest-news")).toMatchObject({
            healthy: false,
            emptyFeeds: [{ source: "BBC Sport", category: "sports" }],
        });
    });

    it("returns 503 when the archive is off", async () => {
        db.records = allFresh().map((r) => (r.job === "cleanup-old-news" ? { ...r, archive: "off" } : r));
        const res = await GET();
        expect(res.status).toBe(503);
        expect((await res.json()).ok).toBe(false);
    });

    it("returns 503 saying no run is recorded yet on an empty collection", async () => {
        db.records = [];
        const res = await GET();
        const body = await res.json();
        expect(res.status).toBe(503);
        expect(res.headers.get("cache-control")).toBe("no-store");
        expect(body.jobs.map((j: { note?: string }) => j.note)).toEqual(Array(4).fill("no run recorded yet"));
    });

    it("returns 503 without the error's detail when the database is down", async () => {
        db.connectDB.mockRejectedValue(new Error("querySrv ENOTFOUND cluster0.secret-host.mongodb.net"));
        const res = await GET();
        expect(res.status).toBe(503);
        expect(res.headers.get("cache-control")).toBe("no-store");
        expect(await res.json()).toEqual({ ok: false, error: "database unavailable" });
    });
});
