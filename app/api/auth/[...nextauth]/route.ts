import type { NextRequest } from "next/server";
import { handlers } from "@/auth";
import { accountsEnabled } from "@/lib/accounts";

const notFound = () => new Response(null, { status: 404 });

export function GET(req: NextRequest) {
    return accountsEnabled() ? handlers.GET(req) : notFound();
}

export function POST(req: NextRequest) {
    return accountsEnabled() ? handlers.POST(req) : notFound();
}
