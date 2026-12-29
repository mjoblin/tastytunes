import { useState } from "react";
import { Loader2, MonitorSpeaker, RefreshCw } from "lucide-react";
import { tt } from "@/api";
import type { DiscoveredDevice } from "@shared/model";
import { isThisStreamer } from "@shared/streamerHost";
import { useStore } from "@/store";
import { LED_TIPS, cx } from "@/lib/format";
import { PopoverChrome } from "@/hooks/usePopover";
import { POPOVER_CARD } from "@/components/chrome/Overlay";
import { FACT_SEP } from "@/lib/mediaFacts";

/**
 * Roon-zone-style device picker, right in the playback bar — rendered only
 * when there's more than one known streamer. Single-device homes never need
 * it (the Device screen covers list/connect/discover), and the bar's right
 * cluster is contested space.
 */
/** The streamers a switcher can offer (one home, 0.8.0: the bar and the tray
 *  panel read the same list). Discovered devices, plus the connected one when it
 *  was reached by hand; `includeKnown` adds the device book's remembered
 *  streamers that discovery has not seen this session, so a second streamer in
 *  standby still has a row. */
export function useStreamerList(opts?: { includeKnown?: boolean }): {
  listed: DiscoveredDevice[];
  isConnected(d: { udn: string; host: string }): boolean;
  busyHost: string | null;
  discovering: boolean;
} {
  const connection = useStore((s) => s.connection);
  const devices = useStore((s) => s.devices);
  const discovering = useStore((s) => s.discovering);
  const systemInfo = useStore((s) => s.systemInfo);
  const knownDevices = useStore((s) => s.settings.knownDevices);
  const connectedHost = connection.phase === "connected" ? connection.host : null;
  const isConnected = (d: { udn: string; host: string }): boolean =>
    isThisStreamer(d, { udn: systemInfo?.udn, host: connectedHost });
  const busyHost =
    connection.phase === "connecting"
      ? connection.host
      : connection.phase === "disconnected" && connection.reconnecting
        ? connection.host
        : null;
  // The connected device may have been connected manually and never discovered.
  const listed = [...devices];
  if (connectedHost && !listed.some(isConnected)) {
    listed.unshift({
      host: connectedHost,
      friendlyName: systemInfo?.name ?? connectedHost,
      model: systemInfo?.model ?? "",
      udn: systemInfo?.udn ?? "",
      descriptionUrl: "",
    });
  }
  if (opts?.includeKnown) {
    for (const k of knownDevices) {
      if (listed.some((d) => d.udn === k.udn || d.host === k.host)) continue;
      listed.push({
        host: k.host,
        friendlyName: k.friendlyName,
        model: k.model,
        udn: k.udn,
        descriptionUrl: "",
      });
    }
  }
  return { listed, isConnected, busyHost, discovering };
}

/** The list itself, for a popover the caller places: the header with Find
 *  devices, then a row per streamer, the connected one in gold. */
export function StreamerList({ onPick }: { onPick(): void }): React.JSX.Element {
  const { listed, isConnected, busyHost, discovering } = useStreamerList({ includeKnown: true });
  return (
    <>
      <div className="flex items-center justify-between px-2 pt-1.5 pb-2">
        <span className="microlabel">streamers</span>
        <button
          data-tip="Find devices"
          onClick={() => void tt.discover()}
          disabled={discovering}
          className="tip-top tip-end p-1 text-faint hover:text-accent transition-colors disabled:opacity-50"
        >
          {discovering ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />}
        </button>
      </div>
      {listed.length === 0 && (
        <div className="px-2 pb-2 text-[12px] text-faint">
          {discovering ? "Searching the network…" : "No streamers found."}
        </div>
      )}
      {/* The floating-row gap (space-y-1.5, as Favorites, Search and the tray's
          detailed rows): these rows fill on hover and the connected one is
          tinted, so flush rows let one fill butt against the next. */}
      <div className="space-y-1.5">
        {listed.map((device) => {
          const on = isConnected(device);
          const isBusy = device.host === busyHost;
          return (
            <button
              key={device.udn || device.host}
              data-streamer-row={device.friendlyName}
              onClick={() => {
                if (!on) void tt.connect(device.host);
                onPick();
              }}
              className={cx(
                "w-full flex items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors",
                on ? "bg-gold/10" : "hover:bg-veil",
              )}
            >
              <span
                className={cx("led", on ? "led-on" : isBusy ? "led-busy" : "led-off")}
                data-tip={LED_TIPS[on ? "on" : isBusy ? "busy" : "off"]}
              />
              <span className="flex-1 min-w-0">
                <span className={cx("block text-[13px] truncate", on ? "text-gold" : "text-ink")}>
                  {device.friendlyName}
                </span>
                <span className="block font-mono text-[10px] text-faint truncate">
                  {[device.model, device.host].filter(Boolean).join(FACT_SEP)}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
}

export function DeviceSwitcher(): React.JSX.Element | null {
  const { listed } = useStreamerList();
  const [open, setOpen] = useState(false);

  if (listed.length <= 1) return null;

  return (
    <div className="relative">
      <button
        data-tip="Streamers"
        aria-label="Streamers"
        onClick={() => setOpen((o) => !o)}
        className={cx(
          "tip-top p-2 rounded-md transition-colors",
          open ? "text-accent bg-accentdim" : "text-dim hover:text-ink hover:bg-veil",
        )}
      >
        <MonitorSpeaker size={16} strokeWidth={1.8} />
      </button>

      {open && (
        <>
          <PopoverChrome onClose={() => setOpen(false)} />
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className={cx("absolute bottom-11 right-0 z-40 w-72 p-2", POPOVER_CARD)}>
            <StreamerList onPick={() => setOpen(false)} />
          </div>
        </>
      )}
    </div>
  );
}
