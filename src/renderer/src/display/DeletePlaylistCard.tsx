import { useRef, useState } from "react";
import { ConfirmActions } from "@/components/chrome/Confirm";
import { AskCard, useSettled } from "./AskCard";

/**
 * A PLAYLIST DELETED FROM A SECOND SCREEN IS ASKED ABOUT FIRST (0.20.0), as the window asks: it is a
 * whole collection, and there is no Undo here. Cancel has the focus, and Delete does nothing in the
 * card's first moment, when a second quick tap on the button that asked could land on it.
 */
function DeletePlaylistCard({
  open,
  name,
  onAnswer,
}: {
  open: boolean;
  name: string;
  onAnswer(yes: boolean): void;
}): React.JSX.Element {
  const settled = useSettled();
  return (
    <AskCard
      open={open}
      onClose={() => onAnswer(false)}
      label="Delete playlist"
      className="w-[min(24rem,calc(100vw-2rem))] p-4"
      attrs={{ "data-page-delete-card": true }}
    >
      <div className="text-[16px] font-medium leading-snug break-words text-ink">
        Delete playlist “{name}”?
      </div>
      <ConfirmActions
        modal
        verb="Delete"
        onCancel={() => onAnswer(false)}
        onConfirm={() => {
          if (settled()) onAnswer(true);
        }}
      />
    </AskCard>
  );
}

/** The ask and its card: `asks` answers once the card is, false for one closed any other way. The card
 *  is drawn beside the list, never in it, whose taps are its rows' (SwipeRow). */
export function useDeleteAsk(): { asks(name: string): Promise<boolean>; card: React.ReactNode } {
  const [ask, setAsk] = useState<{ nth: number; name: string; open: boolean } | null>(null);
  const waiting = useRef<((yes: boolean) => void) | null>(null);
  const answer = (yes: boolean): void => {
    waiting.current?.(yes);
    waiting.current = null;
    setAsk((a) => a && { ...a, open: false });
  };
  return {
    asks: (name) =>
      new Promise((resolve) => {
        waiting.current?.(false);
        waiting.current = resolve;
        setAsk((a) => ({ nth: (a?.nth ?? 0) + 1, name, open: true }));
      }),
    card: ask && (
      <DeletePlaylistCard key={ask.nth} open={ask.open} name={ask.name} onAnswer={answer} />
    ),
  };
}
