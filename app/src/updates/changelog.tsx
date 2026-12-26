import { memo } from "react";
import { t } from "@/i18n";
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
export const Changelog = memo(function Changelog({ notes }: { notes: string }) {
  const blocks = parseNotes(notes).filter((block) => block.type === "list" ? block.items.some(hasText) : hasText(block.pieces));
  return (
    <div data-selectable="" className="grid min-w-0 gap-2 text-md leading-relaxed wrap-anywhere">
      {!blocks.length && <p className="text-ink-2">{t.settings.updates.noNotes}</p>}
      {blocks.map((block, i) => {
        if (block.type === "list") {
          return (
            <ul key={i} dir="auto" className="grid list-disc gap-1 ps-5 marker:text-ink-2">
              {block.items.map((line, j) => hasText(line) && <li key={j}>{inline(line)}</li>)}
            </ul>
          );
        }
        if (block.type === "heading") {
          return <h3 key={i} dir="auto" className="mt-2 font-bold first:mt-0 [h3+&]:-mt-1">{inline(block.pieces)}</h3>;
        }
        return <p key={i} dir="auto">{inline(block.pieces)}</p>;
      })}
    </div>
  );
});
