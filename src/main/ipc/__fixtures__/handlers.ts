import type { IPC, TastyTunesApi } from "@shared/ipc";

/**
 * The handlers a register* call hands to app/guard, held so a test can ask one as a window would:
 *
 *   vi.mock("../app/guard", async () => (await import("./__fixtures__/handlers")).guard);
 *
 * What the real guard adds, that only the app's own pages are answered, is not here.
 */
type Handler = (e: unknown, ...args: unknown[]) => unknown;
const handlers = new Map<string, Handler>();

export const guard = {
  handle: (channel: string, fn: Handler): void => void handlers.set(channel, fn),
  listen: (channel: string, fn: Handler): void => void handlers.set(channel, fn),
};

/** The methods registered so far, by their name in the window's API. */
export const methods = (): string[] => [...handlers.keys()].map((c) => c.replace(/^tt:/, ""));

/** One method asked with these arguments; `from` is the event's sender. A throw is a rejection, as
 *  the window has it. */
export function ask(
  method: keyof TastyTunesApi | keyof typeof IPC,
  args: unknown[] = [],
  from: unknown = null,
): Promise<unknown> {
  return new Promise((answer) => {
    const fn = handlers.get(`tt:${method}`);
    if (!fn) throw new Error(`no handler for ${method}`);
    answer(fn({ sender: from }, ...args));
  });
}
