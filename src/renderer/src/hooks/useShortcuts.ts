import { useEffect } from "react";
import { tt } from "@/api";
import { toggleInfo } from "@/lib/infoHotkey";
import { infoBack, infoForward, stepInfo } from "@/lib/infoSteps";
import { modalHasKeyboard, spacePresses } from "@/lib/keyboardOwner";
import { releaseKeyboard } from "@/lib/inputModality";
import { useStore, type Screen } from "@/store";
import { SCREENS, IS_MAC } from "@/lib/screens";
import { seekKeys } from "@/lib/seekKeys";
import { raisePace } from "@/lib/volumePace";
import { playingTrackKey } from "@shared/smoip";

/** The volume arrows' pace (lib/volumePace): a held Up is paced, a held Down never. */
const volumePace = raisePace();
/** The seek keys' pace: a held J or L scrubs at the volume's pace, never at the key's repeat. */
const seekPace = raisePace();
/** Where each press of them lands (lib/seekKeys): soon after another, on from that one's target. */
const seekStep = seekKeys();

/** The transport keys that repeat while held, each paced; every other held key acts once. */
const REPEATS = new Set(["ArrowUp", "ArrowDown", "j", "l"]);

// Derived from the shared registry — the screen lookup runs before the
// transport switch, so a registry key can shadow a transport shortcut (the
// old hand-written copy had l: 'library', silently eating seek-forward).
// One key a screen, the one it shows: the hidden-alias field that carried
// Recently Played's R for a cycle went in 0.9.0 with no other user.
/** The keys dnd-kit's keyboard sensor uses on a focused drag activator (see the guard below). */
const DRAG_KEYS = new Set([
  " ",
  "Enter",
  "Escape",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
]);

const SCREEN_KEYS: Record<string, Screen> = Object.fromEntries(
  SCREENS.map((s) => [s.key.toLowerCase(), s.id]),
);

/** The keyboard to the screen's filter, what it holds selected; false where there is none. */
function focusFilter(): boolean {
  const input = document.querySelector<HTMLInputElement>("[data-filter-input]");
  input?.focus();
  input?.select();
  return input != null;
}

/**
 * `transportOnly` is the MINI PLAYER's mode: a window with no screens, no
 * palette and no overlays has no business binding the keys that reach them, so
 * it takes the playback half only — play/pause, seek, track skips, volume,
 * mute. The transport switch itself stays in ONE place; a second hook would
 * drift from this one the first time a binding changed.
 */
export function useShortcuts(opts?: { transportOnly?: boolean }): void {
  const transportOnly = opts?.transportOnly === true;
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      // The mini player: ⇧⌘M / Ctrl+Shift+M opens and closes it (0.20.0), from anywhere, inputs
      // included, and from the mini player itself. The View menu's key is the same one, for a
      // window that has lost the keyboard; taken here, it never reaches the menu too
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && (e.key === "m" || e.key === "M")) {
        e.preventDefault();
        if (!e.repeat) void tt.toggleMini();
        return;
      }
      // Command palette: ⌘K / Ctrl+K toggles from anywhere, inputs included.
      if (
        !transportOnly &&
        (e.metaKey || e.ctrlKey) &&
        !e.altKey &&
        (e.key === "k" || e.key === "K")
      ) {
        e.preventDefault();
        const s = useStore.getState();
        s.setPaletteOpen(!s.paletteOpen);
        return;
      }
      // ⌘I / Ctrl+I: Info for what is in front of you (lib/infoHotkey), from anywhere but an
      // open palette, shortcuts sheet or About. The View menu's Get Info carries the same key;
      // this serves the keys the menu never sees.
      if (
        !transportOnly &&
        (e.metaKey || e.ctrlKey) &&
        !e.altKey &&
        !e.shiftKey &&
        (e.key === "i" || e.key === "I")
      ) {
        e.preventDefault();
        const s = useStore.getState();
        if (!s.paletteOpen && !s.shortcutsOpen && !s.infoOpen) toggleInfo();
        return;
      }
      // ⌘F / Ctrl+F: find semantics, and CONTEXTUAL like a browser's.
      //
      // Inside the Library it opens the LIBRARY's own search — that surface has
      // scoping, cross-server mode and find-recall (⌘F brings back your last
      // search with its scope, filters and sort), none of which the unified
      // screen replicates. Pointing ⌘F away from it would have quietly killed
      // find-recall. Everywhere else it opens the unified Search screen, which
      // is the "I don't know where it is" tool. Search also has 'S', the nav
      // row and the palette, so it loses no discoverability by yielding ⌘F on
      // the screens with a better answer: Liner Notes too (0.20.0), whose own
      // find opens another artist, album or track without leaving it.
      if (
        !transportOnly &&
        (e.metaKey || e.ctrlKey) &&
        !e.altKey &&
        (e.key === "f" || e.key === "F")
      ) {
        e.preventDefault();
        // a modal has the keyboard: no search opens behind it (lib/keyboardOwner)
        if (modalHasKeyboard()) return;
        const s = useStore.getState();
        // ⌘⇧F is the editor idiom: find HERE (⌘F, contextual) vs search
        // EVERYWHERE (⌘⇧F, unconditional). The shift form is what reaches the
        // unified screen from inside the Library — where plain ⌘F rightly
        // belongs to the library's own search and its find-recall.
        if (e.shiftKey) s.requestSearch();
        else if (s.screen === "library") s.requestLibrarySearch();
        else if (s.screen === "liner-notes") focusFilter();
        else s.requestSearch();
        return;
      }

      // BROWSER-STYLE HISTORY, APP-WIDE (2026-08-23): ⌘/Alt/Ctrl + ←/→ walk ONE
      // stack across screens and within the Library — back undoes the most
      // recent navigation whatever kind it was. Never inside a text box (a
      // caret key there; the search box handles its own just-landed case);
      // the Library's Backspace stays "up a level". Mouse 4/5 below, same two
      // actions, and View › Back/Forward relays to them too.
      if (
        !transportOnly &&
        (e.metaKey || e.ctrlKey || e.altKey) &&
        !e.shiftKey &&
        (e.key === "ArrowLeft" || e.key === "ArrowRight") &&
        // never inside a text box when the chord is a caret key there: ⌘-arrow
        // (line start/end) and ⌥-arrow (word) on macOS, Ctrl-arrow (word) on
        // Windows/Linux. Alt-arrow has no text meaning on Windows/Linux, so there
        // it goes back from inside a box too — as Chrome's Alt+Left does from
        // the address bar.
        (!(e.target as HTMLElement | null)?.matches?.("input, textarea, [contenteditable]") ||
          (!IS_MAC && e.altKey && !e.metaKey && !e.ctrlKey))
      ) {
        e.preventDefault();
        const s = useStore.getState();
        // the Info window's own pages while it is open, nothing behind another modal
        // (lib/infoSteps, lib/keyboardOwner)
        if (s.mediaInfo) {
          if (e.key === "ArrowLeft") infoBack();
          else infoForward();
          return;
        }
        if (modalHasKeyboard()) return;
        if (e.key === "ArrowLeft") s.goBack();
        else s.goForward();
        return;
      }

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
      ) {
        return;
      }
      // A focused drag activator OWNS space and the arrows: dnd-kit's keyboard
      // sensor uses exactly those to pick up, move and drop. Without this the
      // global bindings fire too — space toggles playback and the arrows seek
      // and change volume — so a keyboard reorder plays havoc with the streamer
      // while it works. dnd-kit marks its activators with aria-roledescription
      // ('sortable' from useSortable, 'draggable' from bare useDraggable).
      //
      // MATCHES, NOT CLOSEST (up and down scrolled after a click on a
      // preset). Rows put the attributes on the grip button, so the
      // activator IS the focused element and either test works — but preset and
      // queue CARDS spread them on the tile root, which makes every button
      // inside the card "within a sortable". Clicking a card leaves focus on
      // its recall button, and the broad test then swallowed volume, seek and
      // play/pause until focus moved elsewhere. Narrowing costs nothing:
      // dnd-kit's keyboard sensor already refuses to start a drag from a
      // bubbled event (`if (activator && event.target !== activator) return
      // false` in core.esm.js), so a child's keydown was never going to reorder
      // anything.
      //
      // THE DRAG'S KEYS ONLY (0.12.0-rc.2; the strict live gate's Radio check): the activator
      // used to take EVERY key, so a click on a preset card's body (whose root is the activator)
      // left R, Q and every screen key dead until focus moved. It owns what the sensor uses
      // (Space and Enter lift and drop, Escape cancels, the arrows move) and nothing else.
      if (
        DRAG_KEYS.has(e.key) &&
        target?.matches('[aria-roledescription="sortable"], [aria-roledescription="draggable"]')
      ) {
        return;
      }
      // a focused control's own (lib/keyboardOwner): the panel made one press playing the focused
      // row and toggling playback under it easy to hit, every row being focusable
      if (spacePresses(e)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const s = useStore.getState();

      if (!transportOnly) {
        if (e.key === "Escape") {
          // Palette first: normally its input handles Escape, but if focus has
          // strayed the cascade must not toggle overlays underneath it.
          if (s.paletteOpen) s.setPaletteOpen(false);
          else if (s.mediaInfo) s.setMediaInfo(null);
          else if (s.shortcutsOpen) s.setShortcutsOpen(false);
          else if (s.tipsOpen) s.setTipsOpen(false);
          else if (s.infoOpen) s.setInfoOpen(false);
          else if (s.lyricsOpen) s.setLyricsOpen(false);
          else if (s.streamOpen) s.setStreamOpen(false);
          else if (s.displayMode) s.setDisplayMode(false);
          else if (s.diagnosticsOpen) s.setDiagnosticsOpen(false);
          // nothing to close: Escape lets go of the keyboard, as a click does (lib/inputModality),
          // once every other listener has had the key; one that used it (a selection cleared, a
          // picker closed, a drag cancelled) marks it handled, and that Escape stops there
          else
            setTimeout(() => {
              if (!e.defaultPrevented && !modalHasKeyboard()) releaseKeyboard();
            });
          return;
        }
        // the palette's input reads its own keys, and none of them come here; one that does, the
        // focus having strayed, is still not the room's behind it
        if (s.paletteOpen) return;
        if (e.key === "?") {
          s.setShortcutsOpen(!s.shortcutsOpen);
          return;
        }
        if (e.key === "`") {
          s.setDiagnosticsOpen(!s.diagnosticsOpen);
          return;
        }
        // A MODAL TAKES THE KEYBOARD (0.12.0, found building the Info modal's ‹ ›): with Info,
        // the shortcuts overlay or About open, every key below acted on the room underneath
        // (← and → skipped the streamer's track, ↑ and ↓ moved its volume, a letter switched
        // the screen behind the modal, a digit recalled a preset). Escape, ? and ` above keep
        // working; ← and → step the Info modal through the list it was opened from.
        // Backspace goes back a page in Info, as it goes up a level in the Library.
        if (s.mediaInfo || s.shortcutsOpen || s.infoOpen || modalHasKeyboard()) {
          if (s.mediaInfo && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
            e.preventDefault();
            void stepInfo(e.key === "ArrowLeft" ? -1 : 1);
          } else if (s.mediaInfo && e.key === "Backspace") {
            e.preventDefault();
            infoBack();
          }
          return;
        }

        const screen = SCREEN_KEYS[e.key];
        if (screen) {
          // Search's key is an ASK, not just navigation: "Press S from anywhere"
          // promises a focused box, and a plain setScreen is a no-op when you're
          // already there (same-value set, no re-render, box stays blurred).
          // requestSearch bumps the ask id, which focuses-and-selects either way.
          if (screen === "search") s.requestSearch();
          else s.setScreen(screen);
          return;
        }

        // '/' focuses the list filter on screens that have one.
        if (e.key === "/") {
          if (focusFilter()) e.preventDefault();
          return;
        }
      }

      if (s.connection.phase !== "connected") return;

      // A HELD KEY ACTS ONCE: its repeat, about 30 a second, would skip 30 tracks, recall a preset
      // (and its level) 30 times, or flutter play and pause; only the paced keys repeat.
      if (e.repeat && !REPEATS.has(e.key)) return;

      if (!transportOnly && e.key === "f") {
        s.setDisplayMode(!s.displayMode);
        return;
      }

      // 1–9: direct preset recall, radio-tuner style (only for occupied slots)
      if (!transportOnly && /^[1-9]$/.test(e.key)) {
        const id = Number(e.key);
        if (s.presets?.presets?.some((p) => p.id === id)) {
          void tt.command({ type: "recallPreset", presetId: id });
        }
        return;
      }

      // where it lands near the end is the device layer's to say (main/device/commandFrames
      // seekLanding: past the track's last second, the next track)
      const seekTo = (delta: number): void => {
        const playhead = s.playhead;
        if (playhead == null) return;
        const positionSecs = seekStep(delta, {
          track: playingTrackKey(s.playState),
          secs: playhead.secs,
          duration: s.playState?.metadata?.duration ?? null,
        });
        if (positionSecs != null) void tt.command({ type: "seek", positionSecs });
      };

      switch (e.key) {
        case " ":
        case "k":
          e.preventDefault();
          void tt.command({ type: "togglePlayback" });
          break;
        case "ArrowRight":
          void tt.command({ type: "nextTrack" });
          break;
        case "ArrowLeft":
          void tt.command({ type: "previousTrack" });
          break;
        case "ArrowUp":
        case "ArrowDown": {
          e.preventDefault();
          // A HELD UP steps at most every VOLUME_REPEAT_MS (lib/volumePace): the key's repeat
          // (about 30 a second) would otherwise climb faster than anyone hears it happen
          if (!volumePace(e.repeat, e.key === "ArrowUp")) break;
          const by = e.shiftKey ? 5 : 1;
          void tt.command({ type: "volumeStepChange", delta: e.key === "ArrowUp" ? by : -by });
          break;
        }
        case "j":
        case "l":
          if (!seekPace(e.repeat, true)) break;
          seekTo(e.key === "j" ? -10 : 10);
          break;
        case "m":
          void tt.command({ type: "setMute", mute: !(s.zoneState?.mute ?? false) });
          break;
      }
    };

    // Ownership slot: exactly one shortcut listener per window, ever. If an
    // HMR-orphaned tree left one behind (see main.tsx's idempotence note),
    // evict it — these fire device commands, which must never fan out N×.
    window.__ttShortcutsOff?.();
    window.addEventListener("keydown", onKeyDown);
    // the mouse's side buttons: the Info window's pages while it is open, nothing behind
    // another modal, else the app's history
    const onMouseUp = (e: MouseEvent): void => {
      if (transportOnly || (e.button !== 3 && e.button !== 4)) return;
      e.preventDefault();
      const s = useStore.getState();
      if (s.mediaInfo) {
        if (e.button === 3) infoBack();
        else infoForward();
      } else if (!modalHasKeyboard()) {
        if (e.button === 3) s.goBack();
        else s.goForward();
      }
    };
    window.addEventListener("mouseup", onMouseUp);
    const off = (): void => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mouseup", onMouseUp);
    };
    window.__ttShortcutsOff = off;
    return () => {
      off();
      if (window.__ttShortcutsOff === off) window.__ttShortcutsOff = undefined;
    };
  }, [transportOnly]);
}

declare global {
  interface Window {
    __ttShortcutsOff?: () => void;
  }
}
