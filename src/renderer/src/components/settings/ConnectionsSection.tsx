// THE CONNECTIONS TAB (moved out of SettingsScreen.tsx as it was, 0.16.0's tidy before the design pass:
// each tab its own section, as Libraries, History, Updates, Schedules and AI agents already were).
import { Info } from "lucide-react";
import { IS_MAC } from "@/lib/screens";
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
  SetIn,
  SettingsCard,
  Toggle,
  type SectionProps,
} from "@/components/settings/SettingsKit";

export function ConnectionsSection({ settings, save }: SectionProps): React.JSX.Element {
  // one state for the ListenBrainz token's row in the first card and the switch it unlocks in the second
  const lb = useLbToken(settings.lbEnabled);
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
            Keys from these services add artist pictures, album details and scrobbling. An account
            at each is free. If you add only one, fanart.tv&apos;s adds the most.
          </span>
        </p>
        <FanartKeyRow lookups={settings.artistInfo} />
        <DiscogsTokenRow lookups={settings.artistInfo} />
        <ListenBrainzTokenRow lb={lb} scrobbling={settings.lbEnabled} />
      </SettingsCard>

      {/* everything here talks to a service outside the LAN — each row says
              exactly what leaves the machine, and off always means zero requests.
              A SWITCH SITS WITH THE FEATURE IT BELONGS TO (0.20.0): the ones that choose what a
              service's answers show are set in under it, dimmed while it is off, so everything
              about lyrics, Liner Notes or album art is in one place */}
      <SettingsCard mark="data-connections-switches">
        {/* said once for the switches, where each row had ended on it */}
        <p className="text-[11.5px] text-faint max-w-md">
          These use services on the internet. Each one says what it sends, and nothing is sent while
          it&apos;s off. The indented ones choose what&apos;s shown.
        </p>
        <div className="space-y-3">
          <Toggle
            label="Lyrics"
            hint="Displays lyrics on Now Playing and in Liner Notes. Sends each track's title, artist, album and length to lrclib.net."
            checked={settings.lyrics}
            onChange={(lyrics) => void save({ lyrics })}
          />
          {/* THE CURRENT LYRIC LINE, wherever it's wanted (0.17.0): Now Playing's line as ever, and
              beyond it the playback bar, the mini player and the menu bar panel, each its own
              switch, off by default, so anyone who wants lyrics only on Now Playing sees no change.
              A place switched on keeps its line's room, so nothing moves with the song */}
          <SetIn>
            <Toggle
              label="Current line on Now Playing"
              hint="Under the track details (hidden while the full lyrics panel is open)."
              disabled={!settings.lyrics}
              checked={settings.lyricsLine}
              onChange={(lyricsLine) => void save({ lyricsLine })}
            />
            <Toggle
              label="Current line in the playback bar"
              hint="Under the title and artist at the bottom of the window, on every other screen."
              disabled={!settings.lyrics}
              checked={settings.lyricsLineBar}
              onChange={(lyricsLineBar) => void save({ lyricsLineBar })}
            />
            <Toggle
              label="Current line in the mini player"
              hint="Under the title and artist."
              disabled={!settings.lyrics}
              checked={settings.lyricsLineMini}
              onChange={(lyricsLineMini) => void save({ lyricsLineMini })}
            />
            <Toggle
              label={`Current line in the ${IS_MAC ? "menu bar" : "tray"} panel`}
              hint="Under the track, across the panel."
              disabled={!settings.lyrics}
              checked={settings.lyricsLinePanel}
              onChange={(lyricsLinePanel) => void save({ lyricsLinePanel })}
            />
          </SetIn>
        </div>

        <div className="space-y-3">
          <Toggle
            label="Liner notes"
            hint="Displays the Liner Notes screen, artists' photos and a CD's track names. Sends artist, album and track names and IDs (every artist and album in your library) to MusicBrainz, ListenBrainz, Wikipedia and its sister sites."
            checked={settings.artistInfo}
            onChange={(artistInfo) => void save({ artistInfo })}
          />
          <SetIn>
            {/* what others think of an album, for whoever would rather not know (liner/AlbumStanding) */}
            <Toggle
              label="Album ratings"
              hint="Displays the average rating from MusicBrainz's users on an album's page in Liner Notes."
              disabled={!settings.artistInfo}
              checked={settings.albumRatings}
              onChange={(albumRatings) => void save({ albumRatings })}
            />
          </SetIn>
        </div>

        <div className="space-y-3">
          <Toggle
            label="Missing album art"
            hint="Finds album art your media server doesn't have, and covers for internet radio, AirPlay and other apps. Sends the artist and the album or song title to MusicBrainz, and gets the pictures from the Cover Art Archive."
            checked={settings.albumArtLookup}
            onChange={(albumArtLookup) => void save({ albumArtLookup })}
          />
          <SetIn>
            {/* the radio's big pictures: the song's cover over the station's logo (lib/radioCover) */}
            <Toggle
              label="Song covers on radio"
              hint="Displays the song's album cover instead of the station's logo when the station names the song."
              disabled={!settings.albumArtLookup}
              checked={settings.radioCovers}
              onChange={(radioCovers) => void save({ radioCovers })}
            />
          </SetIn>
        </div>

        <Toggle
          label="New releases"
          hint="Displays new and upcoming albums in the Library and in Liner Notes. Gets the lists from ListenBrainz, and what you play isn't sent."
          checked={settings.newReleases}
          onChange={(newReleases) => void save({ newReleases })}
        />

        <Toggle
          label="Internet radio directory"
          hint="Finds stations on the Radio screen and in Search. Sends what you type to radio-browser.info."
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
