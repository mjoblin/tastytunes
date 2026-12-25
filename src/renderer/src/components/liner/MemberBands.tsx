import { useMemo, useState } from "react";
import type { BandMember, MemberBands as Found } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { Lru } from "@/lib/lru";
import { touchSized } from "@/lib/onDisplayPage";
import { Chip } from "@/components/chrome/Chrome";
import { PartialNote, UnansweredNote } from "@/components/notes/NotesText";
import type { LinerSubject } from "./useLinerSubject";
import { useSettledAnswer } from "./useSettledAsk";
import { Asking } from "./Arriving";
import { ArtistTies } from "./ArtistTies";
import { yearsOf } from "./bandLayout";
import { bandsOfMember, memberChoices, type MemberChoice } from "./memberChoices";

/** The member last chosen for a band, so coming back from one of their bands finds them still
 *  chosen. For the session: a band looked at tomorrow starts with everyone. */
const chosenFor = new Lru<string, string>(100);

/**
 * THE BANDS AROUND THEM (0.19.0, the Artist tab), under who played and when: the other bands a
 * band's members are or were in, each saying whose, or a person's own bands (main
 * lookups/memberBands, a request a member the first time, so its heading says it is on its way);
 * the library's first, each an artist card (ArtistTies) holding the screen on that band. With two
 * members or more to tell apart, a row of names shows one member's alone. Members MusicBrainz
 * didn't answer for are asked about again while the section shows, and it says so.
 */
export function MemberBands({
  name,
  subject,
  kind,
  lineup,
}: {
  name: string;
  subject: LinerSubject;
  /** What their notes say they are: nothing is asked of an artist who is neither. */
  kind: Found["kind"] | null;
  /** The band's lineup, which says who was in it longest. */
  lineup: readonly BandMember[];
}): React.JSX.Element | null {
  const notesOn = useStore((s) => s.settings.artistInfo);
  const mbid = subject.artistId ?? null;
  const key = mbid ? `${name}\u0000${mbid}` : name;
  const {
    value: found,
    unanswered,
    partial,
  } = useSettledAnswer<Found>("member-bands", subject, notesOn && kind ? key : null, () =>
    tt.memberBands(name, mbid),
  );
  const [chosen, setChosen] = useState<{ key: string; member: string | null } | null>(null);
  const choices = useMemo(
    () => memberChoices(found?.bands ?? [], lineup, yearsOf(new Date())),
    [found, lineup],
  );
  const wanted = chosen?.key === key ? chosen.member : (chosenFor.peek(key) ?? null);
  const member = choices.some((c) => c.name === wanted) ? wanted : null;
  const choose = (next: string | null): void => {
    if (next) chosenFor.set(key, next);
    else chosenFor.delete(key);
    setChosen({ key, member: next });
  };
  const label = kind === "person" ? "Bands" : "Members' other bands";
  if (found === undefined) return <Asking label={label} />;
  if (unanswered)
    return (
      <section className="flex flex-col gap-2.5 pt-2" data-liner-member-bands-unanswered>
        <div className="microlabel text-dim">{label}</div>
        <UnansweredNote
          again={unanswered === "again"}
          what={kind === "person" ? "Their bands" : "The members' other bands"}
        />
      </section>
    );
  if (!found?.bands.length) return null;
  return (
    <ArtistTies
      label={label}
      ties={bandsOfMember(found.bands, member)}
      beside={choices.length > 0}
      about={`${key}\u0000${member ?? ""}`}
      attrs={{ "data-liner-member-bands": found.bands.length }}
      cardAttr="data-liner-member-band"
      choose={
        choices.length > 1 && (
          <MemberNames
            choices={choices}
            bands={found.bands.length}
            chosen={member}
            choose={choose}
          />
        )
      }
      note={
        partial === "again" ? (
          <UnansweredNote again />
        ) : partial === "spent" ? (
          <PartialNote />
        ) : null
      }
    />
  );
}

/** Whose bands to show: everyone's, or one member's, each with how many (the discography's own
 *  toggle chips, here one at a time; the chosen member pressed again brings everyone back). */
function MemberNames({
  choices,
  bands,
  chosen,
  choose,
}: {
  choices: readonly MemberChoice[];
  /** How many bands there are between them. */
  bands: number;
  chosen: string | null;
  choose: (member: string | null) => void;
}): React.JSX.Element {
  const chips: Array<{ member: string | null; bands: number }> = [
    { member: null, bands },
    ...choices.map((c) => ({ member: c.name, bands: c.bands })),
  ];
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Members">
      {chips.map((c) => {
        const on = c.member === chosen;
        return (
          <Chip
            key={c.member ?? "\u0000everyone"}
            type="button"
            state={on ? "active" : "idle"}
            size={touchSized() ? "mid" : "md"}
            aria-pressed={on}
            onClick={() => choose(on ? null : c.member)}
            className="gap-1.5 motion-safe:active:scale-95"
            data-liner-member-choice={c.member ?? ""}
          >
            {c.member ?? "Everyone"}
            <span className="tabular-nums opacity-70">{c.bands}</span>
          </Chip>
        );
      })}
    </div>
  );
}
