import { DownloadSimpleIcon, MagnifyingGlassIcon, StarIcon } from "@phosphor-icons/react";
import { type KeyboardEvent, useMemo, useState } from "react";
import { ProfilePicture } from "@/art";
import { call, editLibrary, useModel } from "@/engine/store";
import { t } from "@/i18n";
import { cn } from "@/lib/cn";
import { focusSoon } from "@/lib/focus";
import { openFile } from "@/lib/native";
import { PresenceCard } from "@/studio/card";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { IconButton } from "@/ui/icon-button";
import { Hint, Input } from "@/ui/input";
import { PageHeader } from "@/ui/page";
import { Select } from "@/ui/select";
import { attempt, fail } from "@/ui/toast";
import { addTemplate, example } from "./apply";
import { catalogue } from "./catalogue";
import { CATEGORIES, type Category, TILES, type Template, readTemplate } from "./format";

type Group = Category | "all" | "favorites";

export function Templates() {
  const favorites = useModel((m) => m.library.favoriteTemplates);
  const [group, setGroup] = useState<Group>("all");
  const [query, setQuery] = useState("");
  const [id, setId] = useState(catalogue.find((x) => x.id === "coding")?.id);
  /** Shown in a dialog: an imported one, or the chosen one where there is no room beside the list. */
  const [viewed, setViewed] = useState<Template | null>(null);
  const [viewing, setViewing] = useState(false);
  const view = (x: Template) => {
    setViewed(x);
    setViewing(true);
  };
  const shown = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    return catalogue
      .filter((x) => group === "all" || (group === "favorites" ? favorites.includes(x.id) : x.category === group))
      .filter((x) => !q || [x.name, x.description, ...x.tags].some((s) => s.toLocaleLowerCase().includes(q)))
      .sort((a, b) => CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category));
  }, [group, query, favorites]);
  const chosen = shown.find((x) => x.id === id) ?? shown[0];

  const star = (x: Template) => {
    const ids = favorites.includes(x.id) ? favorites.filter((f) => f !== x.id) : [...favorites, x.id];
    editLibrary({ favoriteTemplates: ids });
    void attempt(() => call("setFavoriteTemplates", { ids }));
  };
  const load = async () => {
    let text: string | null = null;
    try {
      text = await openFile(t.templates.import);
    } catch (e) {
      fail(e, t.templates.refused);
    }
    if (text === null) return;
    let file: unknown;
    try {
      file = JSON.parse(text);
    } catch (e) {
      return fail(e, t.templates.refused, t.templates.notTemplate);
    }
    const read = readTemplate(file);
    if (read.ok) view(read.template);
    else fail(new Error(read.problem), t.templates.refused, read.problem);
  };
  // One stop for the Tab key, and the arrow keys inside, so that nobody has to pass the whole list.
  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    const at = shown.indexOf(chosen!);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: shown.length - 1 }[e.key];
    const next = to === undefined ? undefined : shown[to];
    if (to === undefined || e.altKey || e.ctrlKey) return;
    e.preventDefault();
    if (!next) return;
    setId(next.id);
    focusSoon(`[data-row="${next.id}"] [data-main]`);
  };

  const groups: Group[] = ["all", ...(favorites.length ? (["favorites"] as const) : []), ...CATEGORIES];
  const groupName = (g: Group) => (g === "all" ? t.profiles.all : g === "favorites" ? t.templates.favorites : t.templates.categories[g]);
  return (
    <div className="grid h-full grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] flow:block flow:overflow-y-auto">
      <PageHeader title={t.templates.title} subtitle={t.templates.subtitle}>
        <div className="relative w-56">
          <MagnifyingGlassIcon className="pointer-events-none absolute start-2 top-1.5 size-4 text-ink-3" />
          <Input type="search" className="ps-8" aria-label={t.common.search} placeholder={t.common.search} value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <Select
          label={t.templates.category}
          value={group}
          onChange={setGroup}
          options={groups.map((value) => ({ value, label: groupName(value) }))}
          className="hidden tight:inline-flex"
        />
        <Button onClick={load}>
          <DownloadSimpleIcon />
          {t.templates.import}
        </Button>
      </PageHeader>
      <div className="stage grid min-h-0 grid-cols-[148px_minmax(0,1fr)_minmax(300px,380px)] narrow:grid-cols-[124px_minmax(0,1fr)_272px] tight:grid-cols-1">
        <nav aria-label={t.templates.category} className="overflow-y-auto px-3 pb-4 narrow:pe-1 tight:hidden">
          {groups.map((g) => (
            <button
              key={g}
              type="button"
              aria-current={g === group || undefined}
              onClick={() => setGroup(g)}
              className="block w-full rounded-md px-3 py-1 text-start narrow:px-2 text-sm font-medium text-ink-2 hover:bg-key hover:text-ink aria-[current]:bg-key aria-[current]:font-semibold aria-[current]:text-ink"
            >
              {groupName(g)}
            </button>
          ))}
        </nav>
        <div className="min-h-0 overflow-y-auto pb-6">
          {!shown.length && <p className="px-3 py-2 text-ink-2">{t.common.nothingFound(query)}</p>}
          <p id="template-keys" className="sr-only">
            {t.templates.keys}
          </p>
          <ul onKeyDown={onKey}>
            {shown.map((x, i) => (
              <li key={x.id} data-row={x.id} className={cn("group relative", i % 2 === 0 && "bg-panel")}>
                <button
                  type="button"
                  data-main=""
                  aria-pressed={x === chosen}
                  aria-describedby="template-keys"
                  tabIndex={x === chosen ? 0 : -1}
                  onClick={() => {
                    setId(x.id);
                    if (document.documentElement.hasAttribute("data-tight")) view(x);
                  }}
                  onDoubleClick={() => void addTemplate(x)}
                  data-bar={x === chosen ? "on" : ""}
                  className="grid w-full grid-cols-[40px_minmax(0,1fr)] items-center gap-3 border-s-4 border-transparent py-2 ps-2 pe-10 text-start hover:bg-key focus-visible:-outline-offset-2 aria-pressed:border-ink aria-pressed:bg-key"
                >
                  <span className="size-10 overflow-hidden">
                    <ProfilePicture icon={x.icon} color={TILES[x.category]} />
                  </span>
                  <span className="min-w-0">
                    <b className="block font-semibold">{x.name}</b>
                    <span className="line-clamp-2 text-sm leading-[1.3] text-ink-2">{x.description}</span>
                  </span>
                </button>
                <IconButton
                  label={favorites.includes(x.id) ? t.profiles.unfavoriteOf(x.name) : t.profiles.favoriteOf(x.name)}
                  tabIndex={x === chosen ? 0 : -1}
                  onClick={() => star(x)}
                  className={cn("absolute end-2 top-3.5", !favorites.includes(x.id) && x !== chosen && "opacity-0 group-hover:opacity-100 focus-visible:opacity-100")}
                >
                  <StarIcon weight={favorites.includes(x.id) ? "fill" : "regular"} />
                </IconButton>
              </li>
            ))}
          </ul>
        </div>
        {chosen && (
          <aside aria-label={t.templates.preview} className="flex min-h-0 flex-col gap-4 overflow-y-auto px-5 pb-6 narrow:px-4 tight:hidden">
            <Details template={chosen} />
            <Button variant="primary" size="lg" onClick={() => void addTemplate(chosen)}>
              {t.templates.use}
            </Button>
            <Hint>{t.templates.checked}</Hint>
          </aside>
        )}
      </div>
      <Dialog
        open={viewing}
        onClose={() => setViewing(false)}
        title={viewed?.name ?? ""}
        description={viewed?.description}
        footer={
          <>
            <Button variant="quiet" onClick={() => setViewing(false)}>
              {t.common.cancel}
            </Button>
            <Button
              variant="primary"
              data-first=""
              onClick={() => {
                setViewing(false);
                if (viewed) void addTemplate(viewed);
              }}
            >
              {t.templates.use}
            </Button>
          </>
        }
      >
        {viewed && (
          <div className="grid gap-4">
            <Details template={viewed} />
            <Hint>{t.templates.checked}</Hint>
          </div>
        )}
      </Dialog>
    </div>
  );
}

function Details({ template: x }: { template: Template }) {
  const variables = useModel((m) => m.variables);
  const appId = useModel((m) => m.settings.appId);
  const card = useMemo(() => example(x, variables, appId), [x, variables, appId]);
  return (
    <>
      <div className="bg-glass px-4 pt-3 pb-4" data-surface="">
        <PresenceCard activity={card} frozenAt={useMemo(() => Date.now(), [x])} />
      </div>
      {x.needs.length > 0 && <p className="text-sm text-ink-2">{t.templates.needs(x.needs.map((n) => t.templates.need[n]).join(", "))}</p>}
      {x.activity.buttons.length > 0 && (
        <dl className="grid gap-1 text-sm">
          {x.activity.buttons.map((b) => (
            <div key={b.url} className="flex gap-2">
              <dt dir="auto" className="shrink-0 font-medium">
                {b.label}
              </dt>
              <dd className="truncate text-ink-2">{b.url}</dd>
            </div>
          ))}
        </dl>
      )}
      {x.author && x.author !== t.app && <p className="text-sm text-ink-2">{t.templates.by(x.author)}</p>}
    </>
  );
}
