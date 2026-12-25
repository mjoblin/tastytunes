/**
 * A MUSICBRAINZ ID, ITS SHAPE ONCE: the test of one (exact, or it goes into an address or a saved
 * file as whatever it was), and the one in a page's or a picture's address. Lower case, as
 * MusicBrainz writes them.
 */
const SHAPE = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const WHOLE = new RegExp(`^${SHAPE}$`);
const TYPED = new RegExp(`^\\s*(${SHAPE})\\s*$`, "i");

/** Whether `v` is an id and nothing else. */
export const isMbid = (v: unknown): v is string => typeof v === "string" && WHOLE.test(v);

/** `v` as an id, in lower case and with no space around it; null when it isn't one. */
export const mbidOf = (v: unknown): string | null =>
  typeof v === "string" ? (TYPED.exec(v)?.[1].toLowerCase() ?? null) : null;

type MbKind = "artist" | "release" | "release-group" | "recording";
const inAddress = (kind: MbKind): RegExp => new RegExp(`/${kind}/(${SHAPE})(?:[/?#]|$)`, "i");
const IN: Record<MbKind, RegExp> = {
  artist: inAddress("artist"),
  release: inAddress("release"),
  "release-group": inAddress("release-group"),
  recording: inAddress("recording"),
};

/** The id of a `kind` in an address that names one: a MusicBrainz page (the musicbrainzUrl a held
 *  answer keeps), or the Cover Art Archive's picture of it. */
export const mbIdIn = (url: string | null | undefined, kind: MbKind): string | null =>
  IN[kind].exec(url ?? "")?.[1].toLowerCase() ?? null;
