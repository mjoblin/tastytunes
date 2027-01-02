<div align="center">

<img src="build/icon.png" width="120" alt="TastyTunes icon">

# TastyTunes

**A desktop controller for Cambridge Audio StreamMagic streamers.**

<a href="https://github.com/mjoblin/tastytunes/releases/latest"><img src="https://img.shields.io/github/v/release/mjoblin/tastytunes?style=flat-square&color=d9a520&label=release" alt="Latest release"></a>
<img src="https://img.shields.io/badge/platform-macOS%20·%20Windows%20·%20Linux-555555?style=flat-square" alt="macOS, Windows, Linux">
<img src="https://img.shields.io/badge/MCP%20server-built--in-d9a520?style=flat-square" alt="Built-in MCP server">
<a href="LICENSE"><img src="https://img.shields.io/badge/license-GPLv3-555555?style=flat-square" alt="GPLv3 license"></a>

</div>

<br>

<p align="center">
  <img src="https://raw.githubusercontent.com/mjoblin/media/main/tastytunes/images/now-playing.webp" alt="TastyTunes Now Playing: album art over an ambient backdrop, format badges, and the current lyric line">
</p>

TastyTunes shows what your streamer is playing (local media, Spotify, TIDAL, AirPlay, etc), with artwork, synced lyrics, internet radio, presets, queue, and transport
controls. For local music, it pulls your media servers and the streamer's USB
drive into one searchable library.
A phone or tablet can be a second screen or remote control, with nothing to install.
AI agent control is available over MCP (optional).

Also included:

- **Liner notes** for the current track or any library artist/album/track: credits, booklets and editions, lineup changes, and related artists
- **Playlists**, **favorites**, and **listening history**
- **New releases**: recent and upcoming albums
- **Waveforms** and **dynamic range** readouts (local media only)
- **Fullscreen display** with cover art or visualizer scenes
- **Second screen** support for phones, tablets, or other computers (opens like an app from an iPad's Home Screen)
- **Mini player** and a **menu bar / system tray** controller
- **Tone and EQ** controls (based on streamer model)
- **Sleep timers** and schedules
- **Backup and restore** for playlists, favorites, history, and settings
- Optional ListenBrainz **scrobbling**
- Optional local **[MCP server](https://tastytunes.app/agents/)** for AI agents and Home Assistant

The complete feature list, with screenshots, is at [tastytunes.app](https://tastytunes.app/#features).

It all runs on your computer and connects to the streamer over your local
network. There's no account and no cloud service required.

<p align="center">
  <img src="https://raw.githubusercontent.com/mjoblin/media/main/tastytunes/images/library.webp" alt="The Library with its Albums, Artists and Tracks cards, with recently added albums and new releases below">
</p>

<table>
  <tr>
    <td align="center" width="50%"><img src="https://raw.githubusercontent.com/mjoblin/media/main/tastytunes/images/lens-artists.webp" alt="The Artists view with an artist selected, their albums in the middle column and the tracks of one album on the right"><br><sub>Artists, albums and tracks</sub></td>
    <td align="center" width="50%"><img src="https://raw.githubusercontent.com/mjoblin/media/main/tastytunes/images/tablet-display.webp" alt="Fullscreen Display mode on a tablet, with the album art and the current lyric line"><br><sub>Second screen, on a tablet</sub></td>
  </tr>
</table>

## Installing

You'll need a Cambridge Audio network player built on the StreamMagic
platform, on the same network as your computer.
1. **Get the installer** for your platform from the
   [releases page](https://github.com/mjoblin/tastytunes/releases/latest):
   macOS 13 Ventura or later (universal, signed and notarized), Windows 10+
   (x64 & arm64, one signed installer), Linux (x64 or arm64 AppImage).
2. **Launch it.** TastyTunes discovers StreamMagic streamers on your network; if
   discovery comes up empty, enter the streamer's IP directly.

Configuration is available in Settings.

Without a streamer on the network, demo mode on the connect screen runs the
whole app against a built-in virtual one with sample music libraries.

### Linux

On Linux, make the AppImage executable before you launch it. AppImages need
FUSE 2, which newer Ubuntu releases don't include: install it with
`sudo apt install libfuse2` (`libfuse2t64` on Ubuntu 24.04). Ubuntu 24.04 also
restricts the sandbox that Electron apps like TastyTunes use, so if it doesn't
start there, launch it with `--no-sandbox`:

```bash
chmod +x TastyTunes-x86_64.AppImage
./TastyTunes-x86_64.AppImage --no-sandbox
```

The `tastytunes://` action links in Settings › Integrations open TastyTunes
only once an AppImage manager has added it to your applications menu.

## Privacy

No analytics or telemetry. Some features look things up online, such as lyrics, liner notes and album art, and each can be turned off in
Settings › Connections. [What leaves your machine](PRIVACY.md) lists every
service, what's sent, and when.

## Support

TastyTunes is free. If it's been worth something to you, you can support the app at [tastytunes.app](https://tastytunes.app/#support).
For help (bugs, questions, requests) use the TastyTunes
[contact form](https://tastytunes.app/help/) or
[GitHub issues](https://github.com/mjoblin/tastytunes/issues). To build TastyTunes yourself, see [Development](DEVELOPMENT.md).

## License

TastyTunes is free software, released under the
[GNU General Public License v3.0](LICENSE).

TastyTunes is not affiliated with Cambridge Audio.

© 2026 [Redacted Cat](https://redactedcat.com)
