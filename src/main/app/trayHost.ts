import { busSockets, SessionBus } from "./mpris/bus";

/**
 * WHO SHOWS TRAY ICONS ON A LINUX DESKTOP (0.20.0), asked of the session's bus. An icon can be made
 * with nowhere to show it (GNOME has no tray without an extension), and with the last window closed
 * nothing is then left to open or quit the app by.
 *
 * The answer is the tray's own address on the bus, another one when another tray has taken its
 * place; null when there is plainly none; undefined when it can't be told (no bus, no answer), which
 * is never read as none. Only a Wayland desktop's "none" is plain: X11 has an older kind of tray the
 * bus knows nothing about, and the icon may be in it.
 */
export type TrayHost = string | null | undefined;

const WATCHER = "org.kde.StatusNotifierWatcher";

export async function trayHost(
  env: Record<string, string | undefined> = process.env,
  uid = process.getuid?.() ?? 0,
): Promise<TrayHost> {
  let bus: SessionBus | null = null;
  try {
    bus = await SessionBus.open(busSockets(env), uid);
    const [there] = await bus.ask("NameHasOwner", "s", [WATCHER]);
    if (there === false) return env["XDG_SESSION_TYPE"] === "wayland" ? null : undefined;
    const [address] = await bus.ask("GetNameOwner", "s", [WATCHER]);
    return typeof address === "string" ? address : undefined;
  } catch {
    return undefined;
  } finally {
    bus?.close();
  }
}
