import type { Rendered } from "@bindings/Rendered";
import { ArrowSquareOutIcon } from "@phosphor-icons/react";
import { memo } from "react";
import { Sample } from "@/studio/sample";
import { t } from "@/i18n";
import { openLink } from "@/lib/native";
import { type Piece, parseNotes } from "./notes";

function inline(line: Piece[]) {
  return line.map(({ type, text }, i) => {
    if (type === "strong") return <strong key={i}>{text}</strong>;
    if (type === "code") return <code key={i} dir="ltr" className="rounded-sm bg-well px-1 text-sm">{text}</code>;
    return text;
  });
}

const hasText = (line: Piece[]) => line.some((piece) => piece.text.trim());

// Download progress changes much more often than the notes.
export const Changelog = memo(function Changelog({ notes, activity }: { notes: string; activity?: Rendered }) {
  const blocks = parseNotes(notes).filter((block) =>
    block.type === "changelog" || (block.type === "list" ? block.items.some(hasText) : hasText(block.pieces)));
  return (
    <div data-selectable="" className="grid min-w-0 gap-2 text-md leading-relaxed wrap-anywhere">
      {activity && <Sample activity={activity} artwork="custom" />}
      {!blocks.length && <p className="text-ink-2">{t.settings.updates.noNotes}</p>}
      {blocks.map((block, i) => {
        if (block.type === "changelog") {
          return (
            <a key={i} href={block.url} className="inline-flex min-h-8 items-center gap-1.5 justify-self-start text-sm font-semibold text-act underline underline-offset-2"
              onClick={(event) => { event.preventDefault(); openLink(block.url); }}>
              {t.settings.updates.fullChangelog}
              <ArrowSquareOutIcon aria-hidden size={14} />
            </a>
          );
        }
        if (block.type === "list") {
          return (
            <ul key={i} dir="auto" className="grid list-disc gap-1.5 ps-5 marker:text-act">
              {block.items.map((line, j) => hasText(line) && <li key={j}>{inline(line)}</li>)}
            </ul>
          );
        }
        if (block.type === "heading") {
          return <h3 key={i} dir="auto" className="mt-4 text-lg font-bold first:mt-0 [h3+&]:-mt-1">{inline(block.pieces)}</h3>;
        }
        return <p key={i} dir="auto">{inline(block.pieces)}</p>;
      })}
    </div>
  );
});
