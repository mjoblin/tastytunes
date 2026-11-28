import { Fragment } from "react";
import { Chord, Key, MOD_KEY, Path } from "@/components/chrome/KeyCaps";
import type { Tip } from "@/lib/tips";

/** A tip's sentence, its keys as caps and its places as links (chrome/KeyCaps); `before` runs
 *  ahead of a place's link (the Tips window closing). */
export function TipText({ tip, before }: { tip: Tip; before?: () => void }): React.JSX.Element {
  return (
    <>
      {tip.pieces.map((p, i) =>
        typeof p === "string" ? (
          <Fragment key={i}>{p}</Fragment>
        ) : "key" in p ? (
          <Key key={i}>{p.key}</Key>
        ) : "chord" in p ? (
          <Chord key={i} keys={p.chord.map((k) => (k === "mod" ? MOD_KEY : k))} />
        ) : (
          <Path key={i} to={p.place} before={before} />
        ),
      )}
    </>
  );
}
