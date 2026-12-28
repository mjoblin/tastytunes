import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, CornerDownLeft, EyeOff, Library, Search } from "lucide-react";
import { useIndexPools } from "@/hooks/useIndexPools";
import { findInLibrary, searchedOf } from "@shared/libraryFind";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { useStore } from "@/store";
import { cx } from "@/lib/format";
import { openAlbumNode } from "@/lib/mediaActions";
import { FACT_SEP } from "@/lib/mediaFacts";
import { holdKeyboard } from "@/lib/keyboardOwner";
import { fromNode } from "@/lib/mediaRef";
import { openArtist } from "@/lib/openArtist";
import { scrollToVisible } from "@/lib/scroll";
import {
  type Command,
  GROUP_ORDER,
  buildCommands,
  fuzzyScore,
} from "@/components/overlays/paletteCommands";
import { nameKey, tooShort } from "@shared/keys";

/** A command's element id in the listbox: the input's active descendant names it. */
const optionId = (i: number): string => `palette-command-${i}`;

export function CommandPalette(): React.JSX.Element {
  const setPaletteOpen = useStore((s) => s.setPaletteOpen);
  const saveSettings = useStore((s) => s.saveSettings);
  const setScreen = useStore((s) => s.setScreen);
  const setDiagnosticsOpen = useStore((s) => s.setDiagnosticsOpen);
  const setShortcutsOpen = useStore((s) => s.setShortcutsOpen);
  const setTipsOpen = useStore((s) => s.setTipsOpen);
  const setInfoOpen = useStore((s) => s.setInfoOpen);
  const setDisplayMode = useStore((s) => s.setDisplayMode);
  const setLyricsOpen = useStore((s) => s.setLyricsOpen);
  const openLinerNotes = useStore((s) => s.openLinerNotes);

  const connection = useStore((s) => s.connection);
  const systemPower = useStore((s) => s.systemPower);
  const sources = useStore((s) => s.sources);
  const presets = useStore((s) => s.presets);
  const devices = useStore((s) => s.devices);
  const zoneState = useStore((s) => s.zoneState);
  const playState = useStore((s) => s.playState);
  const nowPlaying = useStore((s) => s.nowPlaying);
  const sleep = useStore((s) => s.sleep);
  const displayMode = useStore((s) => s.displayMode);
  const audioSpec = useStore((s) => s.audioSpec);
  const favorites = useStore((s) => s.favorites);
  const playlists = useStore((s) => s.playlists);
  const settings = useStore((s) => s.settings);
  const displaySpec = useStore((s) => s.displaySpec);
  const mediaIndex = useStore((s) => s.mediaIndex);
  const jumpToSettingsTab = useStore((s) => s.jumpToSettingsTab);
  const requestLibrarySearch = useStore((s) => s.requestLibrarySearch);
  const requestSearch = useStore((s) => s.requestSearch);
  const showToast = useStore((s) => s.showToast);

  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const listRef = useRef<HTMLDivElement | null>(null);
  // the keys are the palette's own while it is open, as a modal's are (lib/keyboardOwner)
  useEffect(() => holdKeyboard(), []);
  // focus goes back to where it was on close, as every card's does
  const cardRef = useRef<HTMLDivElement | null>(null);
  useDialogFocus(true, cardRef);

  const connected = connection.phase === "connected";
  const inStandby = connected && systemPower != null && systemPower.power !== "ON";
  const currentUdn = useStore((s) => s.systemInfo?.udn ?? null);
  const currentHost = "host" in connection ? (connection as { host: string }).host : null;

  // the list is one pure builder over the state (paletteCommands, 2026-09-13)
  const commands = useMemo<Command[]>(
    () =>
      buildCommands({
        saveSettings,
        setScreen,
        setDiagnosticsOpen,
        setShortcutsOpen,
        setTipsOpen,
        setInfoOpen,
        setDisplayMode,
        setLyricsOpen,
        openLinerNotes,
        systemPower,
        sources,
        presets,
        devices,
        zoneState,
        playState,
        nowPlaying,
        sleep,
        displayMode,
        audioSpec,
        favorites,
        playlists,
        settings,
        displaySpec,
        mediaIndex,
        jumpToSettingsTab,
        requestLibrarySearch,
        requestSearch,
        showToast,
        connected,
        inStandby,
        currentHost,
        currentUdn,
      }),
    [
      settings,
      connected,
      inStandby,
      currentHost,
      currentUdn,
      playState,
      nowPlaying,
      zoneState,
      sources,
      presets,
      devices,
      sleep,
      systemPower,
      displayMode,
      displaySpec,
      mediaIndex,
      audioSpec,
      favorites,
      playlists,
      jumpToSettingsTab,
      requestLibrarySearch,
      requestSearch,
      saveSettings,
      showToast,
      setLyricsOpen,
      openLinerNotes,
      setScreen,
      setDiagnosticsOpen,
      setShortcutsOpen,
      setTipsOpen,
      setInfoOpen,
      setDisplayMode,
    ],
  );

  const q = nameKey(query);
  const commandMatches = useMemo<Command[]>(() => {
    if (!q) {
      return [...commands].sort(
        (a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group),
      );
    }
    return commands
      .map((c) => {
        const hay = `${c.label} ${c.hint ?? ""} ${c.group} ${c.keywords ?? ""}`.toLowerCase();
        const labelScore = fuzzyScore(q, c.label.toLowerCase());
        const hayScore = fuzzyScore(q, hay);
        if (labelScore == null && hayScore == null) return null;
        return { c, score: Math.max((labelScore ?? -1) * 2, hayScore ?? -1) };
      })
      .filter((x): x is { c: Command; score: number } => x != null)
      .sort((a, b) => b.score - a.score)
      .map((x) => x.c);
  }, [commands, q]);

  // AN ARTIST OR AN ALBUM OF THE LIBRARY (0.18.0): two letters typed find the library's own
  // (shared/libraryFind, Liner Notes' find's home), after the commands, each in
  // the Library first, where Search opens it too, and in Liner Notes below it; the index read only
  // then
  const finding = !tooShort(q);
  const pools = useIndexPools(finding);
  const filtered = useMemo<Command[]>(() => {
    if (!finding || !pools) return commandMatches;
    const found = findInLibrary(searchedOf(pools), query, 3);
    const named: Command[] = [
      ...found.artists.flatMap((a) => [
        {
          id: `library:artist:${a.key}`,
          label: a.name,
          group: "Library",
          hint: "Artist in the Library",
          icon: Library,
          run: () => void openArtist(a.name),
        },
        {
          id: `liner:artist:${a.key}`,
          label: a.name,
          group: "Liner Notes",
          hint: "Artist in Liner Notes",
          icon: BookOpen,
          run: () => openLinerNotes({ artist: a.name }),
        },
      ]),
      ...found.albums.flatMap((a) => {
        const label = a.artist ? `${a.title}${FACT_SEP}${a.artist}` : a.title;
        const { serverUdn } = a;
        return [
          ...(serverUdn
            ? [
                {
                  id: `library:album:${serverUdn}|${a.id}`,
                  label,
                  group: "Library",
                  hint: "Album in the Library",
                  icon: Library,
                  run: () => openAlbumNode(a),
                },
              ]
            : []),
          {
            id: `liner:album:${serverUdn ?? ""}|${a.id}`,
            label,
            group: "Liner Notes",
            hint: "Album in Liner Notes",
            icon: BookOpen,
            run: () => openLinerNotes({ album: a }),
          },
        ];
      }),
      // a track has a page of its own in Liner Notes alone; its album tells two of a name apart
      ...found.tracks.map((t) => ({
        id: `liner:track:${t.serverUdn ?? ""}|${t.id}`,
        label: [t.title, t.artist, t.album].filter(Boolean).join(FACT_SEP),
        group: "Liner Notes",
        hint: "Track in Liner Notes",
        icon: BookOpen,
        run: () => openLinerNotes({ track: fromNode(t) }),
      })),
    ];
    return [...commandMatches, ...named];
  }, [commandMatches, finding, pools, query, openLinerNotes]);

  // Keep the selection valid as the result set changes.
  useEffect(() => {
    setSelected(0);
  }, [q]);
  useEffect(() => {
    if (selected > filtered.length - 1) setSelected(Math.max(0, filtered.length - 1));
  }, [filtered.length, selected]);

  // Scroll the active row into view.
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>('[data-selected="true"]');
    scrollToVisible(el ?? null);
  }, [selected, filtered]);

  const run = (cmd: Command | undefined): void => {
    if (!cmd) return;
    setPaletteOpen(false);
    cmd.run();
  };

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelected((i) => Math.min(filtered.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelected((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      run(filtered[selected]);
    } else if (e.key === "Tab") {
      // a modal: the input is the palette's one stop, Tab never reaches the page behind it
      e.preventDefault();
    } else if (e.key === "Escape") {
      e.preventDefault();
      setPaletteOpen(false);
    }
  };

  const showHeaders = q === "";
  let lastGroup = "";

  return (
    <div
      // no-drag: over the headers, whose drag regions ignore what covers them (chrome/Overlay)
      className="no-drag absolute inset-0 z-40 bg-black/60 backdrop-blur-sm flex items-start justify-center pt-[12vh]"
      onClick={() => setPaletteOpen(false)}
    >
      {/* THE PALETTE'S SEMANTICS (0.13.0 round 4, the accessibility second layer): a modal dialog
          holding an editable combobox, the input, whose listbox is the commands; the highlighted
          command is the input's active descendant, so a screen reader names each as the arrows
          move, and the focus never leaves the input */}
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="w-[560px] max-w-[90vw] rounded-2xl bg-panel ring-1 ring-edge2 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        // a press on a heading or the empty space round the rows leaves the focus in the input,
        // where the next key is read
        onMouseDown={(e) => {
          if (!(e.target instanceof HTMLInputElement)) e.preventDefault();
        }}
      >
        <div className="flex items-center gap-3 px-4 border-b border-edge">
          <Search size={17} className="text-faint shrink-0" />
          <input
            autoFocus
            role="combobox"
            aria-label="Command"
            aria-expanded={filtered.length > 0}
            aria-controls="palette-commands"
            aria-autocomplete="list"
            aria-activedescendant={filtered[selected] ? optionId(selected) : undefined}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Type a command: transport, sources, presets, screens…"
            className="flex-1 bg-transparent outline-none py-3.5 text-[14px] placeholder:text-faint"
          />
          <span className="microlabel shrink-0">⌘K</span>
        </div>

        <div
          ref={listRef}
          id="palette-commands"
          role="listbox"
          aria-label="Commands"
          className="max-h-[52vh] overflow-y-auto py-2"
        >
          {filtered.length === 0 ? (
            <div role="status" className="px-4 py-8 text-center text-[13px] text-faint">
              No matching commands
            </div>
          ) : (
            filtered.map((cmd, i) => {
              const header = showHeaders && cmd.group !== lastGroup ? cmd.group : null;
              if (header) lastGroup = cmd.group;
              const Icon = cmd.icon;
              const active = i === selected;
              return (
                <div key={cmd.id} role="none">
                  {header && (
                    <div role="presentation" className="microlabel px-4 pt-3 pb-1.5">
                      {header}
                    </div>
                  )}
                  <button
                    id={optionId(i)}
                    role="option"
                    aria-selected={active}
                    tabIndex={-1}
                    data-selected={active || undefined}
                    onMouseMove={() => setSelected(i)}
                    onClick={() => run(cmd)}
                    className={cx(
                      "w-full flex items-center gap-3 px-4 py-2 text-left transition-colors",
                      active ? "bg-accentdim text-accent" : "text-ink hover:bg-veil",
                    )}
                  >
                    <Icon
                      size={16}
                      strokeWidth={1.8}
                      className={cx("shrink-0", active ? "text-accent" : "text-dim")}
                    />
                    <span className="flex-1 min-w-0 truncate text-[13.5px]">{cmd.label}</span>
                    {cmd.hidden && (
                      <EyeOff
                        size={12}
                        strokeWidth={1.8}
                        aria-label="Hidden from left nav"
                        className="shrink-0 text-faint/70"
                      />
                    )}
                    <span className="shrink-0 font-mono text-[10px] text-faint/80">
                      {cmd.hint ?? cmd.group}
                    </span>
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="flex items-center gap-4 px-4 py-2 border-t border-edge text-faint">
          <span className="flex items-center gap-1.5 text-[11px]">
            <CornerDownLeft size={12} /> run
          </span>
          <span className="flex items-center gap-1.5 text-[11px] font-mono">↑↓ move</span>
          <span className="flex items-center gap-1.5 text-[11px] font-mono">esc close</span>
          <span className="flex-1" />
          <span className="text-[11px] tabular-nums">{filtered.length}</span>
        </div>
      </div>
    </div>
  );
}
