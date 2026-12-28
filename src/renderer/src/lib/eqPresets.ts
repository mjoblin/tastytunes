import type { AppSettings } from "@shared/model";
import { useStore } from "@/store";
import { undoable } from "@/lib/undoStep";

// THE SAVED TONE PRESETS' EDITS (0.20.0, lint undo-step), each at once with its undo: one is a small
// thing of the app's own ({name, gains}), so the way back is exact. A preset on the streamer asks
// first: there is nothing to make it again from.

type EqPreset = AppSettings["eqPresets"][number];
const saved = (): EqPreset[] => useStore.getState().settings.eqPresets;
const save = (eqPresets: EqPreset[]): Promise<void> =>
  useStore.getState().saveSettings({ eqPresets });
const same = (a: EqPreset, b: EqPreset): boolean =>
  a.name === b.name && a.gains.join() === b.gains.join();

/** Saved under a name: a new one is added; one already there (in any case) is replaced in its place. */
export async function saveEqPreset(name: string, gains: number[]): Promise<void> {
  const made = { name, gains };
  const list = saved();
  const was = list.find((p) => p.name.toLowerCase() === name.toLowerCase());
  await save(was ? list.map((p) => (p === was ? made : p)) : [...list, made]);
  // the list as it is when undone: one saved since stays, and this one only while it is as it was made
  undoable(
    `${was ? "Replace" : "Save"} EQ Preset “${name}”`,
    () => {
      const now = saved();
      if (!now.some((p) => same(p, made)))
        return { refused: `“${name}” has changed since, so it was left as it is.` };
      void save(now.flatMap((p) => (same(p, made) ? (was ? [was] : []) : [p])));
    },
    was ? { said: `Replaced “${was.name}”` } : {},
  );
}

export async function deleteEqPreset(name: string): Promise<void> {
  const list = saved();
  const at = list.findIndex((p) => p.name === name);
  const gone = list[at];
  if (!gone) return;
  await save(list.filter((p) => p !== gone));
  undoable(
    `Delete EQ Preset “${name}”`,
    () => {
      const now = saved();
      if (now.some((p) => p.name === gone.name))
        return { refused: `There is another “${name}” now, so this one was left out.` };
      void save(now.toSpliced(at, 0, gone));
    },
    { said: `Deleted “${name}”` },
  );
}
