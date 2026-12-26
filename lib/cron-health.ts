import type { Job } from "@/lib/metrics";

export type CronStatus = "ok" | "skipped" | "partial" | "failed";

export type CronRecord = { job: string; startedAt: Date; finishedAt: Date; status: string; archive?: string | null };

export type JobHealth = {
    job: Job;
    healthy: boolean;
    ageHours: number | null;
    status: string | null;
    archive?: string | null;
    windowHours: number;
    note?: "no run recorded yet";
};

export type CronHealth = { ok: boolean; checkedAt: string; jobs: JobHealth[] };

type CronJob = { job: Job; windowHours: number; needsArchive?: boolean };

const DAILY_WINDOW_HOURS = 25;
const HOUR_MS = 3_600_000;
const HEALTHY_STATUSES = new Set(["ok", "skipped"]);

export const CRON_JOBS: readonly CronJob[] = [
    { job: "ingest-news", windowHours: DAILY_WINDOW_HOURS },
    { job: "sync-vectors", windowHours: DAILY_WINDOW_HOURS },
    { job: "refresh-candles", windowHours: DAILY_WINDOW_HOURS },
    { job: "cleanup-old-news", windowHours: DAILY_WINDOW_HOURS, needsArchive: true },
];

function jobHealth({ job, windowHours, needsArchive }: CronJob, record: CronRecord | undefined, now: Date): JobHealth {
    const archive = needsArchive ? { archive: record?.archive ?? null } : {};
    if (!record) {
        return { job, healthy: false, ageHours: null, status: null, ...archive, windowHours, note: "no run recorded yet" };
    }
    const ageMs = Math.max(0, now.getTime() - new Date(record.startedAt).getTime());
    const healthy =
        ageMs <= windowHours * HOUR_MS &&
        HEALTHY_STATUSES.has(record.status) &&
        (!needsArchive || record.archive === "ok");
    return { job, healthy, ageHours: Math.round((ageMs / HOUR_MS) * 10) / 10, status: record.status, ...archive, windowHours };
}

export function evaluateCrons(records: CronRecord[], now: Date): CronHealth {
    const byJob = new Map(records.map((r) => [r.job, r]));
    const jobs = CRON_JOBS.map((spec) => jobHealth(spec, byJob.get(spec.job), now));
    return { ok: jobs.every((j) => j.healthy), checkedAt: now.toISOString(), jobs };
}
