import type { LinerSubject } from "./useLinerSubject";

/** One size for all three, so a tab's title reads as the same rank wherever you turn. */
const LINER_TITLE = "font-display font-bold text-[34px] leading-[1.05] tracking-tight text-balance";

/**
 * THE NAME A TAB IS HEADED BY (the track's, the album's, the artist's), and over it, when it is not
 * what's playing but the last thing that was, those words (0.20.0): the screen keeps the last track
 * once the music stops or the streamer turns to the TV, told only by a dim mark whose words were a
 * tip, which a finger never sees. What was opened to read (held) is neither, and says nothing.
 */
export function LinerTitle({
  subject,
  children,
  ...attrs
}: {
  subject: LinerSubject;
  children: React.ReactNode;
} & React.HTMLAttributes<HTMLDivElement>): React.JSX.Element {
  return (
    <>
      {!subject.playing && !subject.held && (
        <div className="microlabel mb-1" data-liner-last-played>
          Last played
        </div>
      )}
      <div className={LINER_TITLE} {...attrs}>
        {children}
      </div>
    </>
  );
}
