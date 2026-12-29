import { Field } from "@/components/controls/Field";
import { useLayoutEffect, useRef, useState } from "react";
import type { MediaNode, MediaQueueAction } from "@shared/model";
import { useStore } from "@/store";
import { isAlbumClass, isArtistClass } from "@/lib/media";
import { fromNode } from "@/lib/mediaRef";
import {
  albumMenuItems,
  artistMenuItems,
  trackMenuItems,
  type MediaMenuCaps,
  type MediaMenuItem,
} from "@/lib/mediaMenus";
import { PopoverCard } from "@/components/chrome/Overlay";
import { ConfirmActions } from "@/components/chrome/Confirm";
import { PresetFace } from "@/components/presets/PresetFace";
import { usePresetArtKey } from "@/hooks/usePresetArtKey";
import { ArtImage } from "@/components/media/ArtImage";

// ------------------------------------------------------------------- ⋯ menu

export function ItemMenu({
  menu,
  onClose,
  onAction,
  onSavePreset,
  onAddToPlaylist,
  goToAlbum,
  goToArtist,
  favorite,
  onInfo,
  navVerbs,
  utilityVerbs,
  openArtistPage,
}: {
  menu: { node: MediaNode; x: number; y: number };
  onClose(): void;
  onAction(action: MediaQueueAction | "PLAY", playFromId?: string): void;
  onSavePreset(): void;
  /** Adding from wherever you see music is the primary way playlists are built.
   *  Absent for nodes that can't become tracks (artists, plain folders). */
  onAddToPlaylist?(): void;
  /** Search results give tracks navigate verbs (the row click still plays). */
  goToAlbum?(): void;
  goToArtist?(): void;
  /** Overrides the builders' derived heart (the library stores richer
   *  favorites — titlePath from the crumbs). */
  favorite?: { active: boolean; toggle(): void };
  /** Open the Info modal on this node (every entity menu offers it). */
  onInfo?(): void;
  /** The box-set walk on the open album's menu (Previous/Next volume). */
  navVerbs?: MediaMenuItem[];
  /** Once-and-done utilities, above Info… (the builders' utility slot) —
   *  the album's Analyze audio lives here. */
  utilityVerbs?: MediaMenuItem[];
  /** An artist's page (the app's own, built from the indexes), when they have one. */
  openArtistPage?(): void;
}): React.JSX.Element {
  const { node } = menu;
  // The item lists come from the per-entity builders (lib/mediaMenus) — the
  // same lists every other surface composes, so a track's menu here IS a
  // track's menu everywhere. PLAIN FOLDERS stay outside the entity system on
  // purpose: a folder is filing, not media — it gets the queue verbs and
  // nothing content-shaped (no pivot, no heart, no playlist).
  const ref = fromNode(node);
  const caps: MediaMenuCaps = {
    playNow: () => onAction(node.isContainer ? "PLAY" : "PLAY_NOW"),
    playNext: () => onAction("PLAY_NEXT"),
    append: () => onAction("APPEND"),
    replaceQueue: () => onAction("REPLACE"),
    // The Library resolves the album and the track id from the album's OWN
    // browse (playAlbumFrom): a pooled or searched track's parentId is the
    // search scope, so the verb needs an album to name, not a parent id.
    extraQueueVerbs:
      !node.isContainer && (node.album || node.parentId)
        ? [{ label: "Play album from here", run: () => onAction("PLAY_FROM_HERE") }]
        : undefined,
    goToAlbum,
    goToArtist,
    extraNavVerbs: navVerbs,
    saveToPreset: onSavePreset,
    addToPlaylist: onAddToPlaylist,
    heart: favorite,
    info: onInfo,
    utilityVerbs,
  };
  const items: MediaMenuItem[] =
    node.isContainer && isArtistClass(node.upnpClass)
      ? artistMenuItems(ref, { openArtistPage })
      : node.isContainer && !isAlbumClass(node.upnpClass)
        ? [
            // as an album's: Play already replaces the queue, so no Replace queue beside it
            { label: "Play", run: () => onAction("PLAY") },
            { label: "Play next", run: () => onAction("PLAY_NEXT") },
            { label: "Add to end of queue", run: () => onAction("APPEND") },
            { label: "Save to preset…", run: onSavePreset },
            ...(onInfo ? [{ label: "Info…", run: onInfo }] : []),
          ]
        : node.isContainer
          ? albumMenuItems(ref, caps)
          : trackMenuItems(ref, caps);

  return (
    <PopoverCard
      at={menu}
      width="w-52"
      onClose={onClose}
      rightClickCloses
      className="p-1.5 space-y-0.5"
    >
      <div className="px-2.5 pt-1 pb-1.5 text-[11px] text-faint truncate">{node.title}</div>
      {items.map((item) => (
        <button
          key={item.label}
          disabled={item.disabled}
          aria-disabled={item.disabled || undefined}
          data-menu-disabled={item.disabled ? item.label : undefined}
          onClick={() => {
            if (item.disabled) return;
            // close-then-run, the RowMenu contract — builder items (pivot,
            // heart) don't know about this menu's state, and callers that
            // also close themselves just close twice, harmlessly
            onClose();
            item.run();
          }}
          className={
            item.disabled
              ? "w-full px-2.5 py-1.5 rounded-lg text-left text-[13px] text-faint cursor-default"
              : "w-full px-2.5 py-1.5 rounded-lg text-left text-[13px] text-dim hover:text-ink hover:bg-veil transition-colors"
          }
        >
          {item.label}
          {item.hint ? (
            <span data-menu-hint className="block text-[11px] leading-snug text-faint/80">
              {item.hint}
            </span>
          ) : null}
        </button>
      ))}
    </PopoverCard>
  );
}

// -------------------------------------------------------------- preset picker

/**
 * The one preset-save control, shared by every place that saves to a preset (the ⋯ menus, the
 * Radio screen, the Queue's Save queue as preset). Optional name field, "Save to preset N" for the
 * next free slot, then every slot the streamer has as rows in slot order (the keys 1 to 9 recall
 * by it, and someone may want a particular number): an occupied slot shows its art, number and
 * name, a free one its number and "Free". A free slot saves at one click.
 *
 * AN OCCUPIED SLOT ASKS IN THE PANEL ITSELF (0.17.0): its click gives the panel's lower part to the
 * question and the app's own action row (Confirm's ConfirmActions: Cancel focused, the verb in
 * red), since a preset slot is something with no undo (decision 0011). No second card is stacked
 * on the popover or the Queue's modal it already sits in, and the question keeps the list's
 * height, so nothing around it jumps; Cancel brings the list back where it was, the asked row
 * focused. This retired the in-place two-tap, which had been kept here alone.
 *
 * `onSave(slot, name)` does the entry-specific work and must throw on failure (the panel then
 * stays open, back on the list); on success it closes its own wrapper. No transition classes
 * anywhere in it: it mounts inside the frosted ModalShell (save-queue), where animated hovers crawl
 * on software rendering (lint frost-no-transition-preset-panel), so its action row is the modal
 * one.
 */
export function PresetSavePanel({
  title,
  subtitle,
  nameAutoFocus = false,
  onSave,
}: {
  title: string;
  subtitle?: string;
  nameAutoFocus?: boolean;
  onSave(slot: number, name: string | null): Promise<void>;
}): React.JSX.Element {
  const presets = useStore((s) => s.presets);
  const artKeyOf = usePresetArtKey();
  const occupied = new Map<number, { name: string; art: string | null; artKey: string | null }>();
  for (const p of presets?.presets ?? []) {
    if (p.id != null)
      occupied.set(p.id, {
        name: p.name ?? `Preset ${p.id}`,
        art: p.art_urls?.[0] ?? p.art_url ?? null,
        artKey: artKeyOf(p),
      });
  }
  // one just saved to is taken, though the streamer doesn't list it yet
  for (const slot of presets?.taken ?? [])
    if (!occupied.has(slot))
      occupied.set(slot, { name: `Preset ${slot}`, art: null, artKey: null });
  const maxSlots = presets?.max_presets ?? 99;
  // null with every slot taken: replacing one is asked about in the list, never the button's answer
  let nextFree: number | null = 1;
  while (nextFree <= maxSlots && occupied.has(nextFree)) nextFree++;
  if (nextFree > maxSlots) nextFree = null;
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  // the occupied slot being asked about; null shows the list. The list's place and the row asked
  // about are kept, so Cancel brings back what was there.
  const [asking, setAsking] = useState<number | null>(null);
  // the list's height when a question replaced it: the question keeps it, so the panel (and the
  // popover or modal around it) doesn't jump shorter and back
  const [askHeight, setAskHeight] = useState(0);
  const listRef = useRef<HTMLDivElement | null>(null);
  const scrollAt = useRef(0);
  const returnTo = useRef<number | null>(null);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (asking != null || !list) return;
    list.scrollTop = scrollAt.current;
    if (returnTo.current != null) {
      list.querySelector<HTMLButtonElement>(`[data-preset-slot="${returnTo.current}"]`)?.focus();
      returnTo.current = null;
    }
  }, [asking]);

  const commit = async (slot: number): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try {
      await onSave(slot, name.trim() || null);
      // success → the wrapper has closed; leave state as-is
    } catch {
      // failure was toasted upstream: back on the list, so the user can retry
      setAsking(null);
      setBusy(false);
    }
  };
  const ask = (slot: number): void => {
    scrollAt.current = listRef.current?.scrollTop ?? 0;
    setAskHeight(listRef.current?.offsetHeight ?? 0);
    returnTo.current = slot;
    setAsking(slot);
  };
  const asked = asking != null ? occupied.get(asking) : undefined;

  return (
    <div className="space-y-2.5">
      <div>
        <div className="text-[13px] font-medium truncate">{title}</div>
        {subtitle && <div className="text-[11px] text-faint mt-0.5">{subtitle}</div>}
      </div>
      {/* inert while the question shows: one answer at a time, so neither the button nor Enter in
          the name field can save to the next free slot under a question about another */}
      <div data-preset-save-head inert={asking != null} className="space-y-2.5">
        <Field
          autoFocus={nameAutoFocus}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && nextFree != null) void commit(nextFree);
          }}
          placeholder="Name (optional)"
          className="w-full px-3 py-1.5 text-[13px]"
        />
        <button
          onClick={() => nextFree != null && void commit(nextFree)}
          disabled={busy || asking != null || nextFree == null}
          className="w-full px-3 py-2 rounded-lg bg-accent text-bg text-[13px] font-medium disabled:opacity-50 motion-safe:active:scale-95"
          data-preset-save-primary
        >
          {nextFree != null
            ? `Save to preset ${nextFree}`
            : "No free preset. Choose one to replace."}
        </button>
      </div>
      {asking != null && asked ? (
        <div
          data-preset-ask={asking}
          style={{ minHeight: askHeight }}
          className="border-t border-edge pt-3"
        >
          <div className="flex items-center gap-2.5">
            <span className="w-10 h-10 shrink-0 rounded-md overflow-hidden ring-1 ring-edge bg-panel">
              {asked.art && <ArtImage src={asked.art} lazy fallback={null} />}
            </span>
            <div className="min-w-0 text-[12.5px] leading-snug text-ink">
              Replace “{asked.name}” in preset {asking}?
            </div>
          </div>
          <ConfirmActions
            verb="Replace"
            onCancel={() => setAsking(null)}
            onConfirm={() => void commit(asking)}
            modal
            busy={busy}
          />
        </div>
      ) : (
        <div
          ref={listRef}
          data-preset-slots
          className="max-h-[248px] overflow-y-auto border-t border-edge pt-1.5 -mx-1 px-1 space-y-px"
        >
          {Array.from({ length: maxSlots }, (_, i) => i + 1).map((slot) => {
            const occ = occupied.get(slot);
            return occ ? (
              <button
                key={slot}
                type="button"
                data-preset-slot={slot}
                data-preset-slot-taken
                disabled={busy}
                onClick={() => ask(slot)}
                className="w-full flex items-center gap-2.5 rounded-md px-1.5 py-1 text-left hover:bg-veil2 disabled:opacity-50"
              >
                <PresetFace slot={slot} name={occ.name} art={occ.art} artKey={occ.artKey} />
              </button>
            ) : (
              <button
                key={slot}
                type="button"
                data-preset-slot={slot}
                disabled={busy}
                onClick={() => void commit(slot)}
                className="w-full flex items-center gap-2.5 rounded-md px-1.5 py-0.5 text-left hover:bg-veil2 disabled:opacity-50"
              >
                <PresetFace slot={slot} name={null} />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Library ⋯ → save: the shared panel in an anchored popover next to the item. */
export function PresetPicker({
  picker,
  onClose,
  onSave,
}: {
  /** Only the title is read — loosened from MediaNode so any surface with a
   *  name (a queue row, a search result) can offer the picker. */
  picker: { node: Pick<MediaNode, "title">; x: number; y: number };
  onClose(): void;
  onSave(slot: number, name: string | null): Promise<void>;
}): React.JSX.Element {
  return (
    <PopoverCard at={picker} width="w-[300px]" onClose={onClose} className="p-3">
      <PresetSavePanel title={picker.node.title} onSave={onSave} />
    </PopoverCard>
  );
}
