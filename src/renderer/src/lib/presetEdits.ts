import type { PresetItem } from "@shared/smoip";
import { tt } from "@/api";
import { useStore } from "@/store";
import { undoable } from "@/lib/undoStep";

// A PRESET RENAMED OR MOVED, EACH A STEP OF UNDO (0.20.0, lint undo-step). Deleting one, or saving over
// it, asks first instead: the streamer keeps nothing to make it again from.

const STREAMER = { streamer: true } as const;

/** The name in a slot, by the streamer's own list, which is seconds behind a change to it. */
const nameIn = (slot: number): string | null | undefined =>
  useStore.getState().presets?.presets?.find((p) => p.id === slot)?.name;

const changed = (slot: number): { refused: string } => ({
  refused: `Preset ${slot} has changed since, so it was left as it is.`,
});

/**
 * THE PRESET ASKED ABOUT, NOT WHATEVER ITS SLOT HOLDS NOW (0.20.0). A question, a menu or a name box
 * stands open while another app moves the presets, and its answer went to the slot's new preset.
 * What to say when the slot no longer holds the one it was opened on, or null while it does.
 */
export function presetChanged(preset: Pick<PresetItem, "id" | "name">): string | null {
  const { id: slot, name } = preset;
  return slot == null || nameIn(slot) === name ? null : changed(slot).refused;
}

/** One preset deleted, asked first where it is chosen. */
export function deletePreset(preset: PresetItem): void {
  const refused = presetChanged(preset);
  if (refused) useStore.getState().showToast({ kind: "error", text: refused });
  else if (preset.id != null) void tt.command({ type: "presetDelete", presetId: preset.id });
}

/** A name given to a preset as it is saved, which is the save's own (it asked before it took a slot). */
export const nameSavedPreset = (slot: number, name: string): Promise<void> =>
  tt.command({ type: "presetRename", slot, name });

export function renamePreset(preset: PresetItem, name: string): void {
  const { id: slot, name: was } = preset;
  if (slot == null || name === was) return;
  const refused = presetChanged(preset);
  if (refused) return useStore.getState().showToast({ kind: "error", text: refused });
  const sent = tt.command({ type: "presetRename", slot, name }).catch(() => {});
  if (!was) return;
  undoable(
    `Rename Preset “${was}”`,
    () => {
      const now = nameIn(slot);
      if (now !== name && now !== was) return changed(slot);
      return sent.then(() => tt.command({ type: "presetRename", slot, name: was })).then(() => {});
    },
    STREAMER,
  );
}

/** One preset from its slot to another's, those between closing up; `shown` draws it where it went
 *  until the streamer's list arrives, there and back alike. False when it isn't moved: a reorder goes
 *  by way of an empty slot (main's device/presetReorder), and with every slot filled there is none. */
export function movePreset(
  preset: PresetItem,
  to: number,
  shown: (from: number, to: number) => void,
): boolean {
  const { id: from, name } = preset;
  if (from == null || from === to) return false;
  const { presets, showToast } = useStore.getState();
  const slots = presets?.max_presets ?? 99;
  if ((presets?.presets?.length ?? 0) >= slots) {
    const text = `Moving a preset needs an empty slot, and all ${slots} are in use.`;
    showToast({ kind: "error", text });
    return false;
  }
  shown(from, to);
  const sent = tt.command({ type: "presetMove", from, to }).catch(() => {});
  undoable(
    `Move ${name ? `“${name}”` : "Preset"}`,
    () => {
      if (nameIn(to) !== name && nameIn(from) !== name) return changed(to);
      shown(to, from);
      return sent.then(() => tt.command({ type: "presetMove", from: to, to: from })).then(() => {});
    },
    STREAMER,
  );
  return true;
}
