import type { Job } from "@/lib/metrics";
import { LIMITS, PAID_WINDOW_HOURS } from "@/lib/rate-limit";

export type CronStatus = "ok" | "skipped" | "partial" | "failed";

export type FeedRecord = { source: string; category: string; reportedAt: Date; itemsAt?: Date | null };

export type CronRecord = {
    job: string;
    startedAt: Date;
    finishedAt: Date;
    status: string;
    archive?: string | null;
    feeds?: Record<string, FeedRecord> | null;
};

export type FeedName = { source: string; category: string };

export type JobHealth = {
    job: Job;
    healthy: boolean;
    ageHours: number | null;
    status: string | null;
    archive?: string | null;
    emptyFeeds?: FeedName[];
    windowHours: number;
    note?: "no run recorded yet";
};

export type AskHealth = { healthy: boolean; count: number; limit: number; windowHours: number };

export type CronHealth = { ok: boolean; checkedAt: string; jobs: JobHealth[]; ask: AskHealth };

type CronJob = { job: Job; windowHours: number; needsArchive?: boolean; checksFeeds?: boolean };

const DAILY_WINDOW_HOURS = 25;
const HOUR_MS = 3_600_000;
const HEALTHY_STATUSES = new Set(["ok", "skipped"]);

export const CRON_JOBS: readonly CronJob[] = [
    { job: "ingest-news", windowHours: DAILY_WINDOW_HOURS, checksFeeds: true },
    { job: "sync-vectors", windowHours: DAILY_WINDOW_HOURS },
    { job: "refresh-candles", windowHours: DAILY_WINDOW_HOURS },
    { job: "cleanup-old-news", windowHours: DAILY_WINDOW_HOURS, needsArchive: true },
];

function emptyFeeds(feeds: CronRecord["feeds"], windowMs: number, now: Date): FeedName[] {
    const within = (d: Date | null | undefined) => d != null && now.getTime() - new Date(d).getTime() <= windowMs;
    return Object.values(feeds ?? {})
        .filter((f) => within(f.reportedAt) && !within(f.itemsAt))
        .map(({ source, category }) => ({ source, category }))
        .sort((a, b) => a.source.localeCompare(b.source) || a.category.localeCompare(b.category));
}

function jobHealth(
    { job, windowHours, needsArchive, checksFeeds }: CronJob,
    record: CronRecord | undefined,
    now: Date
): JobHealth {
    const archive = needsArchive ? { archive: record?.archive ?? null } : {};
    const empty = checksFeeds ? emptyFeeds(record?.feeds, windowHours * HOUR_MS, now) : [];
    const feeds = checksFeeds ? { emptyFeeds: empty } : {};
    if (!record) {
        return { job, healthy: false, ageHours: null, status: null, ...archive, ...feeds, windowHours, note: "no run recorded yet" };
    }
    const ageMs = Math.max(0, now.getTime() - new Date(record.startedAt).getTime());
    const healthy =
        ageMs <= windowHours * HOUR_MS &&
        HEALTHY_STATUSES.has(record.status) &&
        (!needsArchive || record.archive === "ok") &&
        empty.length === 0;
    return {
        job,
        healthy,
        ageHours: Math.round((ageMs / HOUR_MS) * 10) / 10,
        status: record.status,
        ...archive,
        ...feeds,
        windowHours,
    };
}

export function evaluateAsk(counts: number[]): AskHealth {
    const count = counts.reduce((a, b) => a + b, 0);
    return { healthy: count <= LIMITS.sitePerDay, count, limit: LIMITS.sitePerDay, windowHours: PAID_WINDOW_HOURS };
}

export function evaluateCrons(records: CronRecord[], askCounts: number[], now: Date): CronHealth {
    const byJob = new Map(records.map((r) => [r.job, r]));
    const jobs = CRON_JOBS.map((spec) => jobHealth(spec, byJob.get(spec.job), now));
    const ask = evaluateAsk(askCounts);
    return { ok: jobs.every((j) => j.healthy) && ask.healthy, checkedAt: now.toISOString(), jobs, ask };
}
