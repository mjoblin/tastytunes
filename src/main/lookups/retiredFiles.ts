// THE CACHE FILES NOTHING READS ANY MORE. A cache that moves to another shape or name leaves its
// old file where it was, so a version before the move finds it, and the version after takes the
// file away here: each removed at a launch that finds what replaced it already in place (a store's
// first read since the move makes it, so whoever skips a version still has their cache moved over).
// Caches only: everything in them can be looked up or measured again. A cache that starts over in
// its own file raises its version instead (diskCache).
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";

/** An old file and the one that has to be there for it to go. */
const RETIRED: ReadonlyArray<readonly [old: string, replacedBy: string]> = [
  ["analysis.json", "analysis-index.json"],
  ["coverart.json", "coverart-index.json"],
  ["embeddedart.json", "embeddedart-index.json"],
  ["radiocover.json", "radiocover-index.json"],
  ["recentcover.json", "recentcover-index.json"],
  ["lyrics.json", "lyrics2.json"],
  ["wikidataPeople.json", "wikidataPeople2.json"],
  ["wikidataPeopleByMbid.json", "wikidataPeopleByMbid2.json"],
];

/** Removes them; called once a launch, before any cache is read. Answers those it removed. */
export function removeRetiredFiles(dir: string = join(app.getPath("userData"), "cache")): string[] {
  const gone: string[] = [];
  for (const [old, replacedBy] of RETIRED) {
    if (!existsSync(join(dir, old)) || !existsSync(join(dir, replacedBy))) continue;
    try {
      rmSync(join(dir, old));
      gone.push(old);
    } catch {
      // the next launch tries again
    }
  }
  if (gone.length > 0) console.log(`[caches] removed what they moved from: ${gone.join(", ")}`);
  return gone;
}
