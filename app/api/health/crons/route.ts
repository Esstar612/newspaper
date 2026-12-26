import { connectDB } from "@/lib/db";
import { evaluateCrons } from "@/lib/cron-health";
import { CronRun } from "@/models/CronRun";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store" };

export async function GET() {
    try {
        await connectDB();
        const records = await CronRun.find()
            .select({ _id: 0, job: 1, startedAt: 1, finishedAt: 1, status: 1, archive: 1 })
            .lean();
        const health = evaluateCrons(records, new Date());
        return Response.json(health, { status: health.ok ? 200 : 503, headers });
    } catch {
        return Response.json({ ok: false, error: "database unavailable" }, { status: 503, headers });
    }
}
