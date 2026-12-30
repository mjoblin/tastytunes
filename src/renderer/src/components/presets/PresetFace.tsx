import { SavedArt } from "@/components/media/SavedArt";

/**
 * A preset as a row's face (0.17.0): its art, its number and its name, or for a free slot its
 * number and "Free". One face for every list of presets that isn't the Presets screen itself: the
 * save panel's slots (library/LibraryMenus) and a schedule's preset picker (settings/
 * SchedulesSection). The button around it stays the caller's, since what a click does differs.
 */
export function PresetFace({
  slot,
  name,
  art,
  artKey,
}: {
  slot: number | null;
  /** null: a free slot. */
  name: string | null;
  art?: string | null;
  /** What its cover is looked for by where that is gone (hooks/usePresetArtKey). */
  artKey?: string | null;
}): React.JSX.Element {
  return (
    <>
      <span className="w-8 h-8 shrink-0 rounded overflow-hidden ring-1 ring-edge bg-panel">
        {(art || artKey) && <SavedArt src={art} artKey={artKey} px={32} lazy fallback={null} />}
      </span>
      <span className="w-5 shrink-0 text-right font-mono text-[11px] tabular-nums text-faint">
        {slot ?? ""}
      </span>
      {name != null ? (
        <span className="flex-1 min-w-0 truncate text-[12.5px] text-dim">{name}</span>
      ) : (
        <span className="flex-1 text-[12px] text-faint">Free</span>
      )}
    </>
  );
}
