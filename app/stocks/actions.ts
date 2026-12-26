"use server";

import { signIn, signOut } from "@/auth";
import { accountsEnabled } from "@/lib/accounts";

export async function signInWithGitHub() {
    if (accountsEnabled()) await signIn("github", { redirectTo: "/stocks" });
}

export async function signOutReader() {
    if (accountsEnabled()) await signOut({ redirectTo: "/stocks" });
}
