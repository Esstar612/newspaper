import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Article } from "@/models/Article";
import { MAX_ARTICLES, MIN_KEEP, RETENTION_DAYS, RETENTION_MS, planCleanup } from "@/lib/cleanup";
import { ARCHIVE_OFF_MESSAGE, archiveArticles, archiveConfig, s3Client } from "@/lib/archive";
import { archiveSeries, cleanupSeries, runSeries, sendMetrics, type ArchiveStatus } from "@/lib/metrics";
import { recordRun } from "@/lib/cron-runs";
import { deleteVectors } from "@/lib/vectors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const BATCH = 500;
const MAX_ARCHIVED_PER_RUN = 1000;

export async function GET(req: NextRequest) {
    const now = new Date();

    try {
        const authHeader = req.headers.get("authorization");
        const cronSecret = process.env.CRON_SECRET;

        if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
        }

        const archive = archiveConfig(process.env);
        if (!archive) console.warn(ARCHIVE_OFF_MESSAGE);

        await connectDB();

        const cutoff = new Date(now.getTime() - RETENTION_MS);

        const totalBefore = await Article.countDocuments();
        const expired = await Article.countDocuments({ createdAt: { $lt: cutoff } });
        const newestArticle = await Article.findOne()
            .sort({ createdAt: -1 })
            .select("createdAt")
            .lean();

        const plan = planCleanup({ total: totalBefore, expired, newestAt: newestArticle?.createdAt, now });

        if (plan.action === "skip") {
            const archiveStatus: ArchiveStatus = archive ? "ok" : "off";
            await sendMetrics([
                ...runSeries("cleanup-old-news", "skipped", now),
                ...archiveSeries(archiveStatus, now),
                ...cleanupSeries({ total: totalBefore }, now),
            ]);
            await recordRun("cleanup-old-news", "skipped", now, { archive: archiveStatus });
            return NextResponse.json({
                status: "skipped",
                reason: plan.reason,
                message: plan.message,
                timestamp: now,
                newestArticle: newestArticle?.createdAt ?? null,
                totalArticles: totalBefore,
            });
        }

        const limit = archive ? Math.min(plan.count, MAX_ARCHIVED_PER_RUN) : plan.count;
        const doomed = limit
            ? await Article.find().sort({ createdAt: 1 }).limit(limit).select("_id").lean()
            : [];
        const doomedIds = doomed.map((d) => d._id);

        const archiver = archive && { config: archive, client: s3Client(archive) };
        let deleted = 0;
        let archived = 0;
        let failed = 0;
        let firstError: string | undefined;
        const deletedIds: string[] = [];

        for (let start = 0; start < doomedIds.length; start += BATCH) {
            let ids = doomedIds.slice(start, start + BATCH);
            if (archiver) {
                const records = await Article.find({ _id: { $in: ids } }).lean();
                const result = await archiveArticles(archiver.client, archiver.config, records, now);
                archived += result.archived.length;
                failed += result.failed.length;
                firstError ??= result.firstError;
                const kept = new Set(result.archived);
                ids = ids.filter((id) => kept.has(String(id)));
            }
            if (!ids.length) continue;
            const result = await Article.deleteMany({ _id: { $in: ids } });
            deleted += result.deletedCount;
            deletedIds.push(...ids.map(String));
        }

        if (failed) console.error(`S3 archive failed for ${failed} articles, which were kept: ${firstError}`);

        if (deletedIds.length) {
            try {
                await deleteVectors(deletedIds);
            } catch (e) {
                console.error(`Pinecone delete failed: ${e instanceof Error ? e.message : String(e)}`);
            }
        }

        const oldExpiredCount = await Article.countDocuments({ createdAt: { $lt: cutoff } });
        const totalAfter = await Article.countDocuments();
        const oldestArticle = await Article.findOne()
            .sort({ createdAt: 1 })
            .select("createdAt")
            .lean();

        const archiveStatus: ArchiveStatus = !archive ? "off" : failed ? "partial" : "ok";
        await sendMetrics([
            ...runSeries("cleanup-old-news", failed ? "failed" : "success", now),
            ...archiveSeries(archiveStatus, now),
            ...cleanupSeries({ deleted, total: totalAfter, archived: archive ? archived : undefined }, now),
        ]);
        await recordRun("cleanup-old-news", failed ? "partial" : "ok", now, { archive: archiveStatus });

        return NextResponse.json({
            status: failed ? "partial" : "success",
            timestamp: now,
            cleanup: {
                totalBefore,
                totalAfter,
                deleted,
                keptPastRetention: oldExpiredCount,
                floor: MIN_KEEP,
            },
            archive: { enabled: Boolean(archive), archived, failed },
            database: {
                currentArticles: totalAfter,
                oldestArticle: oldestArticle?.createdAt,
                newestArticle: newestArticle?.createdAt,
                retentionDays: RETENTION_DAYS,
                maxArticles: MAX_ARTICLES,
            },
        });
    } catch (e: unknown) {
        const archiveStatus: ArchiveStatus = process.env.ARCHIVE_S3_BUCKET?.trim() ? "failed" : "off";
        await sendMetrics([...runSeries("cleanup-old-news", "failed", now), ...archiveSeries(archiveStatus, now)]);
        await recordRun("cleanup-old-news", "failed", now, { archive: archiveStatus });
        return NextResponse.json(
            { error: e instanceof Error ? e.message : "Cleanup failed" },
            { status: 500 }
        );
    }
}
