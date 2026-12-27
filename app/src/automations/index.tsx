import type { Action } from "@bindings/Action";
import type { Rule } from "@bindings/Rule";
import { AppWindowIcon, CoffeeIcon, DotsSixVerticalIcon, DotsThreeIcon, type Icon, MoonIcon, PlusIcon, ShuffleIcon } from "@phosphor-icons/react";
import { Fragment, type ReactNode, useState } from "react";
import { ProfilePicture } from "@/art";
import { setDetection } from "@/apps";
import { call, editLibrary, get, useModel } from "@/engine/store";
import { t } from "@/i18n";
import { cn } from "@/lib/cn";
import { heading, keepFocus, neighbour, row } from "@/lib/focus";
import { duration } from "@/lib/time";
import { Button } from "@/ui/button";
import { IconButton } from "@/ui/icon-button";
import { Menu } from "@/ui/menu";
import { AutomaticHeader } from "@/ui/page";
import { moved, useReorder } from "@/ui/reorder";
import { Switch } from "@/ui/switch";
import { liveStatus } from "@/studio/live";
import { attempt, sayUndo } from "@/ui/toast";
import { RuleDialog, newRule } from "./dialog";
import { describe, needsDetection } from "./describe";

export function setRules(rules: Rule[]) {
  const before = get().library.rules;
  editLibrary({ rules });
  return attempt(async () => {
    try {
      editLibrary({ rules: await call("setRules", { rules }) });
    } catch (e) {
      editLibrary({ rules: before });
      throw e;
    }
  });
}

export function Automations() {
  const rules = useModel((m) => m.library.rules);
  const detection = useModel((m) => m.settings.detection.enabled);
  const [editing, setEditing] = useState<Rule | null>(null);
  const blind = !detection && rules.some((r) => r.enabled && (r.conditions.some(needsDetection) || (r.trigger && needsDetection(r.trigger))));
  const ids = rules.map((r) => r.id);
  const reorder = useReorder({ ids, onOrder: (next) => void setRules(next.map((id) => rules.find((r) => r.id === id)!)) });

  return (
    <div className="work-scroll">
      <AutomaticHeader>
        {rules.length > 0 && (
          <Button variant="primary" onClick={() => setEditing(newRule())}>
            <PlusIcon weight="bold" />
            {t.workshop.newSwitch}
          </Button>
        )}
      </AutomaticHeader>
      <div className="work-schedule">
        {rules.length > 0 && <p className="mb-4 text-ink-2">{t.workshop.priority}</p>}
        {blind && (
          <div className="mb-3 flex flex-wrap items-center gap-3 bg-panel px-4 py-2">
            <p className="me-auto">{t.automations.needsDetection}</p>
            <Button variant="primary" onClick={() => setDetection(true)}>
              {t.automations.turnOnDetection}
            </Button>
          </div>
        )}
        {rules.length ? (
          <ol className="divide-y divide-rule">
            {rules.map((r, i) => (
              <li key={r.id} data-row={r.id} className={cn("relative", reorder.dragged === r.id && "z-10")} style={reorder.style(i)}>
                <Row
                  rule={r}
                  grip={reorder.grip(i)}
                  onMove={(by) => void setRules(moved(rules, i, i + by))}
                  onEdit={() => setEditing(r)}
                  onChange={(change) => void setRules(rules.map((x) => (x.id === r.id ? { ...x, ...change } : x)))}
                  onCopy={() => setEditing({ ...r, id: "", name: r.name && t.common.copyOf(r.name) })}
                  onRemove={async () => {
                    const removed = setRules(rules.filter((x) => x.id !== r.id));
                    keepFocus(row(neighbour(ids, r.id)), heading);
                    if (!(await removed)) return;
                    sayUndo(t.automations.deleted, () => {
                      // The others may have changed since.
                      const now = get().library.rules;
                      const at = Math.min(i, now.length);
                      void setRules([...now.slice(0, at), r, ...now.slice(at)]);
                      keepFocus(row(r.id), heading);
                    });
                  }}
                />
              </li>
            ))}
          </ol>
        ) : (
          <div className="work-blank">
            <h2 className="wide text-lg font-bold">{t.automations.emptyTitle}</h2>
            <p className="max-w-[52ch] text-ink-2">{t.automations.emptyText}</p>
            <ul className="mt-2 grid w-full max-w-lg divide-y divide-rule text-start">
              {ideas().map(([label, Icon, rule]) => (
                <li key={label}>
                  <button type="button" onClick={() => setEditing({ ...newRule(), ...rule })} className="flex min-h-14 w-full items-center gap-3 rounded-md px-4 text-start font-semibold hover:bg-key">
                    <Icon aria-hidden className="size-5 text-act" />
                    {label}
                  </button>
                </li>
              ))}
            </ul>
            <Button variant="primary" size="lg" className="mt-2" onClick={() => setEditing(newRule())}>
              <PlusIcon weight="bold" />
              {t.workshop.newSwitch}
            </Button>
          </div>
        )}
      </div>
      {editing && (
        <RuleDialog
          rule={editing}
          onClosed={() => {
            setEditing(null);
            // The first rule replaces the page that offered to make one.
            keepFocus("main li:last-child [data-main]", heading);
          }}
        />
      )}
    </div>
  );
}

/** Starting points. Each one opens the editor, so that nothing is switched on by surprise. */
const ideas = (): [string, Icon, Partial<Rule>][] => {
  const { ideas: i } = t.automations;
  const profiles = get().library.profiles.slice(0, 3).map((p) => p.id);
  return [
    [t.workshop.whileOpen, AppWindowIcon, {}],
    [i.evening, MoonIcon, { conditions: [{ type: "timeBetween", from: 19 * 60, to: 23 * 60, days: 127 }] }],
    [i.rotate, ShuffleIcon, { conditions: [], action: { type: "rotate", profiles, minutes: 15, order: "sequential" } }],
    [i.away, CoffeeIcon, { conditions: [{ type: "idleFor", minutes: 10 }], action: { type: "pause" } }],
  ];
};

/** Part of the text, so that it sits on the same line and breaks with it. */
const Token = ({ children, off }: { children: ReactNode; off?: boolean }) => (
  <span className={cn("inline-flex max-w-full rounded-md bg-key px-2 py-[5px] align-middle leading-[1.3] font-semibold whitespace-normal wrap-anywhere", off && "font-medium text-ink-2")}>{children}</span>
);

function ActionText({ action: a, off }: { action: Action; off?: boolean }) {
  const profiles = useModel((m) => m.library.profiles);
  if (a.type === "restorePrevious") return t.automations.restore;
  if (a.type === "pause") return t.automations.pause;
  const list = (a.type === "activate" ? [a.profile] : a.profiles).map((id) => profiles.find((p) => p.id === id));
  return (
    <>
      {a.type === "activate" ? t.automations.show("") : t.automations.rotate(list.length, duration(a.minutes))}{" "}
      {list.map((p, i) => (
        <Fragment key={p?.id ?? i}>
          <Token off={off}>
            {p ? (
              // The picture sits in the padding, so that no line can end between it and the name.
              <span className="relative min-w-0 ps-[23px]">
                <span className="absolute -start-1 -top-[3px] size-5 overflow-hidden">
                  <ProfilePicture icon={p.icon} color={p.color} />
                </span>
                <bdi>{p.name}</bdi>
              </span>
            ) : (
              t.automations.pickProfile
            )}
          </Token>{" "}
        </Fragment>
      ))}
    </>
  );
}

function Row({ rule: r, grip, onMove, onEdit, onChange, onCopy, onRemove }: {
  rule: Rule;
  grip: ReturnType<ReturnType<typeof useReorder>["grip"]>;
  onMove: (by: number) => void;
  onEdit: () => void;
  onChange: (change: Partial<Rule>) => void;
  onCopy: () => void;
  onRemove: () => void;
}) {
  const applies = useModel((m) => m.state.reason.type === "rule" && m.state.reason.id === r.id);
  const now = useModel((m) => liveStatus(m.state) === "live") && applies;
  useModel((m) => m.library.apps);
  const parts = [...(r.trigger ? [describe(r.trigger)] : []), ...r.conditions.map(describe)];
  const name = r.name || parts.join(", ") || t.automations.always;
  return (
    <div data-bar={now ? "on" : ""} className={cn("flex min-h-20 items-center gap-3 border-s-4 border-transparent bg-room py-3 ps-2 pe-3 hover:bg-panel tight:flex-wrap", now && "border-live")}>
      <button
        type="button"
        aria-label={`${t.profiles.drag}: ${name}`}
        aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
        {...grip}
        onKeyDown={(e) => {
          const by = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
          if (!by || !e.altKey) return;
          e.preventDefault();
          onMove(by);
        }}
        className="grid size-6 shrink-0 touch-none place-items-center text-ink-3 hover:text-ink"
      >
        <DotsSixVerticalIcon weight="bold" />
      </button>
      <button type="button" data-main="" onClick={onEdit} className={cn("me-auto min-w-0 flex-1 rounded-md text-start text-body leading-9 wrap-anywhere", !r.enabled && "text-ink-3")}>
        {r.name && (
          <b className="block font-bold leading-6">
            <bdi>{r.name}</bdi>
          </b>
        )}
        {parts.length ? `${t.automations.when} ` : t.automations.always}
        {parts.map((p, i) => (
          <span key={i}>
            {i > 0 && (r.join === "any" && !(r.trigger && i === 1) ? ` ${t.automations.or} ` : ` ${t.automations.and} `)}
            <Token off={!r.enabled}>{p}</Token>
          </span>
        ))}
        {parts.length ? ", " : " "}
        <ActionText action={r.action} off={!r.enabled} />
      </button>
      {applies && (
        <span className="text-sm font-semibold whitespace-nowrap tight:order-last tight:w-full tight:ps-8">{now ? t.automations.showingNow : t.automations.matchesNow}</span>
      )}
      <Switch aria-label={name} checked={r.enabled} onCheckedChange={(enabled) => onChange({ enabled })} />
      <Menu
        align="end"
        trigger={
          <IconButton label={`${t.common.more} · ${name}`}>
            <DotsThreeIcon weight="bold" />
          </IconButton>
        }
        entries={[
          { label: t.common.edit, onClick: onEdit },
          { label: t.common.duplicate, onClick: onCopy },
          "line",
          { label: t.common.delete, danger: true, onClick: onRemove },
        ]}
      />
    </div>
  );
}
