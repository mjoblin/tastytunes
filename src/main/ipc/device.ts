import { IPC } from "@shared/ipc";
import type { StreamerCommand } from "@shared/ipc";
import type { SleepTimer } from "@shared/model";
import { dismissMissedSchedule, presetsOfStreamer, runMissedSchedule } from "../app/scheduler";
import { deviceManager } from "../app/runtime";
import { noteWindowAsked } from "../app/windows";
import { startDemoStreamer } from "../servers/demoStreamer";
import { handle } from "../app/guard";

/** Connection, the demo, commands, the sleep timer and missed schedules. (Split out of index.ts's registerIpc in the 0.11.0 sweep.) */
export function registerDeviceIpc(): void {
  handle(IPC.getSnapshot, (e) => {
    // the main window's page asks first thing: it is up (app/windows)
    noteWindowAsked(e.sender);
    return deviceManager.snapshot();
  });
  handle(IPC.discover, () => deviceManager.discover());
  // leaving the demo shuts its server down inside connect and disconnect (DeviceManager)
  handle(IPC.connect, (_e, host: string) => deviceManager.connect(host));
  handle(IPC.disconnect, () => deviceManager.disconnect());
  handle(IPC.demoStart, async () => {
    const host = await startDemoStreamer();
    // remember:false — the ephemeral demo port must not be next launch's
    // reconnect target (a first run also stays "never connected").
    deviceManager.connect(host, { remember: false, demo: true });
  });
  handle(IPC.command, (_e, cmd: StreamerCommand) => deviceManager.command(cmd));
  handle(IPC.diagnosticsWatch, (e, on: boolean) =>
    deviceManager.watchFrames(e.sender, on === true),
  );
  handle(IPC.setSleep, (_e, sleep: SleepTimer | null) => deviceManager.setSleep(sleep));
  handle(IPC.scheduleRunMissed, () => runMissedSchedule(deviceManager));
  handle(IPC.scheduleDismissMissed, () => dismissMissedSchedule(deviceManager));
  handle(IPC.streamerPresets, (_e, udn: unknown) =>
    typeof udn === "string" && udn ? presetsOfStreamer(deviceManager, udn) : null,
  );
}
