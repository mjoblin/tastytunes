import type { MemberBands as Found } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import type { LinerSubject } from "./useLinerSubject";
import { useSettledAsk } from "./useSettledAsk";
import { Asking } from "./Arriving";
import { ArtistTies } from "./ArtistTies";
import { listed } from "@shared/listed";

/**
 * THE BANDS AROUND THEM (0.19.0, the Artist tab), under who played and when: the other bands a
 * band's members are or were in, each saying whose, or a person's own bands (main
 * lookups/memberBands, a request a member the first time, so its heading says it is on its way);
 * the library's first, each an artist card (ArtistTies) holding the screen on that band.
 */
export function MemberBands({
  name,
  subject,
  kind,
}: {
  name: string;
  subject: LinerSubject;
  /** What their notes say they are: nothing is asked of an artist who is neither. */
  kind: Found["kind"] | null;
}): React.JSX.Element | null {
  const notesOn = useStore((s) => s.settings.artistInfo);
  const mbid = subject.artistId ?? null;
  const found = useSettledAsk<Found>(
    "member-bands",
    subject,
    notesOn && kind ? (mbid ? `${name}\u0000${mbid}` : name) : null,
    () => tt.memberBands(name, mbid),
  );
  const label = kind === "person" ? "Bands" : "Members' other bands";
  if (found === undefined) return <Asking label={label} />;
  if (!found?.bands.length) return null;
  return (
    <ArtistTies
      label={label}
      ties={found.bands.map((b) =>
        b.members.length ? { ...b, line: listed([...new Set(b.members)]) } : b,
      )}
      attrs={{ "data-liner-member-bands": found.bands.length }}
      cardAttr="data-liner-member-band"
    />
  );
}
