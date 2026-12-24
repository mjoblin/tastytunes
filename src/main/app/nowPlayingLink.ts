import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

/**
 * WHAT THE BRIDGE TALKS TO (0.19.0; app/nowPlayingBridge): the system's side of Now Playing, in
 * lines each way. On macOS and Windows it is a helper program over its stdio (spawnHelper); on
 * Linux, where the desktop's own message bus is a socket Node can speak, it runs in the app
 * (mpris/player). Either says the same hello, takes the same messages and gives the same commands.
 */
export interface HelperLink {
  send(line: string): void;
  /** Asked to end; one that doesn't is killed. */
  end(): void;
  kill(): void;
  /** Whether it has ended. */
  readonly ended: boolean;
}

/** What it tells the bridge. */
export interface HelperEvents {
  line(text: string): void;
  /** Said on the side, as it fails: its last words, for the log. */
  aside(text: string): void;
  failed(e: Error): void;
  exit(code: number | null): void;
}

/** A way to start the system's side; throws when it can't be started at all. */
export type StartHelper = (events: HelperEvents) => HelperLink;

export function spawnHelper(file: string, args: string[] = []): StartHelper {
  return (events) => {
    // windowsHide: the Windows helper is a console program, and no console window may flash
    const child = spawn(file, args, { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    child.on("error", (e) => events.failed(e));
    child.on("exit", (code) => events.exit(code));
    child.stderr.on("data", (d: Buffer) => events.aside(d.toString()));
    createInterface({ input: child.stdout }).on("line", (line) => events.line(line));
    return {
      send: (line) => {
        if (!child.stdin.destroyed) child.stdin.write(`${line}\n`);
      },
      end: () => child.stdin.end(),
      kill: () => void child.kill(),
      get ended() {
        return child.exitCode != null;
      },
    };
  };
}
