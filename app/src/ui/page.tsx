import { ArrowLeftIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { go } from "@/engine/store";
import { t } from "@/i18n";
import { IconButton } from "./icon-button";

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children?: ReactNode }) {
  return (
    <header className="work-head">
      <IconButton label={t.nav.studio} onClick={() => go("studio")}><ArrowLeftIcon className="rtl:-scale-x-100" /></IconButton>
      <div className="me-auto min-w-0">
        <h1 tabIndex={-1}>{title}</h1>
        {subtitle && <p className="text-md text-ink-2">{subtitle}</p>}
      </div>
      {children}
    </header>
  );
}

export function AutomaticHeader({ apps, children }: { apps?: boolean; children: ReactNode }) {
  return (
    <PageHeader title={t.cutout.automatic}>
      <nav className="work-tabs" aria-label={t.cutout.automatic}>
        <button type="button" aria-current={apps ? "page" : undefined} onClick={() => go("apps")}>{t.workshop.linked}</button>
        <button type="button" aria-current={!apps ? "page" : undefined} onClick={() => go("automations")}>{t.workshop.schedules}</button>
      </nav>
      {children}
    </PageHeader>
  );
}
