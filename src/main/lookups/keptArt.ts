import { isKeptArt, PICKED_ART } from "@shared/artUrl";
import { readPicked } from "../data/artistChoices";
import { readLogoLarge } from "./artistLogo";

/**
 * A PICTURE THE APP KEEPS ON DISK, by its own address (shared/artUrl's isKeptArt): a picture file
 * chosen for an artist (data/artistChoices) or an artist logo's larger copy (lookups/artistLogo),
 * each read only from its own folder by a name the app made. The one reader for the window's
 * scheme (app/artProtocol), the window's picture fetch (ipc/lookups' fetchArt, the Gallery's
 * path) and a second screen's pictures (app/display), so a new kind of kept picture is added once.
 */
export function readKeptArt(url: string): Promise<{ bytes: Buffer; type: string } | null> {
  if (!isKeptArt(url)) return Promise.resolve(null);
  return url.startsWith(PICKED_ART) ? readPicked(url) : readLogoLarge(url);
}
