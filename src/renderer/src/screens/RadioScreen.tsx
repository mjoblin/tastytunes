import { useEffect, useMemo, useRef, useState, useEffectEvent } from "react";
import { Heart, RadioTower, RotateCw } from "lucide-react";
import type { RadioStation } from "@shared/model";
import type { Favorite } from "@shared/model";
import { tt } from "@/api";
import { useWidthRoot, WidthColumn } from "@/components/chrome/ScreenWidth";
import { useStore } from "@/store";
import { nameSavedPreset } from "@/lib/presetEdits";
import { toggleFavorite } from "@/lib/favorites";
import {
  playingStationName,
  RADIO_CATEGORIES,
  RADIO_DEBOUNCE_MS,
  RADIO_DECADES,
  RADIO_GENRES,
  stationMenuItems,
} from "@/lib/radio";
import { useStationTuning } from "@/hooks/useStationTuning";
import { useWhenBack } from "@/hooks/useWhenBack";
import { EmptyState } from "@/components/chrome/EmptyState";
import { StationRow } from "@/components/media/StationRow";
import { RowMenu } from "@/components/media/RowMenu";
import { menuAt, openMenuOn } from "@/lib/menuAt";
import { ListKeysContext, useListKeys } from "@/hooks/useListKeys";
import { PresetSavePanel } from "@/components/library/LibraryMenus";
import { PopoverCard } from "@/components/chrome/Overlay";
import { useScrollMemory, useTopForNew } from "@/hooks/useScrollMemory";
import { Chip, ScreenTitle, GAP_WITHIN, pageEdges } from "@/components/chrome/Chrome";
import { FilterInput } from "@/components/controls/FilterInput";
import { PickerPill } from "@/components/controls/PickerPill";
import { FACT_SEP } from "@/lib/mediaFacts";
import { Lru } from "@/lib/lru";
import { nameKey } from "@shared/keys";

/**
 * Internet radio via the radio-browser.info community directory (keyless —
 * lookups run in the main process for the identifying User-Agent and the
 * renderer CSP). Play is device-native: /stream/radio with the station's
 * stream URL, so the streamer does the playing and any controller sees it.
 * Saving uses /zone/save_preset, which snapshots CURRENT playback — that's
 * why the save affordance lives on the playing station's row only.
 */

// Session-scoped like scrollMemory: coming back to the screen restores the
// last search instead of refetching the default rail.
let lastQuery = "";
let lastResults: RadioStation[] | null = null;
let topCache: RadioStation[] | null = null;
let lastCat: string | null = null;
/** The category the words typed took over from, gone back to as they are cleared. */
let catLeft: string | null = null;
// a category's stations for the session, the last 50 categories (lib/lru)
const catCache = new Lru<string, RadioStation[]>(50);

// the curated categories: one home in lib/radio (0.18.0, a second screen's Radio reads them too)
const asOptions = (cats: Array<{ label: string }>): Array<{ value: string; label: string }> =>
  cats.map((c) => ({ value: c.label, label: c.label }));
const GENRE_OPTIONS = asOptions(RADIO_GENRES);
const DECADE_OPTIONS = asOptions(RADIO_DECADES);
const among = (cats: Array<{ label: string }>, cat: string | null): string | null =>
  cats.some((c) => c.label === cat) ? cat : null;

/** The favorites chip's sentinel "category" — local, never fetched. */
const FAV_CAT = "__favorites__";

/** A favorited station rendered through the normal station-row machinery. */
const favAsStation = (f: Extract<Favorite, { kind: "station" }>): RadioStation => ({
  uuid: f.radioBrowserUuid ?? f.url,
  name: f.name,
  url: f.url,
  favicon: f.favicon,
  homepage: null,
  tags: "",
  country: "",
  codec: "",
  bitrate: 0,
});

export function RadioScreen(): React.JSX.Element {
  const playState = useStore((s) => s.playState);
  const showToast = useStore((s) => s.showToast);
  const favorites = useStore((s) => s.favorites);
  const favStations = useMemo(
    () =>
      favorites.filter((f): f is Extract<Favorite, { kind: "station" }> => f.kind === "station"),
    [favorites],
  );
  const favUrls = useMemo(() => new Set(favStations.map((f) => f.url)), [favStations]);

  const [query, setQuery] = useState(lastQuery);
  const [top, setTop] = useState<RadioStation[] | null>(topCache);
  const [results, setResults] = useState<RadioStation[] | null>(lastQuery ? lastResults : null);
  const [searching, setSearching] = useState(false);
  const [topFailed, setTopFailed] = useState(false);
  // the category's or the search's own ask went unanswered (one of them at a time is on screen)
  const [askFailed, setAskFailed] = useState(false);
  const [searchAgain, setSearchAgain] = useState(0);
  const radioDirectory = useStore((s) => s.settings.radioDirectory);
  const jumpToSettingsTab = useStore((s) => s.jumpToSettingsTab);
  const [cat, setCat] = useState<string | null>(lastCat);
  const [catStations, setCatStations] = useState<RadioStation[] | null>(
    lastCat ? (catCache.get(lastCat) ?? null) : null,
  );
  const [catLoading, setCatLoading] = useState(false);
  const [saveFor, setSaveFor] = useState<{ station: RadioStation; x: number; y: number } | null>(
    null,
  );
  const scrollRef = useScrollMemory("radio");
  useTopForNew("radio", `${cat ?? ""}|${query.trim()}`);
  const [menu, setMenu] = useState<{
    title: string;
    x: number;
    y: number;
    items: Array<{ label: string; run(): void }>;
  } | null>(null);

  // The default rail, fetched once per app session. Asked `quietly`, what is said stands meanwhile.
  const loadTop = async (quietly = false): Promise<void> => {
    if (!quietly) {
      setTopFailed(false);
      setTop(null);
    }
    const stations = await tt.radioTop().catch(() => []);
    // the top list is never empty when the directory answers: not kept, so coming back to Radio asks again
    topCache = stations.length > 0 ? stations : null;
    setTop(stations);
    setTopFailed(stations.length === 0);
  };
  useEffect(() => {
    if (topCache == null) void loadTop();
  }, []);

  // Category selection — mutually exclusive with search; results cached per
  // category for the session so hopping between categories is instant.
  const catSeq = useRef(0);
  const loadCat = (label: string, quietly = false): void => {
    const seq = catSeq.current;
    if (!quietly) {
      setCatLoading(true);
      setAskFailed(false);
    }
    const def = RADIO_CATEGORIES.find((c) => c.label === label);
    void tt.radioByTags(def?.tags ?? []).then(
      (stations) => {
        // an empty answer isn't kept, so choosing it again asks again
        if (stations.length > 0) catCache.set(label, stations);
        if (seq !== catSeq.current) return; // selection moved on
        setCatStations(stations);
        setCatLoading(false);
        setAskFailed(false);
      },
      () => {
        if (seq !== catSeq.current) return;
        setCatLoading(false);
        setAskFailed(true);
      },
    );
  };
  const chooseCat = (next: string | null): void => {
    catLeft = null;
    catSeq.current++;
    setAskFailed(false);
    setCat(next);
    lastCat = next;
    setQuery("");
    if (!next || next === FAV_CAT) {
      // favorites are local store state — nothing to fetch or cache
      setCatStations(null);
      setCatLoading(false);
      return;
    }
    const cached = catCache.get(next);
    setCatStations(cached ?? null);
    if (!cached) loadCat(next);
  };
  const pickCat = (label: string): void => chooseCat(cat === label ? null : label);
  // Restore path: screen remounts with a category chosen but nothing cached
  // (e.g. its earlier load came back empty) — fetch again.
  const restoreCategory = useEffectEvent(() => {
    if (cat != null && cat !== FAV_CAT && catStations == null) {
      catSeq.current++;
      loadCat(cat);
    }
    // mount-only
  });
  useEffect(() => restoreCategory(), []);
  const dropCat = (): void => {
    if (cat == null) return;
    catSeq.current++;
    setAskFailed(false);
    setCat(null);
    lastCat = null;
    setCatStations(null);
    setCatLoading(false);
  };

  // Debounced live search; empty query falls back to the rail.
  const searchSeq = useRef(0);
  useEffect(() => {
    lastQuery = query;
    const q = query.trim();
    if (!q) {
      searchSeq.current++; // an ask still out answers nothing now
      setAskFailed(false);
      lastResults = null;
      setResults(null);
      setSearching(false);
      return;
    }
    setSearching(true);
    setAskFailed(false);
    const seq = ++searchSeq.current;
    const t = setTimeout(() => {
      void (async () => {
        try {
          const stations = await tt.radioSearch(q);
          if (seq !== searchSeq.current) return; // superseded by newer keystrokes
          lastResults = stations;
          setResults(stations);
        } catch {
          // the directory didn't answer, which is said, never a list of something else asked for
          if (seq !== searchSeq.current) return;
          lastResults = null;
          setResults(null);
          setAskFailed(true);
        }
        if (seq === searchSeq.current) setSearching(false);
      })();
    }, RADIO_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [query, searchAgain]);
  const retry = (): void => {
    if (query.trim()) setSearchAgain((n) => n + 1);
    else if (cat != null) loadCat(cat);
    else void loadTop();
  };
  const unreached = askFailed || (topFailed && cat == null && !query.trim());
  // while it says the directory is unreachable it goes on asking (lib/backAgain)
  useWhenBack("stations", unreached, () => {
    const q = query.trim();
    if (!q) return cat != null ? loadCat(cat, true) : void loadTop(true);
    const seq = searchSeq.current;
    tt.radioSearch(q).then(
      (stations) => {
        if (seq !== searchSeq.current) return;
        lastResults = stations;
        setResults(stations);
        setAskFailed(false);
      },
      () => {},
    );
  });

  // What's audible and what's on its way both live in shared helpers now
  // (playingStationName, useStationTuning) — unified search lights the same
  // rows the same way, from the same code.
  const playingName = playingStationName(playState);
  const { tuningUrl, play } = useStationTuning(playingName);

  const savePlaying = async (slot: number, name: string | null): Promise<void> => {
    await tt.command({ type: "zoneSavePreset", slot });
    if (name) await nameSavedPreset(slot, name);
    const station = saveFor?.station;
    setSaveFor(null);
    showToast({
      kind: "success",
      text: `Saved “${name ?? station?.name ?? "station"}” to preset ${slot}`,
      action: { label: "View", screen: "presets" },
    });
  };

  const listed = cat === FAV_CAT ? favStations.map(favAsStation) : cat != null ? catStations : top;
  const listedAs = cat === FAV_CAT ? "Favorites" : (cat ?? "Popular stations");
  // THE LIST BEING SEARCHED FROM STAYS until the stations found take its place: typing takes over
  // from the category at once, and its list had given way to the popular stations meanwhile
  const [left, setLeft] = useState<{ rows: RadioStation[]; as: string } | null>(null);
  const waiting = results == null && query.trim() !== "" ? left : null;
  const shown = results ?? waiting?.rows ?? listed;
  // FROM THE KEYBOARD (0.14.0): the stations one Tab stop, Enter plays one as its
  // click does, "." its More menu (its heart, and Save to preset on the playing one)
  const keys = useListKeys({
    count: shown?.length ?? 0,
    onEnter: (_i, el) => el?.click(),
    onMenu: (_i, el) => openMenuOn(el),
  });

  const heading = results != null ? "Search results" : (waiting?.as ?? listedAs);

  const widthRoot = useWidthRoot("radio");
  return (
    <div className="h-full flex flex-col" {...widthRoot}>
      <header className="drag-region flex items-center gap-3 px-8 pt-8 pb-4">
        <ScreenTitle>Radio</ScreenTitle>
        <div className="flex-1" />
        {/* the app's own search box (0.18.0; it was hand-built): a find whose results are a list
            of their own, so no count; typing takes over from the category */}
        <FilterInput
          value={query}
          onChange={(v) => {
            if (!v.trim()) {
              // the words cleared: back to the category they took over from, as a second screen's
              // Radio goes back to its own
              if (query.trim() && catLeft != null) chooseCat(catLeft);
              else setQuery(v);
              return;
            }
            setQuery(v);
            if (!query.trim()) {
              setLeft(listed && { rows: listed, as: listedAs });
              catLeft = cat;
            }
            dropCat();
          }}
          shown={0}
          total={0}
          counted={false}
          placeholder="Search stations"
        />
      </header>

      <div className={`px-8 pb-3 flex flex-wrap items-center ${GAP_WITHIN}`}>
        {/* The in-domain view of hearted stations — the union lives on the Favorites screen; the
            chip appears once anything is hearted. The app's own chip (0.18.0; a gold skin of its
            own before), its filled heart saying "yours". */}
        {favStations.length > 0 && (
          <Chip
            state={cat === FAV_CAT ? "active" : "idle"}
            onClick={() => pickCat(FAV_CAT)}
            data-radio-cat="Favorites"
            className="gap-1.5"
          >
            <Heart size={11} fill="currentColor" /> Favorites
          </Chip>
        )}
        {/* data-radio-cat on each picker's holder: the screen's categories, as the chips were */}
        <span data-radio-cat="Genre" className="contents">
          <PickerPill
            id="radio-genre"
            neutral="Genre"
            clearLabel="Any genre"
            options={GENRE_OPTIONS}
            value={among(RADIO_GENRES, cat)}
            onChange={chooseCat}
          />
        </span>
        <span data-radio-cat="Decade" className="contents">
          <PickerPill
            id="radio-decade"
            neutral="Decade"
            clearLabel="Any decade"
            options={DECADE_OPTIONS}
            value={among(RADIO_DECADES, cat)}
            onChange={chooseCat}
          />
        </span>
      </div>

      {/* Directory OFF: say so plainly rather than showing an empty screen that
          looks broken. Favorites still work — a favorited station carries its
          own stream URL and never needed the directory. */}
      {!radioDirectory && cat !== FAV_CAT ? (
        <EmptyState
          icon={RadioTower}
          title="Station lookups are off"
          caption="TastyTunes isn't contacting the radio directory. Your favorited stations still play. Turn the directory back on in Settings › Connections to search for new ones."
        >
          <button
            onClick={() => jumpToSettingsTab("connections")}
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg ring-1 ring-edge bg-panel/70 text-[12.5px] text-dim hover:text-ink hover:ring-edge2 hover:bg-raised/70 transition-all"
          >
            Open Settings
          </button>
        </EmptyState>
      ) : unreached ? (
        // the directory didn't answer what is on screen: a search, a category or its top list
        <EmptyState
          icon={RadioTower}
          title="Station directory unreachable"
          caption="radio-browser.info didn't answer. Check the connection and try again."
        >
          <button
            onClick={retry}
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg ring-1 ring-edge bg-panel/70 text-[12.5px] text-dim hover:text-ink hover:ring-edge2 hover:bg-raised/70 transition-all"
          >
            <RotateCw size={13} /> Retry
          </button>
        </EmptyState>
      ) : shown == null ? (
        <div className="px-9 pt-4 text-[13px] text-dim motion-safe:animate-pulse">
          Loading stations…
        </div>
      ) : (
        <div ref={scrollRef} className={`flex-1 overflow-y-auto px-8 ${pageEdges()}`}>
          <WidthColumn of="radio">
            <div className="microlabel mb-2 px-1 flex items-center gap-2">
              {heading}
              {searching && <span className="motion-safe:animate-pulse">searching…</span>}
            </div>
            {shown.length === 0 && !searching && !catLoading && (
              <div className="text-[15px] text-faint pt-4 px-1">
                {results != null ? `No stations for “${query}”` : "No stations here right now."}
              </div>
            )}
            <div {...keys.container} aria-label={heading} className="space-y-1.5">
              <ListKeysContext.Provider value={true}>
                {shown.map((st, i) => {
                  const playing = playingName != null && nameKey(st.name) === playingName;
                  const favorited = favUrls.has(st.url);
                  const heart = (): void =>
                    void toggleFavorite({
                      kind: "station",
                      name: st.name,
                      url: st.url,
                      favicon: st.favicon,
                      radioBrowserUuid: st.uuid !== st.url ? st.uuid : null,
                    });
                  return (
                    <StationRow
                      key={st.uuid}
                      item={keys.item(i)}
                      station={st}
                      playing={playing}
                      tuning={!playing && tuningUrl === st.url}
                      favorited={favorited}
                      onHeart={heart}
                      onPlay={() => void play(st)}
                      onSave={(x, y) => setSaveFor({ station: st, x, y })}
                      onMenu={(e) => {
                        e.preventDefault();
                        const at = menuAt(e);
                        setMenu({
                          title: st.name,
                          ...at,
                          items: stationMenuItems({
                            favorited,
                            onHeart: heart,
                            onSave: playing ? () => setSaveFor({ station: st, ...at }) : undefined,
                          }),
                        });
                      }}
                    />
                  );
                })}
              </ListKeysContext.Provider>
            </div>
            <div className="microlabel mt-6 px-1">
              stations from radio-browser.info{FACT_SEP}community directory
            </div>
          </WidthColumn>
        </div>
      )}

      {menu && (
        <RowMenu
          title={menu.title}
          at={{ x: menu.x, y: menu.y }}
          onClose={() => setMenu(null)}
          items={menu.items}
        />
      )}
      {saveFor && (
        <SaveStationPopover
          x={saveFor.x}
          y={saveFor.y}
          station={saveFor.station}
          onClose={() => setSaveFor(null)}
          onSave={savePlaying}
        />
      )}
    </div>
  );
}

// ------------------------------------------------------------------- row pieces

/** The shared PresetSavePanel in an anchored popover next to the save button. */
function SaveStationPopover({
  x,
  y,
  station,
  onClose,
  onSave,
}: {
  x: number;
  y: number;
  station: RadioStation;
  onClose(): void;
  onSave(slot: number, name: string | null): Promise<void>;
}): React.JSX.Element {
  return (
    <PopoverCard at={{ x, y }} width="w-[300px]" onClose={onClose} className="p-3">
      <PresetSavePanel
        title={station.name}
        subtitle="Saves what's playing on the streamer"
        onSave={onSave}
      />
    </PopoverCard>
  );
}
