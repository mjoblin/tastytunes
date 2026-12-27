import { useState } from "react";
import type { BackupOpened, BackupSummary } from "@shared/model";
import { tt } from "@/api";
import { HeaderChip } from "@/components/chrome/Chrome";
import { useConfirmPopover } from "@/components/chrome/Confirm";
import { SettingRow, SettingsCard } from "@/components/settings/SettingsKit";
import { fmtCount } from "@/lib/format";
import { useStore } from "@/store";

const CANT: Record<Extract<BackupOpened, { cant: unknown }>["cant"], string> = {
  "not-a-backup": "That file isn't a TastyTunes backup.",
  later:
    "That backup is from a later version of TastyTunes. Update TastyTunes, then restore it again.",
  unreadable: "Couldn't read that backup.",
};

const counted = (n: number, one: string, many: string): string =>
  `${fmtCount(n)} ${n === 1 ? one : many}`;

/** The day a backup was saved, its year too when it isn't this one. */
const dayOf = (made: number): string =>
  new Date(made).toLocaleDateString(undefined, {
    month: "long",
    day: "numeric",
    ...(new Date(made).getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }),
  });
const nameOf = (b: BackupSummary): string =>
  b.made > 0 ? `the backup from ${dayOf(b.made)}` : "this backup";

/** A person's own things in one file, and back from it (main/data/backup). */
export function BackupSection(): React.JSX.Element {
  const showToast = useStore((s) => s.showToast);
  const confirm = useConfirmPopover();
  const [busy, setBusy] = useState<"save" | "restore" | null>(null);

  const save = (): void => {
    setBusy("save");
    tt.backupSave()
      .then((file) => {
        if (file != null) showToast({ kind: "success", text: `Saved your backup as ${file}` });
      })
      .catch(() =>
        showToast({
          kind: "error",
          text: "Couldn't save the backup. Try saving it somewhere else.",
        }),
      )
      .finally(() => setBusy(null));
  };

  const restore = (b: BackupSummary): void => {
    setBusy("restore");
    tt.backupRestore()
      .then(() => showToast({ kind: "success", text: `Restored ${nameOf(b)}` }))
      .catch(() =>
        showToast({
          kind: "error",
          text: "Couldn't restore all of the backup. Try restoring it again.",
        }),
      )
      .finally(() => setBusy(null));
  };

  const choose = (e: { currentTarget: Element }): void => {
    const r = e.currentTarget.getBoundingClientRect();
    setBusy("restore");
    tt.backupOpen()
      .then((b) => {
        if (b == null) return;
        if ("cant" in b) {
          showToast({ kind: "error", text: CANT[b.cant] });
          return;
        }
        confirm.askAt(
          { x: r.left, y: r.bottom + 6 },
          {
            question: `Restore ${nameOf(b)}? It has ${counted(b.playlists, "playlist", "playlists")}, ${counted(b.favorites, "favorite", "favorites")} and ${counted(b.plays, "play", "plays")}.`,
            verb: "Restore",
            tone: "accent",
            onConfirm: () => restore(b),
          },
        );
      })
      .catch(() => showToast({ kind: "error", text: CANT.unreadable }))
      .finally(() => setBusy(null));
  };

  const chip =
    "shrink-0 text-[12.5px] px-3 py-1.5 motion-safe:active:scale-90 disabled:opacity-40 disabled:pointer-events-none";
  return (
    <section className="space-y-3">
      <SettingsCard>
        <SettingRow
          label="Back up"
          hint="Save your playlists, favorites, listening history, artist pictures, schedules and settings in one file. Keys and tokens are left out."
        >
          <HeaderChip onClick={save} disabled={busy != null} className={chip} data-backup-save>
            Save a backup…
          </HeaderChip>
        </SettingRow>
        <SettingRow
          label="Restore"
          hint="Add what's in a backup to what you have now. Nothing is removed, and your settings go back to how they were. On a new computer, set up your keys, AI agents and second screens again."
        >
          <HeaderChip onClick={choose} disabled={busy != null} className={chip} data-backup-restore>
            Choose a backup…
          </HeaderChip>
        </SettingRow>
      </SettingsCard>
      {confirm.popover}
    </section>
  );
}
