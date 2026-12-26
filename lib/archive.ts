import { PutObjectCommand, S3Client, type S3ClientConfig } from "@aws-sdk/client-s3";
import { awsCredentialsProvider } from "@vercel/functions/oidc";

export type ArchiveCredentials =
    | { kind: "role"; roleArn: string }
    | { kind: "keys"; accessKeyId: string; secretAccessKey: string }
    | { kind: "default" };

export type ArchiveConfig = { bucket: string; prefix: string; region: string; credentials: ArchiveCredentials };

export type ArchivableArticle = { _id: unknown; createdAt?: Date | string | null };

export type ArchiveResult = { archived: string[]; failed: string[]; firstError?: string };

const MAX_IN_FLIGHT = 8;

export const ARCHIVE_OFF_MESSAGE = "Article archiving is off: ARCHIVE_S3_BUCKET is not set, so deleted articles are not kept.";

export class ArchiveConfigError extends Error {}

export function archiveConfig(env: Record<string, string | undefined>): ArchiveConfig | null {
    const read = (name: string) => env[name]?.trim() || undefined;
    const bucket = read("ARCHIVE_S3_BUCKET");
    if (!bucket) return null;
    const region = read("ARCHIVE_S3_REGION");
    if (!region) throw new ArchiveConfigError("ARCHIVE_S3_BUCKET is set but ARCHIVE_S3_REGION is not.");
    const prefix = (read("ARCHIVE_S3_PREFIX") ?? "articles").replace(/^\/+|\/+$/g, "");

    const roleArn = read("ARCHIVE_AWS_ROLE_ARN");
    const accessKeyId = read("ARCHIVE_AWS_ACCESS_KEY_ID");
    const secretAccessKey = read("ARCHIVE_AWS_SECRET_ACCESS_KEY");
    if (!accessKeyId !== !secretAccessKey)
        throw new ArchiveConfigError("Set both ARCHIVE_AWS_ACCESS_KEY_ID and ARCHIVE_AWS_SECRET_ACCESS_KEY, or neither.");

    if (!roleArn && !accessKeyId && env.VERCEL)
        throw new ArchiveConfigError("On Vercel, set ARCHIVE_AWS_ROLE_ARN or the ARCHIVE_AWS_* keys; the default AWS chain holds Vercel's own credentials.");

    const credentials: ArchiveCredentials = roleArn
        ? { kind: "role", roleArn }
        : accessKeyId && secretAccessKey
          ? { kind: "keys", accessKeyId, secretAccessKey }
          : { kind: "default" };
    return { bucket, prefix, region, credentials };
}

export function s3ClientConfig(config: ArchiveConfig): S3ClientConfig {
    const { credentials, region } = config;
    if (credentials.kind === "role") return { region, credentials: awsCredentialsProvider({ roleArn: credentials.roleArn }) };
    if (credentials.kind === "keys")
        return { region, credentials: { accessKeyId: credentials.accessKeyId, secretAccessKey: credentials.secretAccessKey } };
    return { region };
}

export const s3Client = (config: ArchiveConfig) => new S3Client(s3ClientConfig(config));

export function archiveKey(prefix: string, article: ArchivableArticle): string {
    const day = new Date(article.createdAt ?? 0).toISOString().slice(0, 10).replaceAll("-", "/");
    return `${prefix}/${day}/${String(article._id)}.json`;
}

export async function archiveArticles(
    client: S3Client,
    config: ArchiveConfig,
    docs: ArchivableArticle[],
    now: Date
): Promise<ArchiveResult> {
    const archived = new Set<string>();
    const failed: string[] = [];
    let firstError: string | undefined;
    let next = 0;

    const worker = async () => {
        while (next < docs.length) {
            const doc = docs[next++];
            const id = String(doc._id);
            try {
                await client.send(
                    new PutObjectCommand({
                        Bucket: config.bucket,
                        Key: archiveKey(config.prefix, doc),
                        ContentType: "application/json",
                        Body: JSON.stringify({ archivedAt: now.toISOString(), article: doc }),
                    })
                );
                archived.add(id);
            } catch (e) {
                failed.push(id);
                firstError ??= e instanceof Error ? e.message : String(e);
            }
        }
    };

    await Promise.all(Array.from({ length: Math.min(MAX_IN_FLIGHT, docs.length) }, worker));
    const result: ArchiveResult = { archived: docs.map((d) => String(d._id)).filter((id) => archived.has(id)), failed };
    return firstError === undefined ? result : { ...result, firstError };
}
