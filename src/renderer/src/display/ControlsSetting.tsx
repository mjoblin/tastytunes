import { useControl, useVolume } from "./control";
import { isPhone, type VolumeSide } from "./pageSettings";
import { useLocked, useRemoteLayout, useSheetBarSetting, useVolumeSide } from "./controlSettings";
import { useBarRoom } from "./sheetBar";
import { useFaderRoom } from "./faderNotches";
import { Switch } from "@/components/controls/Switch";
import { Segmented } from "@/components/controls/Segmented";
import { SettingLine } from "@/components/display/ScenePicker";

/**
 * THE PAGE'S CONTROLS IN ITS SETTINGS (0.18.0; its own file since 0.18.0-rc.5, as the strip's
 * other pieces are, display/PageTransport): the lock and the controls bar, which side the volume
 * fader stands on where this screen draws one (display/VolumeFader), and a phone's remote layout.
 */
/** The page's Settings row for its controls: the lock, and where this screen stands. */
export function ControlsSetting(): React.JSX.Element | null {
  const control = useControl();
  const [lockedHere, setLocked] = useLocked();
  // the remote layout is a phone's, its switch shown there alone
  const [remoteOn, setRemote] = useRemoteLayout();
  const phone = isPhone();
  // the bar along the foot of the screens over the page, where this screen has the room for it
  const [barOn, setBarOn] = useSheetBarSetting();
  const room = useBarRoom();
  // which side the volume fader stands on, where this screen draws one (display/VolumeFader)
  const [side, setSide] = useVolumeSide();
  const faderRoom = useFaderRoom();
  const vol = useVolume();
  if (control.state === "off") return null;
  const hint =
    control.state === "declined"
      ? "TastyTunes didn't allow this screen. To allow it, open Settings › Second screen in TastyTunes."
      : control.state === "asking"
        ? "Waiting for TastyTunes to allow this screen."
        : control.state === "ask"
          ? "Tap any button to ask TastyTunes to allow this screen."
          : "Lock hides the playback buttons on this screen.";
  return (
    <div
      data-page-controls-setting
      className="@container divide-y divide-edge border-t border-edge text-[14px] text-dim"
    >
      {/* the controls bar's switch beside Lock, in the one Controls row (a row of its own, "Screens",
          stood over the keep-awake row's "Screen", one letter apart) */}
      <SettingLine
        touch
        label="Controls"
        hint={
          room && (control.state === "allowed" || control.state === "ask")
            ? `${hint} The controls bar shows playback buttons at the bottom of Liner Notes, the Library and Radio.`
            : hint
        }
      >
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <label className="flex items-center gap-2.5">
            <Switch size="lg" checked={lockedHere} onChange={setLocked} />
            Lock
          </label>
          {room && (control.state === "allowed" || control.state === "ask") && (
            <label className="flex items-center gap-2.5">
              <Switch size="lg" checked={barOn} onChange={setBarOn} />
              Controls bar
            </label>
          )}
        </div>
      </SettingLine>
      {!phone && faderRoom && vol != null && control.state === "allowed" && (
        <SettingLine
          touch
          // the label says it whole: no hint (a bare "Volume" over Left and Right could read as
          // the stereo balance); Bottom keeps the volume in the row as before the fader
          label="Volume side"
        >
          <Segmented<VolumeSide>
            className="w-fit"
            even
            size="touch"
            value={side}
            onChange={setSide}
            options={[
              { value: "left", label: "Left", attrs: { "data-page-volume-side": "left" } },
              { value: "right", label: "Right", attrs: { "data-page-volume-side": "right" } },
              { value: "bottom", label: "Bottom", attrs: { "data-page-volume-side": "bottom" } },
            ]}
          />
        </SettingLine>
      )}
      {phone && control.state === "allowed" && (
        <SettingLine
          touch
          label="Remote"
          hint="Use the phone as a remote when it's held upright, with the playback buttons always showing."
        >
          <label className="flex items-center gap-2.5">
            <Switch size="lg" checked={remoteOn} onChange={setRemote} />
            Remote layout
          </label>
        </SettingLine>
      )}
    </div>
  );
}
