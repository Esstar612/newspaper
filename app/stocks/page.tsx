import { connection } from "next/server";
import { accountsEnabled } from "@/lib/accounts";
import StocksView from "./StocksView";

export default async function StocksPage() {
    await connection();
    return <StocksView accounts={accountsEnabled()} />;
}
