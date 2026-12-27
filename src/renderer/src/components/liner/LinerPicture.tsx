import { Fragment } from "react";
import { ArtImage } from "@/components/media/ArtImage";

/**
 * THE PICTURE AT A PAGE'S HEAD (0.20.0), one home for the album's sleeve, the track's cover and the
 * artist's portrait: it fills the box it is given, and is never another page's. A browser goes on
 * painting an <img>'s last picture while its next is fetched, so from one artist or album to the next
 * the last one's had stood under the new name; `of` says whose picture it is, and a page of another
 * starts afresh. What shows until the picture lands: its smaller copy where there is one, the one the
 * card or the row that led here drew, so a cover pressed is there as its page opens; with neither, a
 * quiet box, and past a moment the mark in it (styles.css .liner-mark), which stays for a page with no
 * picture. An icon drawn at once and gone a moment later read as a flash.
 */
export function LinerPicture({
  of,
  src,
  small,
  mark,
  portraitTop,
}: {
  /** Whose picture it is: the same one's next picture takes the last one's place once it has come. */
  of: string | number;
  src: string | null | undefined;
  /** A smaller copy of the same picture, likely here already. */
  small?: string | null;
  mark: React.ReactNode;
  /** A photo of a person is cropped from near its top (ArtImage). */
  portraitTop?: boolean;
}): React.JSX.Element {
  return (
    <Fragment key={of}>
      <span
        className="liner-mark absolute inset-0 grid place-items-center"
        aria-hidden
        data-liner-picture-mark
      >
        {mark}
      </span>
      {small && small !== src && (
        <span className="absolute inset-0">
          <ArtImage src={small} portraitTop={portraitTop} fallback={null} />
        </span>
      )}
      <span className="absolute inset-0">
        <ArtImage src={src} standIn portraitTop={portraitTop} fallback={null} />
      </span>
    </Fragment>
  );
}
