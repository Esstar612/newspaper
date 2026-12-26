import { connectDB } from "@/lib/db";
import type { CronStatus } from "@/lib/cron-health";
import { slug, type ArchiveStatus, type Job } from "@/lib/metrics";
import { CronRun } from "@/models/CronRun";

export type FeedCount = { source: string; category: string; count: number };

type RunDetails = { archive?: ArchiveStatus; feeds?: FeedCount[] };

const feedFields = (feeds: FeedCount[], at: Date) =>
    Object.fromEntries(
        feeds.flatMap(({ source, category, count }) => {
            const key = `feeds.${slug(source)}:${slug(category)}`;
            return [
                [`${key}.source`, source],
                [`${key}.category`, category],
                [`${key}.reportedAt`, at],
                ...(count > 0 ? [[`${key}.itemsAt`, at]] : []),
            ];
        })
    );

export async function recordRun(
    job: Job,
    status: CronStatus,
    startedAt: Date,
    { archive, feeds = [] }: RunDetails = {}
): Promise<void> {
    if (process.env.VERCEL_ENV !== "production") return;
    try {
        await connectDB();
        await CronRun.updateOne(
            { job },
            {
                $set: {
                    job,
                    startedAt,
                    finishedAt: new Date(),
                    status,
                    archive: archive ?? null,
                    ...feedFields(feeds, startedAt),
                },
            },
            { upsert: true }
        );
    } catch (e) {
        console.error(`Cron run record failed for ${job}: ${e instanceof Error ? e.message : String(e)}`);
    }
}
