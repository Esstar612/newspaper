import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mongoose = vi.hoisted(() => ({ connect: vi.fn() }));

vi.mock("mongoose", () => ({ default: mongoose }));

beforeEach(() => {
    vi.stubEnv("MONGODB_URI", "mongodb://127.0.0.1:1/test");
    vi.resetModules();
    globalThis.mongooseConnection = undefined;
    mongoose.connect.mockReset();
});

afterEach(() => {
    vi.unstubAllEnvs();
    globalThis.mongooseConnection = undefined;
});

describe("connectDB", () => {
    it("connects again after a failed attempt instead of keeping the failure", async () => {
        const { connectDB } = await import("@/lib/db");
        mongoose.connect.mockRejectedValueOnce(new Error("querySrv ETIMEOUT")).mockResolvedValueOnce(mongoose);
        await expect(connectDB()).rejects.toThrow("querySrv ETIMEOUT");
        await expect(connectDB()).resolves.toBe(mongoose);
        expect(mongoose.connect).toHaveBeenCalledTimes(2);
    });

    it("reuses one connection across calls", async () => {
        const { connectDB } = await import("@/lib/db");
        mongoose.connect.mockResolvedValue(mongoose);
        await connectDB();
        await connectDB();
        expect(mongoose.connect).toHaveBeenCalledTimes(1);
    });
});
