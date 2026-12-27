import { Popover } from "@base-ui/react/popover";
import { CircleDashedIcon, PlugIcon, PlugsConnectedIcon, WarningIcon } from "@phosphor-icons/react";
import { useState } from "react";
import type { Connection } from "@bindings/Connection";
import { call, go, useModel } from "@/engine/store";
import { t } from "@/i18n";
import { cn } from "@/lib/cn";
import { Button } from "@/ui/button";
import { attempt } from "@/ui/toast";

const ICONS = {
  connected: PlugsConnectedIcon,
  searching: PlugIcon,
  connecting: CircleDashedIcon,
  noAppId: WarningIcon,
  signedOut: WarningIcon,
  appIdRefused: WarningIcon,
  outdated: WarningIcon,
} satisfies Record<Connection["type"], unknown>;

/**
 * What a connection means. With the app that comes with Presence Studio there is no ID to correct:
 * Discord refuses it only while it is offline.
 */
export function useConnectionText() {
  const connection = useModel((m) => m.state.connection);
  const shared = useModel((m) => m.state.builtInApp && !m.settings.appId);
  const type = connection.type === "appIdRefused" && shared ? "refusedShared" : connection.type;
  return {
    title: connection.type === "connected"
      ? t.connection.connectedAs(connection.user.global_name || connection.user.username) : t.connection[type],
    short: t.connection[type],
    help: t.connection.help[type],
    type,
  };
}

export function ConnectionAction() {
  const { type } = useConnectionText();
  const [busy, setBusy] = useState(false);
  if (type === "outdated") return <Button onClick={() => go("settings", "updates")}>{t.settings.sections.updates}</Button>;
  if (type === "noAppId" || type === "appIdRefused")
    return (
      <Button variant="primary" onClick={() => go("settings", "discord")}>
        {type === "noAppId" ? t.connection.setAppId : t.connection.checkAppId}
      </Button>
    );
  if (type === "searching" || type === "signedOut" || type === "refusedShared")
    return <Button busy={busy} onClick={async () => {
      setBusy(true);
      await attempt(() => call("retryDiscord"));
      setBusy(false);
    }}>{t.connection.retry}</Button>;
  return null;
}

export function ConnectionStatus() {
  const connection = useModel((m) => m.state.connection);
  const text = useConnectionText();
  const Icon = ICONS[connection.type];
  const problem = Icon === WarningIcon;
  return (
    <Popover.Root>
      <Popover.Trigger className="flex min-h-8 items-center gap-2 rounded-md font-semibold px-2.5 text-sm text-ink-2 hover:bg-key hover:text-ink focus-visible:-outline-offset-3 data-popup-open:bg-key data-popup-open:text-ink">
        <Icon aria-hidden className={cn("size-5", problem ? "text-bad" : "text-act")} weight={problem ? "fill" : "regular"} />
        <span className="narrow:sr-only" role="status">
          {text.short}
        </span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={6} collisionPadding={8} className="z-50">
          <Popover.Popup className="pop zoomed grid max-h-(--room-y) w-80 max-w-(--room-x) justify-items-start overflow-y-auto gap-3 rounded-xl bg-glass p-5 shadow-pop outline-none">
            <Popover.Title className="text-lg font-bold wrap-anywhere">
              {text.title}
            </Popover.Title>
            <Popover.Description className="text-sm text-ink-2">{text.help}</Popover.Description>
            <ConnectionAction />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
