/**
 * How pages are named. A site without an entry uses its title and the name it gives itself, so
 * an entry is only needed where that is wrong or says too much.
 */

export interface Site {
  /** These hosts and everything below them. */
  hosts: string[];
  website: string;
  /** Other names the site adds to its titles. */
  also?: string[];
  /** Names made from the address instead of the title. `:x` stands for one part of the path. */
  pages?: Record<string, string>;
  /** Paths that are personal, or show what the user typed. Only the website is reported. */
  quiet?: string[];
  /** While this selector matches, the media is an advertisement. */
  advert?: string;
}

export const SITES: Site[] = [
  {
    hosts: ["github.com"],
    website: "GitHub",
    pages: {
      "/:owner/:repo/pull/:number": "Pull request #:number",
      "/:owner/:repo/issues/:number": "Issue #:number",
      "/:owner/:repo/discussions/:number": "Discussion #:number",
      "/:owner/:repo/commit/:id": ":repo",
    },
    quiet: ["/account", "/login", "/new", "/notifications", "/password_reset", "/search", "/sessions", "/settings"],
  },
  {
    hosts: ["music.youtube.com"],
    website: "YouTube Music",
    quiet: ["/history", "/library", "/search"],
    advert: ".ad-showing",
  },
  {
    hosts: ["youtube.com"],
    website: "YouTube",
    quiet: ["/account", "/feed", "/results"],
    advert: ".ad-showing",
  },
  { hosts: ["developer.mozilla.org"], website: "MDN Web Docs", also: ["MDN"], quiet: ["/:locale/search"] },
  { hosts: ["doc.rust-lang.org"], website: "Rust documentation", also: ["Rust"] },
  { hosts: ["docs.python.org"], website: "Python documentation", also: ["Python 3 documentation"] },
  { hosts: ["docs.rs"], website: "Docs.rs", also: ["Rust"] },
  { hosts: ["learn.microsoft.com"], website: "Microsoft Learn", quiet: ["/:locale/search"] },
  { hosts: ["react.dev"], website: "React docs", also: ["React"] },
  { hosts: ["stackoverflow.com"], website: "Stack Overflow", quiet: ["/search", "/users"] },
  { hosts: ["wikipedia.org"], website: "Wikipedia" },
  { hosts: ["codecademy.com"], website: "Codecademy", quiet: ["/login", "/profiles", "/search"] },
  { hosts: ["coursera.org"], website: "Coursera", quiet: ["/account", "/search"] },
  { hosts: ["edx.org"], website: "edX", quiet: ["/search"] },
  { hosts: ["freecodecamp.org"], website: "freeCodeCamp", also: ["freeCodeCamp.org"], quiet: ["/settings"] },
  { hosts: ["khanacademy.org"], website: "Khan Academy", quiet: ["/profile", "/search", "/settings"] },
  { hosts: ["leetcode.com"], website: "LeetCode", quiet: ["/accounts", "/profile"] },
  { hosts: ["udemy.com"], website: "Udemy", quiet: ["/cart", "/courses/search", "/user"] },
];

export interface Facts {
  site: string;
  /** Path and query stay in the page. Only names derived from them leave it. */
  path: string;
  query: string;
  title: string;
  /** What the page calls its site, such as `og:site_name`. */
  name?: string;
}

export const siteEntry = (site: string): Site | undefined =>
  SITES.find((s) => s.hosts.some((h) => site === h || site.endsWith(`.${h}`)));

/** Match the beginning of a path and return the named parts. */
export function matchPath(pattern: string, path: string): Record<string, string> | undefined {
  const [want, have] = [pattern, path].map((p) => p.split("/").filter(Boolean)) as [string[], string[]];
  if (have.length < want.length) return undefined;
  const found: Record<string, string> = {};
  for (const [i, part] of want.entries()) {
    if (part.startsWith(":")) found[part.slice(1)] = have[i] ?? "";
    else if (part !== have[i]) return undefined;
  }
  return found;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const SEARCH = /^(k|keywords?|q|query|s|search|search_?query|search_?term|term|text|wd)$/i;
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;

/** The title without message counters and without the names of the site. */
function trimTitle(title: string, names: string[]): string {
  let text = title.replace(/\s+/g, " ").trim().replace(/^[([]\d+\+?[)\]]\s*/, "");
  const known = names.filter(Boolean).map(escape).join("|");
  const [before, after] = [new RegExp(`^(?:${known})\\s*[-–—|·•:]\\s+`, "i"), new RegExp(`\\s+[-–—|·•:]\\s*(?:${known})$`, "i")];
  for (let old = ""; old !== text; ) {
    old = text;
    text = text.replace(before, "").replace(after, "");
  }
  return names.some((n) => n.toLowerCase() === text.toLowerCase()) ? "" : text;
}

export function describe(facts: Facts): { website: string; page?: string } {
  const entry = siteEntry(facts.site);
  const website = entry?.website ?? (facts.name?.trim() || facts.site);
  if (entry?.quiet?.some((p) => matchPath(p, facts.path))) return { website };

  for (const [pattern, name] of Object.entries(entry?.pages ?? {})) {
    const parts = matchPath(pattern, facts.path);
    if (parts) return { website, page: name.replace(/:(\w+)/g, (_, key: string) => parts[key] ?? "") };
  }

  const page = trimTitle(facts.title, [website, facts.name ?? "", ...(entry?.also ?? []), facts.site, `www.${facts.site}`]);
  // A result page repeats what was typed, and a title with an address belongs to a mailbox or account.
  const typed = [...new URLSearchParams(facts.query)].filter(([key]) => SEARCH.test(key)).map(([, text]) => text.trim().toLowerCase());
  const isPersonal = EMAIL.test(page) || typed.some((text) => text && page.toLowerCase().includes(text));
  return page && !isPersonal ? { website, page } : { website };
}
