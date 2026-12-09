import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { FACT_SEP, type RadioStation } from "@shared/model";
import { playingStationName } from "@shared/smoip";
import { nameKey } from "@shared/keys";
import { tt } from "@/api";
import { useStore } from "@/store";
import { cx } from "@/lib/format";
import { PANEL_ON_SHEET, SHEET_COLUMN, SHEET_HEAD_COLUMN, SHEET_HEAD_TOP } from "@/lib/pageSheet";
import {
  RADIO_CATEGORIES,
  RADIO_DECADES,
  RADIO_DEBOUNCE_MS,
  RADIO_GENRES,
  stationLines,
} from "@/lib/radio";
import { GAP_BETWEEN, ScreenTitle } from "@/components/chrome/Chrome";
import { FilterInput } from "@/components/controls/FilterInput";
import { MediaRow } from "@/components/media/MediaRow";
import { playStation, wasDone } from "./control";
import { TUNING_WINDOW_MS } from "@/hooks/useStationTuning";
import { useTapWait } from "./useTapWait";
import { PANEL_BODY } from "./PageTabs";
import { PagePicker } from "./PagePicker";
import { useWaited } from "@/components/liner/Arriving";

/**
 * RADIO ON A SECOND SCREEN (0.18.0): the window's Radio for a finger, over the page as Liner Notes
 * and the Library are (display/PageLiner, one history), opened from its round button where the app
 * lets this screen start music. The directory's top stations to begin with, its categories (the
 * window's own, lib/radio) and a search as you type; a tap plays the station as the window's Radio
 * does, the row tuning until it plays. Main plays only a station a directory answer handed this
 * page (main/app/display), and nothing is saved, hearted or kept as a preset from here.
 */

/** How long a refused station's line stands. */
const REFUSED_MS = 4_000;

/** What the panel keeps while the page lives: the words typed, the category, where the list was. */
const mem: { query: string; cat: string | null; scroll: number } = {
  query: "",
  cat: null,
  scroll: 0,
};

/** The genres and the decades as each picker's options (a category is chosen by its label). */
const GENRES = RADIO_GENRES.map((c) => ({ value: c.label, label: c.label }));
const DECADES = RADIO_DECADES.map((c) => ({ value: c.label, label: c.label }));

export function PageRadio(): React.JSX.Element {
  const [query, setQueryState] = useState(mem.query);
  const [cat, setCatState] = useState<string | null>(mem.cat);
  const [stations, setStations] = useState<RadioStation[] | null>(null);
  /** The directory couldn't be read: the empty list says so. */
  const [unreached, setUnreached] = useState(false);
  const asked = useRef(0);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const setQuery = (q: string): void => {
    mem.query = q;
    mem.scroll = 0;
    setQueryState(q);
  };
  const setCat = (c: string | null): void => {
    mem.cat = c;
    mem.query = "";
    mem.scroll = 0;
    setQueryState("");
    setCatState(c);
  };
  // the category among a picker's own, while no search has taken over from it
  const chosen = (among: ReadonlyArray<{ label: string }>): string | null =>
    !query.trim() && cat != null && among.some((c) => c.label === cat) ? cat : null;

  // the list asked for: a search as it is typed (after the window's pause), else a category's,
  // else the directory's top; the latest ask wins
  useEffect(() => {
    const seq = ++asked.current;
    const q = query.trim();
    const tags = RADIO_CATEGORIES.find((c) => c.label === cat)?.tags ?? null;
    const ask = (): Promise<RadioStation[]> =>
      q ? tt.radioSearch(q) : tags ? tt.radioByTags(tags) : tt.radioTop();
    const t = setTimeout(
      () => {
        setStations(null);
        setUnreached(false);
        void ask().then(
          (got) => {
            if (seq === asked.current) setStations(got);
          },
          // a read that failed (the app restarting, the network blinking) says so, never a list
          // that stays "Finding stations"
          () => {
            if (seq !== asked.current) return;
            setStations([]);
            setUnreached(true);
          },
        );
      },
      q ? RADIO_DEBOUNCE_MS : 0,
    );
    return () => clearTimeout(t);
  }, [query, cat]);

  // back to where the list was, once it is there
  useEffect(() => {
    if (stations && scrollRef.current && mem.scroll > 0) scrollRef.current.scrollTop = mem.scroll;
  }, [stations]);

  const playing = useStore((s) => playingStationName(s.playState));
  // a tap's tuning until the station plays, given up after the window's own wait if the stream
  // never lands (display/useTapWait, hooks/useStationTuning's one number)
  const { tapped: tuning, tap } = useTapWait<{ id: string; name: string }>(
    (t) => playing === nameKey(t.name),
    TUNING_WINDOW_MS,
  );
  // a station the app refused (one a directory answer never named this run, after a relaunch, or
  // the streamer gone) says so for a moment, rather than its spinner simply stopping
  const [refused, setRefused] = useState(false);
  useEffect(() => {
    if (!refused) return;
    const t = setTimeout(() => setRefused(false), REFUSED_MS);
    return () => clearTimeout(t);
  }, [refused]);
  const play = (st: RadioStation): void => {
    setRefused(false);
    void tap({ id: st.uuid, name: st.name }, () => playStation(st.uuid)).then((answer) => {
      if (!wasDone(answer)) setRefused(true);
    });
  };

  return (
    <div data-page-radio className="relative flex h-full min-h-0 flex-col">
      {/* level with the close at the top right, in Liner Notes' column (lib/pageSheet): the title,
          the categories and the search on one row, as Liner Notes' and the Library's heads are,
          the search wrapping under them where the column is narrow, close under the row above
          (the toolbar rows' gap, as theirs) */}
      <header
        className={cx(
          "flex flex-wrap items-center pb-3",
          GAP_BETWEEN,
          SHEET_HEAD_COLUMN,
          SHEET_HEAD_TOP,
        )}
      >
        <ScreenTitle>Radio</ScreenTitle>
        {/* the categories as the window's Radio has them (lib/radio's two pickers, one choice): Top
            stations a chip, lit while nothing else is chosen, then Genre and Decade, each a pill
            opening its list (display/PagePicker), choosing one clearing the other; in the head with
            the title and the search, as Liner Notes' tabs and the Library's are */}
        <div data-page-radio-chips className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={!query.trim() && cat == null}
            data-page-radio-top
            onClick={() => setCat(null)}
            className={cx(
              "h-11 shrink-0 rounded-full px-4 text-[14px] ring-1 [-webkit-tap-highlight-color:transparent] motion-safe:active:scale-[0.97]",
              !query.trim() && cat == null
                ? "bg-veil2 text-ink ring-edge2"
                : "bg-panel/70 text-dim ring-edge",
            )}
          >
            Top stations
          </button>
          <PagePicker
            options={GENRES}
            value={chosen(RADIO_GENRES)}
            onChange={setCat}
            label={chosen(RADIO_GENRES) ?? "Genre"}
            listLabel="Genre"
            chevron
            lit={chosen(RADIO_GENRES) != null}
            clearLabel="Any genre"
            onClear={() => setCat(null)}
            attrs={{ "data-page-radio-genre": "" }}
          />
          <PagePicker
            options={DECADES}
            value={chosen(RADIO_DECADES)}
            onChange={setCat}
            label={chosen(RADIO_DECADES) ?? "Decade"}
            listLabel="Decade"
            chevron
            lit={chosen(RADIO_DECADES) != null}
            clearLabel="Any decade"
            onClear={() => setCat(null)}
            attrs={{ "data-page-radio-decade": "" }}
          />
        </div>
        <div className="flex min-w-0 flex-1 basis-60 justify-end">
          <div className="min-w-0 flex-1 max-w-80" data-page-radio-search>
            <FilterInput
              size="touch"
              fill
              placeholder="Search stations"
              value={query}
              onChange={setQuery}
              shown={stations?.length ?? 0}
              total={stations?.length ?? 0}
            />
          </div>
        </div>
      </header>
      {refused && (
        <div
          role="status"
          data-page-radio-refused
          className={cx("pb-2 text-[14px] text-dim", SHEET_COLUMN)}
        >
          TastyTunes couldn&apos;t start that station.
        </div>
      )}
      {/* the stations in Liner Notes' panel (lib/pageSheet PANEL_ON_SHEET), in its column: a list
          is read, so it sits in the frame lists and words do, its body scrolling inside and fading
          at each end as the list panel's does (PageTabs' PANEL_BODY); the Library's wall of covers
          alone takes the whole width */}
      <div
        className={cx(
          "flex min-h-0 flex-1 flex-col pb-[max(1.25rem,env(safe-area-inset-bottom,0px))]",
          SHEET_COLUMN,
        )}
      >
        <div
          data-page-radio-panel
          className={cx(
            "flex w-full min-h-0 max-w-[820px] flex-1 flex-col overflow-hidden",
            PANEL_ON_SHEET,
          )}
        >
          {stations == null || stations.length === 0 ? (
            // keyed by what it says, so a new ask after an empty answer waits its moment afresh
            <RadioState key={stations == null ? "finding" : "none"} waiting={stations == null}>
              {stations == null
                ? "Finding stations"
                : unreached
                  ? "TastyTunes couldn't reach the station directory."
                  : query.trim()
                    ? `No stations for “${query.trim()}”.`
                    : "No stations here right now."}
            </RadioState>
          ) : (
            <div
              ref={scrollRef}
              data-page-radio-list
              onScroll={(e) => {
                mem.scroll = e.currentTarget.scrollTop;
              }}
              className={cx(PANEL_BODY, "space-y-1.5")}
            >
              {stations.map((st) => {
                const { subtitle, quality } = stationLines(st);
                const on = playing != null && nameKey(st.name) === playing;
                const isTuning = !on && tuning?.id === st.uuid;
                return (
                  <MediaRow
                    key={st.uuid}
                    touch
                    attrs={{ "data-page-radio-row": st.name }}
                    title={st.name}
                    subtitle={subtitle || undefined}
                    artUrl={st.favicon}
                    kind="station"
                    playing={on}
                    tuning={isTuning}
                    onClick={() => play(st)}
                    meta={
                      quality ? (
                        <span className="font-mono text-[11px] uppercase text-faint">
                          {quality}
                        </span>
                      ) : undefined
                    }
                  />
                );
              })}
              <div className="microlabel px-1 pt-4">
                stations from radio-browser.info{FACT_SEP}community directory
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** WHAT THE PANEL SAYS WITHOUT STATIONS, centered in it (its frame always the column's height, so
 *  it holds still while a list comes and goes): finding, with the rows' own spinner (MediaRow's
 *  tuning mark, a step larger, dim rather than gold) once the ask has taken a moment and easing in
 *  as Liner Notes' asks do (useWaited, .liner-arrive), the words alone under reduced motion; or why
 *  there are none. */
function RadioState({
  waiting,
  children,
}: {
  waiting: boolean;
  children: React.ReactNode;
}): React.JSX.Element | null {
  const waited = useWaited();
  if (waiting && !waited) return null;
  return (
    <div
      data-page-radio-state={waiting ? "finding" : "none"}
      aria-busy={waiting || undefined}
      className="liner-arrive flex flex-1 items-center justify-center gap-2.5 px-6 text-center text-[15px] text-dim"
    >
      {waiting && <Loader2 size={16} className="spin shrink-0 text-faint motion-reduce:hidden" />}
      <span>{children}</span>
    </div>
  );
}
