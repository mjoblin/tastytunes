import type { RefObject } from "react";
import { Minus, Moon, Pause, Play, Plus, SkipBack, SkipForward, Square } from "lucide-react";
import type { DisplayControl } from "@shared/displayControl";
import type { TransportAbilities } from "@shared/transport";
import { ArtImage } from "@/components/media/ArtImage";
import { artSrc } from "@/lib/artSrc";
import { deriveNowPlaying } from "@/lib/format";
import { screenIcon } from "@/lib/screens";
import { useStore } from "@/store";
import { Disc, discFace, MuteDisc, type Say } from "./pagePress";
import { VolumeCapsule } from "./PageVolume";
import { PowerDisc } from "./PagePower";
import { SleepBadge } from "./PageSleep";
import { useVolumeAsk, VolumeTurn } from "./VolumeRing";
import { type ListTab } from "./pageSettings";
import { LIST_TABS, TILE_ICON } from "./PageList";

/**
 * THE PHONE REMOTE'S TILES (0.18.0, display/PageTransport's seams): the tiles over the buttons in
 * the remote layout, each opening the list on its tab, or the Library or Radio over the page.
 */

const LibraryTileIcon = screenIcon("library");
const RadioTileIcon = screenIcon("radio");

/**
 * THE PHONE REMOTE'S TILES (0.18.0): a phone in the hand is a remote more than a display, so with
 * the remote layout on (upright, an allowed screen) the buttons stay up and over them a grid of
 * large tiles opens what there is to play from, a tap away: the queue, the presets, the playlists
 * and the favorites in the list, each on its own tab, and the Library and Radio over the page.
 * Only what this screen has is drawn.
 */
export function RemoteTiles({
  control,
  onList,
  onSheet,
}: {
  control: DisplayControl;
  onList(tab: ListTab): void;
  onSheet(screen: "library" | "radio"): void;
}): React.JSX.Element {
  const tiles: Array<{ key: string; label: string; icon: React.ReactNode; press(): void }> = [
    ...LIST_TABS.filter(
      (t) =>
        ({
          queue: control.queue,
          presets: control.presets,
          playlists: control.playlists,
          favorites: control.favorites ?? null,
        })[t.id] != null,
    ).map((t) => ({
      key: t.id,
      label: t.label,
      icon: TILE_ICON[t.id],
      press: () => onList(t.id),
    })),
    {
      key: "library",
      label: "Library",
      icon: <LibraryTileIcon size={22} />,
      press: () => onSheet("library"),
    },
    ...(control.radio
      ? [
          {
            key: "radio",
            label: "Radio",
            icon: <RadioTileIcon size={22} />,
            press: () => onSheet("radio"),
          },
        ]
      : []),
  ];
  return (
    <div data-page-remote-tiles className="mb-3 grid w-full max-w-[32rem] grid-cols-3 gap-2">
      {tiles.map((t) => (
        <button
          key={t.key}
          type="button"
          data-page-remote-tile={t.key}
          onClick={t.press}
          className="flex h-16 flex-col items-center justify-center gap-1.5 rounded-2xl bg-panel/70 text-[13px] text-dim ring-1 ring-edge backdrop-blur [-webkit-tap-highlight-color:transparent] motion-safe:active:scale-[0.97] [&>svg]:text-ink"
        >
          {t.icon}
          {t.label}
        </button>
      ))}
    </div>
  );
}

/**
 * THE PHONE REMOTE'S HEAD (0.18.0): what plays, small, at the top of the remote: the cover, the
 * title and the artist, and the next track under them. The display's own cover and words step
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
            {next.artist && ` · ${next.artist}`}
          </div>
        )}
      </div>
    </div>
  );
}

/** One of the dial's steps: a disc at the side buttons' size whose tap bumps the dial's own ask, so
 *  the level moves under the thumb at once, sent with the turn's (display/volumeAsk). */
function DialStep({
  up,
  onStep,
  children,
}: {
  up: boolean;
  onStep(): void;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <button
      type="button"
      data-page-dial-step={up ? "up" : "down"}
      aria-label={up ? "Volume up" : "Volume down"}
      onClick={onStep}
      className="group grid touch-manipulation place-items-center p-1 [-webkit-tap-highlight-color:transparent]"
    >
      <span className={discFace("side", false)}>{children}</span>
    </button>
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
