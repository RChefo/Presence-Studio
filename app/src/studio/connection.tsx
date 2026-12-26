import { Popover } from "@base-ui/react/popover";
import { CircleDashedIcon, PlugIcon, PlugsConnectedIcon, WarningIcon } from "@phosphor-icons/react";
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

export function ConnectionAction() {
  const { type } = useModel((m) => m.state.connection);
  if (type === "noAppId" || type === "appIdRefused")
    return (
      <Button variant="primary" onClick={() => go("settings", "discord")}>
        {type === "noAppId" ? t.connection.setAppId : t.connection.checkAppId}
      </Button>
    );
  if (type === "searching" || type === "signedOut")
    return <Button onClick={() => attempt(() => call("retryDiscord"))}>{t.connection.retry}</Button>;
  return null;
}

export function ConnectionStatus() {
  const connection = useModel((m) => m.state.connection);
  const Icon = ICONS[connection.type];
  const problem = Icon === WarningIcon;
  return (
    <Popover.Root>
      <Popover.Trigger className="flex h-full items-center gap-1.5 px-2.5 text-sm text-ink-2 hover:bg-key hover:text-ink focus-visible:-outline-offset-3 data-popup-open:bg-key data-popup-open:text-ink">
        <Icon aria-hidden className={cn("size-4", connection.type === "connecting" && "animate-spin", problem && "text-bad")} weight={problem ? "fill" : "regular"} />
        <span className="narrow:sr-only" role="status">
          {t.connection[connection.type]}
        </span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={6} collisionPadding={8} className="z-50">
          <Popover.Popup className="pop zoomed grid max-h-(--room-y) w-80 max-w-(--room-x) justify-items-start overflow-y-auto gap-2 rounded-lg bg-glass p-4 shadow-pop outline-none">
            <Popover.Title className="text-md font-bold">
              {connection.type === "connected"
                ? t.connection.connectedAs(connection.user.global_name || connection.user.username)
                : t.connection[connection.type]}
            </Popover.Title>
            <Popover.Description className="text-sm text-ink-2">{t.connection.help[connection.type]}</Popover.Description>
            <ConnectionAction />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
