import { pathToFileURL } from "node:url";
import type { HelperEvents, HelperLink, StartHelper } from "../nowPlayingLink";
import { type Answer, busSockets, SessionBus } from "./bus";
import { type Message, variant, type Variant } from "./wire";

/**
 * LINUX'S MEDIA CONTROLS (0.19.0): the system's side of Now Playing on a Linux desktop, spoken by
 * the app itself (app/nowPlayingLink) where macOS and Windows need a helper program. A desktop
 * (GNOME, KDE and the rest) finds what is playing on its message bus by the MPRIS specification
 * (specifications.freedesktop.org/mpris-spec): a player is a name on the bus, with properties the
 * desktop reads, signals when they change, and methods its buttons and the media keys call.
 *
 * - THE NAME IS THE CLAIM: taken with the first info and given up at a release, so a streamer that
 *   sleeps leaves no dead player in the desktop's panel, and the keys go to the player that is left.
 * - The clock is the desktop's to run from the position and the rate, so a change of position is
 *   said (Seeked) only when it isn't where the clock would have it.
 * - What the streamer can't do it says so (CanGoNext and the rest), and a method called all the same
 *   does nothing, as the specification asks. The volume is not offered here: the streamer's is the
 *   app's to set, under its own limit.
 */

const HELLO = "hello tastytunes-nowplaying 1";
export const NAME = "org.mpris.MediaPlayer2.tastytunes";
const PATH = "/org/mpris/MediaPlayer2";
const ROOT = "org.mpris.MediaPlayer2";
const PLAYER = "org.mpris.MediaPlayer2.Player";
const PROPERTIES = "org.freedesktop.DBus.Properties";
const FAULT = "org.freedesktop.DBus.Error";
/** RequestName's flag for having the name now or not at all, and its answer for having it. */
const DO_NOT_QUEUE = 4;
const OWNED = 1;
/** How far a position may stand from the clock's before it is said to have moved. */
const MOVED_US = 1_000_000;

/** The bridge's message, as nowPlayingBridge sends it. */
export interface PlayerInfo {
  title: string;
  artist: string;
  album: string;
  duration?: number;
  elapsed?: number;
  playing: boolean;
  live: boolean;
  art?: string;
  can: { toggle: boolean; next: boolean; previous: boolean; seek: boolean; stop: boolean };
}

/** What the player needs of the bus (a test's stand-in is as small). */
export type PlayerBus = Pick<SessionBus, "ask" | "signal" | "close"> & {
  onCall: (m: Message) => Answer;
};

type Properties = Record<string, Variant>;

export class MprisPlayer {
  private info: PlayerInfo | null = null;
  private position = { us: 0, at: 0, rate: 0 };
  private track = 0;
  private trackIs = "";
  /** What the desktop was last told, by property, so only what changed is said. */
  private told: Record<string, string> = {};
  private name: string | null = null;
  /** The name asked for or given up, one at a time: a claim right after a release waits for it. */
  private naming: Promise<void> = Promise.resolve();

  constructor(
    private readonly bus: PlayerBus,
    private readonly say: (line: string) => void,
    private readonly now: () => number = Date.now,
    private readonly pid: number = process.pid,
  ) {
    bus.onCall = (m) => this.called(m);
  }

  /** What plays now: the claim, or a change to it. */
  show(info: PlayerInfo): void {
    const is = JSON.stringify([info.title, info.artist, info.album, info.duration ?? null]);
    if (is !== this.trackIs) this.track++;
    this.trackIs = is;
    const was = this.positionNow();
    const us = info.elapsed != null ? Math.round(info.elapsed * 1e6) : was;
    this.info = info;
    this.position = { us, at: this.now(), rate: info.playing ? 1 : 0 };
    if (!this.name) {
      this.told = this.spelled(this.player());
      return this.claim();
    }
    this.tellChanges();
    if (Math.abs(us - was) > MOVED_US) this.bus.signal(PATH, PLAYER, "Seeked", "x", [us]);
  }

  /** Nothing of ours plays: the name given up, so no player stands in the desktop's panel. */
  release(): void {
    this.info = null;
    this.naming = this.naming.then(async () => {
      const name = this.name;
      this.name = null;
      if (name) await this.bus.ask("ReleaseName", "s", [name]).catch(() => {});
    });
  }

  private claim(): void {
    this.naming = this.naming.then(async () => {
      if (this.name || !this.info) return;
      // another copy of the app has the plain name: this one's own, as the specification says
      for (const name of [NAME, `${NAME}.instance${this.pid}`]) {
        const got = await this.bus
          .ask("RequestName", "su", [name, DO_NOT_QUEUE])
          .catch((e: Error) => {
            this.say(`log error taking the player's name: ${e.message}`);
            return [];
          });
        if (got[0] !== OWNED) continue;
        this.name = name;
        // what changed while it was asked for
        this.tellChanges();
        return;
      }
    });
  }

  private tellChanges(): void {
    const all = this.player();
    const spelled = this.spelled(all);
    const changed = Object.fromEntries(
      Object.entries(all).filter(([k]) => spelled[k] !== undefined && spelled[k] !== this.told[k]),
    );
    this.told = spelled;
    if (Object.keys(changed).length === 0) return;
    this.bus.signal(PATH, PROPERTIES, "PropertiesChanged", "sa{sv}as", [PLAYER, changed, []]);
  }

  /** Each property as text, to tell what changed: never the position, which is a clock's. */
  private spelled(p: Properties): Record<string, string> {
    return Object.fromEntries(
      Object.entries(p)
        .filter(([k]) => k !== "Position")
        .map(([k, v]) => [
          k,
          JSON.stringify(v, (_k, x: unknown) => (typeof x === "bigint" ? String(x) : x)),
        ]),
    );
  }

  private positionNow(): number {
    const { us, at, rate } = this.position;
    const now = us + (this.now() - at) * 1000 * rate;
    const end = this.info?.duration != null ? this.info.duration * 1e6 : Infinity;
    return Math.round(Math.max(0, Math.min(now, end)));
  }

  private trackId(): string {
    return `/com/redactedcat/tastytunes/track/${this.track}`;
  }

  private metadata(): Properties {
    const i = this.info;
    if (!i) return {};
    return {
      "mpris:trackid": variant("o", this.trackId()),
      ...(i.live || i.duration == null
        ? {}
        : { "mpris:length": variant("x", Math.round(i.duration * 1e6)) }),
      ...(i.art ? { "mpris:artUrl": variant("s", pathToFileURL(i.art).href) } : {}),
      "xesam:title": variant("s", i.title),
      ...(i.artist ? { "xesam:artist": variant("as", [i.artist]) } : {}),
      ...(i.album ? { "xesam:album": variant("s", i.album) } : {}),
    };
  }

  private player(): Properties {
    const can = this.info?.can;
    return {
      PlaybackStatus: variant(
        "s",
        !this.info ? "Stopped" : this.info.playing ? "Playing" : "Paused",
      ),
      Rate: variant("d", 1),
      MinimumRate: variant("d", 1),
      MaximumRate: variant("d", 1),
      Metadata: variant("a{sv}", this.metadata()),
      Volume: variant("d", 1),
      Position: variant("x", this.positionNow()),
      CanGoNext: variant("b", can?.next === true),
      CanGoPrevious: variant("b", can?.previous === true),
      CanPlay: variant("b", can?.toggle === true),
      CanPause: variant("b", can?.toggle === true),
      CanSeek: variant("b", can?.seek === true),
      CanControl: variant("b", true),
    };
  }

  private root(): Properties {
    return {
      CanQuit: variant("b", false),
      CanRaise: variant("b", true),
      HasTrackList: variant("b", false),
      Identity: variant("s", "TastyTunes"),
      DesktopEntry: variant("s", "tastytunes"),
      SupportedUriSchemes: variant("as", []),
      SupportedMimeTypes: variant("as", []),
    };
  }

  private called(m: Message): Answer {
    // the desktop's own browsers of the bus walk down to the player from the top
    if (m.member === "Introspect") {
      const below = m.path === "/" ? PATH.slice(1) : PATH.slice((m.path?.length ?? 0) + 1);
      const onTheWay = m.path === "/" || PATH.startsWith(`${m.path}/`);
      if (m.path !== PATH && !onTheWay) return null;
      const xml = m.path === PATH ? INTERFACES : `<node name="${below.split("/")[0]}"/>`;
      return { signature: "s", body: [`${DOCTYPE}<node>${xml}</node>`] };
    }
    if (m.iface === "org.freedesktop.DBus.Peer") return m.member === "Ping" ? {} : null;
    if (m.path !== PATH) return null;
    if (m.iface === PROPERTIES) return this.property(m);
    // a call may leave its interface out, where the method's name is enough
    if (m.member === "Raise" && m.iface !== PLAYER) {
      this.say("activate");
      return {};
    }
    if (m.member === "Quit" && m.iface !== PLAYER) return {};
    return m.iface === ROOT ? null : this.pressed(m);
  }

  private property(m: Message): Answer {
    const [iface, name] = (m.body ?? []) as string[];
    const of = iface === ROOT ? this.root() : iface === PLAYER ? this.player() : null;
    if (!of) return { error: `${FAULT}.UnknownInterface`, text: `No ${iface} here` };
    if (m.member === "GetAll") return { signature: "a{sv}", body: [of] };
    if (!(name in of)) return { error: `${FAULT}.UnknownProperty`, text: `No ${name} here` };
    if (m.member === "Get") return { signature: "v", body: [of[name]] };
    if (m.member === "Set")
      return { error: `${FAULT}.PropertyReadOnly`, text: `${name} isn't set from here` };
    return null;
  }

  /** A button of the desktop's, or a media key it sends on: the bridge's own words for it. */
  private pressed(m: Message): Answer {
    const say = (cmd: string): Answer => {
      this.say(`cmd ${cmd}`);
      return {};
    };
    const at = (us: number): Answer => say(`seek ${(us / 1e6).toFixed(3)}`);
    const end = this.info?.duration != null ? this.info.duration * 1e6 : Infinity;
    switch (m.member) {
      case "PlayPause":
        return say("toggle");
      case "Play":
        return say("play");
      case "Pause":
        return say("pause");
      case "Stop":
        return say("stop");
      case "Next":
        return say("next");
      case "Previous":
        return say("previous");
      case "Seek": {
        // so many microseconds on or back; past the end is the next track (the specification's)
        if (!this.info?.can.seek) return {};
        const to = this.positionNow() + Number(m.body?.[0] ?? 0);
        return to > end ? say("next") : at(Math.max(0, to));
      }
      case "SetPosition": {
        // for the track it was asked of alone, and nothing past its ends
        const [track, to] = [m.body?.[0], Number(m.body?.[1] ?? -1)];
        if (!this.info?.can.seek || track !== this.trackId() || to < 0 || to > end) return {};
        return at(to);
      }
      case "OpenUri":
        return { error: `${FAULT}.NotSupported`, text: "TastyTunes opens nothing from here" };
      default:
        return null;
    }
  }
}

/** The system's side of Now Playing on Linux, as the bridge starts it: its hello once the session's
 *  bus has answered, and its end when there is no bus or the bus goes. */
export function mprisHelper(env: Record<string, string | undefined>): StartHelper {
  return (events: HelperEvents): HelperLink => {
    let ended = false;
    let bus: SessionBus | null = null;
    let player: MprisPlayer | null = null;
    const over = (code: number): void => {
      if (ended) return;
      ended = true;
      bus?.close();
      events.exit(code);
    };
    void SessionBus.open(busSockets(env), process.getuid?.() ?? 0).then(
      (b) => {
        // let go of while the bus was being asked
        if (ended) return b.close();
        bus = b;
        b.onEnd = (why) => {
          events.aside(why);
          over(1);
        };
        player = new MprisPlayer(b, (line) => events.line(line));
        events.line(HELLO);
      },
      (e: Error) => {
        events.aside(e.message);
        over(1);
      },
    );
    return {
      send: (line) => {
        const m = JSON.parse(line) as { t: string } & PlayerInfo;
        if (m.t === "info") player?.show(m);
        else if (m.t === "release") player?.release();
      },
      end: () => over(0),
      kill: () => over(0),
      get ended() {
        return ended;
      },
    };
  };
}

const DOCTYPE =
  '<!DOCTYPE node PUBLIC "-//freedesktop//DTD D-BUS Object Introspection 1.0//EN" "http://www.freedesktop.org/standards/dbus/1.0/introspect.dtd">';
const prop = (name: string, type: string): string =>
  `<property name="${name}" type="${type}" access="read"/>`;
const quiet = (name: string, type: string): string =>
  `<property name="${name}" type="${type}" access="read"><annotation name="org.freedesktop.DBus.Property.EmitsChangedSignal" value="false"/></property>`;
const method = (name: string, ...args: Array<[string, string]>): string =>
  `<method name="${name}">${args.map(([n, t]) => `<arg name="${n}" type="${t}" direction="in"/>`).join("")}</method>`;
const INTERFACES = [
  `<interface name="${ROOT}">`,
  method("Raise"),
  method("Quit"),
  ...["CanQuit", "CanRaise", "HasTrackList"].map((n) => prop(n, "b")),
  prop("Identity", "s"),
  prop("DesktopEntry", "s"),
  prop("SupportedUriSchemes", "as"),
  prop("SupportedMimeTypes", "as"),
  `</interface><interface name="${PLAYER}">`,
  ...["Next", "Previous", "Pause", "PlayPause", "Stop", "Play"].map((n) => method(n)),
  method("Seek", ["Offset", "x"]),
  method("SetPosition", ["TrackId", "o"], ["Position", "x"]),
  method("OpenUri", ["Uri", "s"]),
  '<signal name="Seeked"><arg name="Position" type="x"/></signal>',
  prop("PlaybackStatus", "s"),
  ...["Rate", "MinimumRate", "MaximumRate", "Volume"].map((n) => prop(n, "d")),
  prop("Metadata", "a{sv}"),
  quiet("Position", "x"),
  ...["CanGoNext", "CanGoPrevious", "CanPlay", "CanPause", "CanSeek"].map((n) => prop(n, "b")),
  quiet("CanControl", "b"),
  `</interface><interface name="${PROPERTIES}">`,
  '<method name="Get"><arg name="interface" type="s" direction="in"/><arg name="property" type="s" direction="in"/><arg name="value" type="v" direction="out"/></method>',
  '<method name="GetAll"><arg name="interface" type="s" direction="in"/><arg name="properties" type="a{sv}" direction="out"/></method>',
  '<method name="Set"><arg name="interface" type="s" direction="in"/><arg name="property" type="s" direction="in"/><arg name="value" type="v" direction="in"/></method>',
  '<signal name="PropertiesChanged"><arg name="interface" type="s"/><arg name="changed" type="a{sv}"/><arg name="invalidated" type="as"/></signal>',
  "</interface>",
].join("");
