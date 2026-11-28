import { BarChart3, CalendarDays, Compass, Globe, ListMusic, type LucideIcon } from "lucide-react";
import type { AppSettings } from "@shared/model";

/** The History screen's sections (0.8.0 round two), on the Settings rail pattern: Recent is the
 *  device log as it always was (the screen's first view); Timeline reads the listening record. Same
 *  slot, same R key, same screen id (recently-played), so saved nav orders survive the rename. One
 *  home for the screen's tabs and any pointer to one (a tip's path). */
export const HISTORY_VIEWS: Array<{
  id: AppSettings["historyView"];
  label: string;
  icon: LucideIcon;
}> = [
  { id: "recent", label: "Recent", icon: ListMusic },
  { id: "timeline", label: "Timeline", icon: CalendarDays },
  { id: "stats", label: "Stats", icon: BarChart3 },
  { id: "rediscover", label: "Rediscover", icon: Compass },
  { id: "elsewhere", label: "Elsewhere", icon: Globe },
];
