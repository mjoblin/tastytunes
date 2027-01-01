import type { RefObject } from "react";
import { Minus, Moon, Pause, Play, Plus, SkipBack, SkipForward, Square } from "lucide-react";
import type { DisplayControl } from "@shared/displayControl";
import type { TransportAbilities } from "@shared/transport";
import { ArtImage } from "@/components/media/ArtImage";
import { artSrc } from "@/lib/artSrc";
import { cx, deriveNowPlaying } from "@/lib/format";
import { FACT_SEP } from "@/lib/mediaFacts";
import { SCREENS, screenIcon } from "@/lib/screens";
import { useStore } from "@/store";
import { Disc, MuteDisc, type Say } from "./pagePress";
import { PageHeartDisc } from "./PageHeartDisc";
import { DialStep, VolumeCapsule } from "./PageVolume";
import { PowerDisc } from "./PagePower";
import { SleepBadge } from "./PageSleep";
import { useVolumeAsk, VolumeTurn } from "./VolumeRing";
import { type ListTab } from "./pageSettings";
import { isPageSheet, type PageSheet } from "./layers";
import { LIST_TABS, TILE_ICON, listTabs, type ListLines } from "./PageList";

/** A screen over the page's icon, as the window's menu has it, at a tile's size. */
const sheetIcon = (screen: PageSheet): React.JSX.Element => {
  const Icon = screenIcon(screen);
  return <Icon size={22} />;
};

/** What a tile opens: the list on one of its tabs, or a screen over the page. */
type Tile = ListTab | PageSheet;

const tileLabel = (t: Tile): string =>
  [...LIST_TABS, ...SCREENS].find((x) => x.id === t)?.label ?? "";

/** THE TILES' ORDER, three to a row: what plays next, all there is and the notes on what plays; then
 *  what is kept (presets, playlists, favorites); then what plays from elsewhere, and Search last. */
const TILES: readonly Tile[] = [
  "queue",
  "library",
  "liner-notes",
  "presets",
  "playlists",
  "favorites",
  "radio",
  "sources",
  "search",
];

/** The tiles this screen has: the list's tabs there is something for, Radio where it is offered, and
 *  the screens every screen has. */
export const remoteTiles = (control: ListLines & Pick<DisplayControl, "radio">): Tile[] => {
  const tabs = listTabs(control).map((t) => t.id);
  return TILES.filter((t) =>
    isPageSheet(t) ? t !== "radio" || control.radio === true : tabs.includes(t),
  );
};

/** How many of its row's three places the last tile takes: what the others leave, so Search ends the
 *  grid at its right whatever there is. */
export const lastSpan = (tiles: number): 1 | 2 | 3 => (3 - ((tiles - 1) % 3)) as 1 | 2 | 3;
const SPAN = { 1: "", 2: "col-span-2", 3: "col-span-3" };

/**
 * THE PHONE REMOTE'S TILES (0.18.0): a phone in the hand is a remote more than a display, so with
 * the remote layout on (upright, an allowed screen) the buttons stay up and over them a grid of
 * large tiles opens what there is to play from, a tap away: the queue, the presets, the playlists,
 * the favorites and the inputs in the list, each on its own tab, and the Library, Liner Notes, Radio
 * and Search over the page. Liner Notes was the corner's, up only at a touch.
 * Only what this screen has is drawn.
 *
 * ON A SHORT PHONE (a browser's bars round the page) a tile is a finger high with its icon beside its
 * name, so three rows take about what two of the tall ones do and the dial stays large.
 */
export function RemoteTiles({
  control,
  onList,
  onSheet,
}: {
  control: DisplayControl;
  onList(tab: ListTab): void;
  onSheet(screen: PageSheet): void;
}): React.JSX.Element {
  const tiles = remoteTiles(control);
  return (
    <div
      data-page-remote-tiles
      className="mb-3 grid w-full max-w-[32rem] grid-cols-3 gap-2 [@media(max-height:759px)]:gap-1.5"
    >
      {tiles.map((t, i) => (
        <button
          key={t}
          type="button"
          data-page-remote-tile={t}
          onClick={() => (isPageSheet(t) ? onSheet(t) : onList(t))}
          className={cx(
            "flex h-16 flex-col items-center justify-center gap-1.5 rounded-2xl bg-panel/70 text-[13px] text-dim ring-1 ring-edge backdrop-blur [-webkit-tap-highlight-color:transparent] motion-safe:active:scale-[0.97] [&>svg]:text-ink",
            "[@media(max-height:759px)]:h-11 [@media(max-height:759px)]:flex-row [@media(max-height:759px)]:gap-2 [@media(max-height:759px)]:[&>svg]:size-[18px]",
            i === tiles.length - 1 && SPAN[lastSpan(tiles.length)],
          )}
        >
          {isPageSheet(t) ? sheetIcon(t) : TILE_ICON[t]}
          {tileLabel(t)}
        </button>
      ))}
    </div>
  );
}

/**
 * THE PHONE REMOTE'S HEAD (0.18.0): what plays, small, at the top of the remote: the cover, the
 * title and the artist, the next track under them, and its heart at the end. The display's own cover and words step
 * aside in the remote layout (styles.css), so nothing shows through the buttons and nothing
 * meets the next track's line, which had landed on the artist's name.
 */
export function RemoteHead({ next }: { next: DisplayControl["next"] }): React.JSX.Element {
  // a string at a time (lint store-selector-identity)
  const title = useStore((s) => deriveNowPlaying(s.playState, s.nowPlaying).title);
  const artist = useStore((s) => deriveNowPlaying(s.playState, s.nowPlaying).subtitle);
  const art = useStore((s) => deriveNowPlaying(s.playState, s.nowPlaying).artUrl);
  return (
    <div data-page-remote-head className="flex w-full max-w-[32rem] items-center gap-3">
      <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-raised ring-1 ring-edge2">
        <ArtImage src={art ? artSrc(art, 56) : null} fallback={<span />} />
      </div>
      <div className="min-w-0 flex-1 text-left leading-snug">
        <div className="truncate text-[16px] font-medium text-ink">{title ?? ""}</div>
        {artist && <div className="truncate text-[13px] text-dim">{artist}</div>}
        {next && (
          <div className="truncate text-[12px] text-faint" data-page-remote-next>
            <span className="mr-2">Next</span>
            {next.title}
            {next.artist && `${FACT_SEP}${next.artist}`}
          </div>
        )}
      </div>
      <PageHeartDisc bare="picture" />
    </div>
  );
}

/**
 * THE PHONE REMOTE'S VOLUME DIAL (0.18.0): the volume as often at hand as the transport, so in the
 * open space between the tiles and the buttons the volume ring stands, always there: turned as the
 * streamer's knob is (VolumeTurn, the ring the level opens elsewhere), minus and plus beside it at
 * the side buttons' size, mute in its gap. As large as the space allows, up to 13rem. The turn and
 * the steps are one ask (useVolumeAsk): drawn at once, sent as what is owed.
 */
export function RemoteDial({
  vol,
}: {
  vol: NonNullable<DisplayControl["volume"]>;
}): React.JSX.Element {
  const ask = useVolumeAsk(vol.percent ?? null, vol.limit ?? null, true);
  return (
    <div
      data-page-remote-dial
      className="flex min-h-24 w-full flex-1 items-center justify-center gap-4 [container-type:size]"
    >
      <DialStep up={false} onStep={() => ask.bump(-1)}>
        <Minus size={24} />
      </DialStep>
      <div className="relative aspect-square h-[min(13rem,calc(100cqh_-_0.5rem))]">
        <VolumeTurn
          level={vol.percent ?? null}
          limit={vol.limit ?? null}
          ask={ask}
          caption={false}
          muted={vol.muted === true}
          className="h-full w-full"
        />
        {/* in the ring's gap, at the foot of its 270 degrees */}
        <div className="absolute bottom-0 left-1/2 -translate-x-1/2">
          <MuteDisc muted={vol.muted === true} size="bar" />
        </div>
      </div>
      <DialStep up onStep={() => ask.bump(1)}>
        <Plus size={24} />
      </DialStep>
    </div>
  );
}

/**
 * THE PHONE REMOTE'S CONTROLS (0.18.0): previous, play or pause and next, the moon and power small
 * at either side of them (used seldom); under them, while the dial isn't drawn (the list or the
 * sleep timer's sheet open over the tiles), the volume with mute at the controls bar's size. The
 * list's own disc is the tiles' in the remote, so it isn't drawn; each disc on the display's own
 * rules (a disc the source can't use dimmed in its place, Stop for a station, the volume only
 * where there is one).
 */
export function RemoteControls({
  can,
  playing,
  sleep,
  sleepOpen,
  onSleep,
  moon,
  vol,
  dial,
  volumeOpen,
  onVolume,
  standby,
  live,
  say,
}: {
  can: TransportAbilities;
  playing: boolean;
  sleep: DisplayControl["sleep"];
  sleepOpen: boolean;
  onSleep(open: boolean): void;
  moon: RefObject<HTMLButtonElement | null>;
  vol: DisplayControl["volume"];
  /** The dial is drawn over the buttons (RemoteDial), so no volume row under them. */
  dial: boolean;
  volumeOpen: boolean;
  onVolume(open: boolean): void;
  standby: boolean;
  live: boolean;
  say: Say;
}): React.JSX.Element {
  // a side without its disc keeps the room, so the transport stays centered
  const room = <span className="h-11 w-11" aria-hidden />;
  const flanked = !!sleep || standby;
  return (
    <>
      <div className="flex items-center gap-2" data-page-remote-row>
        {flanked &&
          (sleep ? (
            <span className="mr-2">
              <Disc
                label={sleepOpen ? "Close the sleep timer" : "Sleep timer"}
                size="bar"
                active={sleepOpen}
                lit={sleepOpen || sleep.armed != null}
                onPress={() => onSleep(!sleepOpen)}
                buttonRef={moon}
                attrs={{ "data-page-sleep-button": "" }}
              >
                <Moon size={18} />
                {sleep.armed && (
                  <SleepBadge key={String(sleep.armed.firesAt)} firesAt={sleep.armed.firesAt} />
                )}
              </Disc>
            </span>
          ) : (
            <span className="mr-2">{room}</span>
          ))}
        <Disc verb="previous" label="Previous" size="side" disabled={!can.canPrev}>
          <SkipBack size={24} fill="currentColor" />
        </Disc>
        {!can.canToggle && can.canStop ? (
          <Disc verb="stop" label="Stop" size="main">
            <Square size={26} fill="currentColor" />
          </Disc>
        ) : (
          <Disc
            verb="toggle"
            label={playing ? "Pause" : "Play"}
            size="main"
            disabled={!can.canToggle}
          >
            {playing ? (
              <Pause size={32} fill="currentColor" />
            ) : (
              <Play size={32} fill="currentColor" className="translate-x-0.5" />
            )}
          </Disc>
        )}
        <Disc verb="next" label="Next" size="side" disabled={!can.canNext}>
          <SkipForward size={24} fill="currentColor" />
        </Disc>
        {flanked && (
          <span className="ml-2">
            {standby ? <PowerDisc live={live} say={say} size="bar" /> : room}
          </span>
        )}
      </div>
      {vol && !dial && (
        <div className="flex items-center gap-1.5" data-page-remote-volume>
          <MuteDisc muted={vol.muted === true} size="bar" />
          {/* minus, the level and plus in one capsule, as the display layout's phone row has
              them (display/PageVolume) */}
          <VolumeCapsule vol={vol} size="bar" open={volumeOpen} onVolume={onVolume} />
        </div>
      )}
    </>
  );
}
