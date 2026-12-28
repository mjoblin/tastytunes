// THE APPEARANCE TAB (moved out of SettingsScreen.tsx as it was, 0.16.0's tidy before the design pass:
// each tab its own section). The left nav's order joined it when the Layout tab went (0.16.0's
// settings diet: its card settings live in each view's View options).
import { Monitor, Moon, Sun } from "lucide-react";
import {
  type AccentChoice,
  type AlignH,
  type AlignV,
  type AmbientArtMode,
  type ThemePreference,
} from "@shared/model";
import { DISPLAY_FONTS } from "@/hooks/useDisplayFont";
import { cx } from "@/lib/format";
import { IS_MAC } from "@/lib/screens";
import { Segmented } from "@/components/controls/Segmented";
import { SidebarSection } from "@/components/settings/SidebarSection";
import {
  SettingRow,
  SettingsCard,
  Toggle,
  type SectionProps,
} from "@/components/settings/SettingsKit";

export function AppearanceSection({ settings, save }: SectionProps): React.JSX.Element {
  return (
    <>
      <section className="space-y-3">
        <SettingsCard>
          <SettingRow
            label="Theme"
            hint="The faceplate: warm near-black, or warm paper. System follows your OS appearance."
          >
            <Segmented<ThemePreference>
              value={settings.theme}
              onChange={(theme) => void save({ theme })}
              options={[
                { value: "dark", label: "Dark", icon: <Moon size={12} /> },
                { value: "light", label: "Light", icon: <Sun size={12} /> },
                { value: "system", label: "System", icon: <Monitor size={12} /> },
              ]}
            />
          </SettingRow>

          <SettingRow
            label="Display font"
            hint="The font for titles and big text. Click a font name to see how it looks."
          >
            <div className="flex flex-wrap justify-end gap-1.5 max-w-[340px]">
              {DISPLAY_FONTS.map((f) => (
                <button
                  key={f.id}
                  onClick={() => void save({ displayFont: f.id })}
                  style={{ fontFamily: f.stack }}
                  className={cx(
                    "px-3 py-1.5 rounded-lg ring-1 text-[13px] transition-colors",
                    settings.displayFont === f.id
                      ? "ring-accent/50 bg-accentdim text-accent"
                      : "ring-edge bg-panel/70 text-dim hover:text-ink hover:ring-edge2",
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </SettingRow>

          <SettingRow
            label="Ambient album art"
            hint="Blur the playing album's art across the whole window."
          >
            <Segmented<AmbientArtMode>
              value={settings.ambientArt}
              onChange={(ambientArt) => void save({ ambientArt })}
              options={[
                { value: "off", label: "Off" },
                { value: "now-playing", label: "Now Playing" },
                { value: "all", label: "All screens" },
              ]}
            />
          </SettingRow>

          <SettingRow
            label="Now Playing placement"
            hint="Where the art and track details sit on the Now Playing screen."
          >
            <div className="flex flex-col items-end gap-2">
              <Segmented<AlignH>
                value={settings.nowPlayingAlignH}
                onChange={(nowPlayingAlignH) => void save({ nowPlayingAlignH })}
                options={[
                  { value: "left", label: "Left" },
                  { value: "center", label: "Center" },
                  { value: "right", label: "Right" },
                ]}
              />
              <Segmented<AlignV>
                value={settings.nowPlayingAlignV}
                onChange={(nowPlayingAlignV) => void save({ nowPlayingAlignV })}
                options={[
                  { value: "top", label: "Top" },
                  { value: "center", label: "Middle" },
                  { value: "bottom", label: "Bottom" },
                ]}
              />
            </div>
          </SettingRow>

          <SettingRow
            label="Accent color"
            hint="The color of what you click and choose. Gold matches the tastytunes gold of the logo, the playback controls and the playing markers, which never changes. Album art takes the playing album's color."
          >
            <AccentSwatches value={settings.accent} onChange={(accent) => void save({ accent })} />
          </SettingRow>

          <Toggle
            // "Waveforms" undersold it (the terminology pass, 2026-09-17): this is the
            // switch for every measurement made from the audio file — Analyze audio,
            // the dynamic range and loudness readouts, the tempo, the scenes' pulse
            label="Audio analysis"
            // The second sentence exists only until the first measurement
            // proves the feature real here (settings.waveformSeen) —
            // an honest answer for the household whose toggles would
            // otherwise never visibly do anything.
            hint={
              settings.waveformSeen
                ? "Reads audio files from your local media server to measure each track: its waveform, dynamic range, loudness and tempo, and the pulse the scenes draw to. Off reads nothing."
                : "Reads audio files from your local media server to measure each track: its waveform, dynamic range, loudness and tempo, and the pulse the scenes draw to. Off reads nothing. Nothing measured yet. A track from a local media server is measured the first time it plays."
            }
            checked={settings.waveforms}
            onChange={(waveforms) => void save({ waveforms })}
          />

          <Toggle
            label="Waveform as the seek bar"
            hint="Displays the playing track's waveform as the seek bar. The plain bar returns for radio and tracks without a waveform."
            disabled={!settings.waveforms}
            checked={settings.waveformSeekBar}
            onChange={(waveformSeekBar) => void save({ waveformSeekBar })}
          />

          <Toggle
            label="Waveform on the Now Playing screen"
            hint="Displays the playing track's waveform under the album art, with its peak and loudness details."
            disabled={!settings.waveforms}
            checked={settings.waveformNowPlaying}
            onChange={(waveformNowPlaying) => void save({ waveformNowPlaying })}
          />

          <Toggle
            label="Album art from audio files"
            hint="When a media server sends small artwork, the full picture is read from the audio file itself, for the Now Playing screen, Full-screen display mode and album headers. Reads from your media server over your local network."
            checked={settings.artFromFiles}
            onChange={(artFromFiles) => void save({ artFromFiles })}
          />

          {/* the radio's big pictures: the song's cover over the station's logo (lib/radioCover),
              asked only while Settings › Connections' Missing album art lets requests go out */}
          <Toggle
            label="Song covers on radio"
            hint="Displays the song's album cover instead of the station's logo when the station names the song. Needs Missing album art in Settings › Connections."
            disabled={!settings.albumArtLookup}
            checked={settings.radioCovers}
            onChange={(radioCovers) => void save({ radioCovers })}
          />

          {/* what others think of an album, for whoever would rather not know (liner/AlbumStanding) */}
          <Toggle
            label="Album ratings"
            hint="Displays the average rating from MusicBrainz's users on an album's page in Liner Notes. Needs Liner notes in Settings › Connections."
            disabled={!settings.artistInfo}
            checked={settings.albumRatings}
            onChange={(albumRatings) => void save({ albumRatings })}
          />

          {/* THE CURRENT LYRIC LINE, wherever it's wanted (0.17.0): Now Playing's line as ever, and
              beyond it the playback bar, the mini player and the menu bar panel, each its own
              switch, off by default, so anyone who wants lyrics only on Now Playing sees no change.
              A place switched on keeps its line's room, so nothing moves with the song. Choices of
              what is shown, so here, beside the song covers; the lookup stays in Connections,
              whose Lyrics switch dims them while it is off, as Missing album art does the covers */}
          <div className="space-y-3">
            {/* dimmed with its switches while lyrics are off (each switch dims itself) */}
            <div className={cx(!settings.lyrics && "opacity-40")}>
              <div className="text-[13.5px]">Current lyric line</div>
              <div className="text-[11.5px] text-faint max-w-sm">
                The live synced lyric, shown in the places switched on below. Needs Lyrics in
                Settings › Connections.
              </div>
            </div>
            <div className="pl-4 ml-1 border-l-2 border-edge/50 space-y-3">
              <Toggle
                label="On Now Playing"
                hint="Under the track details (hidden while the full lyrics panel is open)."
                disabled={!settings.lyrics}
                checked={settings.lyricsLine}
                onChange={(lyricsLine) => void save({ lyricsLine })}
              />
              <Toggle
                label="In the playback bar"
                hint="Under the title and artist at the bottom of the window, on every other screen."
                disabled={!settings.lyrics}
                checked={settings.lyricsLineBar}
                onChange={(lyricsLineBar) => void save({ lyricsLineBar })}
              />
              <Toggle
                label="In the mini player"
                hint="Under the title and artist."
                disabled={!settings.lyrics}
                checked={settings.lyricsLineMini}
                onChange={(lyricsLineMini) => void save({ lyricsLineMini })}
              />
              <Toggle
                label={IS_MAC ? "In the menu bar panel" : "In the tray panel"}
                hint="Under the track, across the panel."
                disabled={!settings.lyrics}
                checked={settings.lyricsLinePanel}
                onChange={(lyricsLinePanel) => void save({ lyricsLinePanel })}
              />
            </div>
          </div>
        </SettingsCard>
      </section>

      <SidebarSection />
    </>
  );
}

/** The accent's choices, a swatch each, the chosen one ringed and named beside them: a color is
 *  chosen by looking, and five names would not fit a row (macOS's own accent picker is the model).
 *  Album art's swatch is a blend of soft colors, the album's being any of them. */
const ACCENTS: { id: AccentChoice; label: string }[] = [
  { id: "sand", label: "Sand" },
  { id: "gold", label: "Gold" },
  { id: "sage", label: "Sage" },
  { id: "teal", label: "Dusty teal" },
  { id: "art", label: "Album art" },
];
const ART_SWATCH =
  "conic-gradient(from 200deg, rgb(var(--accent-sand-rgb)), rgb(196 150 150), rgb(160 146 186), rgb(var(--accent-teal-rgb)), rgb(var(--accent-sage-rgb)), rgb(var(--accent-sand-rgb)))";

function AccentSwatches({
  value,
  onChange,
}: {
  value: AccentChoice;
  onChange(accent: AccentChoice): void;
}): React.JSX.Element {
  return (
    <div className="flex items-center gap-3 shrink-0">
      <span className="text-[13px] text-dim whitespace-nowrap">
        {ACCENTS.find((a) => a.id === value)?.label}
      </span>
      <div role="group" aria-label="Accent color" className="flex items-center gap-2.5">
        {ACCENTS.map((a) => (
          <button
            key={a.id}
            type="button"
            aria-label={a.label}
            aria-pressed={value === a.id}
            data-tip={a.label}
            onClick={() => onChange(a.id)}
            className={cx(
              "tip-top h-6 w-6 shrink-0 rounded-full transition-[box-shadow,transform] motion-safe:hover:scale-110",
              value === a.id
                ? "ring-2 ring-ink/70 ring-offset-2 ring-offset-panel"
                : "ring-1 ring-edge2",
            )}
            style={{
              background: a.id === "art" ? ART_SWATCH : `rgb(var(--accent-${a.id}-rgb))`,
            }}
          />
        ))}
      </div>
    </div>
  );
}
