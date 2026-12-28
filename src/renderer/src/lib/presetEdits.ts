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

/** A name given to a preset as it is saved, which is the save's own (it asked before it took a slot). */
export const nameSavedPreset = (slot: number, name: string): Promise<void> =>
  tt.command({ type: "presetRename", slot, name });

export function renamePreset(preset: PresetItem, name: string): void {
  const { id: slot, name: was } = preset;
  if (slot == null || name === was) return;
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
 *  until the streamer's list arrives, there and back alike. */
export function movePreset(
  preset: PresetItem,
  to: number,
  shown: (from: number, to: number) => void,
): void {
  const { id: from, name } = preset;
  if (from == null || from === to) return;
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
}
