import { Notification } from "electron";
import { mainWindowInView, showMainWindow } from "./windows";

// A SECOND SCREEN'S ASK, FOR SOMEONE WHO CAN'T SEE THE WINDOW. The question a new screen asks before
// it can control playback is put by the main window (overlays/DisplayAskPrompt), so with the window
// closed to the menu bar or tray, or minimized, nothing showed and the ask lapsed two minutes later.
// Then the system says it, and a click opens the window on the question.

/** Say a screen's ask through the system when the window can't; true when it was said. */
export function announceAsk(screen: string): boolean {
  if (mainWindowInView() || !Notification.isSupported()) return false;
  const notice = new Notification({
    title: "Allow a second screen to control playback?",
    body: `${screen} is asking. Click to answer.`,
    silent: true,
  });
  notice.on("click", showMainWindow);
  notice.show();
  return true;
}
