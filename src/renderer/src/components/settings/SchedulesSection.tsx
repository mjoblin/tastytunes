import { useEffect, useState } from "react";
import { AlarmClock, ChevronDown, Plus, Trash2, X } from "lucide-react";
import { type Schedule } from "@shared/model";
import type { PresetItem } from "@shared/smoip";
import { PopoverCard } from "@/components/chrome/Overlay";
import { PresetFace } from "@/components/presets/PresetFace";
import { useStreamerList } from "@/components/device/DeviceSwitcher";
import { isAnotherStreamer } from "@shared/streamerHost";
import { streamerPatch, streamersToName, type NamedStreamer } from "@/lib/scheduleStreamers";
import { tt } from "@/api";
import { useStore } from "@/store";
import { Field } from "@/components/controls/Field";
import { cx } from "@/lib/format";
import { Switch } from "@/components/controls/Switch";
import { HeaderChip, PrimaryButton } from "@/components/chrome/Chrome";
import { NumberField, type SectionProps } from "@/components/settings/SettingsKit";
import { Segmented } from "@/components/controls/Segmented";

// The Schedules section, split out of SettingsScreen.tsx 2026-09-13 (the Settings split: the screen had held every
// section and control at 2,142 lines); the shared rows and controls live in ./SettingsKit.

const DAY_LABELS = ["S", "M", "T", "W", "T", "F", "S"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/**
 * A wake this schedule missed while the computer was asleep, offered in place.
 *
 * The SECOND surface for the same offer — the OS notification is the loud one,
 * but it is silenced by Do Not Disturb, by a Focus mode, or simply by being
 * swiped away, and a missed alarm that leaves no trace anywhere is the failure
 * this whole feature exists to fix. This one sits with the schedule it belongs
 * to, where you would look to ask "did that run?", and stays until answered.
 *
 * Deliberately NOT a toast: toasts are a single slot that any later one evicts,
 * and they self-dismiss in seconds — both wrong for an offer that has to
 * survive you looking away.
 */
function MissedRow({ dueAt }: { dueAt: number }): React.JSX.Element {
  const due = new Date(dueAt);
  const time = `${String(due.getHours()).padStart(2, "0")}:${String(due.getMinutes()).padStart(2, "0")}`;
  return (
    <div
      data-missed-schedule
      className="flex items-center gap-3 rounded-lg ring-1 ring-accent/40 bg-accentdim px-3 py-2"
    >
      <AlarmClock size={14} strokeWidth={1.9} className="shrink-0 text-accent" />
      <span className="flex-1 min-w-0 text-[12.5px] text-accent">
        Missed {time} while your computer was asleep.
      </span>
      <PrimaryButton
        onClick={() => void tt.scheduleRunMissed()}
        className="shrink-0 text-[12px] px-3 py-1"
      >
        Start now
      </PrimaryButton>
      <button
        onClick={() => void tt.scheduleDismissMissed()}
        data-tip="Dismiss"
        aria-label="Dismiss the missed schedule"
        className="tip-top tip-end shrink-0 flex items-center justify-center h-7 w-7 rounded-md text-accent/70 hover:text-accent hover:bg-accent/10 motion-safe:active:scale-90 transition-all"
      >
        <X size={14} strokeWidth={2} />
      </button>
    </div>
  );
}

/** Plain-English one-liner of exactly what a schedule will (or won't) do. */
function describeSchedule(s: Schedule): string {
  if (!s.enabled) return "Off. Flip the switch to enable it.";
  if (s.days.length === 0) return "Never fires: no days selected.";
  const days =
    s.days.length === 7
      ? "every day"
      : s.days.join(",") === "1,2,3,4,5"
        ? "on weekdays"
        : s.days.join(",") === "0,6"
          ? "on weekends"
          : `on ${s.days.map((d) => DAY_NAMES[d]).join(", ")}`;
  // one that names its streamer says so (0.16.0)
  const who = s.streamer?.name ?? "the streamer";
  if (s.action === "standby") return `Puts ${who} in standby at ${s.time} ${days}.`;
  const extras = [
    s.presetId != null ? `recalls preset ${s.presetId}` : null,
    s.volumePercent != null ? `sets volume to ${s.volumePercent}%` : null,
  ].filter(Boolean);
  return `Wakes ${who}${extras.length ? `, ${extras.join(", ")},` : ""} at ${s.time} ${days}.`;
}

/**
 * Scheduled actions: BluOS-style alarms. Each schedule is a card — time,
 * day-of-week chips, wake/standby, and (for wake) optional preset + volume.
 * Executed by the main process; honest caveat up top about app-must-be-running.
 */
export function SchedulesSection({ settings, save }: SectionProps): React.JSX.Element {
  const presets = useStore((s) => s.presets?.presets ?? null);
  // A HOME WITH MORE THAN ONE STREAMER (0.20.0): each schedule says which it acts on
  const windowUdn = useStore((s) => s.systemInfo?.udn ?? null);
  const { listed } = useStreamerList({ includeKnown: true });
  const showToast = useStore((s) => s.showToast);
  const missed = useStore((s) => s.missedSchedule);
  const schedules = settings.schedules;

  const update = (id: string, patch: Partial<Schedule>): void => {
    void save({ schedules: schedules.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
  };
  /**
   * Deleting a schedule was instant with nothing behind it — one click and a
   * standing instruction to your hi-fi was gone, with no way to see what it
   * had been. Still instant (it's one small item, and a confirm on every
   * delete is the trade we've decided against), now with the offer behind it.
   */
  const remove = (id: string): void => {
    const index = schedules.findIndex((s) => s.id === id);
    const removed = schedules[index];
    if (!removed) return;
    void save({ schedules: schedules.filter((s) => s.id !== id) });
    const undoId = useStore
      .getState()
      .pushUndo(
        `Delete the ${removed.time} ${removed.action === "on" ? "Wake" : "Standby"} Schedule`,
        () => restore(index, removed),
      );
    showToast({
      kind: "success",
      text: `Deleted the ${removed.time} ${removed.action === "on" ? "wake" : "standby"} schedule`,
      action: { label: "Undo", undo: () => useStore.getState().runUndo(undoId) },
    });
  };

  /** Splice it back where it was, into the list AS IT IS NOW — undoing must not
   *  discard a schedule added or edited while the offer was up. */
  const restore = (index: number, sched: Schedule): void => {
    const live = useStore.getState().settings.schedules;
    if (live.some((s) => s.id === sched.id)) return;
    const next = [...live];
    next.splice(Math.min(index, next.length), 0, sched);
    void save({ schedules: next });
  };
  const add = (): void => {
    const sched: Schedule = {
      id: Math.random().toString(36).slice(2, 10),
      // Off until armed — adding a card must never schedule anything by itself.
      enabled: false,
      time: "07:30",
      days: [1, 2, 3, 4, 5],
      action: "on",
      presetId: null,
      volumePercent: null,
    };
    void save({ schedules: [...schedules, sched] });
  };

  return (
    <section className="space-y-3">
      <p className="text-[11.5px] text-faint px-1">
        Wake the streamer (optionally recalling a preset and setting a volume) or send it to standby
        at set times. Schedules fire only while TastyTunes is running and connected.
      </p>

      {schedules.map((s) => (
        <div
          key={s.id}
          className="group/schedule rounded-xl ring-1 ring-edge bg-panel/70 p-4 space-y-4"
        >
          {missed?.scheduleId === s.id && <MissedRow dueAt={missed.dueAt} />}
          <div className="flex items-center gap-3">
            {/* UNCONTROLLED while editing (defaultValue, not value): Chrome's
                time input emits "" mid-edit — after the first minute digit —
                and a controlled value would snap the field back between the
                two keystrokes, so only the second of the two digits would
                change. Complete values commit on change. */}
            <Field
              type="time"
              key={s.id}
              defaultValue={s.time}
              onChange={(e) => {
                if (e.target.value) update(s.id, { time: e.target.value });
              }}
              className="px-2.5 py-1.5 text-[14px] font-mono"
            />
            <Segmented<Schedule["action"]>
              value={s.action}
              onChange={(action) => update(s.id, { action })}
              options={[
                { value: "on", label: "Wake" },
                { value: "standby", label: "Standby" },
              ]}
            />
            <div className="flex-1" />
            <Switch checked={s.enabled} onChange={(enabled) => update(s.id, { enabled })} />
            <button
              onClick={() => remove(s.id)}
              aria-label="Delete schedule"
              className="p-1.5 rounded-md text-faint hover:text-alert transition-colors"
            >
              <Trash2 size={14} />
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            {DAY_LABELS.map((label, day) => (
              <button
                key={day}
                onClick={() =>
                  update(s.id, {
                    days: s.days.includes(day)
                      ? s.days.filter((d) => d !== day)
                      : [...s.days, day].sort(),
                  })
                }
                aria-label={`Day ${day}`}
                className={cx(
                  "w-8 h-8 rounded-full text-[12px] font-mono transition-colors",
                  s.days.includes(day)
                    ? "bg-accentdim text-accent ring-1 ring-accent/40"
                    : "text-dim hover:text-ink ring-1 ring-edge2",
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <div
            className={cx(
              "text-[12px]",
              s.enabled && s.days.length > 0 ? "text-dim" : "text-faint",
            )}
          >
            {describeSchedule(s)}
          </div>

          <StreamerChoice
            schedule={s}
            streamers={streamersToName(listed, s.streamer)}
            onChoose={(next) => update(s.id, streamerPatch(s, next, windowUdn))}
          />

          {s.action === "on" && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                <div className="flex items-center gap-2.5 text-[12.5px] text-dim">
                  {/* as wide as "Streamer" where that row shows, so the two boxes line up */}
                  <span className="group-has-[[data-schedule-streamer]]/schedule:w-14">Preset</span>
                  <PresetChoice
                    presetId={s.presetId}
                    presets={presets}
                    other={
                      s.streamer && isAnotherStreamer(windowUdn ?? NO_ONE, s.streamer.udn)
                        ? s.streamer
                        : null
                    }
                    onChoose={(presetId) => update(s.id, { presetId })}
                  />
                </div>
                <label className="flex items-center gap-2.5 text-[12.5px] text-dim">
                  Volume
                  <NumberField
                    value={s.volumePercent}
                    min={0}
                    max={100}
                    allowEmpty
                    placeholder="—"
                    widthClass="w-16"
                    onCommit={(volumePercent) => update(s.id, { volumePercent })}
                  />
                </label>
                {/* Always visible; disabled until the schedule has a volume to
                  fade up to (the end-of-track pattern: a greyed switch
                  teaches the rule, a hidden one buries it). */}
                <label
                  className={cx(
                    "flex items-center gap-2 text-[12.5px] text-dim",
                    s.volumePercent == null ? "opacity-40" : "cursor-pointer",
                  )}
                >
                  Fade in
                  <Switch
                    size="sm"
                    checked={s.fadeIn !== false}
                    disabled={s.volumePercent == null}
                    onChange={(fadeIn) => update(s.id, { fadeIn })}
                  />
                </label>
              </div>
              {/* the volume's and the fade's explanation, in view (they were system tooltips) */}
              <p data-schedule-hint className="text-[11.5px] text-faint">
                A volume here overrides the one saved with the preset. Fade in ramps up to it
                instead of jumping.
              </p>
            </div>
          )}
        </div>
      ))}

      <HeaderChip
        onClick={add}
        className="flex items-center gap-2 text-[12.5px] px-3 py-2 motion-safe:active:scale-95"
      >
        <Plus size={14} />
        Add schedule
      </HeaderChip>
    </section>
  );
}

/** No streamer's udn: with the window showing none, a named streamer is another one. */
const NO_ONE = "none";

/** What a picker's button looks like, the streamer's and the preset's alike. */
const PICKER =
  "flex shrink-0 items-center gap-2.5 rounded-lg ring-1 ring-edge bg-bg pr-2.5 text-left hover:ring-edge2";
const PICKER_ROW =
  "w-full flex items-center gap-2.5 rounded-md px-1.5 text-left hover:bg-veil2 aria-[current=true]:bg-veil2";

/**
 * Which streamer a schedule acts on (0.20.0), where there is more than one to choose from, or it
 * already names one (an agent's schedule): the one TastyTunes is connected to when it fires, as
 * every schedule had been, or one by name.
 */
function StreamerChoice({
  schedule,
  streamers,
  onChoose,
}: {
  schedule: Schedule;
  streamers: NamedStreamer[];
  onChoose(streamer: NamedStreamer | null): void;
}): React.JSX.Element | null {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const named = schedule.streamer ?? null;
  if (streamers.length < 2 && !named) return null;
  const isNamed = (s: NamedStreamer): boolean =>
    named != null && !isAnotherStreamer(s.udn, named.udn);
  const options = [
    { key: "current", name: CURRENT, detail: "The one TastyTunes is connected to", to: null },
    ...streamers.map((s) => ({ key: s.udn, name: s.name, detail: s.detail, to: s })),
  ];
  return (
    <div className="flex items-center gap-2.5 text-[12.5px] text-dim">
      <span className="w-14">Streamer</span>
      <button
        type="button"
        data-schedule-streamer={named?.udn ?? "current"}
        aria-haspopup="dialog"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setAt({ x: r.left, y: r.bottom + 6 });
        }}
        className={cx(PICKER, "w-72 pl-2.5 py-2")}
      >
        <span className="flex-1 min-w-0 truncate text-[12.5px] text-dim">
          {named ? (streamers.find(isNamed)?.name ?? named.name) : CURRENT}
        </span>
        <ChevronDown size={13} className="shrink-0 text-faint" />
      </button>
      {at && (
        <PopoverCard at={at} width="w-[300px]" onClose={() => setAt(null)} className="p-1.5">
          <div data-schedule-streamers className="max-h-[320px] overflow-y-auto space-y-px">
            {options.map((o) => (
              <button
                key={o.key}
                type="button"
                data-schedule-streamer-option={o.key}
                aria-current={o.to ? isNamed(o.to) : named == null}
                onClick={() => {
                  onChoose(o.to);
                  setAt(null);
                }}
                className={cx(PICKER_ROW, "py-1.5")}
              >
                <span className="flex-1 min-w-0">
                  <span className="block truncate text-[12.5px] text-dim">{o.name}</span>
                  {o.detail && (
                    <span className="block truncate text-[11px] text-faint">{o.detail}</span>
                  )}
                </span>
              </button>
            ))}
          </div>
        </PopoverCard>
      )}
    </div>
  );
}
const CURRENT = "Current streamer";

/** The presets a schedule may recall: the window's streamer's, or another's, asked of it. Undefined
 *  while it is asked, null when there are none to list (not connected, or it doesn't answer). */
function usePresetsOf(
  windows: PresetItem[] | null,
  other: Schedule["streamer"],
): PresetItem[] | null | undefined {
  const [got, setGot] = useState<{ udn: string; presets: PresetItem[] | null } | null>(null);
  const udn = other?.udn ?? null;
  useEffect(() => {
    if (!udn) return;
    let current = true;
    const settle = (presets: PresetItem[] | null): void => {
      if (current) setGot({ udn, presets });
    };
    tt.streamerPresets(udn).then(settle, () => settle(null));
    return () => {
      current = false;
    };
  }, [udn]);
  if (!udn) return windows;
  return got?.udn === udn ? got.presets : undefined;
}

/**
 * A schedule's preset (0.17.0), in place of the window's only system dropdown: the chosen preset's
 * own face (presets/PresetFace, the save panel's rows) on a button that opens the presets in slot
 * order, None first. A saved preset that is no longer on the streamer stays chosen and listed. For
 * a schedule that names another streamer they are that one's (0.20.0).
 */
function PresetChoice({
  presetId,
  presets: windows,
  other,
  onChoose,
}: {
  presetId: number | null;
  /** The window's streamer's. */
  presets: PresetItem[] | null;
  /** The other streamer it acts on, or null. */
  other: Schedule["streamer"];
  onChoose(presetId: number | null): void;
}): React.JSX.Element {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const presets = usePresetsOf(windows, other);
  const listed = (presets ?? []).filter((p) => p.id != null);
  const chosen = presetId != null ? listed.find((p) => p.id === presetId) : undefined;
  const nameOf = (p: PresetItem): string => p.name ?? `Preset ${p.id}`;
  const artOf = (p: PresetItem): string | null => p.art_urls?.[0] ?? p.art_url ?? null;
  const pick = (id: number | null): void => {
    onChoose(id);
    setAt(null);
  };
  const row = cx(PICKER_ROW, "py-1");
  // with no list to look in, nothing says the preset is gone
  const missing = presets ? "Not on the streamer" : `Preset ${presetId}`;
  return (
    <>
      <button
        type="button"
        data-schedule-preset={presetId ?? "none"}
        aria-haspopup="dialog"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setAt({ x: r.left, y: r.bottom + 6 });
        }}
        className={cx(PICKER, "w-72 pl-1.5 py-1")}
      >
        {presetId == null ? (
          <span className="flex-1 px-1 py-1.5 text-[12.5px] text-faint">None</span>
        ) : (
          <PresetFace
            slot={presetId}
            name={chosen ? nameOf(chosen) : missing}
            art={chosen ? artOf(chosen) : null}
          />
        )}
        <ChevronDown size={13} className="shrink-0 text-faint" />
      </button>
      {at && (
        <PopoverCard at={at} width="w-[300px]" onClose={() => setAt(null)} className="p-1.5">
          <div data-schedule-presets className="max-h-[320px] overflow-y-auto space-y-px">
            <button
              type="button"
              data-schedule-preset-option="none"
              aria-current={presetId == null}
              onClick={() => pick(null)}
              className={row}
            >
              <span className="w-8 h-8 shrink-0" />
              <span className="w-5 shrink-0" />
              <span className="flex-1 text-[12.5px] text-dim">None</span>
            </button>
            {listed.map((p) => (
              <button
                key={p.id}
                type="button"
                data-schedule-preset-option={p.id}
                aria-current={p.id === presetId}
                onClick={() => pick(p.id)}
                className={row}
              >
                <PresetFace slot={p.id} name={nameOf(p)} art={artOf(p)} />
              </button>
            ))}
            {presetId != null && !chosen && (
              <button
                type="button"
                data-schedule-preset-option={presetId}
                aria-current
                onClick={() => pick(presetId)}
                className={row}
              >
                <PresetFace slot={presetId} name={missing} />
              </button>
            )}
            {other && !presets && (
              <p data-schedule-presets-none className="px-1.5 py-1.5 text-[11.5px] text-faint">
                {presets === undefined
                  ? `Getting ${other.name}'s presets.`
                  : `Couldn't get ${other.name}'s presets. Check that it's on the network.`}
              </p>
            )}
          </div>
        </PopoverCard>
      )}
    </>
  );
}

/**
 * ListenBrainz scrobbling: token field + enable toggle + live token status.
 * The token is validated against listenbrainz.org whenever it changes (and on
 * mount if present) so the row always says whether scrobbling actually works.
 */
