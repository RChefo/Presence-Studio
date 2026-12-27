/** A piece of a line of release notes. Only text: links, pictures and HTML of the source never get through. */
export type Piece = { type: "text" | "strong" | "code"; text: string };
export type Block =
  | { type: "heading" | "text"; pieces: Piece[] }
  | { type: "list"; items: Piece[][] }
  | { type: "changelog"; url: string };

// Match the original line, before stripping any Markdown or tags. GitHub bolds the label.
const changelog = /^(?:Full Changelog:|\*\*Full Changelog\*\*:|\*\*Full Changelog:\*\*)[ \t]+(https:\/\/github\.com\/[A-Za-z0-9._~%/?#=&+-]+)$/;

function pieces(line: string): Piece[] {
  const plain = line
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, "");
  const out: Piece[] = [];
  for (const part of plain.split(/(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`)/)) {
    if (!part) continue;
    if (/^(\*\*|__).+\1$/.test(part)) out.push({ type: "strong", text: part.slice(2, -2) });
    else if (/^`.+`$/.test(part)) out.push({ type: "code", text: part.slice(1, -1) });
    else out.push({ type: "text", text: part });
  }
  return out;
}

/** The part of Markdown that release notes on GitHub use. */
export function parseNotes(source: string): Block[] {
  const out: Block[] = [];
  let gap = true;
  // Keep a boundary until after matching so removing a comment cannot create a link.
  for (const raw of source.replace(/<!--[\s\S]*?-->/g, "\0").split(/\r?\n/)) {
    const url = changelog.exec(raw.trim())?.[1];
    if (url) {
      out.push({ type: "changelog", url });
      gap = true;
      continue;
    }
    const line = raw.replaceAll("\0", "").trim();
    if (!line || /^([-*_])\1{2,}$/.test(line)) {
      gap = true;
      continue;
    }
    const last = out.at(-1);
    const heading = /^#{1,6}\s+(.*?)\s*#*$/.exec(line);
    const item = /^(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (heading) out.push({ type: "heading", pieces: pieces(heading[1]!) });
    else if (item) {
      if (last?.type === "list") last.items.push(pieces(item[1]!));
      else out.push({ type: "list", items: [pieces(item[1]!)] });
    } else if (last?.type === "list" && !gap) last.items.at(-1)!.push(...pieces(` ${line}`));
    else if (last?.type === "text" && !gap) last.pieces.push(...pieces(` ${line}`));
    else out.push({ type: "text", pieces: pieces(line) });
    gap = false;
  }
  return out;
}
