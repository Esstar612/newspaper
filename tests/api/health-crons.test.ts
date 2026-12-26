import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CronRecord } from "@/lib/cron-health";

const db = vi.hoisted(() => ({
    connectDB: vi.fn(),
    records: [] as CronRecord[],
    select: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ connectDB: db.connectDB }));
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
});

afterEach(() => vi.restoreAllMocks());

describe("GET /api/health/crons", () => {
    it("returns 200 and ok when every job is fresh and ok", async () => {
        const res = await GET();
        const body = await res.json();
        expect(res.status).toBe(200);
        expect(res.headers.get("cache-control")).toBe("no-store");
        expect(body.ok).toBe(true);
        expect(Object.keys(body).sort()).toEqual(["checkedAt", "jobs", "ok"]);
        expect(body.jobs).toHaveLength(4);
        for (const job of body.jobs) {
            expect(Object.keys(job).every((k) => ["job", "healthy", "ageHours", "status", "archive", "windowHours", "note"].includes(k))).toBe(true);
            expect(job).toMatchObject({ healthy: true, ageHours: 2, status: "ok", windowHours: 25 });
        }
        expect(db.select).toHaveBeenCalledWith({ _id: 0, job: 1, startedAt: 1, finishedAt: 1, status: 1, archive: 1 });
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
