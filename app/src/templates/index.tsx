import { ArrowRightIcon, DownloadSimpleIcon, InfoIcon, MagnifyingGlassIcon, StarIcon } from "@phosphor-icons/react";
import { type KeyboardEvent, useMemo, useState } from "react";
import { ProfilePicture } from "@/art";
import { call, editLibrary, useModel } from "@/engine/store";
import { t } from "@/i18n";
import { cn } from "@/lib/cn";
import { focusSoon } from "@/lib/focus";
import { artOrigin } from "@/lib/motion";
import { openFile } from "@/lib/native";
import { Sample } from "@/studio/sample";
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
  const [adding, setAdding] = useState(false);
  const openTemplate = async (x: Template) => {
    if (adding) return;
    setAdding(true);
    try {
      const source = viewed === x && viewing ? '[role="dialog"] .work-sample'
        : chosen === x && !document.documentElement.hasAttribute("data-flow") ? ".gallery-proof .work-sample"
        : `.gallery [data-row="${CSS.escape(x.id)}"] .shelf-art`;
      await addTemplate(x, true, artOrigin(source));
    } finally {
      setAdding(false);
    }
  };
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

  const groups: Group[] = ["all", ...(favorites.length || group === "favorites" ? (["favorites"] as const) : []), ...CATEGORIES];
  const groupName = (g: Group) => (g === "all" ? t.profiles.all : g === "favorites" ? t.templates.favorites : t.templates.categories[g]);
  return (
    <div className="work-page">
      <PageHeader title={t.templates.title} subtitle={<bdi>{t.templates.subtitle}</bdi>}>
        <div className="relative w-48 max-w-full">
          <MagnifyingGlassIcon className="pointer-events-none absolute start-2 top-1.5 size-4 text-ink-3" />
          <Input type="search" className="ps-8" aria-label={t.common.search} placeholder={t.common.search} value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <Select
          label={t.templates.category}
          value={group}
          onChange={setGroup}
          options={groups.map((value) => ({ value, label: groupName(value) }))}
        />
        <Button onClick={load}>
          <DownloadSimpleIcon />
          {t.templates.import}
        </Button>
      </PageHeader>
      <div className="gallery">
        <div className="min-h-0 overflow-y-auto pb-6">
          {!shown.length && (
            <div role="status" className="work-blank">
              <p>{query ? t.common.nothingFound(query) : t.workshop.emptyTemplates}</p>
              {(query || group !== "all") && <Button onClick={() => { setGroup("all"); setQuery(""); }}>{t.profiles.all}</Button>}
            </div>
          )}
          <p id="template-keys" className="sr-only">
            {t.templates.keys}
          </p>
          <ul onKeyDown={onKey}>
            {shown.map((x) => (
              <li key={x.id} data-row={x.id} className="group relative">
                <button
                  type="button"
                  data-main=""
                  aria-pressed={x === chosen}
                  aria-describedby="template-keys"
                  tabIndex={x === chosen ? 0 : -1}
                  onClick={() => {
                    setId(x.id);
                    if (document.documentElement.hasAttribute("data-flow")) view(x);
                  }}
                  onDoubleClick={() => void openTemplate(x)}
                  data-bar={x === chosen ? "on" : ""}
                  className="gallery-row"
                >
                  <span className="shelf-art">
                    <ProfilePicture icon={x.icon} color={TILES[x.category]} />
                  </span>
                  <span className="min-w-0">
                    <b className="block truncate font-bold text-body"><bdi>{x.name}</bdi></b>
                    <span className="line-clamp-2 text-sm leading-[1.3] text-ink-2"><bdi>{x.description}</bdi></span>
                  </span>
                </button>
                <IconButton
                  label={favorites.includes(x.id) ? t.profiles.unfavoriteOf(x.name) : t.profiles.favoriteOf(x.name)}
                  tabIndex={x === chosen ? 0 : -1}
                  onClick={() => star(x)}
                  className={cn("absolute end-10 top-1/2 -translate-y-1/2", !favorites.includes(x.id) && x !== chosen && "opacity-0 group-hover:opacity-100 focus-visible:opacity-100")}
                >
                  <StarIcon weight={favorites.includes(x.id) ? "fill" : "regular"} />
                </IconButton>
                <IconButton
                  className="absolute end-1.5 top-1/2 -translate-y-1/2 text-act"
                  label={t.templates.use + " · " + x.name}
                  tabIndex={x === chosen ? 0 : -1}
                  idle={adding}
                  onClick={() => void openTemplate(x)}
                >
                  <ArrowRightIcon weight="bold" className="rtl:-scale-x-100" />
                </IconButton>
              </li>
            ))}
          </ul>
        </div>
        {chosen && (
          <aside aria-label={t.templates.preview} className="gallery-proof">
            <div key={chosen.id} className="grid min-h-0 content-start gap-2 overflow-y-auto">
              <Details template={chosen} caption />
            </div>
            <Button variant="primary" size="lg" busy={adding} onClick={() => void openTemplate(chosen)}>
              {t.templates.use} <ArrowRightIcon className="rtl:-scale-x-100" />
            </Button>
          </aside>
        )}
      </div>
      <Dialog
        open={viewing}
        onClose={() => setViewing(false)}
        title={viewed?.name ?? ""}
        description={viewed?.description && <bdi>{viewed.description}</bdi>}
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
                if (viewed) void openTemplate(viewed);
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

function Details({ template: x, caption }: { template: Template; caption?: boolean }) {
  const variables = useModel((m) => m.variables);
  const appId = useModel((m) => m.settings.appId);
  const card = useMemo(() => example(x, variables, appId), [x, variables, appId]);
  return (
    <>
      <Sample activity={card} artwork={x.icon} />
      {caption && (
        <div className="gallery-caption mt-2 grid gap-2">
          <h2 className="text-[24px] leading-tight font-bold wrap-anywhere"><bdi>{x.name}</bdi></h2>
          <p className="text-ink-2"><bdi>{x.description}</bdi></p>
        </div>
      )}
      {x.needs.length > 0 && <p className="flex items-start gap-1.5 text-sm text-ink-2"><InfoIcon aria-hidden size={16} className="mt-px shrink-0" /><bdi>{t.templates.needs(x.needs.map((n) => t.templates.need[n]).join(", "))}</bdi></p>}
      {x.activity.buttons.length > 0 && (
        <dl className="grid gap-1 text-sm">
          {x.activity.buttons.map((b, i) => (
            <div key={i} className="flex min-w-0 gap-2">
              <dt dir="auto" className="max-w-[46%] shrink-0 truncate font-medium">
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
