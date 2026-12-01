import { BookOpen, BookText, X } from "lucide-react";
import { useStore } from "@/store";
import { cx } from "@/lib/format";
import { LinerNotesScreen } from "@/screens/LinerNotesScreen";
import { useLinerSubject } from "@/components/liner/useLinerSubject";
import { useLinerRecord } from "@/components/liner/useLinerRecord";
import { useSubjectSettled } from "@/components/liner/useSubjectSettled";

/**
 * THE LINER NOTES SCREEN ON A SECOND SCREEN (0.18.0, step 6): the window's own screen, whole, over
 * the page's display, for an iPad on the table: its tabs, the album's booklet, the artist; a tap
 * on another album or artist holds it there, on this screen alone. It reads through the display
 * server (display/webBridge's reads), and leaves out what would act on the app (lib/onDisplayPage).
 * Two buttons at a touch, at the top left: Liner Notes, and the Booklet when the playing album has
 * scans, which opens the screen on the album with the reader open.
 */
export function PageLinerButtons({
  shown,
  onOpen,
}: {
  /** The page's buttons show (display/touch). */
  shown: boolean;
  onOpen(booklet: boolean): void;
}): React.JSX.Element {
  const { subject, copy } = useLinerSubject();
  // asked once the album has stood, as the screen asks it, so a skip through albums asks nothing
  const settled = useSubjectSettled(subject);
  const record = useLinerRecord(subject, copy, settled);
  const scans = (record?.scans?.length ?? 0) > 0;
  const corner =
    // below the status bar where the page draws under it, as the scene panel's button is
    "absolute top-[calc(env(safe-area-inset-top,0px)+1rem)] z-50 flex h-11 items-center gap-2 rounded-full bg-panel/85 px-4 text-[13px] text-dim ring-1 ring-edge backdrop-blur transition-opacity duration-300 motion-safe:active:scale-95";
  const showing = shown ? "opacity-100" : "pointer-events-none opacity-0";
  return (
    <>
      <button
        type="button"
        data-page-liner-open
        onClick={() => onOpen(false)}
        className={cx(corner, "left-4", showing)}
      >
        <BookOpen size={17} /> Liner Notes
      </button>
      {scans && (
        <button
          type="button"
          data-page-booklet-open
          onClick={() => onOpen(true)}
          className={cx(corner, "left-[10.5rem]", showing)}
        >
          <BookText size={17} /> Booklet
        </button>
      )}
    </>
  );
}

/** The screen over the page, with its close at the top right. */
export function PageLiner({ onClose }: { onClose(): void }): React.JSX.Element {
  const busy = useStore((s) => s.screen === "liner-notes");
  return (
    <div
      data-page-liner
      className="absolute inset-0 z-[60] flex flex-col bg-bg pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)]"
    >
      {busy && <LinerNotesScreen />}
      <button
        type="button"
        aria-label="Close Liner Notes"
        data-page-liner-close
        onClick={onClose}
        className="absolute top-[calc(env(safe-area-inset-top,0px)+1rem)] right-4 z-10 grid h-11 w-11 place-items-center rounded-full bg-panel/85 text-dim ring-1 ring-edge backdrop-blur motion-safe:active:scale-90"
      >
        <X size={20} />
      </button>
    </div>
  );
}
