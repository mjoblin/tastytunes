// ListenBrainz scrobbler. Watches play_state pushes (fed from DeviceManager,
// the same seam recents uses) and submits compliant listens: a track counts
// once it has actually PLAYED for half its length or 4 minutes, whichever is
// first — accumulated wallclock while state is 'play', so pauses don't count
// and seeks can't cheat. Radio and metadata-less sources are never scrobbled.
// Failed listens wait in a file (lookups/lbWaiting) and flush with the next success.
import { version } from "../../../package.json";
import { isRadioMetadata, trackTitle, type ZonePlayState } from "@shared/smoip";
import { isListen } from "@shared/model";
import { getSettings } from "../data/persist";
import { getSecret, hasSecret } from "../data/secrets";
import { askService } from "./askService";
import { holdListen, letListensGo, listensWaiting, type Listen } from "./lbWaiting";
import { LB, postWithToken, refusedForGood, TELL_AGAIN_MS } from "./listenbrainz";

interface TrackMeta {
  artist: string;
  title: string;
  album: string | null;
  durationSecs: number | null;
}

interface CurrentTrack {
  key: string;
  meta: TrackMeta;
  /** Epoch seconds when the track started — becomes listened_at. */
  startedAt: number;
  playedMs: number;
  playingSince: number | null;
  submitted: boolean;
}

let current: CurrentTrack | null = null;
let timer: NodeJS.Timeout | null = null;

function enabled(): boolean {
  const s = getSettings();
  return s.lbEnabled && hasSecret("lbToken");
}

function trackMetadata(meta: TrackMeta): Record<string, unknown> {
  return {
    artist_name: meta.artist,
    track_name: meta.title,
    ...(meta.album ? { release_name: meta.album } : {}),
    additional_info: {
      media_player: "TastyTunes",
      submission_client: "TastyTunes",
      submission_client_version: version,
      ...(meta.durationSecs != null ? { duration_ms: Math.round(meta.durationSecs * 1000) } : {}),
    },
  };
}

/** ListenBrainz's last answer to a listen was no for want of a verified email: a new account's token
 *  checks out (validate-token) while every listen is refused, which nothing else would say. */
let emailNeeded = false;
let hearEmailNeeded: (needed: boolean) => void = () => undefined;
function setEmailNeeded(needed: boolean): void {
  if (needed === emailNeeded) return;
  emailNeeded = needed;
  hearEmailNeeded(needed);
}

/** Its own words for it, in a 401: "... your MetaBrainz account does not have a verified email
 *  address." A 401 for the token says something else. */
async function refusedForEmail(res: Response): Promise<boolean> {
  if (res.status !== 401) return false;
  const said = (await res.json().catch(() => null)) as { error?: unknown } | null;
  return typeof said?.error === "string" && /verified email/i.test(said.error);
}

/** Taken; refused for what it says, which asking again won't change; or to be sent again later (no
 *  answer, a pause, a server in trouble, or a no to the account, which may yet be put right). */
type Told = "taken" | "refused" | "later";

async function post(body: unknown): Promise<Told> {
  const res = await postWithToken("/1/submit-listens", body);
  if (!res) return "later";
  if (res.ok) setEmailNeeded(false);
  else if (await refusedForEmail(res)) setEmailNeeded(true);
  return res.ok ? "taken" : refusedForGood(res.status) ? "refused" : "later";
}

// one at a time, so nothing is sent beside itself
let line: Promise<void> = Promise.resolve();
let again: NodeJS.Timeout | null = null;

/** Sends the listens that wait (lookups/lbWaiting): the one just heard first, on its own. Any left
 *  are tried again a while later, after the next listen, and as the app next starts. */
function sendListens(heard?: Listen): Promise<void> {
  const run = async (): Promise<void> => {
    if (!enabled() || listensWaiting().length === 0) return;
    if (again) clearTimeout(again);
    again = null;
    try {
      if (heard && listensWaiting().includes(heard)) {
        if ((await post({ listen_type: "single", payload: [heard] })) === "later") return;
        letListensGo([heard]);
      }
      // an answer means it is there again: whatever queued up goes too
      if (listensWaiting().length > 0) await flush(listensWaiting());
    } finally {
      if (listensWaiting().length > 0) {
        again = setTimeout(() => void sendListens(), TELL_AGAIN_MS);
        again.unref?.();
      }
    }
  };
  line = line.then(run, run);
  return line;
}

/** Sends the listens that waited. ONE IT REFUSES NEVER HOLDS THE REST (0.20.0): ListenBrainz turns a
 *  whole batch away for one listen in it, so a batch refused is sent again in halves until that one
 *  is alone, and it is let go. */
async function flush(batch: readonly Listen[]): Promise<void> {
  const told = await post({ listen_type: "import", payload: batch });
  if (told === "later") return;
  if (told === "taken" || batch.length === 1) return letListensGo(batch);
  const half = Math.ceil(batch.length / 2);
  await flush(batch.slice(0, half));
  await flush(batch.slice(half));
}

/** Tells ListenBrainz what is playing now. */
function announce(meta: TrackMeta): void {
  void post({ listen_type: "playing_now", payload: [{ track_metadata: trackMetadata(meta) }] });
}

function playedSecs(t: CurrentTrack): number {
  const live = t.playingSince != null ? Date.now() - t.playingSince : 0;
  return (t.playedMs + live) / 1000;
}

function checkThreshold(): void {
  if (!current || current.submitted || !enabled()) return;
  // ONE definition of a listen, shared with the listening record: half the
  // track or four minutes of real played time, short tracks never count.
  if (isListen(playedSecs(current), current.meta.durationSecs)) {
    current.submitted = true;
    const heard = { listened_at: current.startedAt, track_metadata: trackMetadata(current.meta) };
    holdListen(heard);
    void sendListens(heard);
  }
}

export const scrobbler = {
  /** Feed every /zone/play_state push through here (DeviceManager does). */
  onPlayState(ps: ZonePlayState): void {
    if (!enabled()) {
      // Disabled mid-playback: freeze accumulation AND clear the 5s
      // threshold timer (the bare return left it ticking as a no-op forever).
      this.pause();
      return;
    }
    const md = ps.metadata;
    const isRadio = isRadioMetadata(md);
    const artist = md?.artist ?? null;
    const title = trackTitle(md);

    // Nothing scrobblable: close out any accumulation and wait.
    if (isRadio || !artist || !title) {
      this.pause();
      return;
    }

    const key = `${artist}|${title}|${md?.album ?? ""}|${ps.queue_id ?? ""}`;
    if (!current || current.key !== key) {
      current = {
        key,
        meta: {
          artist,
          title,
          album: md?.album ?? null,
          durationSecs: md?.duration ?? null,
        },
        startedAt: Math.floor(Date.now() / 1000),
        playedMs: 0,
        playingSince: null,
        submitted: false,
      };
      announce(current.meta);
    } else if (md?.duration) {
      // A TRACK CHANGE COMES IN STAGES (0.20.0): the new title with the last track's length, or none,
      // and its own length a moment later. What counts as a listen is judged by the length that
      // stands, so a song after a long track is not held to half of that one's. A listen already
      // sent stays as it was sent.
      current.meta.durationSecs = md.duration;
    }

    if (ps.state === "play") {
      if (current.playingSince == null) current.playingSince = Date.now();
      if (!timer) timer = setInterval(checkThreshold, 5_000);
    } else {
      this.pause();
    }
    checkThreshold();
  },

  /** The playing track started over on its own (on repeat, device/playheadWatch): another listen,
   *  counted from here, once the one before it has been. */
  playedAgain(): void {
    if (!current || !enabled()) return;
    checkThreshold();
    const now = Date.now();
    current = {
      ...current,
      startedAt: Math.floor(now / 1000),
      playedMs: 0,
      playingSince: current.playingSince != null ? now : null,
      submitted: false,
    };
    announce(current.meta);
  },

  /** Stop accumulating (pause/stop/disconnect) without forgetting the track. */
  pause(): void {
    if (current?.playingSince != null) {
      current.playedMs += Date.now() - current.playingSince;
      current.playingSince = null;
    }
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  },

  /** Connection lost or device switched — wallclock must stop counting. */
  reset(): void {
    this.pause();
    current = null;
  },

  /** The listens the last run couldn't send, as the app starts. */
  sendWaiting: (): void => void sendListens(),

  /** Whether listens are being refused until the account's email is verified. */
  emailNeeded: (): boolean => emailNeeded,
  onEmailNeeded(hear: (needed: boolean) => void): void {
    hearEmailNeeded = hear;
  },
  /** The token changed or went: what was said was of the last one. */
  forgetEmailNeeded: (): void => setEmailNeeded(false),

  /** GET /1/validate-token for the settings UI: the saved token, or one about to be saved
   *  (0.13.0, checked before it is kept). null = network failure. */
  async validateToken(
    candidate?: string,
  ): Promise<{ valid: boolean; userName: string | null } | null> {
    const token = candidate ?? (await getSecret("lbToken")) ?? "";
    if (!token) return { valid: false, userName: null };
    try {
      return await askService(
        "listenbrainz",
        `${LB}/1/validate-token`,
        () => ({
          headers: { authorization: `Token ${token}` },
          signal: AbortSignal.timeout(10_000),
        }),
        async (res) => {
          // only ListenBrainz's own no is a refusal: a busy or failing server is "couldn't ask", so
          // a good token is not turned away while it is down (a refused one is not kept)
          if (res.status === 429 || res.status >= 500) return null;
          if (!res.ok) return { valid: false, userName: null };
          const body = (await res.json()) as { valid?: boolean; user_name?: string };
          return { valid: !!body.valid, userName: body.user_name ?? null };
        },
      );
    } catch {
      return null;
    }
  },
};
