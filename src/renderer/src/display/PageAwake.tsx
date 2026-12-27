import { Switch } from "@/components/controls/Switch";
import { SettingLine } from "@/components/display/ScenePicker";
import { useKeepAwakeSetting } from "./controlSettings";
import { awakeWords, type AwakeHow } from "./awake";
import { touchScreen } from "./control";

/** The page's Settings row for keeping this screen on while the music plays (display/awake): on
 *  by default, kept in the browser for this screen alone, and what it is doing now where it isn't
 *  holding (a hold that waits for a tap, or a browser that can't, said rather than taken for
 *  working). Shown whether or not the screen may steer: a screen that only shows wants its picture
 *  kept on as much. */
export function AwakeSetting({ how }: { how: AwakeHow | null }): React.JSX.Element {
  const [on, setOn] = useKeepAwakeSetting();
  const now = awakeWords(on, how, touchScreen());
  return (
    <div data-page-awake-setting className="@container border-t border-edge text-[14px] text-dim">
      <SettingLine
        touch
        label="Screen"
        hint="Stays on while music plays, and for two minutes after it stops."
      >
        <div className="flex flex-col items-end gap-1">
          <label className="flex items-center gap-2.5">
            <Switch size="lg" checked={on} onChange={setOn} />
            Keep the screen on
          </label>
          {now && (
            <span
              data-page-awake-state={how ?? "off"}
              className="max-w-[18rem] text-right text-[12.5px] text-faint"
            >
              {now}
            </span>
          )}
        </div>
      </SettingLine>
    </div>
  );
}

/** ON THE PAGE ITSELF, while the hold waits for a tap and the music plays, on a touch screen
 *  (display/awake cueShows): a quiet line saying a tap starts it, gone at the first tap (a tablet on
 *  a wall, whose Settings nobody opens, would otherwise sleep with no word why). It takes no touch:
 *  a tap anywhere starts the hold. */
export function AwakeCue(): React.JSX.Element {
  return (
    <div
      data-page-awake-cue
      aria-live="polite"
      className="pointer-events-none absolute left-1/2 top-[calc(env(safe-area-inset-top,0px)+1.25rem)] z-40 -translate-x-1/2 whitespace-nowrap rounded-full bg-panel/80 px-3.5 py-1.5 text-[13px] text-dim ring-1 ring-edge backdrop-blur"
    >
      Tap anywhere to keep this screen on
    </div>
  );
}
