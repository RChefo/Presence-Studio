import type { Profile } from "@bindings/Profile";
import { BroadcastIcon, ClockIcon, CopyIcon, ExportIcon, PencilSimpleIcon, SlidersHorizontalIcon, StarIcon, TrashIcon, UploadSimpleIcon } from "@phosphor-icons/react";
import { edit, isDirty } from "@/engine/draft";
import { get } from "@/engine/store";
import { t } from "@/i18n";
import type { Entry } from "@/ui/menu";
import { changeProfile, deleteProfile, duplicateProfile, goLive } from "@/studio/actions";
import { automatic, holdText, holds, liveStatus } from "@/studio/live";
import { exportProfiles, exportTemplate } from "./files";
import { openDetails } from "./details";

export function publishLabel(dirty: boolean, live: boolean) {
  return dirty || !live ? t.cutout.apply : t.workshop.onDiscord;
}

export function profileEntries(p: Profile, dirty = !!get().library.drafts[p.id] || isDirty(p.id)): Entry[] {
  const { state } = get();
  const auto = automatic(get());
  return [
    { label: publishLabel(dirty, state.profile === p.id && liveStatus(state) === "live"), icon: <BroadcastIcon />, onClick: () => void goLive(p.id) },
    { label: t.workshop.showFor, icon: <ClockIcon />, items: holds(auto).map((h) => ({ label: holdText(h, auto), onClick: () => void goLive(p.id, h) })) },
    "line",
    { label: t.common.edit, icon: <PencilSimpleIcon />, onClick: () => edit(p.id) },
    { label: t.workshop.details, icon: <SlidersHorizontalIcon />, onClick: () => openDetails(p.id) },
    {
      label: p.favorite ? t.profiles.unfavorite : t.profiles.favorite,
      icon: <StarIcon weight={p.favorite ? "fill" : "regular"} />,
      onClick: () => void changeProfile(p, { favorite: !p.favorite }),
    },
    { label: t.common.duplicate, icon: <CopyIcon />, onClick: () => void duplicateProfile(p) },
    { label: `${t.profiles.export}…`, icon: <ExportIcon />, onClick: () => void exportProfiles([p]) },
    { label: `${t.templates.share}…`, icon: <UploadSimpleIcon />, onClick: () => void exportTemplate(p) },
    "line",
    { label: t.common.delete, icon: <TrashIcon />, danger: true, onClick: () => void deleteProfile(p) },
  ];
}
