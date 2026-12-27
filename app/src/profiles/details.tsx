import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import type { Profile } from "@bindings/Profile";
import type { Rendered } from "@bindings/Rendered";
import { useEffect, useState, useSyncExternalStore } from "react";
import { COLORS, GLYPHS, ProfilePicture, drawings } from "@/art";
import { Sample } from "@/studio/sample";
import { call, useModel } from "@/engine/store";
import { t } from "@/i18n";
import { cn } from "@/lib/cn";
import { changeProfile } from "@/studio/actions";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { Field, Input } from "@/ui/input";
import { ShortcutInput } from "@/ui/shortcut-input";

let openId: string | null = null;
const listeners = new Set<() => void>();
export function openDetails(id: string | null) {
  openId = id;
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** Name, picture, category and shortcut of a profile. Mounted once for the whole app. */
export function ProfileDetails() {
  const id = useSyncExternalStore(subscribe, () => openId);
  const profile = useModel((m) => m.library.profiles.find((p) => p.id === id));
  return profile ? <Form key={profile.id} profile={profile} /> : null;
}

const pick = "size-9 overflow-hidden rounded-sm outline-offset-2 hover:outline-2 hover:outline-edge aria-checked:outline-2 aria-checked:outline-ink";

function Form({ profile }: { profile: Profile }) {
  const [open, setOpen] = useState(true);
  const [start] = useState(profile);
  const [p, setP] = useState(profile);
  const [busy, setBusy] = useState(false);
  const profiles = useModel((m) => m.library.profiles);
  const failed = useModel((m) => m.state.failedShortcuts.includes(profile.id));
  const draft = useModel((m) => m.library.drafts[profile.id]);
  const background = useModel((m) => m.settings.startup.background);
  const categories = [...new Set(profiles.map((x) => x.category).filter(Boolean))].sort();
  const twin = profiles.find((x) => x.id !== p.id && p.shortcut && x.shortcut === p.shortcut);
  const edit = (change: Partial<Profile>) => setP({ ...p, ...change });
  const save = async () => {
    if (!p.name.trim() || twin) return;
    setBusy(true);
    const { name, icon, color, category, shortcut, subject } = p;
    if (await changeProfile(profile, { name: name.trim(), icon, color, category: category.trim(), shortcut, subject: subject.trim() })) setOpen(false);
    setBusy(false);
  };
  const glyph = p.icon in GLYPHS;
  const asks = !!start.subject || JSON.stringify(draft ?? profile.activity).includes("{activity");
  return (
    <Dialog
      open={open}
      onClose={() => setOpen(false)}
      onClosed={() => openDetails(null)}
      dirty={JSON.stringify(p) !== JSON.stringify(start)}
      title={t.workshop.details}
      className="max-w-[896px]"
      footer={
        <>
          <Button variant="quiet" onClick={() => setOpen(false)}>
            {t.common.cancel}
          </Button>
          <Button variant="primary" busy={busy} disabled={!p.name.trim() || !!twin} type="submit" form="profile-form">
            {t.common.save}
          </Button>
        </>
      }
    >
      <div className="profile-details">
      <form
        id="profile-form"
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="grid grid-cols-[72px_minmax(0,1fr)] gap-4">
          <span className="size-18 overflow-hidden rounded-lg">
            <ProfilePicture icon={p.icon} color={p.color} />
          </span>
          <div className="grid content-start gap-3">
            <Field label={t.profiles.name} htmlFor="profile-name" hint={t.workshop.nameHint}>
              <Input id="profile-name" dir="auto" maxLength={64} value={p.name} onChange={(e) => edit({ name: e.target.value })} />
            </Field>
          </div>
        </div>
        <Field label={t.profiles.icon} hint={t.workshop.iconHint}>
          <RadioGroup aria-label={t.profiles.icon} value={p.icon} onValueChange={(icon) => edit({ icon: String(icon) })} className="flex flex-wrap gap-2 p-0.5">
            {[...drawings, ...Object.keys(GLYPHS)].map((name) => (
              <Radio.Root key={name} value={name} aria-label={name} data-swatch="" className={pick}>
                <ProfilePicture icon={name} color={p.color} />
              </Radio.Root>
            ))}
          </RadioGroup>
        </Field>
        {glyph && (
          <RadioGroup aria-label={t.profiles.color} value={p.color} onValueChange={(color) => edit({ color: String(color) })} className="flex flex-wrap gap-2 p-0.5">
            {Object.entries(COLORS).map(([name, [tile]]) => (
              <Radio.Root key={name} value={name} aria-label={name} data-swatch="" className={cn(pick, "size-7")} style={{ background: tile }} />
            ))}
          </RadioGroup>
        )}
        <div className="grid grid-cols-2 gap-4 tight:grid-cols-1">
          <Field label={t.profiles.category} htmlFor="profile-category">
            <Input id="profile-category" dir="auto" maxLength={32} list="categories" placeholder={t.profiles.categoryPlaceholder} value={p.category} onChange={(e) => edit({ category: e.target.value })} />
            <datalist id="categories">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
          {/* Only for texts that use it, such as those of some templates. */}
          {asks && <Field label={t.profiles.subject} htmlFor="profile-subject" hint={t.profiles.subjectHint}>
            <Input id="profile-subject" dir="auto" maxLength={64} value={p.subject} onChange={(e) => edit({ subject: e.target.value })} />
          </Field>}
        </div>
        <Field label={t.profiles.shortcut} htmlFor="profile-shortcut">
          <ShortcutInput
            id="profile-shortcut"
            value={p.shortcut}
            onChange={(shortcut) => edit({ shortcut })}
            hint={background ? t.profiles.shortcutHint : t.profiles.shortcutHintWindow}
            problem={twin ? t.profiles.shortcutUsed(twin.name) : failed && p.shortcut === profile.shortcut ? t.profiles.shortcutTaken : undefined}
          />
        </Field>
      </form>
      <ProfileSample profile={profile} subject={p.subject} />
      </div>
    </Dialog>
  );
}

function ProfileSample({ profile, subject }: { profile: Profile; subject: string }) {
  const [activity, setActivity] = useState<Rendered | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const draft = useModel((m) => m.library.drafts[profile.id]);
  useEffect(() => {
    let here = true;
    setFailed(false);
    call("render", { activity: draft ?? profile.activity, profile: profile.id, subject }).then(
      (p) => { if (here) setActivity(p.rendered); },
      () => { if (here) setFailed(true); },
    );
    return () => { here = false; };
  }, [profile, draft, subject, tries]);
  return (
    <aside aria-label={t.card.label}>
      <h3 className="mb-3 text-lg font-bold">{t.card.label}</h3>
      {failed ? <Button onClick={() => setTries((n) => n + 1)}>{t.cutout.previewFailed} {t.common.retry}</Button>
        : activity ? <Sample activity={activity} artwork={profile.icon} /> : <p role="status">{t.cutout.loading}</p>}
    </aside>
  );
}
