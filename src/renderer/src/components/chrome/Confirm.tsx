import { useState } from "react";
import { PopoverCard } from "@/components/chrome/Overlay";
import { cx } from "@/lib/format";

/**
 * The confirm's two buttons: Cancel takes initial focus so Enter is always the
 * safe answer, and the verb is a deliberate reach in alert red. One pair for
 * the anchored popover below and the large-queue dialog; `modal` drops the
 * hover transitions, which a ModalShell forbids (on the software path every
 * animated hover frame re-runs the backdrop blur).
 */
/**
 * THE ACTION ROW of every popover that commits something (0.12.0: the preset volume
 * and the repair popovers had a lone button and no Cancel, unlike Delete): Cancel and the verb,
 * right-aligned, Cancel focused so Enter and Escape are both safe. The verb is red when it
 * destroys (alert, the default) and the accent when it doesn't; `start` holds a different action on
 * the left (the preset volume's Clear), or a line of words, which gives way to the two buttons: they
 * keep their width and one line each; `busy` holds the verb while it runs.
 */
export function ConfirmActions({
  verb,
  onCancel,
  onConfirm,
  modal = false,
  tone = "alert",
  start,
  busy = false,
  cancel = "Cancel",
  focusCancel = true,
  widest,
}: {
  verb: string;
  /** The verb at its widest, for a verb that changes as it is chosen ("Set 25%" while a slider
   *  moves): the button keeps that width, its digits even, so it and Cancel beside it hold still
   *  (the widest as an invisible ::after, never in the button's text). */
  widest?: string;
  /** The safe answer's word ("Not now", where the question is a request, not a command). */
  cancel?: string;
  onCancel(): void;
  onConfirm(): void;
  modal?: boolean;
  tone?: "alert" | "accent";
  start?: React.ReactNode;
  busy?: boolean;
  /** Cancel takes the focus as the row appears; false where a field above it has it (a name). */
  focusCancel?: boolean;
}): React.JSX.Element {
  return (
    <div className="mt-2.5 flex items-center gap-1.5" data-confirm-actions>
      {start}
      <span className="flex-1" />
      <button
        autoFocus={focusCancel}
        onClick={onCancel}
        className={cx(
          "shrink-0 whitespace-nowrap px-2.5 py-1 rounded-lg text-[12px] ring-1 ring-edge bg-panel/70 text-dim hover:text-ink hover:ring-edge2 hover:bg-raised/70",
          !modal && "transition-colors",
        )}
      >
        {cancel}
      </button>
      <button
        onClick={onConfirm}
        disabled={busy}
        data-widest={widest}
        className={cx(
          "shrink-0 whitespace-nowrap px-2.5 py-1 rounded-lg text-[12px] hover:brightness-110 disabled:opacity-50",
          tone === "accent" ? "bg-accent text-bg font-medium" : "bg-alert text-white",
          !modal && "motion-safe:active:scale-95 transition-all",
          widest &&
            "inline-grid justify-items-center tabular-nums after:invisible after:col-start-1 after:row-start-1 after:content-[attr(data-widest)]",
        )}
      >
        {widest ? <span className="col-start-1 row-start-1">{verb}</span> : verb}
      </button>
    </div>
  );
}

/** What a confirm asks. The verb is red, Delete unless said; `tone` is accent for one that destroys
 *  nothing (a restore). */
interface ConfirmAsk {
  question: string;
  verb?: string;
  tone?: "alert" | "accent";
  onConfirm(): void;
}

/**
 * The destructive-action confirm: a small popover anchored under the control
 * that asked, with the question spelled out and an explicit pair of buttons.
 *
 * THIS REPLACES THE IN-PLACE "Sure?" MORPH for icon-button deletes. The morph
 * swapped a trash glyph for text INSIDE the button, which resized it and shoved
 * everything beside it — a confirm whose arrival moves the thing you're aiming
 * at. The popover leaves the trigger untouched at any size, names what's about
 * to happen, and gives cancel a real button instead of "click anywhere else and
 * hope".
 *
 * Dismissal: Escape and click-away both cancel (PopoverCard's chrome), and
 * Cancel takes initial focus so Enter is always the SAFE answer — the
 * destructive verb is a deliberate reach, exactly one click or Tab away.
 *
 * NO TWO-TAP REMAINS (0.17.0): its last place, the preset-save panel
 * (LibraryMenus), already lives inside a popover or a modal, where stacking a
 * second card would fight the first, so it asks in its own card instead: the
 * panel's lower part gives way to the question and ConfirmActions, the same
 * Cancel-focused pair and red verb as this popover.
 *
 * WHEN TO CONFIRM (the destructive-edit rule, restated after this comment had
 * drifted to "only what can't be undone" and the Recent list's Clear shipped
 * without one): confirm for WHOLE COLLECTIONS (a playlist, the queue, the
 * Recent list, a reset order) and for anything that can't be undone (a preset
 * slot, a token); instant + undo for ITEMS (a track, a schedule, a favorite). A
 * whole-collection confirm keeps its undo behind it.
 *
 * ```
 * const confirm = useConfirmPopover()
 * <button onClick={(e) => confirm.ask(e, { question: `Delete “${name}”?`, onConfirm: del })} />
 * {confirm.popover}
 * ```
 */
export function useConfirmPopover(): {
  /** Open the confirm, anchored under the event's currentTarget. */
  ask(e: { currentTarget: Element }, opts: ConfirmAsk): void;
  /** Open it at a point: where a menu that offered the verb stood. */
  askAt(at: { x: number; y: number }, opts: ConfirmAsk): void;
  /** Render this once, near the trigger (portaled, so position is free). */
  popover: React.ReactNode;
} {
  const [open, setOpen] = useState<{
    at: { x: number; y: number };
    question: string;
    verb: string;
    tone: "alert" | "accent";
    onConfirm(): void;
  } | null>(null);

  const askAt: ReturnType<typeof useConfirmPopover>["askAt"] = (at, opts) => {
    setOpen({
      at,
      question: opts.question,
      verb: opts.verb ?? "Delete",
      tone: opts.tone ?? "alert",
      onConfirm: opts.onConfirm,
    });
  };
  const ask: ReturnType<typeof useConfirmPopover>["ask"] = (e, opts) => {
    const r = e.currentTarget.getBoundingClientRect();
    askAt({ x: r.left, y: r.bottom + 6 }, opts);
  };

  const popover = open != null && (
    <PopoverCard at={open.at} width="w-60" onClose={() => setOpen(null)} className="p-3">
      <div className="text-[12.5px] text-ink leading-snug">{open.question}</div>
      <ConfirmActions
        verb={open.verb}
        tone={open.tone}
        onCancel={() => setOpen(null)}
        onConfirm={() => {
          const fire = open.onConfirm;
          setOpen(null);
          fire();
        }}
      />
    </PopoverCard>
  );

  return { ask, askAt, popover };
}
