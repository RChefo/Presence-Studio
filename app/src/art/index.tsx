import {
  BooksIcon, BriefcaseIcon, BugIcon, CameraIcon, CoffeeIcon, CodeIcon, CookingPotIcon, CubeIcon, FilmSlateIcon,
  FlaskIcon, GameControllerIcon, GraduationCapIcon, GuitarIcon, HeadphonesIcon, HeartIcon, type Icon, LeafIcon,
  LightningIcon, MicrophoneIcon, MoonIcon, MusicNotesIcon, PaletteIcon, PawPrintIcon, PencilRulerIcon, PlanetIcon,
  RocketIcon, SkullIcon, StarIcon, SwordIcon, TelevisionIcon, TerminalWindowIcon,
} from "@phosphor-icons/react";
import { memo } from "react";
import { cn } from "@/lib/cn";
import { DRAWINGS, type Drawing } from "./drawings";

/**
 * Discord loads images from the web, so the drawings are also published as PNG files. This is the
 * one place that says where. The tag never moves, so an address stays valid for good.
 */
export const ART_BASE = "https://cdn.jsdelivr.net/gh/RChefo/Presence-Studio@art-1/art/";
export const artUrl = (name: string) => `${ART_BASE}${name}.png`;
export function drawingOf(src: string): Drawing | null {
  const name = src.startsWith(ART_BASE) ? src.slice(ART_BASE.length).replace(/\.png$/, "") : "";
  return name in DRAWINGS ? (name as Drawing) : null;
}
export const drawings = Object.keys(DRAWINGS) as Drawing[];

export const Art = memo(function Art({ name, className }: { name: Drawing; className?: string }) {
  return (
    <svg
      viewBox="0 0 120 120"
      aria-hidden
      className={cn("block size-full", className)}
      // Fixed strings from this repository.
      dangerouslySetInnerHTML={{ __html: DRAWINGS[name] }}
    />
  );
});

/** Symbols a profile can use instead of a drawing. */
export const GLYPHS: Record<string, Icon> = {
  code: CodeIcon, terminal: TerminalWindowIcon, bug: BugIcon, rocket: RocketIcon, cube: CubeIcon, flask: FlaskIcon,
  controller: GameControllerIcon, sword: SwordIcon, skull: SkullIcon, planet: PlanetIcon, lightning: LightningIcon,
  graduation: GraduationCapIcon, books: BooksIcon, briefcase: BriefcaseIcon, coffee: CoffeeIcon, ruler: PencilRulerIcon,
  palette: PaletteIcon, camera: CameraIcon, headphones: HeadphonesIcon, notes: MusicNotesIcon, guitar: GuitarIcon,
  microphone: MicrophoneIcon, film: FilmSlateIcon, television: TelevisionIcon, cooking: CookingPotIcon, leaf: LeafIcon,
  moon: MoonIcon, heart: HeartIcon, star: StarIcon, paw: PawPrintIcon,
};

/** Tile colours with an ink that reads on them (all above 4.5:1). */
export const COLORS: Record<string, [tile: string, ink: string]> = {
  teal: ["#0e3b3e", "#74d3b7"],
  plum: ["#2a2350", "#f5b3bf"],
  brick: ["#8a2c1c", "#ffe0c2"],
  navy: ["#16324c", "#a9d7da"],
  forest: ["#23503f", "#f6d779"],
  sand: ["#efe0bd", "#5b3410"],
  rose: ["#f5b3bf", "#3a1030"],
  sky: ["#a9d7da", "#12324a"],
};

/** Picture of a profile: a drawing, or a symbol on a coloured tile. */
export function ProfilePicture({ icon, color, className }: { icon: string; color: string; className?: string }) {
  if (icon in DRAWINGS) return <Art name={icon as Drawing} className={className} />;
  const Glyph = GLYPHS[icon] ?? StarIcon;
  const [tile, ink] = COLORS[color] ?? COLORS.teal!;
  return (
    <span aria-hidden className={cn("grid size-full place-items-center", className)} style={{ background: tile, color: ink }}>
      <Glyph weight="fill" className="size-[56%]" />
    </span>
  );
}

export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 256 256" aria-hidden className={className}>
      <path fill="#ff6541" d="M56 8h112q48 0 48 48v49a83 83 0 0 0-111 111H56Q8 216 8 168V56Q8 8 56 8Z" />
      <circle cx="186" cy="186" r="62" fill="#ffcf54" />
      <circle cx="186" cy="186" r="24" fill="#352040" />
    </svg>
  );
}
