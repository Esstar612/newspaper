import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ connectDB: vi.fn(), updateOne: vi.fn() }));

vi.mock("@/lib/db", () => ({ connectDB: db.connectDB }));
vi.mock("@/models/CronRun", () => ({ CronRun: { updateOne: db.updateOne } }));

const { recordRun } = await import("@/lib/cron-runs");

const STARTED = new Date("2026-12-26T03:00:12Z");
let errors: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
    vi.stubEnv("VERCEL_ENV", "production");
    db.connectDB.mockReset().mockResolvedValue(undefined);
    db.updateOne.mockReset().mockResolvedValue({ acknowledged: true });
    errors = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

describe("recordRun", () => {
    it("upserts the job's last run with when it started and finished", async () => {
        const before = Date.now();
        await recordRun("cleanup-old-news", "partial", STARTED, { archive: "partial" });
        const [filter, update, options] = db.updateOne.mock.calls[0];
        expect(filter).toEqual({ job: "cleanup-old-news" });
        expect(options).toEqual({ upsert: true });
        const { finishedAt, ...rest } = (update as { $set: { finishedAt: Date } }).$set;
        expect(rest).toEqual({ job: "cleanup-old-news", startedAt: STARTED, status: "partial", archive: "partial" });
        expect(finishedAt.getTime()).toBeGreaterThanOrEqual(before);
        expect(errors).not.toHaveBeenCalled();
    });

    it("stores no archive for jobs without one", async () => {
        await recordRun("ingest-news", "ok", STARTED);
        expect((db.updateOne.mock.calls[0][1] as { $set: { archive: unknown } }).$set.archive).toBeNull();
    });

    it("sets every reported feed and its last items time only when it returned items", async () => {
        await recordRun("ingest-news", "ok", STARTED, {
            feeds: [
                { source: "The New York Times", category: "health", count: 0 },
                { source: "BBC Sport", category: "sports", count: 69 },
            ],
        });
        const { $set } = db.updateOne.mock.calls[0][1] as { $set: Record<string, unknown> };
        const feedFields = Object.fromEntries(Object.entries($set).filter(([k]) => k.startsWith("feeds.")));
        expect(feedFields).toEqual({
            "feeds.the-new-york-times:health.source": "The New York Times",
            "feeds.the-new-york-times:health.category": "health",
            "feeds.the-new-york-times:health.reportedAt": STARTED,
            "feeds.bbc-sport:sports.source": "BBC Sport",
            "feeds.bbc-sport:sports.category": "sports",
            "feeds.bbc-sport:sports.reportedAt": STARTED,
            "feeds.bbc-sport:sports.itemsAt": STARTED,
        });
        expect($set.status).toBe("ok");
    });

    it("slugs the category so no dot reaches a field name", async () => {
        await recordRun("ingest-news", "ok", STARTED, { feeds: [{ source: "A.B", category: "x.y", count: 1 }] });
        const keys = Object.keys((db.updateOne.mock.calls[0][1] as { $set: Record<string, unknown> }).$set);
        expect(keys).toContain("feeds.a-b:x-y.itemsAt");
    });

    it("sets no feed fields without feeds", async () => {
        await recordRun("ingest-news", "skipped", STARTED);
        const keys = Object.keys((db.updateOne.mock.calls[0][1] as { $set: Record<string, unknown> }).$set);
        expect(keys.some((k) => k.startsWith("feeds"))).toBe(false);
    });

    it.each(["preview", "development", ""])("records nothing when VERCEL_ENV is %j", async (env) => {
        vi.stubEnv("VERCEL_ENV", env);
        await recordRun("ingest-news", "failed", STARTED);
        expect(db.connectDB).not.toHaveBeenCalled();
        expect(db.updateOne).not.toHaveBeenCalled();
    });

    it("logs a rejected write instead of throwing", async () => {
        db.updateOne.mockRejectedValue(new Error("write refused"));
        await expect(recordRun("sync-vectors", "ok", STARTED)).resolves.toBeUndefined();
        expect(errors).toHaveBeenCalledWith("Cron run record failed for sync-vectors: write refused");
    });

    it("logs a database that will not connect instead of throwing", async () => {
        db.connectDB.mockRejectedValue(new Error("db down"));
        await expect(recordRun("refresh-candles", "failed", STARTED)).resolves.toBeUndefined();
        expect(db.updateOne).not.toHaveBeenCalled();
        expect(errors).toHaveBeenCalledWith("Cron run record failed for refresh-candles: db down");
    });
});
