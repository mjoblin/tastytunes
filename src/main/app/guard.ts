import { app, ipcMain, shell, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";
import { join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import {
  PAGE_READ_FORCE,
  PAGE_READS,
  type IPC,
  type InvokeMethod,
  type MethodOf,
  type PageRead,
  type TastyTunesApi,
} from "@shared/ipc";
import { devOverride } from "./devOverride";

/**
 * THE APP'S OWN PAGES ARE THE ONLY ONES THAT REACH MAIN (0.10.0, the whole-app review).
 * Every window runs sandboxed with the bridge in its preload, and three things keep a page
 * that is not the app's away from it: no window may navigate anywhere but the app's own
 * page (a link dropped on a window used to open the linked page in it, bridge and all), no
 * window opens another (a web link goes to the browser), and every IPC handler answers
 * only a frame showing the app's own page. The app's page is the dev server's origin under
 * `npm run dev` and the built index.html otherwise, whatever query picks the surface
 * (?mini=1, ?tray=1).
 */
const devOrigin = ((): string | null => {
  const url = devOverride("ELECTRON_RENDERER_URL");
  if (!url) return null;
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
})();
const rendererIndex = normalize(join(__dirname, "../renderer/index.html"));

export function isAppUrl(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (devOrigin && u.origin === devOrigin) return true;
  if (u.protocol !== "file:") return false;
  try {
    return normalize(fileURLToPath(u)) === rendererIndex;
  } catch {
    return false;
  }
}

/** Installed once, before the first window: every web contents the app creates, the
 *  secondary windows' and DevTools' included, gets the same rules. */
export function installNavigationGuard(): void {
  app.on("web-contents-created", (_e, contents) => {
    contents.on("will-navigate", (event, url) => {
      if (!isAppUrl(url)) event.preventDefault();
    });
    contents.on("will-redirect", (event, url) => {
      if (!isAppUrl(url)) event.preventDefault();
    });
    contents.on("will-attach-webview", (event) => event.preventDefault());
    contents.setWindowOpenHandler(({ url }) => {
      if (/^https?:/i.test(url)) void shell.openExternal(url);
      return { action: "deny" };
    });
  });
}

/** A channel the renderer invokes, and the API method it answers for. */
type InvokeChannel = (typeof IPC)[InvokeMethod];
type MethodFor<C extends InvokeChannel> = MethodOf<C> & InvokeMethod;

/** Every handler as registered, by its channel: what a page's allowed read is answered with
 *  (pageRead), the window's own, never a second copy. */
const handlers = new Map<string, (e: IpcMainInvokeEvent, ...args: never[]) => unknown>();

/**
 * A SECOND SCREEN'S READ (0.18.0, step 6): one of the Liner Notes screen's read-only questions
 * (PAGE_READS), answered by the handler the window's ask reaches, with a page's refresh argument
 * dropped. Anything not on the list is refused.
 */
export function pageRead(method: string, args: readonly unknown[]): Promise<unknown> {
  if (!(PAGE_READS as readonly string[]).includes(method))
    return Promise.reject(new Error(`no read ${method}`));
  const fn = handlers.get(`tt:${method}`);
  if (!fn) return Promise.reject(new Error(`no handler for ${method}`));
  const given = [...args];
  const force = PAGE_READ_FORCE[method as PageRead];
  if (force != null && given.length > force) given[force] = false;
  return Promise.resolve(fn({} as IpcMainInvokeEvent, ...(given as never[])));
}

/**
 * ipcMain.handle for the app's own frames only, TYPED BY THE CONTRACT (0.11.0 sweep): the
 * channel names its TastyTunesApi method (`tt:<method>`), so the handler's arguments are
 * that method's parameters and its answer must be what the method promises. The arguments
 * still arrive untyped from the preload: a handler that checks them declares them unknown,
 * which every parameter type satisfies.
 */
export function handle<C extends InvokeChannel>(
  channel: C,
  fn: (
    e: IpcMainInvokeEvent,
    ...args: Parameters<TastyTunesApi[MethodFor<C>]>
  ) => ReturnType<TastyTunesApi[MethodFor<C>]> | Awaited<ReturnType<TastyTunesApi[MethodFor<C>]>>,
): void {
  handlers.set(channel, fn as (e: IpcMainInvokeEvent, ...args: never[]) => unknown);
  ipcMain.handle(channel, (e, ...args: unknown[]) => {
    const from = e.senderFrame?.url ?? "";
    if (!isAppUrl(from)) throw new Error(`refused ${channel} from ${from || "an unknown frame"}`);
    return fn(e, ...(args as Parameters<TastyTunesApi[MethodFor<C>]>));
  });
}

/** ipcMain.on for the app's own frames only: a one-way message from anywhere else is dropped. */
export function listen<A extends unknown[]>(
  channel: string,
  fn: (e: IpcMainEvent, ...args: A) => void,
): void {
  ipcMain.on(channel, (e, ...args: unknown[]) => {
    if (!isAppUrl(e.senderFrame?.url ?? "")) return;
    fn(e, ...(args as A));
  });
}
