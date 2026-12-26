import type { NextAuthConfig } from "next-auth";
import GitHub from "next-auth/providers/github";

export const authConfig = {
    providers: [GitHub],
    session: { strategy: "jwt" },
    callbacks: {
        jwt({ token, account }) {
            if (account?.provider === "github") token.sub = account.providerAccountId;
            return token;
        },
        session({ session, token }) {
            if (token.sub) session.user.id = token.sub;
            return session;
        },
    },
} satisfies NextAuthConfig;
