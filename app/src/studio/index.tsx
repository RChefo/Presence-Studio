import "./cutout.css";
import { useEffect, useRef, useState } from "react";
import { artUrl } from "@/art";
import { Scene } from "@/art/scenes";
import { currentDraft, edit, redo, undo, useDraft } from "@/engine/draft";
import { get, go } from "@/engine/store";
import { t } from "@/i18n";
import { keepFocus } from "@/lib/focus";
import { newProfile } from "@/profiles/new";
import { Button } from "@/ui/button";
import { saveDraft } from "./actions";
import type { PictureDrop } from "./computer";
import { Desk } from "./desk";
import { historyFeedback } from "./feedback";
import { controlId } from "./issues";
import { quickOrder } from "./keys";
import { Stage } from "./stage";
import { usePreviewResult, useTemplateFrame } from "./preview";

export function Studio() {
  const draft = useDraft();
  const template = useTemplateFrame(draft?.profile.id);
  const { preview, previous, firstRender, failed, retry } = usePreviewResult(draft);
  const held = firstRender ? template : previous;
  const [active, setActive] = useState<string | null>(null);
  const show = useRef<((field: string, item?: PictureDrop) => void) | null>(null);
  useStudioKeys();

  return (
    <div className="cut-work">
      <h1 tabIndex={-1} className="sr-only" data-template-entry={template ? "" : undefined}>{t.nav.studio}</h1>
      {draft ? (
        <div className="cut-layout">
          <Stage draft={draft} preview={preview} previous={held} failed={failed} retry={retry} active={active} show={(field, item) => {
            show.current?.(field, item);
            if (item) return;
            if (field === "large.src" || field === "small.src") {
              requestAnimationFrame(() => document.getElementById(controlId(field))?.click());
            }
          }} />
          <Desk key={draft.profile.id} draft={draft} preview={preview} show={show} onActive={setActive} />
        </div>
      ) : (
        <section className="cut-start">
          <div className="relative overflow-hidden"><Scene src={artUrl("gaming")} /></div>
          <div className="grid justify-items-center gap-2 px-5 py-6 text-center">
            <h2 className="text-[clamp(23px,3.3cqw,40px)] leading-tight font-extrabold">{t.cutout.welcome}</h2>
            <p className="text-body text-ink-2">{t.studio.noDraftText}</p>
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              <Button variant="primary" size="lg" onClick={() => go("templates")}>{t.studio.fromTemplate}</Button>
              <Button size="lg" onClick={() => void newProfile()}>{t.studio.emptyProfile}</Button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

function useStudioKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || document.querySelector("[role=dialog], [role=alertdialog]")) return;
      const draft = currentDraft();
      if (!draft) return;
      const id = draft.profile.id;
      const key = e.key.toLowerCase();
      const { state } = get();
      const active = state.profile === id && state.rendered && !state.private && !state.paused;
      if (key === "z" && !e.shiftKey) {
        if (draft.canUndo) historyFeedback("undo");
        undo(id);
      } else if (key === "y" || (key === "z" && e.shiftKey)) {
        if (draft.canRedo) historyFeedback("redo");
        redo(id);
      } else if (key === "s" && !active) void saveDraft(id);
      // Save updates a live profile. Both shortcuts need the same validation as the primary action.
      else if (key === "enter" || key === "s") (document.getElementById("go-live-reason") ?? document.getElementById("go-live"))?.click();
      else if (/^[1-9]$/.test(key)) {
        const p = quickOrder(get().library.profiles)[Number(key) - 1];
        if (p) {
          edit(p.id);
          keepFocus("#edit-name", "#draft-more");
        }
      } else return;
      e.preventDefault();
      // A step back can remove the field that was in use.
      keepFocus("#draft-more");
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
}
