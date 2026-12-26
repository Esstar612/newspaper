import { describe, expect, it } from "vitest";
import { HERO_TEXT, WEATHER_BACKGROUNDS, pickBackground } from "@/components/weatherHero";

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

const luminance = (channels: number[]) => {
    const [r, g, b] = channels.map((v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (a: number[], b: number[]) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
};

const whiteAlpha = (cls: string) => {
    const match = /^text-white(?:\/(\d+))?$/.exec(cls);
    if (!match) throw new Error(`unexpected hero text class ${cls}`);
    return match[1] ? Number(match[1]) / 100 : 1;
};

const stops = [...new Set(Object.values(WEATHER_BACKGROUNDS).flatMap((g) => g.match(/#[0-9a-f]{6}/gi) ?? []))];

describe("weather hero", () => {
    it("reads every gradient stop", () => {
        expect(stops).toHaveLength(16);
    });

    it.each(Object.entries(HERO_TEXT))("%s text clears 4.5:1 on every gradient stop", (_, cls) => {
        const alpha = whiteAlpha(cls);
        for (const stop of stops) {
            const bg = rgb(stop);
            const fg = bg.map((v) => Math.floor(255 * alpha + v * (1 - alpha)));
            expect(contrast(fg, bg), `${cls} on ${stop}`).toBeGreaterThanOrEqual(4.5);
        }
    });

    it("picks the gradient by condition, case-insensitively, with a default", () => {
        expect(pickBackground("Clear")).toBe(WEATHER_BACKGROUNDS.clear);
        expect(pickBackground("Tornado")).toBe(WEATHER_BACKGROUNDS.default);
        expect(pickBackground("")).toBe(WEATHER_BACKGROUNDS.default);
    });
});
