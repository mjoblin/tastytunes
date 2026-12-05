import { Switch } from "@/components/controls/Switch";
import { SettingLine } from "@/components/display/ScenePicker";
import { useKeepAwakeSetting } from "./controlSettings";

/** The page's Settings row for keeping this screen on while the music plays (display/awake): on
 *  by default, kept in the browser for this screen alone. Shown whether or not the screen may
 *  steer: a screen that only shows wants its picture kept on as much. */
export function AwakeSetting(): React.JSX.Element {
  const [on, setOn] = useKeepAwakeSetting();
  return (
    <div data-page-awake-setting className="border-t border-edge text-[14px] text-dim">
      <SettingLine
        touch
        label="Screen"
        hint="Stays on while music plays, and for two minutes after it stops."
      >
        <label className="flex items-center gap-2.5">
          <Switch size="lg" checked={on} onChange={setOn} />
          Keep the screen on
        </label>
      </SettingLine>
    </div>
  );
}
