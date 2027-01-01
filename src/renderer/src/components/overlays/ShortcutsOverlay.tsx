import { CloseButton } from "@/components/controls/CloseButton";
import { ModalShell } from "@/components/chrome/Overlay";
import { useStore } from "@/store";
import { IS_MAC, MINI_KEY, MOD, SCREENS } from "@/lib/screens";

const GROUPS: Array<{ title: string; rows: Array<[string, string]> }> = [
  {
    title: "Playback",
    rows: [
      ["Space / K", "Play / pause"],
      ["← / →", "Previous / next track"],
      ["J / L", "Seek −10s / +10s"],
      ["1 – 9", "Recall preset"],
    ],
  },
  {
    title: "Volume",
    rows: [
      ["↑ / ↓", "Volume up / down"],
      ["Shift + ↑ / ↓", "Volume ±5"],
      ["Scroll", "Over the volume control: up / down"],
      ["M", "Mute"],
    ],
  },
  {
    title: "Find",
    // Three tiers, one line each: filter narrows what's on screen, Search
    // spans everything you own, the Library's own search digs one collection.
    rows: [
      ["/", "Filter the current list, narrowing what’s already on screen"],
      ["S", "Search everything: library, playlists, presets, favorites, radio"],
      [
        `${MOD}F`,
        "In the Library, search just the Library. In Liner Notes, find an artist, album or track. Anywhere else, Search everything",
      ],
      [`⇧${MOD}F`, "Search everything from anywhere, even inside the Library or Liner Notes"],
    ],
  },
  {
    title: "Lists",
    // every list from the keyboard (0.14.0): a list is one Tab stop, and once Tab has brought you
    // to it, it takes the arrows until Esc gives them back
    rows: [
      ["Tab", "Move to the next list; once there, the arrows move through it"],
      ["↑ / ↓ / ← / →", "Move through the list (across too, in a grid of cards)"],
      ["Enter", "Open or play what’s selected, as a click does"],
      [".", "Its ⋯ menu"],
      [IS_MAC ? "⌥↑ / ⌥↓" : "Alt+↑ / Alt+↓", "Move it, in the Queue, playlists and Presets"],
      ["Delete", "Remove it from the Queue or a playlist"],
      ["Esc", "Give the arrows back to playback and volume"],
    ],
  },
  {
    title: "Navigate",
    rows: [
      [`${MOD}K`, "Command palette"],
      [`${MOD}I`, "Info for the album or artist on screen, or else the playing track"],
      ["← / →", "In Info, the previous or next track in its list"],
      // letters derive from the shared registry; the prose stays hand-written
      [
        SCREENS.map((s) => s.key).join(" "),
        "Now Playing · Liner nOtes · Queue · Search · lIbrary · Presets · plAylists · faVorites · Radio · History · Device · sEttings",
      ],
      ["[ / ]", "In Liner Notes, the tab before or after"],
      ["F", "Full-screen display mode"],
      [MINI_KEY, "Mini player, open or closed"],
      ["Tab", "Next scene, in full-screen display mode (⇧Tab steps back)"],
      [
        `${MOD}← / ${MOD}→`,
        "Back / forward through everywhere you've been (mouse side buttons too; Backspace goes up a level in the Library)",
      ],
      [
        IS_MAC ? "⌘[ / ⌘]" : "Alt+← / Alt+→",
        "Back / forward from inside a text box too (View menu)",
      ],
      [
        `${MOD}+ / ${MOD}− / ${MOD}0`,
        "Everything in the window larger, smaller, or its usual size (View menu)",
      ],
      ["`", "SMOIP and Requests console"],
      ["?", "This overlay"],
    ],
  },
];

export function ShortcutsOverlay(): React.JSX.Element | null {
  const open = useStore((s) => s.shortcutsOpen);
  const setShortcutsOpen = useStore((s) => s.setShortcutsOpen);

  return (
    <ModalShell
      open={open}
      onClose={() => setShortcutsOpen(false)}
      label="Keyboard shortcuts"
      className="w-[540px] max-w-[calc(100%-2rem)] max-h-[calc(100%-2rem)] flex flex-col p-6"
    >
      <div className="flex items-center mb-5 shrink-0">
        <h2 className="font-display font-bold text-lg tracking-tight flex-1">Keyboard shortcuts</h2>
        <CloseButton onClick={() => setShortcutsOpen(false)} />
      </div>
      {/* Scrolls when the window is too short for the full list — the panel
          itself stays inside the viewport (title and close always visible). */}
      <div className="space-y-5 min-h-0 overflow-y-auto -mr-3 pr-3">
        {GROUPS.map((group) => (
          <div key={group.title}>
            <div className="microlabel mb-2">{group.title}</div>
            <div className="space-y-1.5">
              {group.rows.map(([keys, action]) => (
                <div key={keys} className="flex items-baseline gap-4">
                  <span className="font-mono text-[11px] text-accent w-28 shrink-0">{keys}</span>
                  <span className="text-[12.5px] text-dim">{action}</span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </ModalShell>
  );
}
