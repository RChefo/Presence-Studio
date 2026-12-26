/** Host names, and which of them may be reported. */

/** Titles on these sites are messages, names of people or passwords, so they are never read. */
const PRIVATE = [
  "app.element.io",
  "app.slack.com",
  "chat.google.com",
  "discord.com",
  "keep.google.com",
  "mail.google.com",
  "mail.proton.me",
  "mail.yahoo.com",
  "messages.google.com",
  "messenger.com",
  "my.1password.com",
  "outlook.com",
  "outlook.live.com",
  "outlook.office.com",
  "outlook.office365.com",
  "teams.live.com",
  "teams.microsoft.com",
  "vault.bitwarden.com",
  "web.telegram.org",
  "web.whatsapp.com",
];

/** The site is the host without `www.`. Other kinds of pages, such as files, have none. */
export function siteOf(url: string | undefined): string | undefined {
  if (!url || !URL.canParse(url)) return undefined;
  const { protocol, hostname } = new URL(url);
  if (protocol !== "https:" && protocol !== "http:") return undefined;
  const site = hostname.replace(/\.$/, "").replace(/^www\.(?=.+\.)/, "");
  return /^[a-z0-9.-]+$/.test(site) ? site : undefined;
}

export const isPrivate = (site: string): boolean => isListed(site, PRIVATE);

/** The rule of the engine: the host is an entry of the list, or below one. */
export function isListed(site: string, list: readonly string[]): boolean {
  return list.some((entry) => site === entry || site.endsWith(`.${entry}`));
}

/** Whether the application accepts reports about a site: the closest entry of both lists decides. */
export function isAllowed(site: string, { sites, sitesOff }: { sites: readonly string[]; sitesOff: readonly string[] }): boolean {
  const closest = (list: readonly string[]) => Math.max(0, ...list.filter((e) => isListed(site, [e])).map((e) => e.length));
  return closest(sites) > closest(sitesOff);
}

/** Exactly this host, so that switching on one site never includes another. */
export function patternsOf(site: string): string[] {
  const isName = site.includes(".") && !/^[\d.]+$/.test(site);
  return isName ? [`*://${site}/*`, `*://www.${site}/*`] : [`*://${site}/*`];
}

/** The site behind a pattern of `patternsOf`. */
export function siteOfPattern(pattern: string): string | undefined {
  const host = /^\*:\/\/([^/*]+)\/\*$/.exec(pattern)?.[1];
  return host && siteOf(`https://${host}/`);
}
