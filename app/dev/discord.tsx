/** Every state of the Discord preview on one page, for measuring and for comparing with real screenshots. */
import type { Rendered } from "@bindings/Rendered";
import { createRoot } from "react-dom/client";
import { artUrl } from "@/art";
import { set } from "@/engine/store";
import { Discord, type DiscordProps, type DiscordTheme } from "@/discord";

const NOW = 1_800_000_000_000;
const empty: Rendered = {
  appId: "", kind: "playing", name: "Example Game", details: null, detailsUrl: null, state: null, stateUrl: null, display: "name",
  large: null, small: null, buttons: [], startMs: null, endMs: null, party: null,
};
const pic = (name: string, text: string | null = null) => ({ src: artUrl(name), text, url: null });
const full: Rendered = {
  ...empty, details: "Ranked: Control Point", state: "In Queue", party: { size: 1, max: 4 }, startMs: NOW - 724_000,
  large: pic("gaming"), small: pic("custom"), buttons: [{ label: "Open website", url: "https://example.com" }, { label: "Join the community", url: "https://example.org" }],
};
const song: Rendered = { ...empty, kind: "listening", name: "Example Radio", details: "Song title", state: "Artist name", large: pic("music", "Album name"), startMs: NOW - 65_000, endMs: NOW + 157_000 };
const cases: Record<string, Omit<DiscordProps, "createdMs" | "theme"> & { createdMs?: number }> = {
  full: { activity: full },
  me: { activity: full, viewer: "me" },
  person: { activity: full, person: true },
  song: { activity: song },
  film: { activity: { ...song, kind: "watching", large: pic("watching", "Season 1, Episode 2"), startMs: null, endMs: null } },
  compete: { activity: { ...full, kind: "competing", party: null, small: null, buttons: [] } },
  countdown: { activity: { ...full, party: null, small: null, endMs: NOW + 1500_000, buttons: [] } },
  bare: { activity: empty, createdMs: NOW - 42_000 },
  broken: { activity: full, dropped: ["large_image", "small_image"] },
  smallOnly: { activity: { ...full, large: null, buttons: [] } },
  long: { activity: { ...full, name: "A very long activity name that Discord cuts off", details: "A first line that keeps going well past the edge of the card", state: "Second line, also much longer than it should be", party: null, buttons: [{ label: "A label of thirty-two characters", url: "https://example.com" }] } },
  arabic: { activity: { ...full, name: "استوديو الحضور", details: "أصمم واجهة جديدة (v2.0) اليوم", state: "سطر ثانٍ طويل جدًا لا يتسع له عرض البطاقة هنا", party: null, buttons: [{ label: "الموقع", url: "https://example.com" }] } },
  emoji: { activity: { ...full, name: "Ночь 🌙 夜", details: "Çalışıyor · Zażółć gęślą jaźń", state: null, party: null, buttons: [] } },
  profile: { activity: full, surface: "profile" },
  list: { activity: full, surface: "list" },
  listDetails: { activity: { ...full, display: "details" }, surface: "list" },
};
const only = new URLSearchParams(location.search).get("theme");
const themes = (only ? [only] : ["dark", "light", "ash", "onyx"]) as DiscordTheme[];
const ground = { dark: "#1a1a1e", light: "#fbfbfb", ash: "#323339", onyx: "#000" };

set({ state: { connection: { type: "connected", user: { id: "1", username: "example", global_name: "Example" } } } } as unknown as Parameters<typeof set>[0]);
document.body.style.margin = "0";
createRoot(document.getElementById("root")!).render(
  themes.map((theme) => (
    <section key={theme} style={{ background: ground[theme], display: "flex", flexWrap: "wrap", gap: 24, padding: 24, alignItems: "flex-start" }}>
      {Object.entries(cases).map(([name, props]) => (
        <div key={name} id={`${theme}-${name}`} style={props.surface === "profile" ? { width: 560 } : undefined}>
          <Discord createdMs={NOW} frozenAt={NOW} theme={theme} {...props} />
        </div>
      ))}
    </section>
  )),
);
