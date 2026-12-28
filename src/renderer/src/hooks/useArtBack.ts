import { useRef } from "react";
import { useWhenBack } from "@/hooks/useWhenBack";
import { ART_RETRY_MS, artRetryUrl } from "@/lib/artRetry";
import { heardFrom, picturesFrom } from "@/lib/backAgain";
import { inTurn } from "@/lib/pageLine";

/** Whether a picture comes, asked for out of sight. */
const comes = (url: string): Promise<boolean> =>
  new Promise((said) => {
    const img = new Image();
    img.onload = () => said(true);
    img.onerror = () => said(false);
    img.src = url;
  });

/**
 * A PICTURE GIVEN UP ON IS LOOKED FOR AGAIN WHILE IT IS SHOWN (0.20.0, lib/backAgain): one asked for
 * while its server was away (a computer asleep, the streamer starting up) stayed a plain disc after
 * the server was back, until it was drawn afresh. Looked for out of sight, so what stands in its
 * place stands until it comes; `came` is told the try to draw it by (artRetryUrl), and the others
 * of that server follow.
 */
export function useArtBack(src: string | null, failed: boolean, came: (n: number) => void): void {
  const tries = useRef(ART_RETRY_MS.length);
  useWhenBack(picturesFrom(src), failed && src != null, () => {
    if (!src) return;
    const n = ++tries.current;
    void inTurn("picture", () => comes(artRetryUrl(src, n))).then((ok) => {
      if (!ok) return;
      came(n);
      heardFrom(picturesFrom(src));
    });
  });
}
