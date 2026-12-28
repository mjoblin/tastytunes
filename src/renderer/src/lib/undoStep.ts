import { useStore, type UndoRun, type UndoScope } from "@/store";

/** An edit's step of undo and, with `said`, the toast that offers it: the one entry behind both,
 *  so neither can put a thing back twice. */
export function undoable(
  label: string,
  run: UndoRun,
  more: { said?: string } & UndoScope = {},
): void {
  const { said, ...scope } = more;
  const { pushUndo, runUndo, showToast } = useStore.getState();
  const id = pushUndo(label, run, scope);
  if (said)
    showToast({ kind: "success", text: said, action: { label: "Undo", undo: () => runUndo(id) } });
}
