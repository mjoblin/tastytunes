import { Fragment } from "react";
import type { LucideIcon } from "lucide-react";
import { useStore } from "@/store";
import { cx } from "@/lib/format";
import { IS_MAC } from "@/lib/screens";
import { SETTINGS_TABS, type SettingsTab } from "@/components/settings/settingsTabs";
import { HISTORY_VIEWS } from "@/components/history/historyViews";
import type { AppSettings } from "@shared/model";

/**
 * KEYS AND PATHS IN A SENTENCE (0.17.0, the tips): a key pressed or a place to go is drawn its own
 * way, never as running text. One home for each, used by the tip line, the Tips window, Now
 * Playing's note about full-screen display mode and display mode's line to Second screen.
 *
 * A key is the cap the app already drew for that note (the badge, its letters at normal spacing);
 * a chord is its caps side by side; a path is the place's own icon, then its names in the brighter
 * ink, and a link that goes there. Things clicked rather than pressed stay words. The pieces sit
 * between real spaces in the sentence, so it still reads as one aloud.
 */

/** One key, as its cap. */
export function Key({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}): React.JSX.Element {
  return <kbd className={cx("badge tracking-normal", className)}>{children}</kbd>;
}

/** The platform's command key as a cap of its own: ⌘ on a Mac, Ctrl elsewhere. */
export const MOD_KEY = IS_MAC ? "⌘" : "Ctrl";

/** A chord: its caps side by side, the modifier first. */
export function Chord({ keys }: { keys: readonly string[] }): React.JSX.Element {
  return (
    <span className="inline-flex gap-0.5">
      {keys.map((k) => (
        <Key key={k}>{k}</Key>
      ))}
    </span>
  );
}

/** A place in the app a sentence points to: a Settings tab, or one of History's sections. */
export type PlacePath = { settings: SettingsTab } | { history: AppSettings["historyView"] };

/** A place's names (the screen, then its tab), its icon (the tab's own) and the way there. */
export function placeOf(path: PlacePath): {
  names: [string, string];
  icon: LucideIcon;
  go(): void;
} {
  const s = useStore.getState();
  if ("settings" in path) {
    const tab = SETTINGS_TABS.find((t) => t.id === path.settings)!;
    return {
      names: ["Settings", tab.label],
      icon: tab.icon,
      go: () => s.jumpToSettingsTab(path.settings),
    };
  }
  const view = HISTORY_VIEWS.find((v) => v.id === path.history)!;
  return {
    names: ["History", view.label],
    icon: view.icon,
    go: () => {
      void s.saveSettings({ historyView: path.history });
      s.setScreen("recently-played");
    },
  };
}

/**
 * A place, as a link: the tab's icon, then "Settings › Integrations" in the brighter ink. A click
 * runs `before` (a window closing, display mode leaving), then goes there; `go` replaces the way
 * there where the caller already has one.
 */
export function Path({
  to,
  before,
  go,
  className,
}: {
  to: PlacePath;
  before?: () => void;
  go?: () => void;
  className?: string;
}): React.JSX.Element {
  const place = placeOf(to);
  const Icon = place.icon;
  return (
    <button
      type="button"
      data-place-path={place.names.join(" › ")}
      onClick={() => {
        before?.();
        (go ?? place.go)();
      }}
      className={cx(
        "inline-flex items-baseline gap-1 whitespace-nowrap text-dim hover:text-ink hover:underline underline-offset-2 decoration-edge2",
        className,
      )}
    >
      <Icon size={12} className="self-center shrink-0" aria-hidden />
      {place.names.map((n, i) => (
        <Fragment key={n}>
          {i > 0 && <span className="text-faint"> › </span>}
          <span>{n}</span>
        </Fragment>
      ))}
    </button>
  );
}
