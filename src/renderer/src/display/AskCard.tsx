import { useState } from "react";
import { ModalShell } from "@/components/chrome/Overlay";

/** How long after a card opens a tap is taken for the second of two quick ones on the button that
 *  asked for it, which lands on whatever the card has put there. */
const SETTLES_MS = 500;

/** Whether what calls this has stood long enough for a tap to be meant for it: false for the first
 *  half second after it is first drawn. */
export function useSettled(): () => boolean {
  const [since] = useState(() => performance.now());
  return () => performance.now() - since >= SETTLES_MS;
}

/**
 * A CARD THAT ASKS, ON A SECOND SCREEN (0.20.0): a name for what is kept (SaveQueueCard), or whether a
 * playlist is to go (DeletePlaylistCard), over everything, its buttons a finger's size
 * (data-page-card, styles.css). Back, Escape and a tap beside it close it, but for that tap in its
 * first moment. Drawn anew for each ask (a key), and kept through its fade as it closes.
 */
export function AskCard({
  open,
  onClose,
  label,
  className,
  attrs,
  children,
}: {
  open: boolean;
  onClose(): void;
  /** The dialog's name for a screen reader. */
  label: string;
  /** Where it stands and how wide. */
  className: string;
  /** What the harness finds it by. */
  attrs: Record<`data-${string}`, true>;
  children: React.ReactNode;
}): React.JSX.Element {
  const settled = useSettled();
  return (
    <div
      className="contents"
      onClickCapture={(e) => {
        const beside = (e.target as Element).closest("[role='dialog']") == null;
        if (beside && !settled()) e.stopPropagation();
      }}
    >
      <ModalShell
        open={open}
        onClose={onClose}
        escapeCloses
        above
        label={label}
        className={className}
      >
        <div data-page-card {...attrs}>
          {children}
        </div>
      </ModalShell>
    </div>
  );
}
