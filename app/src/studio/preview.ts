import type { Activity } from "@bindings/Activity";
import type { Issue } from "@bindings/Issue";
import type { Preview } from "@bindings/Preview";
import type { Settings } from "@bindings/Settings";
import type { Var } from "@bindings/Var";
import { useEffect, useState } from "react";
import type { Draft } from "@/engine/draft";
import { call, useModel } from "@/engine/store";

export interface DraftPreview extends Preview {
  /** Set when timers stand still because the draft is not live. */
  frozenAt?: number;
}

const CHANGING = /\{(time|elapsed|remaining|date|weekday)\b/;

/** Variables that leave a gap. One with a text of its own, or a general one, for this case does not. */
export function gaps(activity: Activity, missing: Var[], fallbacks: Settings["fallbacks"]): Var[] {
  const all = JSON.stringify(activity);
  return missing.filter((name) => !fallbacks[name] && all.includes(`{${name}}`));
}

/** A new button is empty until it is filled in. The engine leaves it out, so it is no mistake. */
export function real(issue: Issue, { buttons }: Activity) {
  const b = buttons[Number(/^buttons\.(\d+)/.exec(issue.field)?.[1])];
  return !b || !!(b.label.trim() || b.url.trim());
}

/** The draft as the engine would send it now. */
export function usePreview(draft: Draft | null): DraftPreview | null {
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
        setPreview({ ...p, issues, missing: gaps(activity, p.missing, settings.fallbacks), id: profile.id, frozenAt: waits && live !== profile.id ? Date.now() : undefined });
      },
      () => {},
    );
    return () => void (on = false);
  }, [activity, profile, live, since, values, settings, minute]);

  // Never show one profile under the name of another.
  return preview && preview.id === profile?.id ? preview : null;
}

function useMinute(on: boolean) {
  const [minute, setMinute] = useState(0);
  useEffect(() => {
    if (!on) return;
    const timer = setInterval(() => setMinute(Math.floor(Date.now() / 60_000)), 5_000);
    return () => clearInterval(timer);
  }, [on]);
  return minute;
}
