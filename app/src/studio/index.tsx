import { useEffect, useRef } from "react";
import { currentDraft, edit, redo, undo, useDraft } from "@/engine/draft";
import { get, go } from "@/engine/store";
import { t } from "@/i18n";
import { keepFocus } from "@/lib/focus";
import { newProfile } from "@/profiles/new";
import { Button } from "@/ui/button";
import { saveDraft } from "./actions";
import { Editor } from "./editor";
import { blocks } from "./issues";
import { ProfileKeys, quickOrder } from "./keys";
import { DraftMonitor, GoLive, LiveMonitor } from "./monitors";
import { usePreview } from "./preview";

export function Studio() {
  const draft = useDraft();
  const preview = usePreview(draft);
  const wrong = preview?.issues.find(blocks)?.field ?? null;
  /** Shows a field of the editor, wherever it is. The editor sets it. */
  const show = useRef<((field: string) => void) | null>(null);
  useStudioKeys();

  return (
    <div className="relative grid h-full grid-cols-[minmax(0,1fr)] grid-rows-[auto_auto_minmax(0,1fr)] flow:block flow:overflow-y-auto">
      <h1 tabIndex={-1} className="sr-only">
        {t.nav.studio}
      </h1>
      <div className="stage grid grid-cols-[minmax(0,1fr)_116px_minmax(0,1fr)] gap-3 px-4 pt-4 pb-3 narrow:grid-cols-[minmax(0,1fr)_104px_minmax(0,1fr)] narrow:gap-2 tight:grid-cols-1 short:pt-3 short:pb-2">
        {draft ? (
          <>
            <DraftMonitor draft={draft} preview={preview} />
            <GoLive draft={draft} wrong={wrong} onFix={() => wrong && show.current?.(wrong)} />
          </>
        ) : (
          <NoProfiles />
        )}
        <LiveMonitor />
      </div>
      {draft && <ProfileKeys editing={draft.profile.id} dirty={draft.dirty} />}
      {draft && <Editor key={draft.profile.id} draft={draft} preview={preview} show={show} />}
    </div>
  );
}

function NoProfiles() {
  return (
    <div className="col-span-2 grid content-center justify-items-start gap-2 pe-8 tight:col-span-1 tight:pe-0">
      <h2 className="wide text-lg font-bold">{t.studio.noDraftTitle}</h2>
      <p className="text-ink-2">{t.studio.noDraftText}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button variant="primary" size="lg" onClick={() => go("templates")}>
          {t.studio.fromTemplate}
        </Button>
        <Button size="lg" onClick={() => void newProfile()}>
          {t.studio.emptyProfile}
        </Button>
      </div>
    </div>
  );
}

function useStudioKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || document.querySelector("[role=dialog], [role=alertdialog]")) return;
      const id = currentDraft()?.profile.id;
      if (!id) return;
      const key = e.key.toLowerCase();
      if (key === "z" && !e.shiftKey) undo(id);
      else if (key === "y" || (key === "z" && e.shiftKey)) redo(id);
      else if (key === "s") void saveDraft(id);
      // The same as a press on Go live, or on what keeps the draft from going live.
      else if (key === "enter") (document.getElementById("go-live-reason") ?? document.getElementById("go-live"))?.click();
      else if (/^[1-9]$/.test(key)) {
        const p = quickOrder(get().library.profiles)[Number(key) - 1];
        if (p) edit(p.id);
      } else return;
      e.preventDefault();
      // A step back can remove the field that was in use.
      keepFocus("#draft-more");
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
}
