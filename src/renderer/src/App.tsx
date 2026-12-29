import { useEffect, useRef, useState } from "react";
import { CircleAlert, CircleCheck, Loader2, Moon, Power, Search, Sparkles, X } from "lucide-react";
import { STREAMER_HELP_URL } from "@shared/ipc";
import { RECONNECT_GRACE_MS, type KnownDevice } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";
import { useShortcuts } from "@/hooks/useShortcuts";
import { useIndexingToast } from "@/hooks/useIndexingToast";
import { useDriveWaitToast } from "@/hooks/useDriveWaitToast";
import { useWakeHold } from "@/hooks/useWakeHold";
import { useAccentChoice } from "@/hooks/useAccentChoice";
import { useArtAccent } from "@/hooks/useArtAccent";
import { useArtLoadable } from "@/hooks/useArtLoadable";
import { useBackSignals } from "@/hooks/useBackSignals";
import { useMotionPreference } from "@/hooks/useMotionPreference";
import { useTheme } from "@/hooks/useTheme";
import { useDisplayFont } from "@/hooks/useDisplayFont";
import { Field } from "@/components/controls/Field";
import { useCopied } from "@/components/settings/SettingsKit";
import { cx, deriveNowPlaying } from "@/lib/format";
import { forgetDevice, lastSeenLabel } from "@/lib/devices";
import { connectTrouble, STILL_TRYING_HINT } from "@/lib/connectTrouble";
import { IS_WINDOWS } from "@/lib/screens";
import { useConfirmPopover } from "@/components/chrome/Confirm";
import { Nav } from "@/components/Nav";
import { PlaybackBar } from "@/components/playback/PlaybackBar";
import { ResumeCard } from "@/components/playback/ResumeCard";
import { DiagnosticsDrawer } from "@/components/overlays/DiagnosticsDrawer";
import { ShortcutsOverlay } from "@/components/overlays/ShortcutsOverlay";
import { TipsOverlay } from "@/components/overlays/TipsOverlay";
import { CommandPalette } from "@/components/overlays/CommandPalette";
import { InfoModal } from "@/components/overlays/InfoModal";
import { MediaInfoModal } from "@/components/overlays/MediaInfoModal";
import { ArtistPictureHost } from "@/components/library/ArtistPictureDialog";
import { LinerNotesScreen } from "@/screens/LinerNotesScreen";
import { AlbumReleaseHost } from "@/components/library/AlbumReleaseDialog";
import { useArtistChoicesKept } from "@/lib/artistPictures";
import { useStopSkippedAnalysis } from "@/components/media/waveformAnalysis";
import { useAnalyzeAlbumOnPlay } from "@/lib/albumOnPlay";
import { LargeQueueConfirm } from "@/components/overlays/LargeQueueConfirm";
import { DisplayAskPrompt } from "@/components/overlays/DisplayAskPrompt";
import { SurfaceBoundary } from "@/components/chrome/SurfaceBoundary";
import { DisplayMode } from "@/components/playback/DisplayMode";
import { NowPlayingScreen } from "@/screens/NowPlayingScreen";
import { QueueScreen } from "@/screens/QueueScreen";
import { PresetsScreen } from "@/screens/PresetsScreen";
import { LibraryScreen } from "@/screens/LibraryScreen";
import { RadioScreen } from "@/screens/RadioScreen";
import { HistoryScreen } from "@/screens/HistoryScreen";
import { FavoritesScreen } from "@/screens/FavoritesScreen";
import { PlaylistsScreen } from "@/screens/PlaylistsScreen";
import { DeviceScreen } from "@/screens/DeviceScreen";
import { SearchScreen } from "@/screens/SearchScreen";
import { SettingsScreen } from "@/screens/SettingsScreen";
import { AmbientArt } from "@/components/media/AmbientArt";
import { useWashArt } from "@/hooks/useWashArt";
import { usePrefetchNextArt } from "@/hooks/usePrefetchNextArt";
import { closePopovers } from "@/hooks/usePopover";
import { useFontScaleGuard } from "@/hooks/useFontScaleGuard";
import { HeaderChip } from "@/components/chrome/Chrome";
import { FACT_SEP } from "@/lib/mediaFacts";

/** The store's word on each card opened over the whole app from a key or the menu bar. */
const OVER_ALL = ["paletteOpen", "shortcutsOpen", "infoOpen", "tipsOpen"] as const;

export default function App(): React.JSX.Element {
  useShortcuts();
  useIndexingToast();
  useDriveWaitToast();
  useArtistChoicesKept();
  // a skipped track's measuring stops with its download (0.14.0)
  useStopSkippedAnalysis();
  useAnalyzeAlbumOnPlay();

  const screen = useStore((s) => s.screen);
  const connection = useStore((s) => s.connection);
  const systemPower = useStore((s) => s.systemPower);
  const playState = useStore((s) => s.playState);
  const nowPlaying = useStore((s) => s.nowPlaying);
  const diagnosticsOpen = useStore((s) => s.diagnosticsOpen);
  const mediaInfo = useStore((s) => s.mediaInfo);
  const pictureChooser = useStore((s) => s.pictureChooser);
  const releaseChooser = useStore((s) => s.releaseChooser);
  const paletteOpen = useStore((s) => s.paletteOpen);
  const shortcutsOpen = useStore((s) => s.shortcutsOpen);
  const tipsOpen = useStore((s) => s.tipsOpen);
  const infoOpen = useStore((s) => s.infoOpen);
  const displayMode = useStore((s) => s.displayMode);
  const setDisplayMode = useStore((s) => s.setDisplayMode);

  const settings = useStore((s) => s.settings);

  const connected = connection.phase === "connected";
  // The wake window: power ON is not arrival. The whole story — the retained
  // re-announcement, the two wake paths, the release rules and why the first
  // version of this hold regressed — lives in useWakeHold; this file just
  // asks. `waking` is the wake-on-intent flag; `holding` covers the gap
  // between the wake finishing and the streamer actually arriving.
  const waking = useStore((s) => s.waking);
  const holding = useWakeHold();
  const systemPowerFresh = useStore((s) => s.systemPowerFresh);
  const inStandby =
    connected &&
    ((systemPowerFresh && systemPower != null && systemPower.power !== "ON") || waking || holding);

  // Per-album accent tint (Plexamp-style), from the current art.
  const theme = useTheme(settings.theme);
  useDisplayFont(settings.displayFont);
  const meta = deriveNowPlaying(playState, nowPlaying);
  const artActive = connected && !inStandby ? meta.artUrl : null;
  // the wash's picture: the hero's best art, the last decoded (hooks/useWashArt, one home with a
  // second screen's Liner Notes)
  const ambientArtUrl = useWashArt(artActive);
  // A dead art URL must not leave the wash/vignette up with no art. Asked of the picture the wash
  // draws, not the streamer's address: an AirPlay address can die while the copy kept of its cover
  // is what every surface shows, and the wash went out from behind it.
  const artLoadable = useArtLoadable(ambientArtUrl ?? null);
  useAccentChoice(settings.accent);
  useArtAccent(settings.accent === "art" && connected && !inStandby, artActive, theme);
  useMotionPreference(settings.motion);
  useBackSignals();
  // Queue playback knows the next track's art before it's needed — warm it so
  // the swap is instant on album/playlist runs.
  usePrefetchNextArt();
  // Dev tripwire: nested .font-display would compound the optical zoom.
  useFontScaleGuard(screen);

  // A CARD OVER THE WHOLE APP (the command palette, the shortcuts) closes the menu or confirm it
  // opens over, which had stayed on top of it and taken its first Escape
  useEffect(
    () =>
      useStore.subscribe((s, was) => {
        if (OVER_ALL.some((k) => s[k] && !was[k])) closePopovers();
      }),
    [],
  );

  useEffect(() => {
    if (!connected && displayMode) setDisplayMode(false);
  }, [connected, displayMode, setDisplayMode]);

  const ambientVisible =
    ambientArtUrl != null &&
    artLoadable &&
    (settings.ambientArt === "all" ||
      (settings.ambientArt === "now-playing" && screen === "now-playing"));

  // Full-window ambient: the nav/bar drop their panel tint so the wash is even.
  const setAmbientWindowActive = useStore((s) => s.setAmbientWindowActive);
  useEffect(() => {
    setAmbientWindowActive(ambientVisible);
  }, [ambientVisible, setAmbientWindowActive]);

  const content = (() => {
    if (screen === "device") return <DeviceScreen />;
    if (screen === "settings") return <SettingsScreen />;
    // Recently played is local history — viewable even while disconnected/standby.
    if (screen === "recently-played") return <HistoryScreen />;
    // Favorites is a local collection too — browsable offline; play verbs
    // surface their own failures through the central toast.
    if (screen === "favorites") return <FavoritesScreen />;
    // Playlists are local user data — browsable while disconnected, like
    // Favorites and Recently Played. Activating one needs the streamer; the
    // screen's Play button is what surfaces that, not a wall.
    if (screen === "playlists") return <PlaylistsScreen />;
    // Search spans local collections as well as the streamer, so it stays
    // usable offline — the library/radio groups simply answer with nothing and
    // the rows that need a device dim themselves.
    if (screen === "search") return <SearchScreen />;
    if (!connected) return <ConnectGate />;
    // Standby is a PRESENCE, not a wall (probed 2026-07-23: every state
    // endpoint, art path, and WS subscribe still answers in NETWORK
    // standby) — screens stay browsable and play actions wake the device
    // (wake-on-intent in DeviceManager). Only Now Playing, which genuinely
    // has nothing to show, gets the sleeping face.
    switch (screen) {
      case "now-playing":
        return inStandby ? <StandbyGate busy={waking || holding} /> : <NowPlayingScreen />;
      case "liner-notes":
        return <LinerNotesScreen />;
      case "queue":
        return <QueueScreen />;
      case "presets":
        return <PresetsScreen />;
      case "library":
        return <LibraryScreen />;
      case "radio":
        return <RadioScreen />;
    }
  })();

  // Always mounted (with a null src when it shouldn't show) so the wash can
  // fade out on its own instead of vanishing in a frame.
  const ambient = <AmbientArt src={ambientVisible ? (ambientArtUrl ?? null) : null} />;

  return (
    <div className="relative h-full">
      {/* full-window ambient art, behind the translucent chrome */}
      {ambient}

      <div className="relative h-full flex flex-col">
        <div className="flex-1 flex min-h-0 relative">
          {/* each surface in a boundary of its own (SurfaceBoundary): a failure stays in it */}
          <SurfaceBoundary surface="the navigation" shape="strip">
            <Nav />
          </SurfaceBoundary>
          <main className="flex-1 min-w-0 min-h-0 relative">
            {/* main-area-only ambient art, behind the screen content */}
            <div className="relative h-full">
              <SurfaceBoundary surface="this screen" shape="screen" resetKey={screen}>
                {content}
              </SurfaceBoundary>
            </div>
            {diagnosticsOpen && (
              <SurfaceBoundary surface="diagnostics" shape="quiet">
                <DiagnosticsDrawer />
              </SurfaceBoundary>
            )}
            <ToastHost />
          </main>
        </div>
        <SurfaceBoundary surface="the playback bar" shape="strip">
          <PlaybackBar />
        </SurfaceBoundary>
        {displayMode && (
          <SurfaceBoundary surface="display mode" shape="quiet">
            <DisplayMode />
          </SurfaceBoundary>
        )}
        {/* The modals stay mounted and take their open state themselves —
            the shell's exit fade needs the DOM to outlive the close. A failed one draws
            nothing and toasts; the next open tries again (resetKey). */}
        <SurfaceBoundary surface="shortcuts" shape="quiet" resetKey={shortcutsOpen}>
          <ShortcutsOverlay />
        </SurfaceBoundary>
        <SurfaceBoundary surface="tips" shape="quiet" resetKey={tipsOpen}>
          <TipsOverlay />
        </SurfaceBoundary>
        {paletteOpen && (
          <SurfaceBoundary surface="the command palette" shape="quiet">
            <CommandPalette />
          </SurfaceBoundary>
        )}
        <SurfaceBoundary surface="info" shape="quiet" resetKey={infoOpen}>
          <InfoModal />
        </SurfaceBoundary>
        <SurfaceBoundary surface="media info" shape="quiet" resetKey={mediaInfo}>
          <MediaInfoModal target={mediaInfo} />
        </SurfaceBoundary>
        <SurfaceBoundary surface="the picture chooser" shape="quiet" resetKey={pictureChooser}>
          <ArtistPictureHost />
        </SurfaceBoundary>
        <SurfaceBoundary surface="the release chooser" shape="quiet" resetKey={releaseChooser}>
          <AlbumReleaseHost />
        </SurfaceBoundary>
        <SurfaceBoundary surface="the large queue confirm" shape="quiet">
          <LargeQueueConfirm />
          <DisplayAskPrompt />
        </SurfaceBoundary>
      </div>
    </div>
  );
}

/**
 * The single transient-feedback slot (see ToastData in the store). Bottom-
 * center above the playback bar; click dismisses, and the optional action
 * either jumps to the screen where the effect lives or undoes what just
 * happened (see ToastAction). Deliberately NOT wired to Escape — the Escape
 * cascade belongs to overlays.
 */
function ToastHost(): React.JSX.Element | null {
  const toast = useStore((s) => s.toast);
  const dismissToast = useStore((s) => s.dismissToast);
  const jumpToPlaylist = useStore((s) => s.jumpToPlaylist);
  const setScreen = useStore((s) => s.setScreen);

  useEffect(() => {
    // a working toast stays until its wait ends (useDriveWaitToast takes it down)
    if (!toast || toast.kind === "working") return;
    // Errors linger a little longer than confirmations; an UNDO offer longer
    // still (half again), because it isn't there to be read — it's there to be
    // decided on, and noticing "wait, I didn't mean that" takes a beat.
    const ms = toast.action?.undo ? 5400 : toast.kind === "error" ? 5000 : 3600;
    const t = setTimeout(dismissToast, ms);
    return () => clearTimeout(t);
  }, [toast, dismissToast]);

  // the toast is read out as well as shown (0.10.0, the accessibility floor): one polite
  // region that is always in the page, so a screen reader hears each notice as it arrives
  const spoken = (
    <div role="status" aria-live="polite" className="sr-only" data-toast-live>
      {toast?.text ?? ""}
    </div>
  );
  if (!toast) return spoken;
  return (
    <>
      {spoken}
      <div key={toast.id} className="toast-in absolute bottom-4 left-1/2 -translate-x-1/2 z-40">
        <div
          onClick={dismissToast}
          style={
            {
              "--toast-accent": toast.kind === "error" ? "var(--alert-rgb)" : "var(--accent-rgb)",
            } as React.CSSProperties
          }
          className={cx(
            // Translucent + blurred rather than an opaque slab: the toast floats
            // over content and the ambient art wash, and a solid bg-raised panel
            // read as pasted ON the app rather than part of it. Letting the warm
            // near-black bg through is what makes it feel lit from the same
            // source as everything else. Roomier too — px-5/py-3, and gap-3 with
            // the action pushed further out so it stops crowding the sentence.
            "toast-surface flex items-center gap-3 rounded-xl px-5 py-3 ring-1 backdrop-blur-md",
            "bg-panel/70 shadow-[0_10px_40px_rgb(0_0_0_/_0.55)] text-[12.5px] cursor-pointer max-w-[520px]",
            toast.kind === "error"
              ? "ring-alert/45"
              : "ring-accent/35 shadow-[0_10px_40px_rgb(0_0_0_/_0.55),0_0_24px_rgb(var(--accent-rgb)_/_0.10)]",
          )}
        >
          {toast.kind === "error" ? (
            <CircleAlert size={14} className="text-alert shrink-0" />
          ) : toast.kind === "working" ? (
            <Loader2 size={14} className="text-accent shrink-0 motion-safe:animate-spin" />
          ) : (
            <CircleCheck size={14} className="text-accent shrink-0" />
          )}
          <span className="flex-1 min-w-0">{toast.text}</span>
          {toast.action && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                const action = toast.action!;
                if (action.undo) action.undo();
                else if (action.playlist) jumpToPlaylist(action.playlist);
                else setScreen(action.screen);
                dismissToast();
              }}
              // Tinted to the toast's own accent so it reads as the thing to
              // click. Neutral ring + text-dim over a translucent surface came
              // out looking like a disabled field.
              className={cx(
                "ml-2 shrink-0 text-[12px] px-3 py-1.5 rounded-md ring-1 font-medium transition-all",
                toast.kind === "error"
                  ? "ring-alert/40 text-alert hover:bg-alert/10 hover:ring-alert/60"
                  : "ring-accent/35 text-accent hover:bg-accentdim hover:ring-accent/55",
              )}
            >
              {toast.action.label}
            </button>
          )}
        </div>
      </div>
    </>
  );
}

/** Shown on streamer screens while there's no live connection. */
function ConnectGate(): React.JSX.Element {
  const connection = useStore((s) => s.connection);
  const devices = useStore((s) => s.devices);
  const discovering = useStore((s) => s.discovering);
  // Forgetting is the one unreconstructible act on this screen — an eco
  // streamer that's off can't re-teach itself until it next wakes — and a
  // stray click lost one in testing (rc.1). The anchored
  // popover, never the in-place morph: the × must not move under the cursor.
  const forgetConfirm = useConfirmPopover();
  const knownDevices = useStore((s) => s.settings.knownDevices);
  const lastHost = useStore((s) => s.settings.lastHost);
  // Never connected to anything = a true first run: the gate doubles as the
  // welcome screen (lastHost is stamped once a connect succeeds, so a mistyped
  // first address leaves it the welcome screen, the demo still on offer).
  const firstRun = lastHost == null;
  // If the device we lost had ECO standby configured, the honest hint is
  // that it may have LEFT THE NETWORK on purpose (eco powers the network
  // interface down — probed 2026-07-23; app-wake is impossible there).
  const maybeEco = useStore((s) => s.lastStandbyMode === "ECO_MODE");

  const busy =
    connection.phase === "connecting" ||
    (connection.phase === "disconnected" && connection.reconnecting);
  // A Mac that asks before an app reaches the local network (macOS 15 and later) drops both the
  // search and an IP typed by hand when the ask was declined, so the still-looking note names
  // the setting there (main's app/localNetwork), and so does a reconnect's no route to host
  const [localNetworkPrivacy, setLocalNetworkPrivacy] = useState(false);
  useEffect(() => {
    void tt
      .localNetworkPrivacy()
      .then(setLocalNetworkPrivacy)
      .catch(() => {});
  }, []);
  // What the last failed try said, in plain words, kept across the retries (the phase flips
  // between connecting and disconnected on each, and only the disconnected one carries a reason)
  const [trouble, setTrouble] = useState<string | null>(null);
  useEffect(() => {
    if (!busy) setTrouble(null);
    else if (connection.phase === "disconnected")
      setTrouble(connectTrouble(connection.reason, { localNetworkPrivacy }));
  }, [busy, connection, localNetworkPrivacy]);

  // A failing reconnect gets RECONNECT_GRACE_MS of benefit of the doubt (a
  // blip should read as a blip), then the gate stops being a wall: the
  // retry demotes to a status line and the full surface — found streamers,
  // remembered streamers, manual entry — comes back. Eco standby skips the
  // doubt: eco powers the network off, so the device is not coming back on
  // its own. The reconnect
  // itself keeps running underneath; if the device returns, it still wins.
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    if (!busy) {
      setStuck(false);
      return;
    }
    if (maybeEco) {
      setStuck(true);
      return;
    }
    const t = setTimeout(() => setStuck(true), RECONNECT_GRACE_MS);
    return () => clearTimeout(t);
  }, [busy, maybeEco]);

  // Count completed sweeps so the manual-IP hint can surface after a few
  // misses. (The periodic re-sweep itself lives in DeviceManager now — it
  // must run whether or not this gate is mounted and unwalled.)
  const [sweeps, setSweeps] = useState(0);
  const prevDiscovering = useRef(discovering);
  useEffect(() => {
    if (prevDiscovering.current && !discovering) setSweeps((n) => n + 1);
    prevDiscovering.current = discovering;
  }, [discovering]);
  const stillLooking = !busy && devices.length === 0 && sweeps >= 3;
  // THE ADDRESS IN PLACE (0.10.0, the first five minutes): typing a streamer's IP opens a
  // field here rather than sending a new owner off to the Device screen
  const [ipOpen, setIpOpen] = useState(false);
  const [ip, setIp] = useState("");

  // The device book: remembered streamers the sweep has NOT confirmed render
  // dimmed under the live results, connectable on faith (the address usually
  // survives a power cycle) and forgettable — Bluetooth semantics, except a
  // forgotten device that answers a later sweep reappears as a plain
  // discovery: memory is deletable, live truth is not.
  // ONE list, keyed by identity, with CONSTANT geometry for remembered
  // streamers: a book member's card carries its last-seen line and its ×
  // whether or not the sweep can see it right now, so sliding between
  // "answering" and "remembered" changes only the card's brightness — which
  // transition-colors already fades. The first cut let the third line come
  // and go with liveness and the card resized with every sweep.
  // Only a never-connected stranger gets the two-line card,
  // and a stranger never transitions to remembered (only connecting writes
  // the book, and a connect leaves this gate).
  const foundUdns = new Set(devices.map((d) => d.udn).filter(Boolean));
  const bookByUdn = new Map(knownDevices.map((d) => [d.udn, d]));
  const gateRows = [
    ...devices.map((d) => ({
      key: d.udn || d.host,
      live: true,
      friendlyName: d.friendlyName,
      model: d.model,
      host: d.host,
      book: (d.udn ? bookByUdn.get(d.udn) : null) ?? (null as KnownDevice | null),
    })),
    ...knownDevices
      .filter((d) => !foundUdns.has(d.udn))
      .map((d) => ({
        key: d.udn,
        live: false,
        friendlyName: d.friendlyName,
        model: d.model,
        host: d.host,
        book: d,
      })),
  ];

  return (
    <div className="h-full flex flex-col items-center justify-center gap-5 text-center px-8">
      {maybeEco && (
        <div
          data-eco-hint
          className="flex items-center gap-2 text-[12.5px] text-accent/90 border border-accent/20 bg-accentdim/40 rounded-full px-4 py-1.5"
        >
          <Moon size={12} strokeWidth={2} />
          The streamer may be in eco standby, which turns its network off. Wake it at the device.
        </div>
      )}
      {busy && !stuck ? (
        <>
          <Loader2 size={40} className="spin text-accent" />
          <div className="font-display text-xl text-dim">
            {connection.phase === "connecting"
              ? `Connecting to ${connection.host}…`
              : `Reconnecting to ${(connection as { host: string }).host}…`}
          </div>
          {/* a way out before the gate counts it stuck: a mistyped address otherwise waits */}
          <button
            onClick={() => void tt.disconnect()}
            data-gate-cancel
            className="text-[13px] text-faint hover:text-dim transition-colors"
          >
            Cancel
          </button>
        </>
      ) : (
        <>
          {firstRun ? (
            <>
              <div className="font-display font-bold text-[34px] leading-none tracking-tight">
                tasty<span className="text-gold">tunes</span>
              </div>
              <div className="text-[14px] text-dim max-w-md leading-relaxed">
                The hi-fi remote for Cambridge Audio StreamMagic streamers. Streamers on your
                network appear here on their own.
              </div>
            </>
          ) : (
            <>
              <Search size={48} strokeWidth={1.2} className="text-faint/60" />
              <div className="font-display text-2xl text-dim">No streamer connected</div>
            </>
          )}
          {busy && stuck && (
            <div
              data-still-trying
              className="flex items-start gap-2 text-[12.5px] text-faint max-w-md text-left leading-relaxed"
            >
              <Loader2 size={12} className="spin shrink-0 mt-[4px]" />
              {/* Stop follows the sentence inline, so it stays beside it however the line wraps */}
              <span>
                Still trying {(connection as { host: string }).host}. {trouble ?? STILL_TRYING_HINT}{" "}
                <button
                  onClick={() => void tt.disconnect()}
                  data-gate-stop
                  className="ml-1 text-dim hover:text-ink underline underline-offset-2 decoration-edge2 hover:decoration-current transition-colors"
                >
                  Stop
                </button>
              </span>
            </div>
          )}
          {gateRows.length > 0 ? (
            <div className="space-y-2">
              {gateRows.map((row) => (
                <div
                  key={row.key}
                  data-known-device={row.live ? undefined : row.key}
                  className={cx(
                    "relative w-72 rounded-xl ring-1 ring-edge transition-colors",
                    row.live ? "bg-panel hover:bg-raised" : "bg-panel/60 hover:bg-raised/70",
                  )}
                >
                  <button
                    onClick={() => void tt.connect(row.host)}
                    className={cx("block w-full px-4 py-3 text-left", row.book && "pr-10")}
                  >
                    <div className={cx("text-[13.5px]", !row.live && "text-dim")}>
                      {row.friendlyName}
                    </div>
                    {/* Stacked on purpose — in a 288px card these wrap mid-
                        phrase as one line, and a deliberate stack reads
                        calmer than an accidental wrap. */}
                    <div className="font-mono text-[10.5px] text-faint truncate">
                      {row.model}
                      {FACT_SEP}
                      {row.host}
                    </div>
                    {row.book && (
                      <div className="font-mono text-[10.5px] text-faint">
                        last seen {lastSeenLabel(row.book.lastSeenAt)}
                      </div>
                    )}
                  </button>
                  {row.book && (
                    <button
                      onClick={(e) =>
                        forgetConfirm.ask(e, {
                          question: `Forget “${row.friendlyName}”? It won't be remembered again until it's next seen on the network.`,
                          verb: "Forget",
                          onConfirm: () => forgetDevice(row.book!),
                        })
                      }
                      data-forget-device={row.key}
                      aria-label={`Forget ${row.friendlyName}`}
                      data-tip={`Forget ${row.friendlyName}`}
                      className="tip-bottom tip-end absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-full text-faint hover:text-ink hover:bg-veil2 motion-safe:active:scale-90 transition-all"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
              ))}
              {forgetConfirm.popover}
            </div>
          ) : (
            <div className="text-[13px] text-faint max-w-sm">
              {discovering ? "Searching the network…" : "No streamers found yet."}
            </div>
          )}
          {stillLooking && (
            <div className="text-[12.5px] text-faint max-w-sm leading-relaxed">
              Still looking. The search repeats on its own. If the streamer sits on a different
              subnet or Wi-Fi band, enter its IP manually below.
            </div>
          )}
          {stillLooking && localNetworkPrivacy && (
            <div data-local-network className="text-[12.5px] text-faint max-w-sm leading-relaxed">
              Your Mac may be blocking TastyTunes from your local network. Allow it in System
              Settings › Privacy & Security › Local Network, and if TastyTunes is already on there,
              turn it off and on.
            </div>
          )}
          {stillLooking && IS_WINDOWS && (
            <div
              data-windows-firewall
              className="text-[12.5px] text-faint max-w-sm leading-relaxed"
            >
              Windows may be blocking TastyTunes from your local network. Allow it in Windows
              Security › Firewall & network protection › Allow an app through firewall.
            </div>
          )}
          <div className="flex items-center gap-4">
            <button
              onClick={() => void tt.discover()}
              disabled={discovering}
              // Fixed width: the label alternates with the background sweep
              // and the row must not breathe with it.
              className="min-w-[128px] text-center text-[13px] px-4 py-2 rounded-lg bg-accent text-bg font-medium hover:brightness-110 transition-all disabled:opacity-50"
            >
              {discovering ? "Searching…" : "Find streamers"}
            </button>
            <HeaderChip
              onClick={() => setIpOpen((o) => !o)}
              data-gate-ip-toggle
              className="text-[13px] px-4 py-2 motion-safe:active:scale-95"
            >
              Enter an IP
            </HeaderChip>
            {/* THE DEMO IS A PEER ON THE WELCOME SCREEN (0.10.0, the first five minutes): for
                anyone without a streamer at hand it is the whole pitch, and it had been the
                faintest line on the screen */}
            {firstRun && (
              <HeaderChip
                onClick={() => void tt.demoStart()}
                data-gate-demo
                data-tip="The whole app against a built-in streamer with sample libraries."
                className="tip-bottom flex items-center gap-1.5 text-[13px] px-4 py-2 motion-safe:active:scale-95"
              >
                <Sparkles size={14} className="text-accent/80" />
                Try the demo
              </HeaderChip>
            )}
          </div>
          {ipOpen && (
            <form
              data-gate-ip
              className="flex items-center gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (ip.trim()) void tt.connect(ip.trim());
              }}
            >
              <Field
                autoFocus
                value={ip}
                onChange={(e) => setIp(e.target.value)}
                placeholder="Hostname or IP (e.g. 192.168.1.42)"
                aria-label="Streamer hostname or IP address"
                className="w-64 px-3 py-2 text-[13px]"
              />
              <button
                type="submit"
                disabled={!ip.trim()}
                className="rounded-lg bg-accent text-bg font-medium text-[13px] px-4 py-2 disabled:opacity-40 hover:brightness-110 motion-safe:active:scale-95 transition-all"
              >
                Connect
              </button>
            </form>
          )}
          {ipOpen && (
            <div className="text-[11.5px] text-faint max-w-sm leading-snug">
              Your streamer's display shows its IP under Settings › Network. For a streamer without
              a display, find it in the StreamMagic app's network settings, or in your router's list
              of connected devices.
            </div>
          )}
          {(stillLooking || (busy && stuck)) && <StreamerHelp />}
          {!firstRun && (
            <button
              onClick={() => void tt.demoStart()}
              className="mt-4 flex items-center gap-2 text-[13px] text-faint hover:text-dim transition-colors"
            >
              <Sparkles size={14} className="text-accent/70" />
              Try the built-in demo, no streamer needed →
            </button>
          )}
        </>
      )}
    </div>
  );
}

/** For a streamer that still isn't found (0.20.0): the site's list of what to check, and what someone
 *  helping would ask for, copied to paste into a message (main/app/diagnosticsText). */
function StreamerHelp(): React.JSX.Element {
  const { copied, copy } = useCopied();
  const link =
    "text-dim hover:text-ink underline underline-offset-2 decoration-edge2 hover:decoration-current transition-colors";
  return (
    <div data-streamer-help className="flex items-center gap-4 text-[12.5px] text-faint">
      <span>Need help?</span>
      <button onClick={() => void tt.openExternal(STREAMER_HELP_URL)} className={link}>
        What to check
      </button>
      <button
        onClick={() => void tt.diagnosticsText().then((text) => copy("diagnostics", text))}
        data-copy-diagnostics
        data-tip="Your app version, system, local network addresses and the latest log lines, to paste into a message. Never your keys or tokens."
        // as wide as its longer label, so the row stays put when it says Copied
        className={cx("min-w-[104px] text-left", link)}
      >
        {copied ? "Copied" : "Copy diagnostics"}
      </button>
    </div>
  );
}

/** Now Playing while the streamer sleeps: nothing is playing, so the screen
 *  becomes a quiet face — wake lamp, last played, and the standing offer.
 *
 *  `busy` is the whole wake window — the `waking` flag PLUS the hold that
 *  covers the gap between the wake finishing and the streamer arriving (see
 *  useWakeHold). The copy keys on it so the face reads asleep → Waking… →
 *  gone; keying on `waking` alone made it read asleep → Waking… → asleep
 *  again for the seconds the recall was still in flight (a visible
 *  flip-flop).
 */
function StandbyGate({ busy }: { busy: boolean }): React.JSX.Element {
  const systemInfo = useStore((s) => s.systemInfo);
  const last = useStore((s) => s.recents[0]);

  return (
    <div
      data-standby-face
      className="h-full flex flex-col items-center justify-center gap-6 text-center px-8"
    >
      <button
        onClick={() => void tt.command({ type: "power", power: "ON" })}
        className={cx(
          "tip-bottom h-24 w-24 rounded-full ring-2 ring-accent/50 text-accent flex items-center justify-center",
          "hover:bg-accentdim hover:shadow-[0_0_40px_rgb(var(--accent-rgb)_/_0.35)] transition-all",
          busy && "motion-safe:animate-pulse bg-accentdim",
        )}
        data-tip="Power on"
      >
        <Power size={36} strokeWidth={1.8} />
      </button>
      {/* EVERY LINE HOLDS ITS HEIGHT whether or not it has content — the face
          is a centred flex column, so a line that unmounts re-centres the
          whole stack and the lamp visibly jumps as the copy changes. This was
          fixed once and then lost again; the tray panel's
          standby face reserves all three lines for the same reason. */}
      <div>
        <div className="font-display text-2xl text-dim flex items-center justify-center gap-2.5 min-h-[32px]">
          <Moon size={20} strokeWidth={1.8} className="text-accent/70" />
          {systemInfo?.name ?? "Streamer"} is asleep
        </div>
        <div className="text-[13px] text-faint mt-1.5 min-h-[19px]">
          {busy ? "Waking…" : "Press the lamp, or play something from any screen."}
        </div>
        <div className="text-[12px] text-faint mt-4 min-h-[17px] flex justify-center">
          {/* the listening record's offer stands in for the last-played line
              when it has one (a play verb wakes the streamer); the line holds
              the height otherwise */}
          <ResumeCard
            fallback={
              last != null && (
                <span>
                  Last played:{" "}
                  <span className="text-dim">
                    {last.title ?? last.station}
                    {last.artist ? ` — ${last.artist}` : ""}
                  </span>
                </span>
              )
            }
          />
        </div>
      </div>
    </div>
  );
}
