import { connectDB } from "@/lib/db";
import { evaluateCrons } from "@/lib/cron-health";
import { paidKeys } from "@/lib/rate-limit";
import { AskUsage } from "@/models/AskUsage";
import { CronRun } from "@/models/CronRun";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store" };

export async function GET() {
    try {
        await connectDB();
        const now = new Date();
        const [records, usage] = await Promise.all([
            CronRun.find()
                .select({ _id: 0, job: 1, startedAt: 1, finishedAt: 1, status: 1, archive: 1, feeds: 1 })
                .lean(),
            AskUsage.find({ key: { $in: paidKeys(now) } })
                .select({ _id: 0, n: 1 })
                .lean(),
        ]);
        const health = evaluateCrons(records, usage.map((u) => u.n ?? 0), now);
        return Response.json(health, { status: health.ok ? 200 : 503, headers });
    } catch {
        return Response.json({ ok: false, error: "database unavailable" }, { status: 503, headers });
    }
}
