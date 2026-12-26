import { connectDB } from "@/lib/db";
import type { CronStatus } from "@/lib/cron-health";
import type { ArchiveStatus, Job } from "@/lib/metrics";
import { CronRun } from "@/models/CronRun";

export async function recordRun(job: Job, status: CronStatus, startedAt: Date, archive?: ArchiveStatus): Promise<void> {
    if (process.env.VERCEL_ENV !== "production") return;
    try {
        await connectDB();
        await CronRun.updateOne(
            { job },
            { $set: { job, startedAt, finishedAt: new Date(), status, archive: archive ?? null } },
            { upsert: true }
        );
    } catch (e) {
        console.error(`Cron run record failed for ${job}: ${e instanceof Error ? e.message : String(e)}`);
    }
}
