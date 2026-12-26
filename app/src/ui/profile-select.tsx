import { type ComponentProps, useMemo } from "react";
import { ProfilePicture } from "@/art";
import { useModel } from "@/engine/store";
import { Select } from "./select";

const NONE = "*";

export function ProfileSelect({ value, onChange, none, ...props }: {
  value: string | null;
  onChange: (id: string | null) => void;
  /** Text of the entry for no profile. Without it, one has to be chosen. */
  none?: string;
} & Omit<ComponentProps<typeof Select>, "value" | "onChange" | "options">) {
  const profiles = useModel((m) => m.library.profiles);
  const options = useMemo(
    () => [
      ...(none ? [{ value: NONE, label: none }] : []),
      ...profiles.map((p) => ({
        value: p.id,
        label: p.name,
        icon: (
          <span className="size-5 shrink-0 overflow-hidden">
            <ProfilePicture icon={p.icon} color={p.color} />
          </span>
        ),
      })),
    ],
    [profiles, none],
  );
  return (
    <Select {...props} value={value || (none ? NONE : null)} onChange={(v) => onChange(v === NONE ? null : v)} options={options} />
  );
}
