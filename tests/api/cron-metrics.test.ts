import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { NextRequest } from "next/server";
import { S3Client, type PutObjectCommand } from "@aws-sdk/client-s3";
import { server } from "../msw";
import type { Series } from "@/lib/metrics";

const db = vi.hoisted(() => {
    const queries: Array<[string, unknown]> = [];
    const chain = (value: () => unknown, record = false) => {
        const link: Record<string, unknown> = {};
        for (const m of ["sort", "select", "limit"])
            link[m] = (arg: unknown) => {
                if (record) queries.push([m, arg]);
                return link;
            };
        link.lean = () => Promise.resolve(value());
        return link;
    };
    return {
        connectDB: vi.fn(),
        newest: null as { createdAt: Date } | null,
        counts: [] as number[],
        expired: [] as Array<{ _id: string }>,
        articleBulkWrite: vi.fn(),
        candleBulkWrite: vi.fn(),
        deleteMany: vi.fn(),
        cronUpdate: vi.fn(),
        chain,
        queries,
    };
});

vi.mock("@/lib/db", () => ({ connectDB: db.connectDB }));
vi.mock("@/models/Article", () => ({
    Article: {
        findOne: () => db.chain(() => db.newest),
        find: (filter: unknown) => {
            db.queries.push(["find", filter ?? {}]);
            return db.chain(() => db.expired, true);
        },
        countDocuments: (filter: unknown) => {
            db.queries.push(["countDocuments", filter ?? {}]);
            return Promise.resolve(db.counts.shift() ?? 0);
        },
        bulkWrite: db.articleBulkWrite,
        deleteMany: db.deleteMany,
    },
}));
vi.mock("@/models/CandleSeries", () => ({ CandleSeries: { bulkWrite: db.candleBulkWrite } }));
vi.mock("@/models/CronRun", () => ({ CronRun: { updateOne: db.cronUpdate } }));

const { GET: ingest } = await import("@/app/api/cron/ingest-news/route");
const { GET: candles } = await import("@/app/api/cron/refresh-candles/route");
const { GET: cleanup } = await import("@/app/api/cron/cleanup-old-news/route");

const fixture = (name: string) => readFileSync(new URL(`../fixtures/${name}`, import.meta.url), "utf8");
const DATADOG = "https://api.datadoghq.com/api/v2/series";
const request = (path: string, headers: Record<string, string> = { authorization: "Bearer cron-secret" }) =>
    new NextRequest(`http://localhost${path}`, { headers });

let posted: Series[][] = [];
let errors: ReturnType<typeof vi.spyOn>;

const runTags = () => posted.flat().filter((s) => s.metric === "newspaper.cron.run").map((s) => s.tags);
const archiveTags = () =>
    posted.flat().filter((s) => s.metric === "newspaper.cleanup.archive.run").map((s) => s.tags);
const recorded = () =>
    db.cronUpdate.mock.calls.map(([, update]) => {
        const { job, status, archive } = (update as { $set: { job: string; status: string; archive: string | null } }).$set;
        return [job, status, archive];
    });
const recordedFeeds = () =>
    db.cronUpdate.mock.calls.map(([, update]) => {
        const fields = Object.keys((update as { $set: Record<string, unknown> }).$set).filter((k) => k.startsWith("feeds."));
        const feeds = new Set(fields.map((k) => k.split(".")[1]));
        const withItems = new Set(fields.filter((k) => k.endsWith(".itemsAt")).map((k) => k.split(".")[1]));
        return { feeds: feeds.size, empty: [...feeds].filter((f) => !withItems.has(f)) };
    });
const gauge = (metric: string, tag?: string) =>
    posted.flat().find((s) => s.metric === metric && (!tag || s.tags.includes(tag)))?.points[0].value;

beforeEach(() => {
    vi.stubEnv("CRON_SECRET", "cron-secret");
    vi.stubEnv("DD_API_KEY", "test-key");
    vi.stubEnv("DD_SITE", "");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("PINECONE_API_KEY", "");
    vi.stubEnv("ARCHIVE_S3_BUCKET", "");
    posted = [];
    errors = vi.spyOn(console, "error").mockImplementation(() => {});
    db.connectDB.mockReset().mockResolvedValue(undefined);
    db.newest = null;
    db.counts = [];
    db.expired = [];
    db.queries.length = 0;
    db.articleBulkWrite.mockReset().mockResolvedValue({ upsertedCount: 7, matchedCount: 3, modifiedCount: 1 });
    db.candleBulkWrite.mockReset().mockResolvedValue({ upsertedCount: 0, matchedCount: 9, modifiedCount: 9 });
    db.deleteMany.mockReset().mockResolvedValue({ deletedCount: 0 });
    db.cronUpdate.mockReset().mockResolvedValue({ acknowledged: true });
    server.use(
        http.post(DATADOG, async ({ request }) => {
            posted.push(((await request.json()) as { series: Series[] }).series);
            return HttpResponse.json({ errors: [] }, { status: 202 });
        })
    );
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

describe.each([
    ["ingest-news", () => ingest],
    ["refresh-candles", () => candles],
    ["cleanup-old-news", () => cleanup],
] as const)("%s with a bad secret", (job, handler) => {
    it("returns 401 and sends nothing", async () => {
        const res = await handler()(request(`/api/cron/${job}`, { authorization: "Bearer wrong" }));
        expect(res.status).toBe(401);
        expect(posted).toEqual([]);
        expect(db.cronUpdate).not.toHaveBeenCalled();
        expect(errors).not.toHaveBeenCalled();
    });
});

describe("ingest-news", () => {
    beforeEach(() => {
        server.use(
            http.get("https://rss.nytimes.com/services/xml/rss/nyt/Health.xml", () => new HttpResponse(null, { status: 500 })),
            http.get(/rss\.nytimes\.com/, () => HttpResponse.text(fixture("nyt.xml"))),
            http.get(/feeds\.bbci\.co\.uk/, () => HttpResponse.text(fixture("bbc.xml")))
        );
    });

    it("reports a completed run with a gauge per feed", async () => {
        const res = await ingest(request("/api/cron/ingest-news"));
        expect(res.status).toBe(200);
        expect(runTags()).toEqual([["env:production", "job:ingest-news", "status:success"]]);
        expect(recorded()).toEqual([["ingest-news", "ok", null]]);
        expect(recordedFeeds()).toEqual([{ feeds: 11, empty: ["the-new-york-times:health"] }]);
        expect(posted.flat().filter((s) => s.metric === "newspaper.ingest.feed.items")).toHaveLength(11);
        expect(gauge("newspaper.ingest.feed.items", "category:health")).toBe(0);
        expect(gauge("newspaper.ingest.feed.items", "category:world")).toBe(1);
        expect(gauge("newspaper.ingest.upserted")).toBe(7);
    });

    it("reports a failed run when every feed fails", async () => {
        server.use(
            http.get(/rss\.nytimes\.com/, () => new HttpResponse(null, { status: 500 })),
            http.get(/feeds\.bbci\.co\.uk/, () => new HttpResponse(null, { status: 500 }))
        );
        const res = await ingest(request("/api/cron/ingest-news"));
        expect((await res.json()).status).toBe("failed");
        expect(runTags()).toEqual([["env:production", "job:ingest-news", "status:failed"]]);
        expect(recorded()).toEqual([["ingest-news", "failed", null]]);
        expect(recordedFeeds()).toEqual([{ feeds: 11, empty: expect.arrayContaining(["bbc-sport:sports"]) }]);
        expect(recordedFeeds()[0].empty).toHaveLength(11);
        expect(gauge("newspaper.ingest.feed.items", "category:world")).toBe(0);
    });

    it("reports a skip when the newest article is recent", async () => {
        db.newest = { createdAt: new Date(Date.now() - 60_000) };
        const res = await ingest(request("/api/cron/ingest-news"));
        expect((await res.json()).status).toBe("skipped");
        expect(runTags()).toEqual([["env:production", "job:ingest-news", "status:skipped"]]);
        expect(recorded()).toEqual([["ingest-news", "skipped", null]]);
        expect(recordedFeeds()).toEqual([{ feeds: 0, empty: [] }]);
    });

    it("reports a failure when the database is down", async () => {
        db.connectDB.mockRejectedValue(new Error("db down"));
        const res = await ingest(request("/api/cron/ingest-news"));
        expect(res.status).toBe(500);
        expect(runTags()).toEqual([["env:production", "job:ingest-news", "status:failed"]]);
        expect(db.cronUpdate).not.toHaveBeenCalled();
        expect(errors).toHaveBeenCalledWith("Cron run record failed for ingest-news: db down");
    });

    it("sends nothing for force=1 without a secret configured", async () => {
        vi.stubEnv("CRON_SECRET", "");
        const res = await ingest(request("/api/cron/ingest-news?force=1", {}));
        expect(res.status).toBe(403);
        expect(posted).toEqual([]);
        expect(db.cronUpdate).not.toHaveBeenCalled();
    });
});

describe("a run record that cannot be written", () => {
    it("leaves the cron's response and metrics unchanged", async () => {
        db.cronUpdate.mockRejectedValue(new Error("write refused"));
        db.newest = { createdAt: new Date() };
        db.counts = [400, 0, 0, 400];
        const res = await cleanup(request("/api/cron/cleanup-old-news"));
        expect(res.status).toBe(200);
        expect((await res.json()).status).toBe("success");
        expect(runTags()).toEqual([["env:production", "job:cleanup-old-news", "status:success"]]);
        expect(errors).toHaveBeenCalledWith("Cron run record failed for cleanup-old-news: write refused");
    });
});

describe("refresh-candles", () => {
    beforeEach(() => vi.stubEnv("MARKET_DATA_API_TOKEN", "test-token"));

    it(
        "reports how many symbols returned history",
        async () => {
            server.use(
                http.get("https://api.marketdata.app/v1/stocks/candles/D/:symbol/", ({ params }) =>
                    params.symbol === "AAPL"
                        ? new HttpResponse(null, { status: 403 })
                        : HttpResponse.json({ s: "ok", t: [1790000000, 1790086400], c: [101.5, 102.25] })
                )
            );
            const res = await candles(request("/api/cron/refresh-candles"));
            expect(res.status).toBe(200);
            expect(runTags()).toEqual([["env:production", "job:refresh-candles", "status:success"]]);
            expect(recorded()).toEqual([["refresh-candles", "ok", null]]);
            expect(gauge("newspaper.candles.symbols_ok")).toBe(9);
            expect(errors).toHaveBeenCalledTimes(1);
            expect(String(errors.mock.calls[0][0])).toContain("AAPL");
            expect(String(errors.mock.calls[0][0])).toContain("403");
        },
        10_000
    );

    it(
        "reports a failed run when every symbol fails",
        async () => {
            server.use(
                http.get("https://api.marketdata.app/v1/stocks/candles/D/:symbol/", () => new HttpResponse(null, { status: 403 }))
            );
            const res = await candles(request("/api/cron/refresh-candles"));
            expect((await res.json()).status).toBe("failed");
            expect(runTags()).toEqual([["env:production", "job:refresh-candles", "status:failed"]]);
            expect(recorded()).toEqual([["refresh-candles", "failed", null]]);
            expect(gauge("newspaper.candles.symbols_ok")).toBe(0);
        },
        10_000
    );

    it("reports a failure when the database is down", async () => {
        db.connectDB.mockRejectedValue(new Error("db down"));
        const res = await candles(request("/api/cron/refresh-candles"));
        expect(res.status).toBe(500);
        expect(runTags()).toEqual([["env:production", "job:refresh-candles", "status:failed"]]);
        expect(errors).toHaveBeenCalledWith("Cron run record failed for refresh-candles: db down");
    });
});

describe("cleanup-old-news", () => {
    it("reports deletions and the new total", async () => {
        db.newest = { createdAt: new Date() };
        db.counts = [400, 20, 0, 380];
        db.expired = Array.from({ length: 20 }, (_, i) => ({ _id: `id${i}` }));
        db.deleteMany.mockResolvedValue({ deletedCount: 20 });
        const res = await cleanup(request("/api/cron/cleanup-old-news"));
        const body = await res.json();
        expect(body.status).toBe("success");
        expect(body.database).toMatchObject({ retentionDays: 365, maxArticles: 100_000 });
        expect(runTags()).toEqual([["env:production", "job:cleanup-old-news", "status:success"]]);
        expect(gauge("newspaper.cleanup.deleted")).toBe(20);
        expect(gauge("newspaper.articles.total")).toBe(380);
        expect(archiveTags()).toEqual([["env:production", "status:off"]]);
        expect(recorded()).toEqual([["cleanup-old-news", "ok", "off"]]);
    });

    it("counts the expired articles before planning, then deletes the oldest ones it planned", async () => {
        db.newest = { createdAt: new Date() };
        db.counts = [400, 20, 0, 380];
        db.expired = Array.from({ length: 20 }, (_, i) => ({ _id: `id${i}` }));
        db.deleteMany.mockResolvedValue({ deletedCount: 20 });
        await cleanup(request("/api/cron/cleanup-old-news"));
        const [first, second, third, ...rest] = db.queries;
        expect(first).toEqual(["countDocuments", {}]);
        expect(second[0]).toBe("countDocuments");
        const cutoff = (second[1] as { createdAt: { $lt: Date } }).createdAt.$lt;
        expect(Date.now() - cutoff.getTime()).toBeGreaterThanOrEqual(365 * 24 * 60 * 60 * 1000);
        expect(Date.now() - cutoff.getTime()).toBeLessThan(365 * 24 * 60 * 60 * 1000 + 60_000);
        expect(third).toEqual(["find", {}]);
        expect(rest.slice(0, 2)).toEqual([
            ["sort", { createdAt: 1 }],
            ["limit", 20],
        ]);
        expect(db.deleteMany).toHaveBeenCalledWith({ _id: { $in: db.expired.map((d) => d._id) } });
    });

    it("deletes nothing, and asks Pinecone for nothing, on a night with nothing to delete", async () => {
        vi.stubEnv("PINECONE_API_KEY", "test-key");
        vi.stubEnv("PINECONE_INDEX_HOST", "newspaper-articles-test.svc.pinecone.io");
        const deleted: string[][] = [];
        server.use(
            http.post("https://newspaper-articles-test.svc.pinecone.io/vectors/delete", async ({ request }) => {
                deleted.push(((await request.json()) as { ids: string[] }).ids);
                return HttpResponse.json({});
            })
        );
        db.newest = { createdAt: new Date() };
        db.counts = [400, 0, 0, 400];
        db.expired = Array.from({ length: 400 }, (_, i) => ({ _id: `id${i}` }));
        const res = await cleanup(request("/api/cron/cleanup-old-news"));
        const body = await res.json();
        expect(body.status).toBe("success");
        expect(body.cleanup.deleted).toBe(0);
        expect(db.queries.some(([op]) => op === "find")).toBe(false);
        expect(db.deleteMany).not.toHaveBeenCalled();
        expect(deleted).toEqual([]);
        expect(gauge("newspaper.cleanup.deleted")).toBe(0);
    });

    it("deletes the removed articles' vectors", async () => {
        vi.stubEnv("PINECONE_API_KEY", "test-key");
        vi.stubEnv("PINECONE_INDEX_HOST", "newspaper-articles-test.svc.pinecone.io");
        const deleted: string[][] = [];
        server.use(
            http.post("https://newspaper-articles-test.svc.pinecone.io/vectors/delete", async ({ request }) => {
                deleted.push(((await request.json()) as { ids: string[] }).ids);
                return HttpResponse.json({});
            })
        );
        db.newest = { createdAt: new Date() };
        db.counts = [400, 20, 0, 380];
        db.expired = Array.from({ length: 3 }, (_, i) => ({ _id: `id${i}` }));
        db.deleteMany.mockResolvedValue({ deletedCount: 3 });
        await cleanup(request("/api/cron/cleanup-old-news"));
        expect(deleted).toEqual([["id0", "id1", "id2"]]);
    });

    it("stays a success when Pinecone rejects the delete", async () => {
        vi.stubEnv("PINECONE_API_KEY", "test-key");
        vi.stubEnv("PINECONE_INDEX_HOST", "newspaper-articles-test.svc.pinecone.io");
        server.use(
            http.post("https://newspaper-articles-test.svc.pinecone.io/vectors/delete", () =>
                HttpResponse.json({ error: { code: "FORBIDDEN" } }, { status: 403 })
            )
        );
        db.newest = { createdAt: new Date() };
        db.counts = [400, 20, 0, 380];
        db.expired = [{ _id: "id0" }];
        db.deleteMany.mockResolvedValue({ deletedCount: 1 });
        const res = await cleanup(request("/api/cron/cleanup-old-news"));
        expect((await res.json()).status).toBe("success");
        expect(runTags()).toEqual([["env:production", "job:cleanup-old-news", "status:success"]]);
        expect(errors).toHaveBeenCalledTimes(1);
    });

    it("reports a skip with the current total", async () => {
        db.newest = { createdAt: new Date() };
        db.counts = [100];
        const res = await cleanup(request("/api/cron/cleanup-old-news"));
        expect((await res.json()).status).toBe("skipped");
        expect(runTags()).toEqual([["env:production", "job:cleanup-old-news", "status:skipped"]]);
        expect(gauge("newspaper.articles.total")).toBe(100);
        expect(gauge("newspaper.cleanup.deleted")).toBeUndefined();
        expect(archiveTags()).toEqual([["env:production", "status:off"]]);
        expect(recorded()).toEqual([["cleanup-old-news", "skipped", "off"]]);
    });

    it("reports a failure when the database is down", async () => {
        db.connectDB.mockRejectedValue(new Error("db down"));
        const res = await cleanup(request("/api/cron/cleanup-old-news"));
        expect(res.status).toBe(500);
        expect(runTags()).toEqual([["env:production", "job:cleanup-old-news", "status:failed"]]);
        expect(archiveTags()).toEqual([["env:production", "status:off"]]);
    });
});

describe("cleanup-old-news with archiving on", () => {
    let warnings: ReturnType<typeof vi.spyOn>;
    let send: ReturnType<typeof vi.spyOn>;
    let pineconeDeleted: string[][];
    const putKeys = () => send.mock.calls.map(([c]: unknown[]) => (c as PutObjectCommand).input.Key);
    const stories = (ids: string[]) =>
        ids.map((id) => ({ _id: id, title: `Story ${id}`, createdAt: new Date("2025-12-01T10:00:00Z") })) as Array<{
            _id: string;
        }>;

    beforeEach(() => {
        vi.stubEnv("ARCHIVE_S3_BUCKET", "news-archive");
        vi.stubEnv("ARCHIVE_S3_REGION", "us-east-1");
        vi.stubEnv("PINECONE_API_KEY", "test-key");
        vi.stubEnv("PINECONE_INDEX_HOST", "newspaper-articles-test.svc.pinecone.io");
        pineconeDeleted = [];
        server.use(
            http.post("https://newspaper-articles-test.svc.pinecone.io/vectors/delete", async ({ request }) => {
                pineconeDeleted.push(((await request.json()) as { ids: string[] }).ids);
                return HttpResponse.json({});
            })
        );
        warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
        send = vi.spyOn(S3Client.prototype, "send").mockResolvedValue({} as never);
        db.newest = { createdAt: new Date() };
        db.counts = [400, 3, 0, 397];
        db.expired = stories(["a", "b", "c"]);
        db.deleteMany.mockResolvedValue({ deletedCount: 3 });
    });

    it("uploads every full record to S3 before deleting it", async () => {
        const res = await cleanup(request("/api/cron/cleanup-old-news"));
        const body = await res.json();
        expect(putKeys()).toEqual(["articles/2025/12/01/a.json", "articles/2025/12/01/b.json", "articles/2025/12/01/c.json"]);
        const [put] = send.mock.calls[0] as [PutObjectCommand];
        expect(put.input.Bucket).toBe("news-archive");
        expect(JSON.parse(String(put.input.Body)).article).toMatchObject({ _id: "a", title: "Story a" });
        expect(Math.max(...send.mock.invocationCallOrder)).toBeLessThan(db.deleteMany.mock.invocationCallOrder[0]);
        expect(db.deleteMany).toHaveBeenCalledWith({ _id: { $in: ["a", "b", "c"] } });
        expect(pineconeDeleted).toEqual([["a", "b", "c"]]);
        expect(body.status).toBe("success");
        expect(body.cleanup.deleted).toBe(3);
        expect(body.archive).toEqual({ enabled: true, archived: 3, failed: 0 });
        expect(runTags()).toEqual([["env:production", "job:cleanup-old-news", "status:success"]]);
        expect(gauge("newspaper.cleanup.archived")).toBe(3);
        expect(archiveTags()).toEqual([["env:production", "status:ok"]]);
        expect(recorded()).toEqual([["cleanup-old-news", "ok", "ok"]]);
        expect(warnings).not.toHaveBeenCalled();
    });

    it("keeps an article whose upload failed, and deletes only the archived ones", async () => {
        send.mockImplementation(async (c: unknown) => {
            if ((c as PutObjectCommand).input.Key?.endsWith("/b.json")) throw new Error("AccessDenied");
            return {};
        });
        db.deleteMany.mockResolvedValue({ deletedCount: 2 });
        const res = await cleanup(request("/api/cron/cleanup-old-news"));
        const body = await res.json();
        expect(db.deleteMany).toHaveBeenCalledWith({ _id: { $in: ["a", "c"] } });
        expect(pineconeDeleted).toEqual([["a", "c"]]);
        expect(res.status).toBe(200);
        expect(body.status).toBe("partial");
        expect(body.cleanup.deleted).toBe(2);
        expect(body.archive).toEqual({ enabled: true, archived: 2, failed: 1 });
        expect(runTags()).toEqual([["env:production", "job:cleanup-old-news", "status:failed"]]);
        expect(errors).toHaveBeenCalledTimes(1);
        expect(errors).toHaveBeenCalledWith(expect.stringContaining("AccessDenied"));
        expect(archiveTags()).toEqual([["env:production", "status:partial"]]);
        expect(recorded()).toEqual([["cleanup-old-news", "partial", "partial"]]);
    });

    it("deletes nothing when S3 is unreachable", async () => {
        send.mockRejectedValue(new Error("getaddrinfo ENOTFOUND"));
        const res = await cleanup(request("/api/cron/cleanup-old-news"));
        const body = await res.json();
        expect(db.deleteMany).not.toHaveBeenCalled();
        expect(pineconeDeleted).toEqual([]);
        expect(body.status).toBe("partial");
        expect(body.cleanup.deleted).toBe(0);
        expect(body.archive).toEqual({ enabled: true, archived: 0, failed: 3 });
        expect(runTags()).toEqual([["env:production", "job:cleanup-old-news", "status:failed"]]);
        expect(archiveTags()).toEqual([["env:production", "status:partial"]]);
    });

    it("archives and deletes in batches, adding up what each batch deleted", async () => {
        const ids = Array.from({ length: 1200 }, (_, i) => `id${i}`);
        db.counts = [5000, 1200, 0, 3800];
        db.expired = stories(ids.slice(0, 1000));
        db.deleteMany.mockImplementation(async (filter: { _id: { $in: string[] } }) => ({ deletedCount: filter._id.$in.length }));
        const finds: unknown[] = [];
        const { Article } = await import("@/models/Article");
        const find = Article.find;
        vi.spyOn(Article, "find").mockImplementation(((filter: { _id?: { $in: string[] } }) => {
            finds.push(filter);
            if (!filter?._id) return find(filter);
            const wanted = new Set(filter._id.$in);
            return db.chain(() => stories(ids.filter((id) => wanted.has(id))));
        }) as typeof Article.find);
        const body = await (await cleanup(request("/api/cron/cleanup-old-news"))).json();
        expect(db.deleteMany.mock.calls.map(([f]) => (f as { _id: { $in: string[] } })._id.$in.length)).toEqual([500, 500]);
        expect(send).toHaveBeenCalledTimes(1000);
        expect(body.cleanup.deleted).toBe(1000);
        expect(body.archive).toEqual({ enabled: true, archived: 1000, failed: 0 });
        expect(finds).toHaveLength(3);
        expect(db.queries).toContainEqual(["limit", 1000]);
    });

    it("fails without deleting when the bucket is set but the region is not", async () => {
        vi.stubEnv("ARCHIVE_S3_REGION", "");
        const res = await cleanup(request("/api/cron/cleanup-old-news"));
        expect(res.status).toBe(500);
        expect((await res.json()).error).toContain("ARCHIVE_S3_REGION");
        expect(db.deleteMany).not.toHaveBeenCalled();
        expect(runTags()).toEqual([["env:production", "job:cleanup-old-news", "status:failed"]]);
        expect(archiveTags()).toEqual([["env:production", "status:failed"]]);
        expect(recorded()).toEqual([["cleanup-old-news", "failed", "failed"]]);
    });

    it("reports the archive as off when the database is down and the bucket is blank", async () => {
        vi.stubEnv("ARCHIVE_S3_BUCKET", "  ");
        db.connectDB.mockRejectedValue(new Error("db down"));
        expect((await cleanup(request("/api/cron/cleanup-old-news"))).status).toBe(500);
        expect(archiveTags()).toEqual([["env:production", "status:off"]]);
    });

    it("reports the archive as ready on a skipped night", async () => {
        db.counts = [100];
        const res = await cleanup(request("/api/cron/cleanup-old-news"));
        expect((await res.json()).status).toBe("skipped");
        expect(send).not.toHaveBeenCalled();
        expect(archiveTags()).toEqual([["env:production", "status:ok"]]);
        expect(recorded()).toEqual([["cleanup-old-news", "skipped", "ok"]]);
    });

    it("says archiving is off, and deletes as before, without a bucket", async () => {
        vi.stubEnv("ARCHIVE_S3_BUCKET", "");
        const res = await cleanup(request("/api/cron/cleanup-old-news"));
        const body = await res.json();
        expect(send).not.toHaveBeenCalled();
        expect(db.deleteMany).toHaveBeenCalledWith({ _id: { $in: ["a", "b", "c"] } });
        expect(body.status).toBe("success");
        expect(body.archive).toEqual({ enabled: false, archived: 0, failed: 0 });
        expect(warnings).toHaveBeenCalledTimes(1);
        expect(warnings).toHaveBeenCalledWith(expect.stringContaining("Article archiving is off"));
        expect(gauge("newspaper.cleanup.archived")).toBeUndefined();
        expect(archiveTags()).toEqual([["env:production", "status:off"]]);
    });
});
