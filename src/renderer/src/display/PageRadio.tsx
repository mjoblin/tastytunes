import { useContext, useEffect, useRef, useState } from "react";
import { FACT_SEP, type RadioStation } from "@shared/model";
import { playingStationName } from "@shared/smoip";
import { nameKey } from "@shared/keys";
import { tt } from "@/api";
import { useStore } from "@/store";
import { cx } from "@/lib/format";
import { SHEET_HEAD_TOP, SheetHeadStart } from "@/lib/pageSheet";
import { RADIO_CATEGORIES, RADIO_DEBOUNCE_MS, stationLines } from "@/lib/radio";
import { ScreenTitle } from "@/components/chrome/Chrome";
import { FilterInput } from "@/components/controls/FilterInput";
import { MediaRow } from "@/components/media/MediaRow";
import { playStation, wasDone } from "./control";
import { TUNING_WINDOW_MS } from "@/hooks/useStationTuning";
import { useTapWait } from "./useTapWait";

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

/** The categories as chips: the directory's top stations first. */
const CHIPS: Array<{ id: string | null; label: string }> = [
  { id: null, label: "Top stations" },
  ...RADIO_CATEGORIES.map((c) => ({ id: c.label, label: c.label })),
];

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

  // the way back before the title (lib/pageSheet, display/PageLiner SheetBack)
  const headStart = useContext(SheetHeadStart);
  return (
    <div data-page-radio className="relative flex h-full min-h-0 flex-col">
      {/* level with the close at the top right (lib/pageSheet) */}
      <header
        className={cx(
          "flex flex-wrap items-center gap-3 pb-3 pl-8 pr-[4.5rem] max-sm:pl-4",
          SHEET_HEAD_TOP,
        )}
      >
        {headStart}
        <ScreenTitle>Radio</ScreenTitle>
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
      {/* the categories, a row that scrolls sideways (a swipe begun on it isn't the page's) */}
      <div
        data-page-radio-chips
        className="flex shrink-0 gap-2 overflow-x-auto px-8 pb-3 max-sm:px-4 [scrollbar-width:none]"
      >
        {CHIPS.map((c) => {
          const on = !query.trim() && c.id === cat;
          return (
            <button
              key={c.label}
              type="button"
              aria-pressed={on}
              onClick={() => setCat(c.id)}
              className={cx(
                "h-10 shrink-0 rounded-full px-4 text-[14px] ring-1 [-webkit-tap-highlight-color:transparent] motion-safe:active:scale-[0.97]",
                on ? "bg-veil2 text-ink ring-edge2" : "bg-panel/60 text-dim ring-edge",
              )}
            >
              {c.label}
            </button>
          );
        })}
      </div>
      {refused && (
        <div
          role="status"
          data-page-radio-refused
          className="px-8 pb-2 text-[14px] text-dim max-sm:px-4"
        >
          TastyTunes couldn&apos;t start that station.
        </div>
      )}
      <div
        ref={scrollRef}
        data-page-radio-list
        onScroll={(e) => {
          mem.scroll = e.currentTarget.scrollTop;
        }}
        className="fade-edges min-h-0 flex-1 overflow-y-auto overscroll-contain px-8 pt-1 pb-[calc(env(safe-area-inset-bottom,0px)+2rem)] max-sm:px-3 [--fade-top-solid:8px] [--fade-bottom:16px]"
      >
        <div className="mx-auto max-w-3xl space-y-1.5">
          {stations == null ? (
            <div className="pt-10 text-center text-[15px] text-dim">Finding stations</div>
          ) : stations.length === 0 ? (
            <div className="pt-10 text-center text-[15px] text-dim">
              {unreached
                ? "TastyTunes couldn't reach the station directory."
                : query.trim()
                  ? `No stations for “${query.trim()}”.`
                  : "No stations here right now."}
            </div>
          ) : (
            stations.map((st) => {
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
                      <span className="font-mono text-[11px] uppercase text-faint">{quality}</span>
                    ) : undefined
                  }
                />
              );
            })
          )}
          {stations != null && stations.length > 0 && (
            <div className="microlabel px-1 pt-4">
              stations from radio-browser.info{FACT_SEP}community directory
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
