import { useEffect } from "react";
import { screenCode, twinned, type DisplayScreen } from "@shared/displayControl";
import { tt } from "@/api";
import { useStore } from "@/store";
import { ModalShell } from "@/components/chrome/Overlay";
import { ConfirmActions } from "@/components/chrome/Confirm";

/**
 * THE ASK FROM ANOTHER SCREEN (0.17.0, controls on the other screens): a screen showing Display on
 * other screens that hasn't been allowed asks at its first tap, and the app asks here, one screen
 * at a time, naming it by its device and browser, and by the short code the screen shows while it
 * asks where another screen shares its name (two iPads in Safari are told apart by it). "Not now" keeps that screen from asking again
 * for a while (main/servers/displayScreens); Settings › Second screen can still allow it. An ask
 * nobody answers lapses, and the dialog goes with it. A centred dialog: the ask comes from another
 * room, with no control here to anchor to. Mounted once, in the main window.
 */
export function DisplayAskPrompt(): React.JSX.Element | null {
  const asking = useStore((s) => s.displayScreens?.asking ?? null);
  const screens = useStore((s) => s.displayScreens?.screens ?? NO_SCREENS);
  useEffect(() => {
    void tt.getDisplayScreens().then((displayScreens) => useStore.setState({ displayScreens }));
  }, []);
  const answer = (allowed: boolean): void => {
    if (!asking) return;
    void tt
      .displayScreenAllow(asking.id, allowed)
      .then((displayScreens) => useStore.setState({ displayScreens }));
  };
  return (
    <ModalShell
      open={asking != null}
      onClose={() => answer(false)}
      escapeCloses
      label="Allow this screen to control playback"
      className="w-80 p-4"
    >
      {asking && (
        <div data-display-ask={asking.id}>
          <div className="text-[13px] text-ink leading-snug">
            Allow this screen to control playback?
          </div>
          <div className="mt-1 text-[12px] text-dim leading-snug">
            {asking.name}
            {twinned(asking.id, [...screens, asking]) && ` (code ${screenCode(asking.id)})`}, used
            as a second screen.
          </div>
          <ConfirmActions
            modal
            tone="accent"
            cancel="Not now"
            verb="Allow"
            onCancel={() => answer(false)}
            onConfirm={() => answer(true)}
          />
        </div>
      )}
    </ModalShell>
  );
}

const NO_SCREENS: DisplayScreen[] = [];
