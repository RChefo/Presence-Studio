import type { Rendered } from "@bindings/Rendered";
import { useState } from "react";
import { Art, artUrl, drawingOf } from "@/art";
import { Discord } from "@/discord";
import { t } from "@/i18n";

/** An example stays still while the user reads it. All activity geometry belongs to Discord. */
export function Sample({ activity, artwork }: { activity: Rendered; artwork: string }) {
  const [now] = useState(Date.now);
  const src = activity.large?.src;
  const art = drawingOf(src ?? "") ?? drawingOf(artUrl(artwork)) ?? "custom";
  return (
    <div className="work-sample" role="group" aria-label={t.card.label}>
      {/* A square drawing keeps the subject in the frame at this aspect ratio. */}
      <svg className="cut-scene" viewBox="0 0 120 120" preserveAspectRatio="xMidYMid slice" aria-hidden>
        <Art name={art} />
      </svg>
      <div className="relative" dir="ltr">
        <Discord theme={document.documentElement.dataset.theme === "light" ? "light" : "dark"}
          activity={activity} createdMs={activity.startMs ?? now} frozenAt={now} />
      </div>
    </div>
  );
}
