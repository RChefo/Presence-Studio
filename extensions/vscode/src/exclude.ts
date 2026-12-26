export interface Place {
  names: readonly string[];
  paths: readonly string[];
}

const slashes = (path: string) => path.replace(/\\/g, "/").replace(/(?<=.)\/+$/, "");

function pattern(rule: string): RegExp {
  const parts = rule.split(/(\*+)/).map((part) => {
    if (part.startsWith("**")) return ".*";
    return part === "*" ? "[^/]*" : part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  });
  // A name matches as a whole, a path also matches everything below it.
  return new RegExp(`^${parts.join("")}${rule.includes("/") ? "(?:/.*)?" : ""}$`, "i");
}

/**
 * Whether the user keeps this place private. A rule with a slash, or `~`, is a path; any other
 * rule is the name of a folder or workspace. Case never matters: excluding too much is safer
 * than excluding too little.
 */
export function isExcluded(rules: readonly unknown[], place: Place, home: string): boolean {
  return rules.some((entry) => {
    if (typeof entry !== "string" || !entry.trim()) return false;
    const rule = slashes(entry.trim()).replace(/^~(?=\/|$)/, slashes(home));
    const matches = pattern(rule);
    return (rule.includes("/") ? place.paths.map(slashes) : place.names).some((text) => matches.test(text));
  });
}
