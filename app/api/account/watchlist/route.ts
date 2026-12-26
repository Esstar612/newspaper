import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/auth";
import { connectDB } from "@/lib/db";
import { accountsEnabled, mergeSymbols, normalizeSymbols } from "@/lib/accounts";
import { SYMBOL_LIST } from "@/lib/stocks";
import { ReaderWatchlist } from "@/models/ReaderWatchlist";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });

async function reader() {
    const session = await auth();
    const id = session?.user?.id;
    if (!id) return null;
    return { userId: `github:${id}`, name: session.user?.name ?? session.user?.email ?? "GitHub reader" };
}

async function stored(userId: string): Promise<string[] | null> {
    await connectDB();
    const doc = await ReaderWatchlist.findOne({ userId }).lean();
    return doc ? normalizeSymbols(doc.symbols) : null;
}

async function save(userId: string, symbols: string[]) {
    await connectDB();
    await ReaderWatchlist.updateOne({ userId }, { $set: { symbols } }, { upsert: true });
}

async function readSymbols(req: NextRequest): Promise<string[] | null> {
    if (!req.headers.get("content-type")?.includes("application/json")) return null;
    const body = await req.json().catch(() => null);
    const symbols: unknown = body?.symbols;
    if (!Array.isArray(symbols) || symbols.length > SYMBOL_LIST.length * 2) return null;
    if (!symbols.every((s) => typeof s === "string")) return null;
    return normalizeSymbols(symbols);
}

export async function GET() {
    if (!accountsEnabled()) return json({ error: "Not found" }, 404);
    const who = await reader();
    if (!who) return json({ signedIn: false });
    return json({ signedIn: true, user: { id: who.userId, name: who.name }, symbols: await stored(who.userId) });
}

async function write(req: NextRequest, merge: boolean) {
    if (!accountsEnabled()) return json({ error: "Not found" }, 404);
    const who = await reader();
    if (!who) return json({ error: "Sign in to save a watchlist" }, 401);
    const symbols = await readSymbols(req);
    if (!symbols) return json({ error: "Expected a JSON body with a symbols array" }, 400);
    const next = merge ? mergeSymbols(await stored(who.userId), symbols) : symbols;
    await save(who.userId, next);
    return json({ symbols: next });
}

export function PUT(req: NextRequest) {
    return write(req, false);
}

export function POST(req: NextRequest) {
    return write(req, true);
}
