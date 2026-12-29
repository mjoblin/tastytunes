import { useCallback, useEffect, useState } from "react";
import { tt } from "@/api";
import { SettingRow } from "@/components/settings/SettingsKit";
import { SecretKeyRow, type SecretKeySpec } from "@/components/settings/SecretKey";
import { secretKept } from "@/lib/secretKept";

interface Stored {
  saved: boolean;
  ends: string | null;
  encrypted: boolean;
}
/** What the store said of each when last asked: what its row opens on, so nothing under it moves. */
const lastStored = new Map<string, Stored>();

/**
 * A PERSONAL KEY FOR A SERVICE LINER NOTES ASKS (0.18.0, lifted from the fanart.tv key's row as
 * Discogs's token joined it): the reader's own key or token (none of ours ships), checked with
 * the service as it is saved, kept encrypted in the secrets store and shown only by how it ends
 * (SecretKeyRow). It rides Liner notes' lookups, so it waits while those are off.
 */
export function ServiceKeyRow({
  spec,
  lookups,
  hint,
  note,
  row,
}: {
  spec: SecretKeySpec & { id: "fanartKey" | "discogsToken" };
  lookups: boolean;
  /** What it adds, said with Liner notes on; how it is kept is said after it, here. */
  hint: string;
  /** The service's own notice, said small under the row. */
  note?: string;
  /** The row's data attribute, for the suite ("data-fanart-row"). */
  row: `data-${string}`;
}): React.JSX.Element {
  const [stored, setStored] = useState<Stored | null>(() => lastStored.get(spec.id) ?? null);
  const refresh = useCallback((): void => {
    void tt
      .secretsStatus()
      .then((s) => {
        const now = { ...s[spec.id], encrypted: s.encrypted };
        lastStored.set(spec.id, now);
        setStored(now);
      })
      .catch(() => {});
  }, [spec.id]);
  useEffect(() => refresh(), [refresh]);
  const said = !lookups ? `Turn on Liner notes below to use a ${spec.title}.` : hint;
  // nothing until the store has answered; with Liner notes off, only that a saved one isn't encrypted
  const kept =
    stored && (lookups || (stored.saved && !stored.encrypted))
      ? ` ${secretKept(spec.noun, stored.encrypted)}`
      : "";
  return (
    <div {...{ [row]: "" }} className={lookups ? undefined : "opacity-40 pointer-events-none"}>
      <SettingRow label={spec.title} hint={said + kept}>
        <SecretKeyRow
          spec={spec}
          saved={stored?.saved === true}
          ends={stored?.ends ?? null}
          onChanged={refresh}
        />
      </SettingRow>
      {note && <p className="text-[10.5px] text-faint max-w-md -mt-1">{note}</p>}
    </div>
  );
}
