import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { FACT_SEP, type RadioStation } from "@shared/model";
import { tt } from "@/api";
import { useWhenBack } from "@/hooks/useWhenBack";
import { cx } from "@/lib/format";
import { SHEET_COLUMN, SHEET_HEAD_COLUMN, SHEET_HEAD_GAP, SHEET_HEAD_TOP } from "@/lib/pageSheet";
import { RADIO_CATEGORIES, RADIO_DECADES, RADIO_DEBOUNCE_MS, RADIO_GENRES } from "@/lib/radio";
import { ScreenTitle } from "@/components/chrome/Chrome";
import { FilterInput } from "@/components/controls/FilterInput";
import { STATION_REFUSED, StationLine, useStationTap } from "./pageRows";
import { PANEL_BODY } from "./PageTabs";
import { PagePicker } from "./PagePicker";
import { SheetPanel } from "./SheetPanel";
import { useWaited } from "@/components/liner/Arriving";

/**
 * RADIO ON A SECOND SCREEN (0.18.0): the window's Radio for a finger, over the page as Liner Notes
 * and the Library are (display/PageLiner, one history), opened from its round button where the app
 * lets this screen start music. The directory's top stations to begin with, its categories (the
 * window's own, lib/radio) and a search as you type; a tap plays the station as the window's Radio
 * does, the row tuning until it plays. Main plays only a station a directory answer handed this
 * page (main/app/display), and nothing is saved, hearted or kept as a preset from here.
 */

/** What the panel keeps while the page lives: the words typed, the category, where the list was. */
const mem: { query: string; cat: string | null; scroll: number } = {
  query: "",
  cat: null,
  scroll: 0,
};

/** The genres and the decades as each picker's options (a category is chosen by its label). */
const GENRES = RADIO_GENRES.map((c) => ({ value: c.label, label: c.label }));
const DECADES = RADIO_DECADES.map((c) => ({ value: c.label, label: c.label }));

/** The list asked for: a search's, else a category's, else the directory's top. */
function askList(query: string, cat: string | null): Promise<RadioStation[]> {
  const q = query.trim();
  const tags = RADIO_CATEGORIES.find((c) => c.label === cat)?.tags ?? null;
  return q ? tt.radioSearch(q) : tags ? tt.radioByTags(tags) : tt.radioTop();
}

export function PageRadio(): React.JSX.Element {
  const [query, setQueryState] = useState(mem.query);
  const [cat, setCatState] = useState<string | null>(mem.cat);
  const [stations, setStations] = useState<RadioStation[] | null>(null);
  /** The directory couldn't be read: the empty list says so, with a way to ask again. */
  const [unreached, setUnreached] = useState(false);
  const [again, setAgain] = useState(0);
  /** Another list is on its way. The one there stands until it comes, dimmed once that has taken a
   *  moment: it had given way to an empty panel at every pause in the typing. */
  const [asking, setAsking] = useState(false);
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
    const t = setTimeout(
      () => {
        setAsking(true);
        // nothing to stand meanwhile: finding, never the last answer's "none"
        setStations((s) => (s?.length ? s : null));
        void askList(query, cat).then(
          (got) => {
            if (seq !== asked.current) return;
            setStations(got);
            setUnreached(false);
            setAsking(false);
          },
          // a read that failed (the app restarting, the network blinking) says so, never a list
          // that stays "Finding stations"
          () => {
            if (seq !== asked.current) return;
            setStations([]);
            setUnreached(true);
            setAsking(false);
          },
        );
      },
      query.trim() ? RADIO_DEBOUNCE_MS : 0,
    );
    return () => clearTimeout(t);
  }, [query, cat, again]);
  // while it says the directory couldn't be read it goes on asking (lib/backAgain)
  useWhenBack("stations", unreached, () => {
    const seq = asked.current;
    askList(query, cat).then(
      (got) => {
        if (seq !== asked.current) return;
        setStations(got);
        setUnreached(false);
      },
      () => {},
    );
  });

  // back to where the list was, once it is there; one asked for since starts at its top
  const cameBack = useRef(false);
  useEffect(() => {
    if (!stations || !scrollRef.current) return;
    scrollRef.current.scrollTop = cameBack.current ? 0 : mem.scroll;
    cameBack.current = true;
  }, [stations]);

  const tap = useStationTap();

  return (
    <div data-page-radio className="relative flex h-full min-h-0 flex-col">
      {/* level with the close at the top right, in Liner Notes' column (lib/pageSheet): the title,
          the categories and the search on one row, as Liner Notes' and the Library's heads are,
          the search wrapping under them where the column is narrow, spaced as every head on the
          page */}
      <header
        className={cx(
          "flex flex-wrap items-center pb-3",
          SHEET_HEAD_GAP,
          SHEET_HEAD_COLUMN,
          SHEET_HEAD_TOP,
        )}
      >
        <ScreenTitle>Radio</ScreenTitle>
        {/* the categories as the window's Radio has them (lib/radio's two pickers, one choice): Top
            stations a chip, lit while nothing else is chosen, then Genre and Decade, each a pill
            opening its list (display/PagePicker), choosing one clearing the other; in the head with
            the title and the search, as Liner Notes' tabs and the Library's are */}
        <div
          data-page-radio-chips
          className="flex min-w-0 items-center gap-2 max-sm:w-full sm:flex-wrap"
        >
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
        {/* on a tablet always on this row, on the smallest iPad upright in what the longest genre
            leaves it; under it on a phone, where it has the whole width */}
        <div className="flex min-w-0 flex-1 basis-60 justify-end min-[700px]:basis-24">
          <div className="min-w-0 flex-1 max-w-80" data-page-radio-search>
            <FilterInput
              size="touch"
              fill
              counted={false}
              placeholder="Search stations"
              value={query}
              onChange={setQuery}
              shown={0}
              total={0}
            />
          </div>
        </div>
      </header>
      {tap.refused && (
        <div
          role="status"
          data-page-radio-refused
          className={cx("pb-2 text-[14px] text-dim", SHEET_COLUMN)}
        >
          {STATION_REFUSED}
        </div>
      )}
      {/* the stations in Liner Notes' panel, in its column (display/SheetPanel), its body scrolling
          inside and fading at each end as the list panel's does (PageTabs' PANEL_BODY) */}
      <SheetPanel attrs={{ "data-page-radio-panel": "" }}>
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
            {unreached && stations != null && (
              <button
                type="button"
                data-page-radio-retry
                onClick={() => setAgain((n) => n + 1)}
                className="h-11 shrink-0 rounded-full bg-panel/70 px-4 text-[14px] text-dim ring-1 ring-edge [-webkit-tap-highlight-color:transparent] motion-safe:active:scale-[0.97]"
              >
                Retry
              </button>
            )}
          </RadioState>
        ) : (
          <div
            ref={scrollRef}
            data-page-radio-list
            aria-busy={asking || undefined}
            onScroll={(e) => {
              mem.scroll = e.currentTarget.scrollTop;
            }}
            className={cx(
              PANEL_BODY,
              "space-y-1.5",
              asking && "opacity-50 transition-opacity delay-300 duration-300",
            )}
          >
            {stations.map((st) => (
              <StationLine key={st.uuid} station={st} tap={tap} />
            ))}
            <div className="microlabel px-1 pt-4">
              stations from radio-browser.info{FACT_SEP}community directory
            </div>
          </div>
        )}
      </SheetPanel>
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
      className="liner-arrive flex flex-1 flex-wrap content-center items-center justify-center gap-2.5 px-6 text-center text-[15px] text-dim"
    >
      {waiting && <Loader2 size={16} className="spin shrink-0 text-faint motion-reduce:hidden" />}
      <span>{children}</span>
    </div>
  );
}
