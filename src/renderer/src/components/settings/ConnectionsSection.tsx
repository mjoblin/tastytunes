// THE CONNECTIONS TAB (moved out of SettingsScreen.tsx as it was, 0.16.0's tidy before the design pass:
// each tab its own section, as Libraries, History, Updates, Schedules and AI agents already were).
import { DiscogsTokenRow } from "@/components/settings/DiscogsTokenRow";
import { FanartKeyRow } from "@/components/settings/FanartKeyRow";
import { ListenBrainzSection } from "@/components/settings/ListenBrainzSection";
import {
  CacheRow,
  SettingsCard,
  Toggle,
  type SectionProps,
} from "@/components/settings/SettingsKit";

export function ConnectionsSection({ settings, save }: SectionProps): React.JSX.Element {
  return (
    <section className="space-y-3">
      {/* everything here talks to a service outside the LAN — each row says
              exactly what leaves the machine, and off always means zero requests */}
      <SettingsCard>
        {/* said once for the tab, where each row had ended on it */}
        <p className="text-[11.5px] text-faint max-w-md">
          These use services on the internet. Each one says what it sends, and nothing is sent while
          it&apos;s off.
        </p>
        <Toggle
          label="Lyrics"
          hint="Displays lyrics on Now Playing, and the current lyric line wherever it's switched on in Settings › Appearance. Sends the playing track's title, artist, album and length to lrclib.net."
          checked={settings.lyrics}
          onChange={(lyrics) => void save({ lyrics })}
        />

        <Toggle
          label="Liner notes"
          hint="Displays the Liner Notes screen, a CD's track names, and artists' photos in the Library. Sends artist, album and track names (every artist and album in your library), the codes in your files' tags, and a CD's MusicBrainz ID to MusicBrainz, Wikidata, Wikipedia and Wikimedia Commons, and an artist's MusicBrainz ID to ListenBrainz."
          checked={settings.artistInfo}
          onChange={(artistInfo) => void save({ artistInfo })}
        />

        <FanartKeyRow lookups={settings.artistInfo} />

        <DiscogsTokenRow lookups={settings.artistInfo} />

        <Toggle
          label="Missing album art"
          hint="Fills in album art your media server doesn't have, and shows an album's booklet and the covers of an artist's other albums on the Liner Notes screen. For internet radio, it also finds the song's cover. Sends the artist and the album or song title to MusicBrainz, and gets the pictures from the Cover Art Archive."
          checked={settings.albumArtLookup}
          onChange={(albumArtLookup) => void save({ albumArtLookup })}
        />

        <Toggle
          label="Internet radio directory"
          hint="Finds stations on the Radio screen and in Search. Sends what you type to radio-browser.info. Favorite stations play either way."
          checked={settings.radioDirectory}
          onChange={(radioDirectory) => void save({ radioDirectory })}
        />

        <ListenBrainzSection settings={settings} save={save} />

        <CacheRow />
      </SettingsCard>
    </section>
  );
}
