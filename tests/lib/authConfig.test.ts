import { describe, expect, it } from "vitest";
import type { JWT } from "next-auth/jwt";
import type { Account, Session } from "next-auth";
import { authConfig } from "@/lib/authConfig";

const { jwt, session } = authConfig.callbacks;
const callJwt = (token: JWT, account: Account | null) => jwt({ token, account } as Parameters<typeof jwt>[0]);

describe("authConfig", () => {
    it("keys the token by the GitHub account id, not Auth.js's random user id", async () => {
        const signedIn = await callJwt({ sub: "random-uuid" }, { provider: "github", providerAccountId: "123", type: "oauth" });
        expect(signedIn).toMatchObject({ sub: "123" });
        expect(await callJwt(signedIn as JWT, null)).toMatchObject({ sub: "123" });
    });

    it("puts the id on the session", async () => {
        const out = await session({ session: { user: { name: "Ada" }, expires: "" }, token: { sub: "123" } } as unknown as Parameters<typeof session>[0]);
        expect((out as Session).user?.id).toBe("123");
    });
});
