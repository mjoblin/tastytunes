import { useEffect, useRef, useState } from "react";
import {
  ArrowUpCircle,
  Check,
  ChevronDown,
  ExternalLink,
  Loader2,
  RefreshCw,
  Router,
  Sparkles,
  Unplug,
  X,
} from "lucide-react";
import { audioCaps } from "@shared/smoip";
import { tt } from "@/api";
import { useWidthRoot, WidthColumn } from "@/components/chrome/ScreenWidth";
import { useStore } from "@/store";
import { useScrollMemory } from "@/hooks/useScrollMemory";
import { LED_TIPS, cx } from "@/lib/format";
import { forgetDevice, lastSeenLabel } from "@/lib/devices";
import { useConfirmPopover } from "@/components/chrome/Confirm";
import { Segmented } from "@/components/controls/Segmented";
import { SourcesPanel } from "@/components/device/SourcesPanel";
import { ToneEq } from "@/components/device/ToneEq";
import { DeviceControls } from "@/components/device/DeviceControls";
import { HeaderChip, ScreenTitle, pageEdges } from "@/components/chrome/Chrome";
import { FACT_SEP } from "@/lib/mediaFacts";
import { IS_MAC, IS_WINDOWS } from "@/lib/screens";
import { modelReportUrl } from "@shared/modelReport";
import type { SystemInfo } from "@shared/smoip";
import { isThisStreamer } from "@shared/streamerHost";
import { version } from "../../../../package.json";

export function DeviceScreen(): React.JSX.Element {
  const connection = useStore((s) => s.connection);
  const devices = useStore((s) => s.devices);
  const knownDevices = useStore((s) => s.settings.knownDevices);
  const discovering = useStore((s) => s.discovering);
  // Same confirm as the connect gate's cards (see ConnectGate): forgetting
  // is unreconstructible while the streamer sleeps, so it asks first.
  const forgetConfirm = useConfirmPopover();
  const systemInfo = useStore((s) => s.systemInfo);
  // PASSIVE firmware awareness: shown here, never acted on. There is no check or
  // install control anywhere — updating is the user's job via the official app
  // or the streamer's web admin (the "Open web admin" button beside the tabs).
  const firmwareUpdate = useStore((s) => s.firmwareUpdate);
  const audioSpec = useStore((s) => s.audioSpec);
  const deviceTab = useStore((s) => s.settings.deviceTab);
  const saveSettings = useStore((s) => s.saveSettings);
  const [manualHost, setManualHost] = useState("");
  const manualRef = useRef<HTMLInputElement | null>(null);
  /**
   * A discovery run FINISHED and turned up nothing. Distinct from "no devices
   * yet" (the state before anyone has looked), because only the former means
   * the person is now waiting on the manual path — that's when the field earns
   * the focus, and taking it before they've searched would be presumptuous.
   */
  const [searchCameBackEmpty, setSearchCameBackEmpty] = useState(false);
  const wasDiscovering = useRef(false);
  useEffect(() => {
    // Set ONLY on completion, never cleared at sweep start — the manager
    // re-sweeps every 10s while disconnected, and clearing on each start made
    // the flag (and everything promoted by it) pulse with the background
    // rhythm. A sweep that finds something overwrites it to false here.
    if (wasDiscovering.current && !discovering) setSearchCameBackEmpty(devices.length === 0);
    wasDiscovering.current = discovering;
  }, [discovering, devices.length]);
  // Tabs are UNCONDITIONAL now: every streamer has inputs, so there are always
  // at least System and Sources. Tone & EQ stays feature-detected — it's an
  // option that may be absent, no longer the reason the tab bar exists (which
  // is what retired the old bare "streamer" microlabel fallback).
  const hasToneTab = audioCaps(audioSpec) != null;
  // Resolve the persisted pick against what this streamer actually offers, the
  // way settingsTab and the retired display-font ids are resolved: anything
  // unknown or unavailable falls back to the default rather than showing blank.
  const activeTab =
    deviceTab === "sources" ? "sources" : hasToneTab && deviceTab === "tone" ? "tone" : "streamer";

  const connectedHost = connection.phase === "connected" ? connection.host : null;
  const isConnected = (d: { udn: string; host: string }): boolean =>
    isThisStreamer(d, { udn: systemInfo?.udn, host: connectedHost });
  const connected = connection.phase === "connected";

  /**
   * The connection card COLLAPSES to its status line once you're connected.
   *
   * It's a first-run and troubleshooting surface — discovery, the manual host
   * box, the demo hatch — and once you're on a streamer you stop looking at it,
   * while it holds the top of the page above everything you DO look at. So:
   * connected shows one line, anything else shows the lot, since that's exactly
   * when you need the controls.
   *
   * The override is session-only state, not a setting (a better default beats a
   * knob), and it RESETS on any phase change — a drop-out must reveal the
   * controls regardless of what you collapsed a minute earlier.
   */
  const [expandedOverride, setExpandedOverride] = useState<boolean | null>(null);
  useEffect(() => {
    setExpandedOverride(null);
  }, [connection.phase]);
  const expanded = expandedOverride ?? !connected;
  /**
   * Is the address field the LIVE PATH rather than a fallback? True when we're
   * not connected and discovery has nothing to offer — which is exactly when
   * someone is stuck, and the one moment this block should be the loudest
   * thing on the screen. While devices are listed it stays quiet: shouting
   * every time would just be noise over the path most people take.
   */
  // STICKY across background sweeps: the manager re-sweeps every 10s while
  // disconnected, and a promotion that blinked with each sweep made the whole
  // card pulse (seen live, 2026-08-30). Promote once a search has genuinely
  // come back empty and stay promoted until something is found — only the
  // Find-devices button animates the sweep itself.
  const needsManual = !connected && searchCameBackEmpty && devices.length === 0;
  // Hand over the caret when a search has come back empty — at that point
  // typing an address is the only thing left to do, and making someone click
  // into the field first is a small unkindness. Never on mere arrival: the
  // screen has tabs and controls, and stealing focus from them would be worse
  // than the click it saves.
  useEffect(() => {
    if (searchCameBackEmpty && expanded) manualRef.current?.focus();
  }, [searchCameBackEmpty, expanded]);
  const busyHost =
    connection.phase === "connecting" ||
    (connection.phase === "disconnected" && connection.reconnecting)
      ? connection.host
      : null;

  const statusText = (() => {
    switch (connection.phase) {
      case "idle":
        return "Not connected";
      case "connecting":
        return `Connecting to ${connection.host}… (attempt ${connection.attempt})`;
      case "connected":
        return connection.demo
          ? "Connected to the built-in demo"
          : `Connected to ${connection.host}`;
      case "disconnected":
        return connection.reconnecting
          ? `Lost connection to ${connection.host} (${connection.reason}). Reconnecting…`
          : `Disconnected from ${connection.host}`;
    }
  })();

  const widthRoot = useWidthRoot("device");
  return (
    <div className="h-full flex flex-col" {...widthRoot}>
      <header className="drag-region flex items-center gap-4 px-8 pt-8 pb-4">
        <ScreenTitle>Device</ScreenTitle>
      </header>

      {/* pinned header; only the content scrolls (house pattern) */}
      <div ref={useScrollMemory("device")} className={`flex-1 overflow-y-auto px-8 ${pageEdges()}`}>
        <WidthColumn of="device" className="space-y-8">
          {/* ------------------------------------------------------------ connection */}
          <section className="space-y-3">
            <div className="microlabel">connection</div>
            <div className="rounded-xl ring-1 ring-edge bg-panel/70 p-4 space-y-4">
              <div className="flex items-center gap-3">
                <span
                  className={cx(
                    "led",
                    connection.phase === "connected" ? "led-on" : busyHost ? "led-busy" : "led-off",
                  )}
                  data-tip={
                    LED_TIPS[connection.phase === "connected" ? "on" : busyHost ? "busy" : "off"]
                  }
                />
                <span className="text-[13.5px] flex-1">{statusText}</span>
                {connection.phase !== "idle" && (
                  <HeaderChip
                    onClick={() => void tt.disconnect()}
                    className="flex items-center gap-1.5 text-[12.5px] px-3 h-8 motion-safe:active:scale-95"
                  >
                    <Unplug size={13} /> Disconnect
                  </HeaderChip>
                )}
                {/* Only offered while connected — the rest of the time the card is
                  open anyway and there is nothing to reveal. */}
                {connected && (
                  <button
                    onClick={() => setExpandedOverride(!expanded)}
                    data-connection-toggle
                    data-tip={expanded ? "Hide connection options" : "Find or switch streamers"}
                    aria-label={expanded ? "Hide connection options" : "Show connection options"}
                    aria-expanded={expanded}
                    className="tip-bottom tip-end shrink-0 p-1.5 rounded-lg text-faint hover:text-ink hover:bg-veil2 motion-safe:active:scale-90 transition-all"
                  >
                    <ChevronDown
                      size={16}
                      className={cx("transition-transform", expanded && "rotate-180")}
                    />
                  </button>
                )}
              </div>

              {expanded && (
                <div className="border-t border-edge pt-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[12.5px] text-dim">Discovered streamers</span>
                    <button
                      onClick={() => void tt.discover()}
                      disabled={discovering}
                      // Fixed width: the label alternates with the background
                      // sweep and the row must not breathe with it.
                      className="flex min-w-[128px] items-center justify-center gap-1.5 text-[12.5px] px-3 h-8 rounded-lg ring-1 ring-edge bg-panel/70 text-accent hover:brightness-110 hover:ring-edge2 motion-safe:active:scale-95 transition-all disabled:opacity-50"
                    >
                      {discovering ? (
                        <Loader2 size={13} className="spin" />
                      ) : (
                        <RefreshCw size={13} />
                      )}
                      {discovering ? "Searching…" : "Find devices"}
                    </button>
                  </div>

                  {devices.length === 0 && (searchCameBackEmpty || !discovering) && (
                    <div className="text-[12.5px] text-faint">
                      Nothing found yet. Ensure the streamer is on the same network, or connect to
                      it directly below.
                    </div>
                  )}

                  {devices.map((device) => (
                    <div
                      key={device.udn || device.host}
                      className="flex items-center gap-3 rounded-lg bg-raised/70 ring-1 ring-edge px-3 py-2"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="text-[13px] truncate">{device.friendlyName}</div>
                        <div className="font-mono text-[10.5px] text-faint truncate">
                          {device.model}
                          {FACT_SEP}
                          {device.host}
                        </div>
                      </div>
                      {isConnected(device) ? (
                        <span className="microlabel text-led!">connected</span>
                      ) : (
                        <button
                          onClick={() => void tt.connect(device.host)}
                          className="text-[12px] px-3 py-1.5 rounded-lg ring-1 ring-accent/40 bg-accentdim text-accent hover:brightness-110 hover:ring-accent/60 motion-safe:active:scale-95 transition-all"
                        >
                          Connect
                        </button>
                      )}
                    </div>
                  ))}

                  {/* The device book: remembered streamers the sweep hasn't
                      confirmed — connectable on faith (the address usually
                      survives a power cycle), forgettable (Bluetooth
                      semantics; the rule lives in lib/devices). */}
                  {knownDevices
                    .filter((d) => !devices.some((seen) => seen.udn === d.udn))
                    .map((d) => (
                      <div
                        key={d.udn}
                        data-known-device={d.udn}
                        className="flex items-center gap-3 rounded-lg bg-raised/40 ring-1 ring-edge px-3 py-2"
                      >
                        <div className="flex-1 min-w-0">
                          <div className="text-[13px] text-dim truncate">{d.friendlyName}</div>
                          <div className="font-mono text-[10.5px] text-faint truncate">
                            {d.model}
                            {FACT_SEP}
                            {d.host}
                            {isConnected(d)
                              ? ""
                              : `${FACT_SEP}last seen ${lastSeenLabel(d.lastSeenAt)}`}
                          </div>
                        </div>
                        {isConnected(d) ? (
                          // connected, though no search hears it (another network, a VPN)
                          <span className="microlabel text-led!">connected</span>
                        ) : (
                          <>
                            <button
                              onClick={() => void tt.connect(d.host)}
                              className="text-[12px] px-3 py-1.5 rounded-lg ring-1 ring-edge bg-panel/70 text-dim hover:text-ink hover:ring-edge2 motion-safe:active:scale-95 transition-all"
                            >
                              Connect
                            </button>
                            <button
                              onClick={(e) =>
                                forgetConfirm.ask(e, {
                                  question: `Forget “${d.friendlyName}”? It won't be remembered again until it's next seen on the network.`,
                                  verb: "Forget",
                                  onConfirm: () => forgetDevice(d),
                                })
                              }
                              data-forget-device={d.udn}
                              aria-label={`Forget ${d.friendlyName}`}
                              data-tip={`Forget ${d.friendlyName}`}
                              className="tip-bottom tip-end p-1.5 rounded-full text-faint hover:text-ink hover:bg-veil2 motion-safe:active:scale-90 transition-all"
                            >
                              <X size={13} />
                            </button>
                          </>
                        )}
                      </div>
                    ))}
                  {forgetConfirm.popover}
                </div>
              )}

              {/* CONNECT BY ADDRESS.
                Discovery is SSDP multicast, which plenty of real networks
                simply don't carry — guest/IoT VLANs, a streamer on ethernet
                while the Mac is on a mesh AP, VPNs, and virtual machines (a
                VM on NAT reaches the streamer fine and never hears a
                multicast reply). For those people this
                field is not a fallback, it IS the way in, and it used to sit
                unlabelled under a hairline looking like a developer setting.

                So it earns its weight CONDITIONALLY: quiet while discovery
                has answers, promoted the moment it doesn't. Always labelled —
                a placeholder is not a label, and it vanishes the instant you
                type. */}
              {expanded && (
                <div
                  data-manual-connect={needsManual ? "promoted" : "quiet"}
                  className={cx(
                    "mt-3 rounded-xl transition-all",
                    needsManual
                      ? "ring-1 ring-accent/35 bg-accentdim/25 p-3"
                      : "border-t border-edge pt-3",
                  )}
                >
                  <div className="flex items-center gap-2 mb-2">
                    <Router size={14} className={needsManual ? "text-accent" : "text-faint"} />
                    <span className={cx("text-[12.5px]", needsManual ? "text-ink" : "text-dim")}>
                      Connect by address
                    </span>
                  </div>
                  {needsManual && (
                    // Only when it's the live path: the one question someone in
                    // this state actually has is "where do I find that?", and
                    // answering it beats another line of reassurance.
                    <p className="max-w-2xl text-[11.5px] text-faint leading-snug mb-2">
                      Your streamer's display shows its IP under Settings › Network, and your router
                      lists it among connected devices.
                    </p>
                  )}
                  <div className="flex gap-2">
                    <input
                      ref={manualRef}
                      value={manualHost}
                      onChange={(e) => setManualHost(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && manualHost.trim())
                          void tt.connect(manualHost.trim());
                      }}
                      placeholder="Hostname or IP (e.g. 192.168.1.42)"
                      aria-label="Streamer hostname or IP address"
                      className={cx(
                        "flex-1 bg-bg rounded-lg ring-1 outline-none px-3 text-[13px] placeholder:text-faint transition-all",
                        needsManual
                          ? "ring-accent/40 focus:ring-accent/70 py-2"
                          : "ring-edge focus:ring-edge2 py-1.5",
                      )}
                    />
                    <button
                      disabled={!manualHost.trim()}
                      onClick={() => void tt.connect(manualHost.trim())}
                      className={cx(
                        "rounded-lg bg-accent text-bg font-medium disabled:opacity-40 hover:brightness-110 motion-safe:active:scale-95 transition-all",
                        needsManual ? "text-[13px] px-4 py-2" : "text-[12.5px] px-3 py-1.5",
                      )}
                    >
                      Connect
                    </button>
                  </div>
                </div>
              )}

              {/* same escape hatch the connect gate offers, mirrored here */}
              {!connectedHost && !busyHost && (
                <button
                  onClick={() => void tt.demoStart()}
                  className="mt-9 flex items-center gap-2 text-[13px] text-faint hover:text-dim transition-colors"
                >
                  <Sparkles size={14} className="text-accent/70" />
                  Try the built-in demo, no streamer needed →
                </button>
              )}
            </div>
          </section>

          {/* ------------------------------------------------- system / sources / eq */}
          {/* The tab labelled "System" holds identity + the §10 device controls.
            It was "Streamer", which said nothing on a screen that is entirely
            the streamer. The STORED id stays 'streamer'
            — renaming it would cost a settings migration for no visible gain.
            "Info & Settings" was considered and rejected: "Settings" collides
            with the app's own Settings screen. */}
          {systemInfo && connectedHost && (
            <section className="space-y-3">
              {/* Tabs left, web admin right — the button belongs to the DEVICE,
                not to one tab (it used to sit at the
                bottom of the Streamer card, out of sight and reading as a
                streamer-info thing). Right-aligned lands it flush with the
                edge of the tab body below it. */}
              <div className="flex items-center justify-between gap-4">
                <Segmented
                  value={activeTab}
                  onChange={(deviceTab) => void saveSettings({ deviceTab })}
                  options={[
                    { value: "streamer" as const, label: "System" },
                    { value: "sources" as const, label: "Sources" },
                    // absent entirely on streamers with no writable tone controls
                    ...(hasToneTab ? [{ value: "tone" as const, label: "Tone & EQ" }] : []),
                  ]}
                  className="w-fit"
                />
                {/* the demo device has no web interface to point at */}
                {!(connection.phase === "connected" && connection.demo) && (
                  <button
                    onClick={() => void tt.openExternal(`http://${connectedHost}`)}
                    // The line that used to sit under the button becomes its tip:
                    // the row has no room for a caption, and the app tips
                    // everything else that needs a "why".
                    data-tip="Renaming and firmware updates live in the streamer's web interface"
                    className="tip-bottom tip-end shrink-0 flex items-center gap-1.5 text-[12.5px] px-3 h-8 rounded-lg ring-1 ring-edge bg-panel/70 text-accent hover:brightness-110 hover:ring-edge2 motion-safe:active:scale-95 transition-all"
                  >
                    Open web admin <ExternalLink size={12} />
                  </button>
                )}
              </div>
              <div
                className={cx(
                  "rounded-xl ring-1 ring-edge bg-panel/70 p-4 space-y-3",
                  activeTab !== "streamer" && "hidden",
                )}
              >
                <InfoRow label="Name" value={systemInfo.name} />
                <InfoRow label="Model" value={systemInfo.model} />
                <InfoRow label="Unit ID" value={systemInfo.unit_id} mono />
                <InfoRow label="API version" value={systemInfo.api} mono />
                {(systemInfo.versions ?? []).map((v) => (
                  <InfoRow
                    key={v.component ?? ""}
                    label={`Firmware${FACT_SEP}${v.component ?? "?"}`}
                    value={v.version}
                    mono
                  />
                ))}

                {/* Passive firmware indicator: informational only. No check/install
                  control — the streamer reports its own self-check and updating
                  is done in the Cambridge Audio app or the web admin. */}
                {firmwareUpdate?.updating ? (
                  <div className="flex items-start gap-2.5 rounded-lg ring-1 ring-accent/40 bg-accentdim px-3 py-2.5">
                    <Loader2 size={14} className="spin text-accent shrink-0 mt-px" />
                    <div className="min-w-0">
                      <div className="text-[12.5px] text-accent">Updating firmware…</div>
                      <div className="text-[11px] text-faint mt-0.5">
                        The streamer is installing an update. Leave it powered on until it finishes.
                      </div>
                    </div>
                  </div>
                ) : firmwareUpdate?.updateAvailable ? (
                  <div className="flex items-start gap-2.5 rounded-lg ring-1 ring-accent/40 bg-accentdim px-3 py-2.5">
                    <ArrowUpCircle size={14} className="text-accent shrink-0 mt-px" />
                    <div className="min-w-0">
                      <div className="text-[12.5px] text-accent">Firmware update available</div>
                      <div className="text-[11px] text-faint mt-0.5">
                        Install it in the Cambridge Audio app or the streamer&rsquo;s web admin.
                        TastyTunes never updates firmware itself.
                      </div>
                    </div>
                  </div>
                ) : firmwareUpdate ? (
                  // Calm positive confirmation (not the accent — this is the normal state),
                  // so the user gets the same "you're up to date" reassurance the
                  // streamer's own web page gives.
                  <div className="flex items-center gap-2 text-[12px] text-dim">
                    <Check size={13} strokeWidth={2.5} className="text-led shrink-0" />
                    Firmware up to date
                  </div>
                ) : null}

                {/* §10 controls — brightness / standby / auto power-down, each
                  feature-detected via its /spec (hidden on models without it) */}
                <DeviceControls />

                {/* MODEL CHECK-IN (shared/modelReport): a prefilled GitHub issue with the model,
                  its firmware and what the app couldn't read from it; the app sends nothing.
                  Not for the demo, which is no model. */}
                {!(connection.phase === "connected" && connection.demo) && (
                  <ModelCheckIn systemInfo={systemInfo} />
                )}
              </div>
              {/* Sources: the streamer's inputs, one click to switch. Bare rows
                rather than a ring-and-panel card — they ARE the panel, same as
                the list had on its own screen. */}
              {activeTab === "sources" && <SourcesPanel />}
              {/* feature-detected: ToneEq renders null on streamers whose
                /zone/audio/spec offers no writable controls */}
              {activeTab === "tone" && <ToneEq label={false} />}
            </section>
          )}

          <div className="microlabel">
            press <span className="text-dim">`</span> for the smoip payload console
          </div>
        </WidthColumn>
      </div>
    </div>
  );
}

function InfoRow({
  label,
  value,
  mono,
}: {
  label: string;
  value: string | null | undefined;
  mono?: boolean;
}): React.JSX.Element | null {
  if (!value) return null;
  return (
    <div className="flex items-baseline gap-4">
      <span className="text-[12px] text-faint w-36 shrink-0">{label}</span>
      <span
        className={cx("text-[12.5px] text-ink/90 break-all", mono && "font-mono text-[11.5px]")}
      >
        {value}
      </span>
    </div>
  );
}

/** One click to a prefilled report of how TastyTunes works with this model (shared/modelReport). */
function ModelCheckIn({ systemInfo }: { systemInfo: SystemInfo }): React.JSX.Element {
  const logs = useStore((s) => s.logs);
  const open = (): void => {
    const url = modelReportUrl({
      model: systemInfo.model,
      api: systemInfo.api,
      versions: systemInfo.versions,
      appVersion: version,
      platform: IS_MAC ? "macOS" : IS_WINDOWS ? "Windows" : "Linux",
      wire: logs.filter((l) => l.scope === "wire").map((l) => l.text),
    });
    void tt.openExternal(url);
  };
  return (
    <div data-model-checkin className="pt-1 flex items-center justify-between gap-4">
      <div className="text-[11.5px] text-faint max-w-sm">
        Opens a prefilled report on GitHub with the model and its firmware. Nothing is sent until
        you submit it there.
      </div>
      <button
        onClick={open}
        className="shrink-0 flex items-center gap-1.5 text-[12.5px] px-3 h-8 rounded-lg ring-1 ring-edge bg-panel/70 text-accent hover:brightness-110 hover:ring-edge2 motion-safe:active:scale-95 transition-all"
      >
        Report this model <ExternalLink size={12} />
      </button>
    </div>
  );
}
