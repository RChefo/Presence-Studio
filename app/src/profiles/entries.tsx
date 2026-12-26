import type { Profile } from "@bindings/Profile";
import { BroadcastIcon, CopyIcon, ExportIcon, PencilSimpleIcon, StarIcon, TrashIcon } from "@phosphor-icons/react";
import { edit } from "@/engine/draft";
import { get } from "@/engine/store";
import { t } from "@/i18n";
import type { Entry } from "@/ui/menu";
import { changeProfile, deleteProfile, duplicateProfile, goLive } from "@/studio/actions";
import { automatic, holdText, holds } from "@/studio/live";
import { exportProfiles, exportTemplate } from "./files";
import { openDetails } from "./details";

export function profileEntries(p: Profile): Entry[] {
  const auto = automatic(get());
  return [
    { label: t.studio.goLive, icon: <BroadcastIcon />, onClick: () => void goLive(p.id) },
    { label: t.studio.goLiveFor, icon: <span className="size-4" />, items: holds(auto).map((h) => ({ label: holdText(h, auto), onClick: () => void goLive(p.id, h) })) },
    "line",
    { label: t.common.edit, icon: <PencilSimpleIcon />, onClick: () => edit(p.id) },
    { label: `${t.profiles.details}…`, icon: <span className="size-4" />, onClick: () => openDetails(p.id) },
    {
      label: p.favorite ? t.profiles.unfavorite : t.profiles.favorite,
      icon: <StarIcon weight={p.favorite ? "fill" : "regular"} />,
      onClick: () => void changeProfile(p, { favorite: !p.favorite }),
    },
    { label: t.common.duplicate, icon: <CopyIcon />, onClick: () => void duplicateProfile(p) },
    { label: `${t.profiles.export}…`, icon: <ExportIcon />, onClick: () => void exportProfiles([p]) },
    { label: `${t.templates.share}…`, icon: <span className="size-4" />, onClick: () => void exportTemplate(p) },
    "line",
    { label: t.common.delete, icon: <TrashIcon />, danger: true, onClick: () => void deleteProfile(p) },
  ];
}
