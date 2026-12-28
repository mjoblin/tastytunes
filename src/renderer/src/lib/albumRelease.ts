import type { AlbumReleasePick, AlbumReleaseRef, AlbumReleaseState } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { undoable } from "@/lib/undoStep";

/** What puts an album's match back as it was: the release someone chose (or none), else the app's
 *  own match, made again. */
const asItWas = ({ match }: AlbumReleaseState): AlbumReleasePick =>
  !match?.chosen ? { again: true } : match.release ? { release: match.release } : { none: true };

/** WHICH RELEASE AN ALBUM IS, chosen (0.20.0: a step of undo, lint undo-step). `was` is its match
 *  before. Everything that reads the album's release reads it again. */
export async function chooseRelease(
  ref: AlbumReleaseRef,
  pick: AlbumReleasePick,
  was: AlbumReleaseState | null,
): ReturnType<typeof tt.chooseAlbumRelease> {
  const { bumpReleaseNonce } = useStore.getState();
  const got = await tt.chooseAlbumRelease(ref, pick);
  if (!got.ok) return got;
  bumpReleaseNonce();
  if (was && JSON.stringify(got.state.match) !== JSON.stringify(was.match))
    undoable(`Choose the Release of “${was.title}”`, async () => {
      const back = await tt
        .chooseAlbumRelease(ref, asItWas(was))
        .catch(() => ({ ok: false as const, why: "Couldn't put the release back." }));
      if (!back.ok) return { refused: back.why };
      bumpReleaseNonce();
    });
  return got;
}
