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
        await recordRun("cleanup-old-news", "partial", STARTED, "partial");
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
