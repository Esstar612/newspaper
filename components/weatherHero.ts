export const WEATHER_BACKGROUNDS: Record<string, string> = {
    clear: "linear-gradient(160deg, #1e6091 0%, #0d3b66 100%)",
    clouds: "linear-gradient(160deg, #3d4a5c 0%, #232b36 100%)",
    rain: "linear-gradient(160deg, #2c3e50 0%, #1a2530 100%)",
    drizzle: "linear-gradient(160deg, #3a5a73 0%, #22303d 100%)",
    thunderstorm: "linear-gradient(160deg, #141e30 0%, #243b55 100%)",
    snow: "linear-gradient(160deg, #4a5a6a 0%, #2a3642 100%)",
    mist: "linear-gradient(160deg, #4a5568 0%, #2d3444 100%)",
    fog: "linear-gradient(160deg, #4a5568 0%, #2d3444 100%)",
    default: "linear-gradient(160deg, #24304a 0%, #161e2e 100%)",
};

export const HERO_TEXT = {
    strong: "text-white",
    soft: "text-white/80",
    label: "text-white/75",
};

export function pickBackground(condition: string): string {
    return WEATHER_BACKGROUNDS[(condition || "").toLowerCase()] || WEATHER_BACKGROUNDS.default;
}
