import { describe, expect, it, vi } from "vitest";
import { PutObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import { ArchiveConfigError, archiveArticles, archiveConfig, archiveKey, s3ClientConfig } from "@/lib/archive";

const article = (id: string, createdAt = "2025-12-25T23:30:00.000Z") => ({
    _id: id,
    title: `Story ${id}`,
    url: `https://example.com/${id}`,
    source: "BBC",
    createdAt: new Date(createdAt),
});

const fakeClient = (send: (command: PutObjectCommand) => Promise<unknown>) =>
    ({ send: vi.fn(send) }) as unknown as S3Client & { send: ReturnType<typeof vi.fn> };

describe("archiveConfig", () => {
    const base = { ARCHIVE_S3_BUCKET: "news-archive", ARCHIVE_S3_REGION: "us-east-1" };

    it("is off without a bucket", () => {
        expect(archiveConfig({})).toBeNull();
        expect(archiveConfig({ ARCHIVE_S3_BUCKET: "  ", ARCHIVE_S3_REGION: "us-east-1" })).toBeNull();
    });

    it("needs its own region, since Vercel sets AWS_REGION to the function's", () => {
        expect(() => archiveConfig({ ARCHIVE_S3_BUCKET: "news-archive", AWS_REGION: "eu-west-2" })).toThrow(ArchiveConfigError);
    });

    it("defaults the prefix and uses the standard credential chain", () => {
        expect(archiveConfig(base)).toEqual({
            bucket: "news-archive",
            prefix: "articles",
            region: "us-east-1",
            credentials: { kind: "default" },
        });
    });

    it("trims the prefix's slashes", () => {
        expect(archiveConfig({ ...base, ARCHIVE_S3_PREFIX: "/old-news/" })?.prefix).toBe("old-news");
    });

    it("prefers an OIDC role over keys", () => {
        const config = archiveConfig({
            ...base,
            ARCHIVE_AWS_ROLE_ARN: "arn:aws:iam::123456789012:role/newspaper-archive",
            ARCHIVE_AWS_ACCESS_KEY_ID: "AKIDEXAMPLE",
            ARCHIVE_AWS_SECRET_ACCESS_KEY: "secret",
        });
        expect(config?.credentials).toEqual({ kind: "role", roleArn: "arn:aws:iam::123456789012:role/newspaper-archive" });
        expect(typeof s3ClientConfig(config!).credentials).toBe("function");
    });

    it("passes dedicated keys straight to the client", () => {
        const config = archiveConfig({ ...base, ARCHIVE_AWS_ACCESS_KEY_ID: "AKIDEXAMPLE", ARCHIVE_AWS_SECRET_ACCESS_KEY: "secret" });
        expect(s3ClientConfig(config!)).toEqual({
            region: "us-east-1",
            credentials: { accessKeyId: "AKIDEXAMPLE", secretAccessKey: "secret" },
        });
    });

    it("refuses the default chain on Vercel", () => {
        expect(() => archiveConfig({ ...base, VERCEL: "1" })).toThrow(ArchiveConfigError);
        expect(archiveConfig({ ...base, VERCEL: "1", ARCHIVE_AWS_ROLE_ARN: "arn:aws:iam::123456789012:role/r" })).not.toBeNull();
    });

    it("rejects half a key pair", () => {
        expect(() => archiveConfig({ ...base, ARCHIVE_AWS_ACCESS_KEY_ID: "AKIDEXAMPLE" })).toThrow(ArchiveConfigError);
    });
});

describe("archiveKey", () => {
    it("files the record under its UTC creation date and id", () => {
        expect(archiveKey("articles", article("abc"))).toBe("articles/2025/12/25/abc.json");
    });
});

describe("archiveArticles", () => {
    const config = { bucket: "news-archive", prefix: "articles", region: "us-east-1", credentials: { kind: "default" as const } };
    const now = new Date("2026-12-26T03:00:00.000Z");

    it("puts each full record as JSON", async () => {
        const client = fakeClient(async () => ({}));
        const result = await archiveArticles(client, config, [article("a"), article("b", "2026-01-02T00:00:00Z")], now);
        expect(result).toEqual({ archived: ["a", "b"], failed: [] });
        const inputs = client.send.mock.calls.map(([c]) => (c as PutObjectCommand).input);
        expect(inputs.map((i) => i.Key)).toEqual(["articles/2025/12/25/a.json", "articles/2026/01/02/b.json"]);
        expect(inputs[0]).toMatchObject({ Bucket: "news-archive", ContentType: "application/json" });
        expect(JSON.parse(String(inputs[0].Body))).toEqual({
            archivedAt: "2026-12-26T03:00:00.000Z",
            article: {
                _id: "a",
                title: "Story a",
                url: "https://example.com/a",
                source: "BBC",
                createdAt: "2025-12-25T23:30:00.000Z",
            },
        });
    });

    it("reports a rejected upload as failed and still uploads the rest", async () => {
        const client = fakeClient(async (c) => {
            if (c.input.Key?.endsWith("/b.json")) throw new Error("AccessDenied");
            return {};
        });
        const result = await archiveArticles(client, config, ["a", "b", "c"].map((id) => article(id)), now);
        expect(result).toEqual({ archived: ["a", "c"], failed: ["b"], firstError: "AccessDenied" });
    });

    it("never has more than eight uploads in flight", async () => {
        let inFlight = 0;
        let peak = 0;
        const client = fakeClient(async () => {
            peak = Math.max(peak, ++inFlight);
            await new Promise((r) => setTimeout(r, 1));
            inFlight--;
            return {};
        });
        const docs = Array.from({ length: 30 }, (_, i) => article(`id${i}`));
        const result = await archiveArticles(client, config, docs, now);
        expect(result.archived).toHaveLength(30);
        expect(peak).toBe(8);
    });
});
