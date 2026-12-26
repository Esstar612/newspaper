import { describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import type { ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import { findKey, listKeys, restoreError, toDocument } from "@/scripts/archive.mts";

const config = { bucket: "news-archive", prefix: "articles", region: "us-east-1", credentials: { kind: "default" as const } };

const pagedClient = (pages: string[][]) => {
    const send = vi.fn(async (command: ListObjectsV2Command) => {
        const page = Number(command.input.ContinuationToken ?? 0);
        return {
            Contents: pages[page].map((Key) => ({ Key })),
            NextContinuationToken: page + 1 < pages.length ? String(page + 1) : undefined,
        };
    });
    return { client: { send } as unknown as S3Client, send };
};

describe("archive script", () => {
    it("lists keys across pages, under a day when given one", async () => {
        const { client, send } = pagedClient([["articles/2025/12/01/a.json"], ["articles/2025/12/01/b.json"]]);
        expect(await listKeys(client, config, "2025/12/01")).toEqual(["articles/2025/12/01/a.json", "articles/2025/12/01/b.json"]);
        expect(send.mock.calls[0][0].input).toMatchObject({ Bucket: "news-archive", Prefix: "articles/2025/12/01/" });
    });

    it("finds an article's key by id on a later page, and stops there", async () => {
        const { client, send } = pagedClient([
            ["articles/2025/11/30/abc1.json"],
            ["articles/2025/12/01/abc.json"],
            ["articles/2025/12/02/zzz.json"],
        ]);
        expect(await findKey(client, config, "abc")).toBe("articles/2025/12/01/abc.json");
        expect(send).toHaveBeenCalledTimes(2);
    });

    it("returns null for an id that was never archived", async () => {
        const { client } = pagedClient([["articles/2025/12/01/abc.json"]]);
        expect(await findKey(client, config, "nope")).toBeNull();
    });

    it("turns an archived record back into a document, without its embedding hash", () => {
        const id = new mongoose.Types.ObjectId().toHexString();
        const doc = toDocument(
            JSON.stringify({
                archivedAt: "2026-12-26T03:00:00.000Z",
                article: {
                    _id: id,
                    title: "Story",
                    url: "https://example.com/story",
                    source: "BBC",
                    tags: ["world"],
                    embeddedHash: "abc",
                    publishedAt: "2025-12-01T09:00:00.000Z",
                    createdAt: "2025-12-01T10:00:00.000Z",
                    updatedAt: "2025-12-02T10:00:00.000Z",
                    __v: 0,
                },
            })
        );
        expect(doc._id).toBeInstanceOf(mongoose.Types.ObjectId);
        expect(String(doc._id)).toBe(id);
        expect(doc.createdAt).toEqual(new Date("2025-12-01T10:00:00.000Z"));
        expect(doc.updatedAt).toEqual(new Date("2025-12-02T10:00:00.000Z"));
        expect(doc.publishedAt).toEqual(new Date("2025-12-01T09:00:00.000Z"));
        expect(doc).not.toHaveProperty("embeddedHash");
        expect(doc).toMatchObject({ title: "Story", tags: ["world"], __v: 0 });
    });

    it("explains a restore that collides with an existing id or URL, and passes other errors through", () => {
        expect(String(restoreError({ code: 11000, keyPattern: { _id: 1 } }, "abc"))).toContain("abc is already in the database");
        expect(String(restoreError({ code: 11000, keyPattern: { url: 1 } }, "abc"))).toContain("same URL was ingested again");
        const other = new Error("connection reset");
        expect(restoreError(other, "abc")).toBe(other);
    });

    it("refuses to restore a record missing a required field or a valid id", () => {
        const record = (article: Record<string, unknown>) => JSON.stringify({ article });
        const id = new mongoose.Types.ObjectId().toHexString();
        expect(() => toDocument(record({ _id: id, title: "Story", source: "BBC" }))).toThrow("no url");
        expect(() => toDocument(record({ _id: "nope", title: "Story", url: "https://example.com", source: "BBC" }))).toThrow("valid _id");
    });
});
