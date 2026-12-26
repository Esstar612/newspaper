import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import { GetObjectCommand, ListObjectsV2Command, type S3Client } from "@aws-sdk/client-s3";
import { archiveConfig, s3Client, type ArchiveConfig } from "../lib/archive.ts";

const DATE_FIELDS = ["createdAt", "updatedAt", "publishedAt"];
const REQUIRED_FIELDS = ["title", "url", "source"];

async function* pages(client: S3Client, config: ArchiveConfig, prefix: string) {
    let token: string | undefined;
    do {
        const page = await client.send(
            new ListObjectsV2Command({ Bucket: config.bucket, Prefix: prefix, ContinuationToken: token })
        );
        yield (page.Contents ?? []).flatMap((o) => (o.Key ? [o.Key] : []));
        token = page.NextContinuationToken;
    } while (token);
}

export async function listKeys(client: S3Client, config: ArchiveConfig, day?: string): Promise<string[]> {
    const keys: string[] = [];
    for await (const page of pages(client, config, `${config.prefix}/${day ? `${day}/` : ""}`)) keys.push(...page);
    return keys;
}

export async function findKey(client: S3Client, config: ArchiveConfig, id: string): Promise<string | null> {
    for await (const page of pages(client, config, `${config.prefix}/`)) {
        const key = page.find((k) => k.endsWith(`/${id}.json`));
        if (key) return key;
    }
    return null;
}

export function toDocument(json: string): Record<string, unknown> {
    const { article } = JSON.parse(json) as { article: Record<string, unknown> };
    for (const field of REQUIRED_FIELDS)
        if (typeof article?.[field] !== "string" || !article[field]) throw new Error(`Archived record has no ${field}.`);
    if (!mongoose.Types.ObjectId.isValid(String(article._id))) throw new Error("Archived record has no valid _id.");
    const doc = { ...article };
    delete doc.embeddedHash;
    for (const field of DATE_FIELDS) if (typeof doc[field] === "string") doc[field] = new Date(doc[field] as string);
    return { ...doc, _id: new mongoose.Types.ObjectId(String(doc._id)) };
}

export function restoreError(e: unknown, id: string): unknown {
    const dup = e as { code?: number; keyPattern?: Record<string, unknown> };
    if (dup?.code !== 11000) return e;
    return new Error(
        dup.keyPattern?.url
            ? `Not restored: an article with the same URL was ingested again since ${id} was archived.`
            : `Not restored: ${id} is already in the database.`
    );
}

async function readArchived(client: S3Client, config: ArchiveConfig, id: string) {
    const key = await findKey(client, config, id);
    if (!key) throw new Error(`No archived article with id ${id} under s3://${config.bucket}/${config.prefix}/`);
    const object = await client.send(new GetObjectCommand({ Bucket: config.bucket, Key: key }));
    if (!object.Body) throw new Error(`s3://${config.bucket}/${key} came back empty.`);
    return { key, json: await object.Body.transformToString() };
}

async function restore(client: S3Client, config: ArchiveConfig, id: string) {
    const uri = process.env.MONGODB_URI;
    if (!uri) throw new Error("Set MONGODB_URI in .env.local.");
    const { key, json } = await readArchived(client, config, id);
    await mongoose.connect(uri, { dbName: "newspaper" });
    try {
        await mongoose.connection.collection("articles").insertOne(toDocument(json));
        console.log(`Restored ${id} from ${key}. The next sync-vectors run makes it searchable again.`);
        console.log("It is still past the retention window, so the next cleanup run will archive and delete it again.");
    } catch (e) {
        throw restoreError(e, id);
    } finally {
        await mongoose.disconnect();
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const [command, arg] = process.argv.slice(2);
    const config = archiveConfig(process.env);
    if (!config || !command || (command !== "list" && !arg)) {
        console.error("Usage: node --env-file=.env.local scripts/archive.mts list [YYYY/MM/DD] | get <id> | restore <id>");
        console.error("Needs ARCHIVE_S3_BUCKET, ARCHIVE_S3_REGION and AWS credentials; restore also needs MONGODB_URI.");
        process.exit(1);
    }
    const client = s3Client(config);
    try {
        if (command === "list") for (const key of await listKeys(client, config, arg)) console.log(key);
        else if (command === "get") console.log(JSON.stringify(JSON.parse((await readArchived(client, config, arg)).json), null, 2));
        else if (command === "restore") await restore(client, config, arg);
        else throw new Error(`Unknown command ${command}`);
    } catch (e) {
        console.error(e instanceof Error ? e.message : String(e));
        process.exit(1);
    }
}
