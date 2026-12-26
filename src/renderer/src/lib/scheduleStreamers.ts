import type { Schedule } from "@shared/model";
import { isAnotherStreamer } from "@shared/streamerHost";
import { FACT_SEP } from "@/lib/mediaFacts";

/** A streamer a schedule can name. */
export interface NamedStreamer {
  udn: string;
  name: string;
  /** Its model and address, telling two of a name apart. */
  detail: string;
}

/** The streamers a schedule can name, each once: the ones that say who they are (by udn, a schedule's
 *  own way of naming one), and the one it already names, though nothing has seen it lately. */
export function streamersToName(
  listed: ReadonlyArray<{ udn: string; friendlyName: string; model: string; host: string }>,
  named: Schedule["streamer"],
): NamedStreamer[] {
  const out: NamedStreamer[] = [];
  const has = (udn: string): boolean => out.some((s) => !isAnotherStreamer(s.udn, udn));
  for (const d of listed)
    if (d.udn && !has(d.udn))
      out.push({
        udn: d.udn,
        name: d.friendlyName,
        detail: [d.model, d.host].filter(Boolean).join(FACT_SEP),
      });
  if (named && !has(named.udn)) out.push({ udn: named.udn, name: named.name, detail: "" });
  return out;
}

/** What naming another streamer changes: the streamer, and the preset, which was the other one's
 *  (a slot's number says nothing of what the next streamer keeps in it). `window` is the udn of the
 *  streamer the window shows, which a schedule naming none acts on. */
export function streamerPatch(
  s: Pick<Schedule, "streamer" | "presetId">,
  next: { udn: string; name: string } | null,
  window: string | null,
): Partial<Schedule> {
  const was = s.streamer?.udn ?? window;
  const now = next?.udn ?? window;
  const same = was === now || (was != null && now != null && !isAnotherStreamer(was, now));
  return {
    streamer: next && { udn: next.udn, name: next.name },
    ...(same ? {} : { presetId: null }),
  };
}
