import { useState } from "react";
import { t } from "@/i18n";
import { announce } from "@/lib/announce";
import { keepFocus } from "@/lib/focus";
import { HOSTS, chooseHost, type Host, isLocal, usePictures } from "@/lib/pictures";
import { ServiceInfo, Services, UploadList } from "@/studio/picture-services";
import { Button } from "@/ui/button";
import { Hint, Problem } from "@/ui/input";
import { Group, SettingRow } from "@/ui/setting";

/** Place inside Settings → Privacy. Choosing a service never moves existing pictures. */
export function PictureSettings() {
  const { host, agreed, items: all } = usePictures();
  const items = all.filter((item) => !isLocal(item.url));
  const [choice, setChoice] = useState<Host | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const next = choice ?? host;
  const name = HOSTS[next].name;
  const consent = !agreed.includes(next);
  const p = t.workshop.pictures;
  const reset = () => {
    setChoice(null);
    setFailed(false);
    keepFocus(".picture-settings [role=radio][aria-checked=true]");
  };

  const save = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await chooseHost(next);
      reset();
      announce(p.serviceSaved(name));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Group title={p.title}>
      <div className="picture-settings grid gap-2 pb-3">
        <p className="font-semibold">{p.service} <bdi>{HOSTS[host].name}</bdi></p>
        <div inert={busy} className="w-full max-w-sm">
          <Services value={next} onChange={(key) => { setChoice(key); setFailed(false); }} />
        </div>
        <ServiceInfo host={next} consent={consent || next === host} />
        <Hint>{p.privacy}</Hint>
        {next !== host && (
          <div className="flex flex-wrap gap-2">
            <Button busy={busy} variant="primary" onClick={() => void save()}>
              {consent ? p.agreeUse(name) : p.use(name)}
            </Button>
            <Button variant="quiet" idle={busy} onClick={reset}>{t.common.cancel}</Button>
          </div>
        )}
        {failed && <div role="alert"><Problem>{p.serviceFailed}</Problem></div>}
      </div>
      <SettingRow label={items.length ? p.count(items.length) : p.empty}>
        <Button onClick={() => setOpen(true)}>{p.manage}</Button>
      </SettingRow>
      <UploadList open={open} onClose={() => setOpen(false)} />
    </Group>
  );
}
