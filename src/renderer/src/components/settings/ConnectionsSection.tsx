// THE CONNECTIONS TAB (moved out of SettingsScreen.tsx as it was, 0.16.0's tidy before the design pass:
// each tab its own section, as Libraries, History, Updates, Schedules and AI agents already were).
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
        <Toggle
          label="Lyrics"
          hint="Adds a lyrics panel to the Now Playing screen, and the current lyric line wherever it's switched on in Settings › Appearance. Lyrics are looked up on lrclib.net when the panel opens, and as each track plays while a lyric line is shown. Sends the current track's title, artist, album and duration to LRCLIB. Off means no requests will be sent."
          checked={settings.lyrics}
          onChange={(lyrics) => void save({ lyrics })}
        />

        <Toggle
          label="Liner notes"
          hint="The panel on Now Playing with Artist, Album and Track tabs: Wikipedia summaries, release details and track credits matched via MusicBrainz, fetched when you open them. Also shows a CD's track names on the Queue screen and artists' photos in the Library. Sends the current artist, album and track names, an artist's name when you open their page, the names of the artists in your library to have their photos ready, an artist's name when you look for a picture of them on Wikimedia Commons, or a CD's MusicBrainz release. Off means no requests will be sent. The panel's Stream tab stays either way."
          checked={settings.artistInfo}
          onChange={(artistInfo) => void save({ artistInfo })}
        />

        <FanartKeyRow lookups={settings.artistInfo} />

        <Toggle
          label="Missing album art"
          hint="Fills in art the media server doesn't have: MusicBrainz identifies the album, the Cover Art Archive supplies the image. Server art always wins. Sends the album's artist and title. For internet radio, it also finds the song's cover, sending the song's artist and title. Off means no requests will be sent."
          checked={settings.albumArtLookup}
          onChange={(albumArtLookup) => void save({ albumArtLookup })}
        />

        <Toggle
          label="Internet radio directory"
          hint="Finds stations through radio-browser.info: the Radio screen's search and top lists, and the radio results in unified search. Sends what you type. Off means no requests will be sent. Favorited stations still play either way: a favorite keeps its own stream URL."
          checked={settings.radioDirectory}
          onChange={(radioDirectory) => void save({ radioDirectory })}
        />

        <ListenBrainzSection settings={settings} save={save} />

        <CacheRow />
      </SettingsCard>
    </section>
  );
}
