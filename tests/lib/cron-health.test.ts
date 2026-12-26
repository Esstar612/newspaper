import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CRON_JOBS, evaluateAsk, evaluateCrons, type CronRecord, type FeedRecord } from "@/lib/cron-health";

const NOW = new Date("2026-12-26T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);

const fresh = (overrides: Partial<Record<string, Partial<CronRecord>>> = {}): CronRecord[] =>
    CRON_JOBS.map(({ job }) => ({
        job,
        startedAt: hoursAgo(1),
        finishedAt: hoursAgo(1),
        status: "ok",
        archive: job === "cleanup-old-news" ? "ok" : null,
        ...overrides[job],
    }));

const jobHealth = (records: CronRecord[], job: string) => evaluateCrons(records, [], NOW).jobs.find((j) => j.job === job);

describe("evaluateCrons", () => {
    it("is ok when every job ran within its window with an ok status", () => {
        const health = evaluateCrons(fresh(), [], NOW);
        expect(health.ok).toBe(true);
        expect(health.jobs.map((j) => j.healthy)).toEqual([true, true, true, true]);
        expect(health.jobs.map((j) => j.job).sort()).toEqual(
            ["cleanup-old-news", "ingest-news", "refresh-candles", "sync-vectors"]
        );
    });

    it("counts a run 24.9 hours old as healthy and one 25.1 hours old as late", () => {
        expect(jobHealth(fresh({ "ingest-news": { startedAt: hoursAgo(24.9) } }), "ingest-news")).toMatchObject({
            healthy: true,
            ageHours: 24.9,
        });
        const late = fresh({ "ingest-news": { startedAt: hoursAgo(25.1) } });
        expect(jobHealth(late, "ingest-news")).toMatchObject({ healthy: false, ageHours: 25.1 });
        expect(evaluateCrons(late, [], NOW).ok).toBe(false);
    });

    it.each(["failed", "partial"])("counts a %s run as unhealthy", (status) => {
        const records = fresh({ "refresh-candles": { status } });
        expect(jobHealth(records, "refresh-candles")).toMatchObject({ healthy: false, status });
        expect(evaluateCrons(records, [], NOW).ok).toBe(false);
    });

    it("counts a skipped run as healthy", () => {
        expect(jobHealth(fresh({ "sync-vectors": { status: "skipped" } }), "sync-vectors")?.healthy).toBe(true);
    });

    it.each(["off", "partial", "failed", null, undefined])("counts cleanup with archive %s as unhealthy", (archive) => {
        const records = fresh({ "cleanup-old-news": { archive } });
        expect(jobHealth(records, "cleanup-old-news")?.healthy).toBe(false);
        expect(evaluateCrons(records, [], NOW).ok).toBe(false);
    });

    it("reports the archive only for cleanup", () => {
        const { jobs } = evaluateCrons(fresh(), [], NOW);
        expect(jobs.find((j) => j.job === "cleanup-old-news")?.archive).toBe("ok");
        expect(jobs.filter((j) => "archive" in j).map((j) => j.job)).toEqual(["cleanup-old-news"]);
    });

    it("says no run is recorded yet for a job with no record", () => {
        const records = fresh().filter((r) => r.job !== "sync-vectors");
        expect(jobHealth(records, "sync-vectors")).toEqual({
            job: "sync-vectors",
            healthy: false,
            ageHours: null,
            status: null,
            windowHours: 25,
            note: "no run recorded yet",
        });
        expect(evaluateCrons(records, [], NOW).ok).toBe(false);
    });

    it("is not ok on an empty collection", () => {
        const health = evaluateCrons([], [], NOW);
        expect(health.ok).toBe(false);
        expect(health.jobs.every((j) => !j.healthy && j.note === "no run recorded yet")).toBe(true);
        expect(health.checkedAt).toBe(NOW.toISOString());
    });

    it("measures the window from when the run started, not when it finished", () => {
        const records = fresh({ "ingest-news": { startedAt: hoursAgo(24.99), finishedAt: hoursAgo(24.97) } });
        expect(jobHealth(records, "ingest-news")?.healthy).toBe(true);
        const late = fresh({ "ingest-news": { startedAt: hoursAgo(25.02), finishedAt: hoursAgo(24.99) } });
        expect(jobHealth(late, "ingest-news")?.healthy).toBe(false);
    });

    it("counts a run stamped in the future as age 0", () => {
        expect(jobHealth(fresh({ "ingest-news": { startedAt: hoursAgo(-1) } }), "ingest-news")).toMatchObject({
            healthy: true,
            ageHours: 0,
        });
    });

    it("ignores records for jobs it does not know", () => {
        const health = evaluateCrons([...fresh(), { job: "old-job", startedAt: hoursAgo(100), finishedAt: hoursAgo(100), status: "failed" }], [], NOW);
        expect(health.ok).toBe(true);
        expect(health.jobs).toHaveLength(4);
    });
});

const feed = (source: string, category: string, reported: number, items: number | null): FeedRecord => ({
    source,
    category,
    reportedAt: hoursAgo(reported),
    ...(items === null ? {} : { itemsAt: hoursAgo(items) }),
});

const withFeeds = (feeds: Record<string, FeedRecord>) => fresh({ "ingest-news": { feeds } });

describe("empty feeds", () => {
    it("is healthy when every feed had items in its last run", () => {
        const records = withFeeds({ "bbc-news:world": feed("BBC News", "world", 1, 1) });
        expect(jobHealth(records, "ingest-news")).toMatchObject({ healthy: true, emptyFeeds: [] });
        expect(evaluateCrons(records, [], NOW).ok).toBe(true);
    });

    it("is healthy when a feed empty in the last run had items 24.9 hours ago", () => {
        const records = withFeeds({ "bbc-news:world": feed("BBC News", "world", 1, 24.9) });
        expect(jobHealth(records, "ingest-news")).toMatchObject({ healthy: true, emptyFeeds: [] });
    });

    it.each([
        ["25.1 hours ago", 25.1],
        ["never", null],
    ])("lists a feed reported in the window whose last items came %s", (_, items) => {
        const records = withFeeds({
            "the-new-york-times:health": feed("The New York Times", "health", 1, items),
            "bbc-news:world": feed("BBC News", "world", 1, 1),
        });
        expect(jobHealth(records, "ingest-news")).toMatchObject({
            healthy: false,
            status: "ok",
            emptyFeeds: [{ source: "The New York Times", category: "health" }],
        });
        expect(evaluateCrons(records, [], NOW).ok).toBe(false);
    });

    it("ignores a feed whose last report is older than the window, as Datadog has no data for it", () => {
        const records = withFeeds({ "bbc-news:sports": feed("BBC Sport", "sports", 25.1, null) });
        expect(jobHealth(records, "ingest-news")).toMatchObject({ healthy: true, emptyFeeds: [] });
    });

    it("lists only names, sorted by source then category", () => {
        const records = withFeeds({
            b: feed("The New York Times", "world", 1, null),
            a: feed("BBC News", "world", 1, null),
            c: feed("BBC News", "business", 1, null),
        });
        expect(jobHealth(records, "ingest-news")?.emptyFeeds).toEqual([
            { source: "BBC News", category: "business" },
            { source: "BBC News", category: "world" },
            { source: "The New York Times", category: "world" },
        ]);
    });

    it("reports empty feeds on ingest only", () => {
        const { jobs } = evaluateCrons(fresh(), [], NOW);
        expect(jobs.filter((j) => "emptyFeeds" in j).map((j) => j.job)).toEqual(["ingest-news"]);
        expect(jobs.find((j) => j.job === "ingest-news")?.emptyFeeds).toEqual([]);
    });
});

describe("ask", () => {
    it("is healthy at 200 paid questions and not at 201", () => {
        expect(evaluateAsk([200])).toEqual({ healthy: true, count: 200, limit: 200, windowHours: 24 });
        expect(evaluateAsk([150, 51])).toEqual({ healthy: false, count: 201, limit: 200, windowHours: 24 });
    });

    it("is healthy with no paid buckets", () => {
        expect(evaluateAsk([])).toEqual({ healthy: true, count: 0, limit: 200, windowHours: 24 });
    });

    it("makes the whole check not ok above the cap even when every job is healthy", () => {
        expect(evaluateCrons(fresh(), [100, 100], NOW)).toMatchObject({ ok: true, ask: { healthy: true, count: 200 } });
        const over = evaluateCrons(fresh(), [100, 101], NOW);
        expect(over).toMatchObject({ ok: false, ask: { healthy: false, count: 201 } });
        expect(over.jobs.every((j) => j.healthy)).toBe(true);
    });
});

describe("CRON_JOBS", () => {
    it("covers every cron in vercel.json, each daily with a 25 hour window", () => {
        const { crons } = JSON.parse(readFileSync(new URL("../../vercel.json", import.meta.url), "utf8")) as {
            crons: Array<{ path: string; schedule: string }>;
        };
        expect(crons.map((c) => c.path.replace("/api/cron/", "")).sort()).toEqual(CRON_JOBS.map((j) => j.job).sort());
        for (const { schedule } of crons) expect(schedule).toMatch(/^\d{1,2} \d{1,2} \* \* \*$/);
        expect(CRON_JOBS.every((j) => j.windowHours === 25)).toBe(true);
    });
});
