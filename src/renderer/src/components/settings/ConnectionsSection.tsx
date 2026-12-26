// THE CONNECTIONS TAB (moved out of SettingsScreen.tsx as it was, 0.16.0's tidy before the design pass:
// each tab its own section, as Libraries, History, Updates, Schedules and AI agents already were).
import { Info } from "lucide-react";
import { DiscogsTokenRow } from "@/components/settings/DiscogsTokenRow";
import { FanartKeyRow } from "@/components/settings/FanartKeyRow";
import {
  HeartsToggle,
  ListenBrainzTokenRow,
  ScrobbleToggle,
  useLbToken,
} from "@/components/settings/ListenBrainzRows";
import {
  CacheRow,
  SettingsCard,
  Toggle,
  type SectionProps,
} from "@/components/settings/SettingsKit";

export function ConnectionsSection({ settings, save }: SectionProps): React.JSX.Element {
  // one state for the ListenBrainz token's row in the first card and the switch it unlocks in the second
  const lb = useLbToken();
  return (
    <section className="space-y-3">
      {/* THE KEYS FIRST, TOGETHER (0.18.0-rc.2): the three a reader makes at a service's site,
              which add the most when they're there, were spread between the switches they belong
              to; its line in the accent, so it is read first.
              Each row still says what it adds; the fanart.tv and Discogs rows wait on Liner
              notes below, and the scrobble switch waits on the token here */}
      <SettingsCard mark="data-connections-keys">
        {/* the info mark hangs beside the first line in a box one line tall (1lh), so that
            line is no taller than the rest and the wrapped lines start under the text; boxed in
            the accent, as no other settings line is, since what the keys add is easy to miss */}
        <p className="flex gap-1.5 rounded-lg ring-1 ring-accent/50 px-3 py-2.5 text-[11.5px] text-accent">
          <span aria-hidden className="flex h-[1lh] shrink-0 items-center" data-keys-info>
            <Info size={12} strokeWidth={2} />
          </span>
          <span>
            Keys from these services add many more artist logos and photos, an edition&apos;s
            details and an artist&apos;s most-played songs on the Liner Notes screen, and scrobbling
            to ListenBrainz. If you add only one, make it fanart.tv&apos;s, since its pictures are
            shown in the most places. An account at each is free.
          </span>
        </p>
        <FanartKeyRow lookups={settings.artistInfo} />
        <DiscogsTokenRow lookups={settings.artistInfo} />
        <ListenBrainzTokenRow lb={lb} scrobbling={settings.lbEnabled} />
      </SettingsCard>

      {/* everything here talks to a service outside the LAN — each row says
              exactly what leaves the machine, and off always means zero requests */}
      <SettingsCard mark="data-connections-switches">
        {/* said once for the switches, where each row had ended on it */}
        <p className="text-[11.5px] text-faint max-w-md">
          These use services on the internet. Each one says what it sends, and nothing is sent while
          it&apos;s off.
        </p>
        <Toggle
          label="Lyrics"
          hint="Displays lyrics on Now Playing and in Liner Notes, and the current lyric line wherever it's switched on in Settings › Appearance. Sends the title, artist, album and length of each track that plays, or that you open in Liner Notes, to lrclib.net."
          checked={settings.lyrics}
          onChange={(lyrics) => void save({ lyrics })}
        />

        <Toggle
          label="Liner notes"
          hint="Displays the Liner Notes screen, a CD's track names, and artists' photos in the Library. Sends artist, album and track names (every artist and album in your library), the codes in your files' tags, and a CD's MusicBrainz ID to MusicBrainz, Wikidata, Wikipedia and Wikimedia Commons, and artists' MusicBrainz IDs to ListenBrainz, with your token if you've added one."
          checked={settings.artistInfo}
          onChange={(artistInfo) => void save({ artistInfo })}
        />

        <Toggle
          label="Missing album art"
          hint="Fills in album art your media server doesn't have, and shows an album's booklet and the covers of an artist's other albums on the Liner Notes screen, and the covers of new releases. For internet radio, it also finds the song's cover, and for AirPlay and other apps, a cover that doesn't come through. Sends the artist and the album or song title to MusicBrainz, and gets the pictures from the Cover Art Archive."
          checked={settings.albumArtLookup}
          onChange={(albumArtLookup) => void save({ albumArtLookup })}
        />

        <Toggle
          label="New releases"
          hint="Displays new and upcoming albums in the Library, by the artists you play or the most popular ones, and an artist's own in Liner Notes. Gets the lists from ListenBrainz and compares them on your computer, so what you play isn't sent."
          checked={settings.newReleases}
          onChange={(newReleases) => void save({ newReleases })}
        />

        <Toggle
          label="Internet radio directory"
          hint="Finds stations on the Radio screen and in Search. Sends what you type to radio-browser.info. Favorite stations play either way."
          checked={settings.radioDirectory}
          onChange={(radioDirectory) => void save({ radioDirectory })}
        />

        <ScrobbleToggle lb={lb} settings={settings} save={save} />

        <HeartsToggle lb={lb} settings={settings} save={save} />

        <CacheRow />
      </SettingsCard>
    </section>
  );
}
