import type { Activity } from "@bindings/Activity";
import type { Issue } from "@bindings/Issue";
import type { Preview } from "@bindings/Preview";
import type { Rendered } from "@bindings/Rendered";
import type { Settings } from "@bindings/Settings";
import type { Var } from "@bindings/Var";
import { useEffect, useLayoutEffect, useState } from "react";
import type { Draft } from "@/engine/draft";
import { call, useModel } from "@/engine/store";
import { splitLiveText } from "@/lib/live-text";

// A template example is paint only. It has no validation result and cannot enable publishing.
export interface CardFrame {
  id: string;
  rendered: Rendered;
  frozenAt?: number;
}

let incoming: CardFrame | null = null;

export function holdTemplate(id: string, rendered: Rendered) {
  incoming = { id, rendered, frozenAt: Date.now() };
}

export function useTemplateFrame(id?: string) {
  const [frame] = useState(() => incoming?.id === id ? incoming : null);
  // Consume after commit so Strict Mode and suspended renders see the same card.
  useLayoutEffect(() => {
    if (incoming === frame) incoming = null;
  }, [frame]);
  return frame?.id === id ? frame : null;
}

export interface DraftPreview extends Preview {
  /** Set when timers stand still because the draft is not live. */
  frozenAt?: number;
}

const CHANGING = /\{(time|elapsed|remaining|date|weekday)\b/;

/** Variables that leave a gap. One with a text of its own, or a general one, for this case does not. */
export function gaps(activity: Activity, missing: Var[], fallbacks: Settings["fallbacks"]): Var[] {
  if (!missing.length) return [];
  const bare = new Set<Var>();
  for (const text of [activity.name, activity.details, activity.state, activity.large.text, activity.small.text]) {
    for (const part of splitLiveText(text)) {
      if (typeof part !== "string" && part.fallback === undefined) bare.add(part.name);
    }
  }
  return missing.filter((name) => fallbacks[name] == null && bare.has(name));
}

/** A new button is empty until it is filled in. The engine leaves it out, so it is no mistake. */
export function real(issue: Issue, { buttons }: Activity) {
  const b = buttons[Number(/^buttons\.(\d+)/.exec(issue.field)?.[1])];
  return !b || !!(b.label.trim() || b.url.trim());
}

/** The draft as the engine would send it now. */
export function usePreview(draft: Draft | null): DraftPreview | null {
  return usePreviewResult(draft).preview;
}

export function usePreviewResult(draft: Draft | null) {
  const [attempt, setAttempt] = useState(0);
  const [failedId, setFailedId] = useState<string | null>(null);
  const live = useModel((m) => m.state.profile);
  const since = useModel((m) => m.state.sinceMs);
  const values = useModel((m) => m.state.values);
  const settings = useModel((m) => m.settings);
  const [preview, setPreview] = useState<(DraftPreview & { id: string }) | null>(null);
  const activity = draft?.activity;
  const profile = draft?.profile;
  const minute = useMinute(!!activity && CHANGING.test(JSON.stringify(activity)));

  useEffect(() => {
    if (!activity || !profile) return setPreview(null);
    let on = true;
    call("render", { activity, profile: profile.id, subject: profile.subject }).then(
      (p) => {
        const waits = activity.timer.type === "elapsed" || activity.timer.type === "countdown";
        if (!on) return;
        const issues = p.issues.filter((i) => real(i, activity));
        setFailedId(null);
        setPreview({ ...p, issues, missing: gaps(activity, p.missing, settings.fallbacks), id: profile.id, frozenAt: waits && live !== profile.id ? Date.now() : undefined });
      },
      () => {
        if (!on) return;
        setPreview(null);
        setFailedId(profile.id);
      },
    );
    return () => void (on = false);
  }, [activity, profile, live, since, values, settings, minute, attempt]);

  // The last frame is paint only. Only the matching result may validate, enable publish or receive clicks.
  return {
    preview: preview && preview.id === profile?.id ? preview : null,
    previous: preview && preview.id !== profile?.id ? preview : null,
    firstRender: !preview && !failedId && attempt === 0,
    failed: failedId === profile?.id,
    retry: () => { setFailedId(null); setAttempt((n) => n + 1); },
  };
}

function useMinute(on: boolean) {
  const [minute, setMinute] = useState(0);
  useEffect(() => {
    if (!on) return;
    let timer: number | undefined;
    const hidden = () => document.hidden || document.documentElement.hasAttribute("data-hidden");
    const schedule = () => {
      clearTimeout(timer);
      if (!hidden()) timer = window.setTimeout(refresh, 60_005 - Date.now() % 60_000);
    };
    const refresh = () => {
      if (!hidden()) setMinute(Math.floor(Date.now() / 60_000));
      schedule();
    };
    schedule();
    document.addEventListener("visibilitychange", refresh);
    const visibility = new MutationObserver(refresh);
    visibility.observe(document.documentElement, { attributes: true, attributeFilter: ["data-hidden"] });
    return () => {
      clearTimeout(timer);
      visibility.disconnect();
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [on]);
  return minute;
}
