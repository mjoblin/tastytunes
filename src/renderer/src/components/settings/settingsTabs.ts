import {
  AlarmClock,
  Archive,
  ArrowUpCircle,
  Globe,
  History,
  Library,
  Palette,
  Plug,
  SlidersHorizontal,
  Tablet,
} from "lucide-react";

/**
 * THE SETTINGS TABS, one home: the Settings screen's rail, and every pointer to a tab elsewhere (a
 * tip's path, display mode's line to Second screen), which names a tab by its id and draws its
 * label and icon from the same entry, so a pointer can't name a tab that has moved. Kept apart from
 * the screen so a pointer doesn't bring every section with it (a second screen's page draws display
 * mode's line). Updates last, where an app's updates are looked for, right above the version line
 * that opens it. Connections, the services TastyTunes uses, sits by Integrations, the apps that use
 * TastyTunes (0.19.0; third, it had stood apart from it). Second screen a tab of its own (0.18.0), found under its name rather than inside
 * Integrations, which keeps what other apps use to control TastyTunes.
 */
export const SETTINGS_TABS = [
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "behavior", label: "Behavior", icon: SlidersHorizontal },
  { id: "libraries", label: "Libraries", icon: Library },
  { id: "history", label: "History", icon: History },
  { id: "schedules", label: "Schedules", icon: AlarmClock },
  { id: "second-screen", label: "Second screen", icon: Tablet },
  { id: "connections", label: "Connections", icon: Globe },
  { id: "integrations", label: "Integrations", icon: Plug },
  { id: "backup", label: "Backup", icon: Archive },
  { id: "updates", label: "Updates", icon: ArrowUpCircle },
] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number]["id"];
