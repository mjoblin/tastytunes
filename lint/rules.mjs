// The one-home rules and banned patterns (lint/plugin.mjs runs them). Each entry
// was a source-text pin in the invariant suite (its block named in `was`) and
// carries `bad`: code the rule must report in that file, which
// lint/rules.test.mjs runs, along with the same code in an allowed file.
//
//   selector  an ESLint (esquery) selector that must not match
//   files     path regexes the entry applies to (default: all linted files)
//   allow     path regexes where the selector may match (the rule's home)
//
// Paths are repo-relative POSIX paths, tested as regexes.
import { API, COMMANDS, HOMES, KEPT_IN_SETTINGS } from "./edits.mjs";

const R = "src/renderer/src/";
const strings = (re) =>
  `:matches(Literal[value=${re}], TemplateElement[value.raw=${re}], JSXText[value=${re}])`;

export const ONE_HOME = [
  {
    id: "transport-controls",
    was: "S9",
    selector: "CallExpression[callee.name='controlSet']",
    files: [`^${R}`],
    allow: [
      "components/playback/Transport\\.tsx$",
      "lib/format\\.ts$",
      "overlays/paletteCommands\\.ts$",
    ],
    message: "A surface takes its transport controls from useTransport, never from controlSet()",
    bad: { file: `${R}components/playback/MiniPlayer.tsx`, code: "const c = controlSet(np, ps);" },
  },
  {
    id: "preset-is-playing",
    was: "S9",
    selector:
      ":matches(MemberExpression[property.name='is_playing'], ObjectPattern > Property[key.name='is_playing'])",
    files: [`^${R}`],
    allow: ["hooks/useLitPresets\\.ts$"],
    message:
      "A preset's is_playing flag is read only by useLitPresets (it is unreliable both ways)",
    bad: { file: `${R}screens/PresetsScreen.tsx`, code: "const lit = p.is_playing;" },
  },
  {
    id: "eqbars-props",
    was: "S9",
    selector:
      "JSXOpeningElement[name.name='Eqbars'] > JSXAttribute[name.name=/^(playing|audible)$/]",
    files: [`^${R}`],
    message: "Eqbars takes no playing or audible prop; the row's playing state decides",
    bad: { file: `${R}screens/QueueScreen.tsx`, code: "const x = <Eqbars playing />;" },
  },
  {
    id: "modal-open",
    was: "S11",
    selector: "JSXOpeningElement[name.name='ModalShell']:not(:has(JSXAttribute[name.name='open']))",
    message: "ModalShell stays mounted and takes open, or its exit fade pops",
    bad: {
      file: `${R}components/overlays/InfoModal.tsx`,
      code: "const x = <ModalShell label='a'>{c}</ModalShell>;",
    },
  },
  {
    id: "modal-label",
    was: "S100",
    selector:
      "JSXOpeningElement[name.name='ModalShell']:not(:has(JSXAttribute[name.name='label']))",
    message: "Every modal is a named dialog: ModalShell takes label",
    bad: {
      file: `${R}components/overlays/InfoModal.tsx`,
      code: "const x = <ModalShell open>{c}</ModalShell>;",
    },
  },
  {
    id: "frost-no-transition",
    was: "S11",
    selector: strings(String.raw`/(^|[\s'"])transition/`),
    files: [
      "overlays/InfoModal\\.tsx$",
      "overlays/ShortcutsOverlay\\.tsx$",
      "overlays/MediaInfoModal\\.tsx$",
      "controls/CloseButton\\.tsx$",
    ],
    message: "No transition classes inside the frosted modal shell (they re-blur every frame)",
    bad: {
      file: `${R}components/overlays/InfoModal.tsx`,
      code: "const x = <div className='p-2 transition-colors' />;",
    },
  },
  {
    id: "frost-no-transition-preset-panel",
    was: "S11",
    selector: `FunctionDeclaration[id.name='PresetSavePanel'] ${strings(String.raw`/(^|[\s'"])transition/`)}`,
    files: ["library/LibraryMenus\\.tsx$"],
    message: "No transition classes inside the frosted preset panel",
    bad: {
      file: `${R}components/library/LibraryMenus.tsx`,
      code: "function PresetSavePanel() { return <div className='transition-opacity' />; }",
    },
  },
  {
    // a system tooltip is slow, unstyled and missing in full-screen display mode's chrome; the app's
    // own (data-tip) names a control, a hint in view explains one, and a system title is kept for
    // the whole of a value that may be cut off (a folder, a status, a preset's name in a narrow tab),
    // which is always computed: fixed text in a title is a name or an explanation
    id: "system-title-values-only",
    was: "S248",
    selector:
      "JSXOpeningElement[name.name=/^[a-z]/] > JSXAttribute[name.name='title'] > :matches(Literal, JSXExpressionContainer > Literal, JSXExpressionContainer > TemplateLiteral)",
    files: [`^${R}`],
    message:
      "A plain element's system title carries only a computed value that may be cut off: name a control with data-tip, and explain one with a hint in view",
    bad: {
      file: `${R}components/controls/SelectionBar.tsx`,
      code: "const b = <button title='Esc'>Clear</button>;",
    },
  },
  {
    id: "library-away-words",
    was: "S249",
    selector: strings("/on the network right now/"),
    files: [`^${R}`],
    allow: [`^${R}lib/libraryAway\\.ts$`, `^${R}lib/libraryAway\\.test\\.ts$`],
    message:
      "A library that is away is said in one set of words, lib/libraryAway's, so Settings › Libraries and the Library agree",
    bad: {
      file: `${R}components/settings/LibrariesSection.tsx`,
      code: "const w = 'Not on the network right now.';",
    },
  },
  {
    id: "wikidata-one-reader",
    was: "S252",
    selector: "MemberExpression[property.name=/^(mainsnak|sitelinks)$/]",
    files: ["^src/"],
    allow: ["^src/main/lookups/wikidataFacts\\.ts$"],
    message:
      "A Wikidata entry is read in one home, lookups/wikidataFacts (its ranks, precision and absent values handled once)",
    bad: {
      file: "src/main/lookups/commons.ts",
      code: "const v = e.claims.P373[0].mainsnak.datavalue.value;",
    },
  },
  {
    id: "mbid-one-shape",
    selector:
      "Literal[regex.pattern=/0-9a-f(?:-\\]\\{36|\\]\\{8\\}-)/], TemplateElement[value.raw=/0-9a-f(?:-\\]\\{36|\\]\\{8\\}-)/]",
    files: ["^src/"],
    allow: ["^src/shared/mbid\\.ts$", "^src/main/lookups/artFetch\\.ts$"],
    message:
      "A MusicBrainz id's shape is written once, in shared/mbid: isMbid, mbidOf, or mbIdIn for one in an address",
    bad: {
      file: "src/main/lookups/lineage.ts",
      code: "const ok = /^[0-9a-f-]{36}$/.test(id);",
    },
  },
  {
    // MusicBrainz's gate shares each answer for a minute, so a lookup with a refresh that asks
    // without saying so is handed the answer the refresh was pressed to get past
    id: "refresh-reaches-musicbrainz",
    selector:
      ":function:has(> :matches(Identifier.params[name='force'], AssignmentPattern.params[left.name='force'])) CallExpression[callee.name='mbFetch'][arguments.length<3]",
    files: ["^src/main/lookups/"],
    message:
      "A lookup with a refresh says so at every request: mbFetch's third argument is its force",
    bad: {
      file: "src/main/lookups/albumInfo.ts",
      code: "function look(name, force = false) { const ask = (url) => mbFetch(url, true); return ask(name); }",
    },
  },
  {
    // a part of the Liner Notes screen that kept its own answer, its own "stale" flag and its own
    // memory had to be found and changed with every new rule of asking
    id: "liner-one-ask",
    selector: "CallExpression[callee.name='answeredOrHad']",
    files: [String.raw`^src/renderer/src/components/liner/`],
    allow: [String.raw`/(useMatchedAsk|useLinerRecord)\.ts$`],
    message:
      "A part of Liner Notes asks main through useSettledAsk, useHeldAsk or useMatchedAsk, never by hand",
    bad: {
      file: `${R}components/liner/WorkedWith.tsx`,
      code: "answeredOrHad('worked-with', name, tt.artistWorkedWith(name));",
    },
  },
  {
    // the Library's writes to the queue, and its results' in Search, say a library that is away and
    // a write that didn't land, in one place
    id: "library-guarded-write",
    selector:
      ":matches(CallExpression[callee.property.name='mediaAlbumPlay'], CallExpression[callee.name='addToQueue']):not(CallExpression[callee.name='libraryWrite'] *)",
    files: [String.raw`^src/renderer/src/components/(library|search)/`],
    message: "A Library write to the queue goes through libraryWrite (away, failed, declined)",
    bad: {
      file: `${R}components/library/useLibraryPlay.ts`,
      code: "const act = () => queueWrite(() => addToQueue([target], 'APPEND', {}));",
    },
  },
  {
    // a sort's unlit default is the setting's own, so a changed default never leaves its chip lit
    id: "sort-neutral-default",
    selector:
      "JSXOpeningElement[name.name='SortChip']:has(CallExpression[callee.name='saveSettings']) > JSXAttribute[name.name='neutral'] > Literal",
    files: ["^src/renderer/"],
    message: "A sort kept in settings reads its default from DEFAULT_SETTINGS",
    bad: {
      file: `${R}screens/PlaylistsScreen.tsx`,
      code: "const c = <SortChip neutral='updated' onChange={(v) => saveSettings({ playlistsSort: v })} />;",
    },
  },
  {
    // the window's store and a second screen's feed hold every display setting from the defaults
    id: "display-setting-fallback",
    selector:
      "LogicalExpression[operator='??'][left.object.property.name='settings'][left.property.name=/^display/], LogicalExpression[operator='??'][left.object.name='settings'][left.property.name=/^display/]",
    files: ["^src/renderer/"],
    message:
      "Every display setting is already held (DEFAULT_SETTINGS): no second default beside it",
    bad: {
      file: `${R}components/display/ScenePicker.tsx`,
      code: "const f = useStore((s) => s.settings.displayFinish ?? 'cathode');",
    },
  },
  {
    // a heading over a list set its own space above the rows, at 2, 4 or 8 px
    id: "list-heading-space",
    selector:
      "Literal[value=/\\bmicrolabel\\b(?=.*\\bpx-[12](?![.\\d])).*\\b(pb|mb)-(0\\.5|1)\\b/]",
    files: ["^src/renderer/src/(screens|components/(library|search|history))/"],
    allow: [String.raw`/history/HistoryTimeline\.tsx$`],
    message:
      "A heading over rows is listHeading, over cards cardsHeading (chrome/Chrome): one space",
    bad: {
      file: `${R}components/library/ArtistPage.tsx`,
      code: "const h = <div className='microlabel pb-0.5 px-1 pt-2' />;",
    },
  },
  {
    // the app's one text field: its look written out at nine fields was nine places to change it
    id: "field-one-look",
    selector: "JSXOpeningElement[name.name='input'] Literal[value=/\\bfocus:ring-edge2\\b/]",
    files: ["^src/renderer/"],
    allow: [String.raw`/controls/Field\.tsx$`, String.raw`/screens/DeviceScreen\.tsx$`],
    message: "A text field is controls/Field, its look in one place",
    bad: {
      file: `${R}components/library/LibraryMenus.tsx`,
      code: "const f = <input className='bg-bg rounded-lg ring-1 ring-edge focus:ring-edge2' />;",
    },
  },
  {
    id: "sleep-durations",
    was: "S21",
    selector:
      "ObjectExpression:has(> Property[key.name='minutes'][value.value=15]):has(> Property[key.name='label'][value.value='15 min'])",
    files: ["^src/"],
    allow: ["^src/shared/model/schedules\\.ts$"],
    message: "The sleep durations are defined once, in shared/model (SLEEP_DURATIONS)",
    bad: {
      file: `${R}components/device/DeviceControls.tsx`,
      code: "const d = [{ minutes: 15, label: '15 min' }];",
    },
  },
  {
    id: "user-agent",
    was: "S21",
    selector: String.raw`TemplateElement[value.raw=/TastyTunes\/$/]`,
    files: ["^src/main/"],
    allow: ["^src/main/netlog\\.ts$"],
    message: "The User-Agent is built once, in netlog (USER_AGENT)",
    bad: { file: "src/main/lookups/lyrics.ts", code: "const ua = `TastyTunes/${version}`;" },
  },
  {
    id: "radio-debounce",
    was: "S21",
    selector: "VariableDeclarator[id.name=/DEBOUNCE_MS$/][init.value=350]",
    files: [`^${R}`],
    allow: ["lib/radio\\.ts$"],
    message: "The radio search debounce is RADIO_DEBOUNCE_MS in lib/radio",
    bad: { file: `${R}screens/RadioScreen.tsx`, code: "const RADIO_DEBOUNCE_MS = 350;" },
  },
  {
    id: "signal-colour",
    was: "S25",
    selector:
      ":matches(CallExpression[callee.name='signalGlow'], MemberExpression[object.name='SIGNAL_COLORS'][computed=true])",
    files: [`^${R}`],
    allow: ["device/SignalLamp\\.tsx$", "lib/format\\.ts$"],
    message: "Only SignalLamp paints a signal colour (SignalDot pairs each with a shape)",
    bad: { file: `${R}screens/NowPlayingScreen.tsx`, code: "const g = signalGlow('hires');" },
  },
  {
    id: "card-shell",
    was: "S36",
    selector: `:matches(${strings(String.raw`/bg-raised\/70 ring-1 ring-(edge|gold\/25)/`)}, ${strings(String.raw`/overflow-hidden bg-panel\/70 flex/`)})`,
    files: [
      "library/LibraryCards\\.tsx$",
      "screens/LibraryScreen\\.tsx$",
      "screens/PresetsScreen\\.tsx$",
      "screens/QueueScreen\\.tsx$",
    ],
    message:
      "A media card's shell is bg-raised/50 and its well a veil lift, never /70 or a panel hole",
    bad: {
      file: `${R}screens/QueueScreen.tsx`,
      code: "const x = <div className='bg-raised/70 ring-1 ring-edge' />;",
    },
  },
  {
    id: "retired-names",
    was: "S37, S71, S77",
    selector:
      "Identifier[name=/^(searchBack|SearchBack|searchGoBack|searchFrom|fmtHours|fmtSpan|isDeclined)$/]",
    message:
      "A retired name: the pivot is history now, durations go through fmtDuration, isDeclined became the lookup purpose",
    bad: { file: `${R}screens/SearchScreen.tsx`, code: "const searchBack = 1;" },
  },
  {
    id: "play-pointer",
    was: "S58",
    // optional chaining wraps the member access in a ChainExpression, so both shapes
    selector:
      "LogicalExpression[operator='??']:matches([left.property.name='play_id'], [left.expression.property.name='play_id']):matches([right.property.name='queue_id'], [right.expression.property.name='queue_id'])",
    files: [`^${R}`],
    message:
      "The playing entry's pointer is effectivePlayId (shared/playingEntry), never re-derived",
    bad: {
      file: `${R}screens/QueueScreen.tsx`,
      code: "const id = queue?.play_id ?? playState?.queue_id;",
    },
  },
  {
    // an album plays from its first track or a track of its own in one place, and a favorite is
    // found by its content in one place: every surface asks those
    id: "album-play-home",
    selector:
      ":matches(Literal[value='PLAY_FROM_HERE'], ImportSpecifier[imported.name='favoriteMatchesNode'])",
    files: ["^src/main/"],
    allow: [
      "/media/(albumPlay|favoriteAct|upnpBrowser)\\.ts$",
      "/servers/demoStreamer\\.ts$",
      "\\.test\\.ts$",
    ],
    message: "Play an album through media/albumPlay, and find a favorite through media/favoriteAct",
    bad: {
      file: "src/main/app/display.ts",
      code: "void deviceManager.queueAdd(udn, id, 'PLAY_FROM_HERE', first.id);",
    },
  },
  {
    id: "tt-wrapper",
    was: "S77",
    selector: `:matches(MemberExpression[property.name=/^(mediaQueueAdd|mediaAlbumPlay|favoriteAct)$/]:matches([object.name='raw'], [object.property.name='tastytunes']), Property[key.name='id'] > MemberExpression[property.name='parentId'], CallExpression[callee.property.name=/^media(QueueAdd|AlbumPlay)$/] MemberExpression[property.name='parentId'])`,
    files: [`^${R}`],
    allow: ["/api\\.ts$"],
    message: "Queue writes go through the tt wrapper, and never queue a parentId",
    bad: {
      file: `${R}screens/LibraryScreen.tsx`,
      code: "void window.tastytunes.mediaAlbumPlay(x);",
    },
  },
  {
    id: "dev-overrides",
    selector:
      "MemberExpression[object.object.name='process'][object.property.name='env']:matches([property.value=/^(ELECTRON_RENDERER_URL|TASTYTUNES_(LB_URL|FANART_URL|SECRETS_PLAIN|UPDATE_FEED))$/], [property.name=/^(ELECTRON_RENDERER_URL|TASTYTUNES_(LB_URL|FANART_URL|SECRETS_PLAIN|UPDATE_FEED))$/])",
    files: ["^src/main/"],
    allow: ["^src/main/app/devOverride\\.ts$"],
    message:
      "The overrides that could redirect a window, a token, a secret's encryption or the update feed are read through app/devOverride, which an installed build ignores",
    bad: {
      file: "src/main/lookups/scrobbler.ts",
      code: "const u = process.env['TASTYTUNES_LB_URL'];",
    },
  },
  {
    id: "void-command",
    was: "S96",
    selector:
      "UnaryExpression[operator='void'] > CallExpression:matches([callee.name='command'], [callee.property.name='command'])",
    files: ["^src/main/"],
    message: "A command's rejection is caught (DeviceManager.fire), never discarded with void",
    bad: { file: "src/main/app/tray.ts", code: "void dm.command({ type: 'pause' });" },
  },
  {
    id: "ipc-guard",
    was: "S99",
    selector: "MemberExpression[object.name='ipcMain'][property.name=/^(handle|on)$/]",
    files: ["^src/main/"],
    allow: ["^src/main/app/guard\\.ts$"],
    message: "IPC handlers register through app/guard (the sender check), never ipcMain directly",
    bad: { file: "src/main/index.ts", code: "ipcMain.handle('x', () => 1);" },
  },
  {
    id: "dnd-accessibility",
    was: "S105",
    selector:
      "JSXOpeningElement[name.name='DndContext']:not(:has(JSXAttribute[name.name='accessibility'] Identifier[name='DND_ACCESSIBILITY']))",
    files: [`^${R}`],
    message:
      "Every DndContext passes accessibility={DND_ACCESSIBILITY} (its screen-reader text in the body)",
    bad: {
      file: `${R}screens/QueueScreen.tsx`,
      code: "const x = <DndContext sensors={s}>{c}</DndContext>;",
    },
  },
  {
    id: "no-vendor-key",
    was: "S13",
    selector: `:matches(${strings("/asset/i")}, Identifier[name=/asset/i])`,
    files: ["^src/main/media/mediaIndex\\.ts$", "^src/main/media/reconcile\\.ts$"],
    message: "Server rules key on the shape of the data, never a vendor name",
    bad: { file: "src/main/media/reconcile.ts", code: "const v = name === 'Asset';" },
  },
  {
    id: "order-tracks",
    was: "S13",
    selector: "CallExpression[callee.property.name='sort'][arguments.0.name='compareTrackOrder']",
    allow: ["^src/shared/model"],
    message:
      "Album track order goes through orderTracks (it sorts only when disc and position are unique)",
    bad: { file: `${R}screens/LibraryScreen.tsx`, code: "tracks.sort(compareTrackOrder);" },
  },
  {
    id: "toast-in",
    was: "S45",
    selector: strings(String.raw`/\btoast-in\b/`),
    files: [`^${R}`],
    allow: ["^src/renderer/src/App\\.tsx$", "controls/SelectionBar\\.tsx$"],
    message: "The toast-in animation belongs to the toast host and the selection bar",
    bad: { file: `${R}screens/QueueScreen.tsx`, code: "const x = <div className='toast-in' />;" },
  },
  {
    id: "select-all",
    was: "S45",
    selector:
      "BinaryExpression[operator='==='][left.callee.property.name='toLowerCase'][right.value='a']",
    files: [`^${R}`],
    allow: ["library/useRowSelection\\.ts$"],
    message: "Select all (⌘A) has one home, useRowSelection",
    bad: {
      file: `${R}components/queue/useQueueSelection.ts`,
      code: "if (e.key.toLowerCase() === 'a') selectAll();",
    },
  },
  {
    id: "counts",
    was: "S54",
    selector: "CallExpression[callee.property.name='toLocaleString'][arguments.length=0]",
    files: [`^${R}`],
    allow: ["lib/format\\.ts$"],
    message: "Counts print through fmtCount, never a hand-rolled toLocaleString()",
    bad: {
      file: `${R}components/settings/HistorySection.tsx`,
      code: "const s = n.toLocaleString();",
    },
  },
  {
    id: "known-drs",
    was: "S62",
    selector:
      ":matches(CallExpression[callee.property.name=/^audio(Dr|Stats)Many$/], CallExpression[callee.name=/^audio(Dr|Stats)Many$/])",
    files: [`^${R}`],
    allow: ["lib/audioAnalysis\\.ts$", "overlays/MediaInfoModal\\.tsx$"],
    message:
      "Rows and lenses read dynamic range through useKnownDrs, not audioDrMany or audioStatsMany",
    bad: { file: `${R}components/library/lenses/TracksLens.tsx`, code: "void audioDrMany(keys);" },
  },
  {
    id: "media-art-no-best-art",
    was: "S67",
    selector: "CallExpression[callee.name='useBestArt']",
    files: ["media/MediaArt\\.tsx$"],
    message: "MediaArt draws the src it is given; the best art is chosen by its callers",
    bad: { file: `${R}components/media/MediaArt.tsx`, code: "const a = useBestArt(src);" },
  },
  {
    id: "queue-place",
    was: "S103",
    selector: "MemberExpression[property.name='queue_index']",
    files: ["screens/NowPlayingScreen\\.tsx$", "^src/renderer/src/lib/mediaInfo\\.ts$"],
    message: "The place in the queue (or on a disc) comes from queuePlace, its one home",
    bad: { file: `${R}screens/NowPlayingScreen.tsx`, code: "const i = ps.queue_index;" },
  },
  {
    id: "bare-key-accelerator",
    was: "S7",
    selector: "Property[key.name='accelerator'] Literal[value=/^[^+]{1,5}$/]",
    files: ["^src/main/app/menu\\.ts$"],
    message:
      "No bare-key accelerator on a menu item (macOS fires it as well as the renderer's handler)",
    bad: {
      file: "src/main/app/menu.ts",
      code: "const item = { label: 'Display', accelerator: 'F' };",
    },
  },
  {
    id: "notice-dash",
    was: "S76",
    selector: `:matches(CallExpression[callee.name=/^show(Notice|Toast|News|Outcome)$/], CallExpression[callee.property.name=/^show(Notice|Toast|News)$/], NewExpression[callee.name='Notification']) ${strings("/—/")}`,
    message: "No em dash in a notice, toast or notification",
    bad: { file: `${R}App.tsx`, code: "showToast({ text: 'Saved — done' });" },
  },
  {
    id: "history-copy-dash",
    was: "S69, S70, S71, S72, S73",
    selector: strings("/—/"),
    files: [
      "history/HistoryTimeline\\.tsx$",
      "history/HistoryStats\\.tsx$",
      "controls/PickerPill\\.tsx$",
      "^src/shared/historyStats\\.ts$",
      "^src/renderer/src/lib/historyStats\\.ts$",
      "lib/historyStreamers\\.ts$",
    ],
    message: "No em dash in the History views' copy",
    bad: {
      file: `${R}components/history/HistoryStats.tsx`,
      code: "const x = <p>Plays — this week</p>;",
    },
  },
  {
    id: "fact-dot",
    was: "none (0.19.0: lines in the text face wrote their own dot, plain spaces around it)",
    selector: strings("/ · /"),
    files: [`^${R}`, "^src/main/app/"],
    // the scenes with a readout of their own draw two spaces a side; the shortcut's line is a
    // list of names in one sentence
    allow: [
      "components/display/scenes/panel\\.ts$",
      "components/display/scenes/terminal\\.ts$",
      "components/overlays/ShortcutsOverlay\\.tsx$",
    ],
    message:
      "The dot between facts is FACT_SEP, or MONO_SEP in the monospace face (lib/mediaFacts, defined in shared/model)",
    bad: {
      file: `${R}components/liner/BandChart.tsx`,
      code: "const line = [a, b].filter(Boolean).join(' · ');",
    },
  },
  {
    id: "and-list",
    was: "none (0.19.0: nine lines joined names with commas and an and by hand)",
    selector:
      "TemplateLiteral > CallExpression[callee.property.name='join'][callee.object.callee.property.name='slice'][arguments.0.value=', ']",
    files: ["^src/"],
    allow: ["^src/shared/listed\\.ts$"],
    message: 'Names as a list in words ("A, B and C") are listed, one home (shared/listed)',
    bad: {
      file: `${R}lib/releaseFacts.ts`,
      code: "const line = `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;",
    },
  },
  {
    id: "queue-source",
    was: "none (0.11.0 sweep: eight surfaces derived it by hand from zoneState and nowPlaying)",
    selector:
      "BinaryExpression[operator='==='][left.callee.name='activeSourceId'][right.value='MEDIA_PLAYER']",
    files: [`^${R}`],
    allow: ["hooks/useQueueSourceActive\\.ts$"],
    message:
      "Whether the queue is the audible source is useQueueSourceActive (a boolean selector: no re-render on every zone push)",
    bad: {
      file: `${R}screens/QueueScreen.tsx`,
      code: "const audible = activeSourceId(zoneState, nowPlaying) === 'MEDIA_PLAYER';",
    },
  },
  {
    id: "hand-rolled-cap",
    was: "none (0.11.0 sweep: five module caches capped themselves by hand, first in first out)",
    selector:
      "MemberExpression[property.name='value'][object.callee.property.name='next'][object.callee.object.callee.property.name='keys']",
    files: [`^${R}`],
    allow: ["lib/lru\\.ts$"],
    message:
      "A bounded module cache is an Lru (lib/lru), never a Map that evicts its own oldest key",
    bad: {
      file: `${R}hooks/useArtAccent.ts`,
      code: "if (cache.size > 80) cache.delete(cache.keys().next().value as string);",
    },
  },
  {
    id: "focus-reveal",
    was: "none (0.11.0: Chromium's focus-visible lights after any key, so a reveal on it showed after a click and a hotkey)",
    selector: strings("/focus-visible:/"),
    files: [`^${R}`],
    message:
      "A reveal on keyboard focus is focus-kbd: (it waits for Tab, lib/inputModality), never focus-visible:",
    bad: {
      file: `${R}components/media/RowAction.tsx`,
      code: "const c = 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100';",
    },
  },
  {
    id: "settings-pointer",
    was: "S93",
    selector: strings("/Settings →/"),
    message: "A Settings pointer reads Settings › Tab, never an arrow",
    bad: { file: `${R}screens/RadioScreen.tsx`, code: "const s = 'Settings → Connections';" },
  },
  {
    id: "window-keydown",
    was: "none (0.12.0: the Library's Backspace and the Queue's Delete acted behind the Info window)",
    selector:
      "CallExpression[callee.object.name='window'][callee.property.name='addEventListener'][arguments.0.value='keydown']",
    files: [`^${R}`],
    allow: [
      "lib/keyboardOwner\\.ts$",
      "hooks/useShortcuts\\.ts$",
      "hooks/usePopover\\.ts$",
      "hooks/useNavDrag\\.tsx$",
      "components/controls/Slider\\.tsx$",
      "components/device/ToneEq\\.tsx$",
    ],
    message:
      "A screen hears keys through onScreenKey (lib/keyboardOwner), quiet while a modal has the keyboard",
    bad: {
      file: `${R}screens/QueueScreen.tsx`,
      code: "window.addEventListener('keydown', onKey);",
    },
  },
  {
    id: "scroll-into-view",
    was: "none (a prose rule banned it; HistoryTimeline's month rail still called it, found 2026-10-13)",
    selector: "CallExpression[callee.property.name='scrollIntoView']",
    files: [`^${R}`],
    message:
      "scrollIntoView scrolls every scrollable ancestor, the window too: use lib/scroll's container-scoped helpers",
    bad: {
      file: `${R}components/history/HistoryTimeline.tsx`,
      code: "el.scrollIntoView({ block: 'start' });",
    },
  },
  {
    id: "url-scheme-registration",
    was: "none (0.12.0, the URL scheme: a dev run registering Electron.app would take tastytunes:// from the installed app)",
    selector:
      "CallExpression[callee.property.name=/^(setAsDefaultProtocolClient|removeAsDefaultProtocolClient)$/]",
    allow: ["^src/main/app/urlActions\\.ts$"],
    message:
      "The tastytunes:// scheme is registered only in app/urlActions, and only by a packaged build",
    bad: { file: "src/main/index.ts", code: 'app.setAsDefaultProtocolClient("tastytunes");' },
  },
  {
    id: "hover-reveal-keyboard",
    was: "none (0.13.0 round 4, the accessibility second layer: two dozen controls were hidden from the keyboard)",
    // a class string that reveals on a group's hover (or hides on it) with no keyboard twin (one
    // with focus-visible: is focus-reveal's to report)
    selector: String.raw`:matches(Literal[value=/group-hover(\/[a-z]+)?:opacity-(0|100)(?![\w-])/]:not([value=/((group|focus)-kbd|focus-visible):opacity-/]), TemplateElement[value.raw=/group-hover(\/[a-z]+)?:opacity-(0|100)(?![\w-])/]:not([value.raw=/((group|focus)-kbd|focus-visible):opacity-/]))`,
    files: [`^${R}`],
    message:
      "What a hover reveals, keyboard focus reveals too: add group-kbd: (focus anywhere in the group) or focus-kbd: (the control itself)",
    bad: {
      file: `${R}components/media/RowHeart.tsx`,
      code: 'const c = "opacity-0 group-hover:opacity-100";',
    },
  },
  {
    id: "menu-anchor",
    was: "none (0.13.0, after round 4: a Queue row's ⋯ pressed from the keyboard opened its menu in the window's top-left corner)",
    // a point read straight off the pointer, { x: e.clientX, y: e.clientY }: a menu's comes from
    // menuAt, which places a key press's under its control (it has no pointer: 0, 0). A hover
    // (RowAction) and the drags follow the pointer itself, and keep it.
    selector:
      "ObjectExpression:has(Property[key.name='x'] > MemberExpression[property.name='clientX']):has(Property[key.name='y'] > MemberExpression[property.name='clientY'])",
    files: [`^${R}`],
    allow: [
      "lib/menuAt\\.ts$",
      "media/RowAction\\.tsx$",
      "queue/useQueueDrag\\.ts$",
      "hooks/useNavDrag\\.tsx$",
    ],
    message:
      "A menu's point comes from menuAt(e) (lib/menuAt): a key press has no pointer, and a menu placed at it opens in the window's corner",
    bad: {
      file: `${R}screens/QueueScreen.tsx`,
      code: "const at = { x: e.clientX, y: e.clientY };",
    },
  },
  {
    id: "lens-card-grid",
    was: "none (0.13.0 round 12: the Artists lens took cards, and the Albums lens's grid moved into useCardGrid rather than gaining a copy)",
    // a lens's card grid measures its width, counts its columns and windows its rows in one place,
    // and is drawn in one (a second screen's Library with them)
    selector:
      ":matches(NewExpression[callee.name='ResizeObserver'], Property[key.name='gridTemplateColumns'])",
    files: [`^${R}components/library/lenses/`, `^${R}display/PageLibrary\\.tsx$`],
    allow: ["lenses/(useCardGrid\\.ts|CardGrid\\.tsx)$"],
    message:
      "A lens's card grid is laid out by useCardGrid and drawn by CardGrid (lenses/): its width, columns, windowing, spot and rows have one home",
    bad: {
      file: `${R}components/library/lenses/ArtistCards.tsx`,
      code: "const ro = new ResizeObserver(() => {});",
    },
  },
  {
    id: "one-picture-chooser",
    was: "none (0.13.0-rc.3: Choose a picture joined every artist's menu, and the artist page's own chooser became the app's one)",
    // a surface opens the chooser through the store (mediaMenus artistPictureItems); App mounts
    // the host, which alone mounts the dialog
    selector: "JSXOpeningElement[name.name='ArtistPictureDialog']",
    files: [`^${R}`],
    allow: ["components/library/ArtistPictureDialog\\.tsx$"],
    message:
      "The picture chooser is mounted once (ArtistPictureHost); a surface opens it with artistPictureItems or setPictureChooser",
    bad: {
      file: `${R}components/library/ArtistHeader.tsx`,
      code: "const x = <ArtistPictureDialog name={n} open={o} onClose={c} covers={[]} current={null} />;",
    },
  },
  {
    id: "kept-art-one-check",
    was: "none (0.18.0: an artist logo's larger copy became a picture the app keeps beside a chosen picture's copy, and the places that knew only the chosen kind took isKeptArt)",
    // a picture the app keeps on disk is told by its address in one check and read by one reader;
    // only the homes of its kinds look at a prefix themselves
    selector:
      "CallExpression[callee.property.name='startsWith'][arguments.0.name=/^(PICKED_ART|LOGO_ART)$/]",
    allow: [
      "^src/shared/artUrl\\.ts$",
      "^src/main/lookups/keptArt\\.ts$",
      "^src/main/lookups/artistLogo\\.ts$",
      "^src/main/data/artistChoices\\.ts$",
    ],
    message:
      "A picture the app keeps is told by isKeptArt (shared/artUrl) and read by readKeptArt (lookups/keptArt), so a new kind is added once",
    bad: {
      file: "src/main/servers/displayServer.ts",
      code: "const kept = v.startsWith(PICKED_ART);",
    },
  },
  {
    id: "card-badge",
    was: "none (0.13.0-rc.4: the album chip's tip arrived, and its three hand-written copies became CardBadge)",
    // a set's volume count or which copy an album is, at the end of its line
    selector: "JSXAttribute[name.name='data-card-badge']",
    files: [`^${R}`],
    allow: ["components/library/LibraryCards\\.tsx$"],
    message:
      "An album's chip at the end of its line is CardBadge (LibraryCards): one look, and its tip",
    bad: {
      file: `${R}components/library/lenses/ArtistsLens.tsx`,
      code: "const x = <span data-card-badge={badge}>{badge}</span>;",
    },
  },
  {
    id: "card-chip",
    was: "none (0.13.0-rc.3: the cards' square chips, in three sizes across nine hand-written copies, became one round chip)",
    // the cards' chips' surface, as it was spelled in every copy
    selector: strings(String.raw`/bg-panel\/80 ring-1/`),
    files: [`^${R}`],
    allow: ["components/chrome/Chrome\\.tsx$"],
    message:
      "A chip on a card's picture is cardChip (chrome/Chrome): one round chip, one size, in one place",
    bad: {
      file: `${R}components/library/LibraryCards.tsx`,
      code: 'const c = "absolute top-1.5 left-1.5 h-7 w-7 rounded-lg bg-panel/80 ring-1 ring-edge";',
    },
  },
  {
    id: "name-key",
    was: "none (0.15.0, the hygiene pass: 81 name keys were hand-rolled in 42 files, none normalizing Unicode)",
    // a string trimmed and lowercased in one chain, either order (optional links included)
    selector:
      "CallExpression[callee.property.name='toLowerCase'][callee.object.callee.property.name='trim'], CallExpression[callee.property.name='trim'][callee.object.callee.property.name='toLowerCase']",
    files: ["^src/"],
    allow: ["^src/shared/keys\\.ts$", "\\.test\\.tsx?$"],
    message:
      "Two names are compared by nameKey() (shared/keys: trimmed, lowercased and NFC), a Content-Type by mediaType(), never by a hand-rolled trim().toLowerCase()",
    bad: { file: "src/main/lookups/commons.ts", code: "const key = artist.trim().toLowerCase();" },
  },
  {
    id: "analysis-currency",
    was: "S68 (a stored analysis re-measures once when a measurement predates it: respelled twice, then the rule moved to shared for the export, so converted)",
    // a measurement's field compared with undefined: "this analysis predates it"
    selector:
      "BinaryExpression[operator=/^[!=]==?$/][left.type='MemberExpression'][left.property.name=/^(loudHist|strip|onsets|features)$/][right.type='Identifier'][right.name='undefined']",
    files: ["^src/"],
    allow: ["^src/shared/model/audio\\.ts$", "\\.test\\.tsx?$"],
    message:
      "Whether a stored analysis is current is shared/model's analysisOutdated (the window and the export read the one rule), never a field checked for undefined",
    bad: {
      file: `${R}components/media/waveformAnalysis.ts`,
      code: "const old = (st: { strip?: unknown }): boolean => st.strip === undefined;",
    },
  },
  {
    id: "card-hover",
    was: "none (0.15.0, the hygiene pass: a card's hover was written out in six places and its motion in two homes)",
    // the card's grow, as the hover or as its held look
    selector: strings(String.raw`/motion-safe:(hover:)?scale-\[1\.04\]/`),
    files: [`^${R}`],
    allow: ["lib/cardHover\\.ts$"],
    message:
      "A card's hover is lib/cardHover's (CARD_HOVER, CARD_HELD, and its motion as CARD_TRANSITION or CARD_MOTION), never spelled out",
    bad: {
      file: `${R}components/library/LibraryCards.tsx`,
      code: 'const c = "group relative hover:z-10 motion-safe:hover:scale-[1.04]";',
    },
  },
  {
    id: "chrome-ground",
    was: "none (0.15.0, the hygiene pass: the navigation panel and the playback bar each spelled their ground, and had drifted apart in dark)",
    // the chrome's light-mode panel tint
    selector: strings(String.raw`/light:bg-panel\//`),
    files: [`^${R}`],
    allow: ["hooks/useChromeGround\\.ts$"],
    message:
      "The chrome's ground is useChromeGround's (clear under the wash, dark on the window's own ground, the panel tint in light only)",
    bad: { file: `${R}components/Nav.tsx`, code: 'const c = "light:bg-panel/60";' },
  },
  {
    id: "artist-lead",
    was: "none (0.19.0: an artist's name led to an empty Library page from the history, a row or Now Playing, Liner Notes alone checking the library first)",
    // the store's own opener, called past lib/openArtist
    selector:
      "CallExpression[callee.type='MemberExpression'][callee.property.name='openArtistInLibrary']",
    files: ["^src/renderer/"],
    allow: ["lib/openArtist\\.ts$", "\\.test\\.ts$"],
    message:
      "An artist's name is followed through lib/openArtist, which leads to their Library page where the library has them and to their Liner Notes where it doesn't",
    bad: {
      file: "src/renderer/src/components/media/NameLine.tsx",
      code: "useStore.getState().openArtistInLibrary(name);",
    },
  },
  {
    id: "queue-add-wakes",
    was: "none (0.15.0, the hygiene pass: an agent's resume_playback queued without waking the streamer, a step every caller had to remember)",
    // the media browser's queue write, called bare
    selector: "CallExpression[callee.type='Identifier'][callee.name='queueAdd']",
    files: ["^src/main/"],
    // an agent's connection to another streamer (0.16.0) is the device layer too, and wakes first
    allow: ["device/(deviceManager|queueOps|remoteStreamer)\\.ts$", "\\.test\\.ts$"],
    message:
      "Queue writes go through DeviceManager.queueAdd (or RemoteStreamer.queueAdd for an agent's other streamer), which wakes the streamer first; the media browser's queueAdd is the device layer's alone",
    bad: {
      file: "src/main/servers/mcp/editTools.ts",
      code: 'await queueAdd(host, udn, id, "PLAY_NOW");',
    },
  },
  {
    id: "one-command-path",
    was: "RemoteStreamer.command (0.16.0, an agent's connection to another streamer) repeated DeviceManager.command's rules and lost two of them: the fade take-over and the wait for the socket after a wake",
    // a streamer command built into frames outside the one command path
    selector: "CallExpression[callee.type='Identifier'][callee.name='commandFrames']",
    files: ["^src/main/"],
    allow: ["device/commandPath\\.ts$", "\\.test\\.ts$"],
    message:
      "Streamer commands go through device/commandPath's sendCommand (the fade take-over, the open socket, the wake and the wait after it, the volume limit), which every connection calls; commandFrames is its alone",
    bad: {
      file: "src/main/device/remoteStreamer.ts",
      code: "const frames = commandFrames(cmd, state);",
    },
  },
  {
    id: "export-writes",
    was: "none (0.17.0, export for an agent: a tool that writes where it is told is a hole, so an agent's writes have one home that keeps them inside the folder the owner chose)",
    // a file-writing function of fs, or the whole module, imported where an agent's request runs
    selector: String.raw`ImportDeclaration[source.value=/^(node:)?fs(\/promises)?$/] :matches(ImportSpecifier[imported.name=/^(writeFile|writeFileSync|appendFile|appendFileSync|createWriteStream|open|openSync|mkdir|mkdirSync|mkdtemp|mkdtempSync|rm|rmSync|rmdir|rmdirSync|unlink|unlinkSync|rename|renameSync|copyFile|copyFileSync|cp|cpSync|symlink|symlinkSync|link|linkSync|truncate|truncateSync|utimes|utimesSync|chmod|chmodSync)$/], ImportNamespaceSpecifier, ImportDefaultSpecifier)`,
    files: ["^src/main/servers/mcp/", "^src/main/export/"],
    // the unit tests make and clear their own temporary folders
    allow: ["^src/main/export/exportFolder\\.ts$", "\\.test\\.ts$"],
    message:
      "The agent tools write files only through export/exportFolder's ExportWriter, which keeps every write inside the export folder the owner chose and holds it to a size cap",
    bad: {
      file: "src/main/servers/mcp/exportTools.ts",
      code: 'import { writeFileSync } from "node:fs";',
    },
  },
  {
    id: "album-identity",
    was: "none (0.18.0: each part of the Liner Notes screen told albums apart in its own way, mostly by title, so an album showed the facts of another of its name)",
    // an album's copy key read off a copy found, to keep or compare an answer by
    selector:
      "MemberExpression[property.name='key'][object.type='MemberExpression'][object.property.name='copy'][object.object.type='MemberExpression'][object.object.property.name='album']",
    files: [`^${R}`],
    allow: [`^${R}lib/albumIdentity\\.ts$`, "\\.test\\.tsx?$"],
    message:
      "Which album an answer is about is lib/albumIdentity's (copyId, sameCopy, albumIdentity, sameAlbum), never a copy's key read here: two albums of one name, track count and format share it",
    bad: {
      file: `${R}components/liner/useLinerRecord.ts`,
      code: "const key = (copy: { album: { copy?: { key: string } } }): string | null => copy.album.copy?.key ?? null;",
    },
  },
  {
    id: "upnp-shapes",
    was: "none (0.15.0, the hygiene pass: the demo and the tests' fake streamer each kept a copy of the media server's answers, and a live truth reached the second only if someone remembered)",
    // a SOAP envelope, a DIDL-Lite document or a ContentDirectory answer spelled out
    selector: strings(String.raw`/<s:Envelope|<DIDL-Lite|<u:\w+Response/`),
    files: ["^src/main/servers/", "^src/main/media/__fixtures__/"],
    allow: ["^src/main/servers/demo/upnpShapes\\.ts$"],
    message:
      "A media server's answers (the SOAP envelope, DIDL-Lite, the ContentDirectory's responses) come from servers/demo/upnpShapes, shared by the demo and the tests' fake",
    bad: {
      file: "src/main/media/__fixtures__/fakeStreamer.ts",
      code: "const soap = (inner) => `<s:Envelope><s:Body>${inner}</s:Body></s:Envelope>`;",
    },
  },
  {
    id: "undo-step",
    was: "none (0.20.0: hearts, single adds to the queue, renames and a preset's move left no step of undo, so Undo took back the one before them)",
    selector: [
      `CallExpression[callee.property.name=/^(${API.STEPS.join("|")})$/]`,
      `Property[key.name="type"][value.value=/^(${COMMANDS.STEPS.join("|")})$/]`,
      `CallExpression[callee.name=/^save/] > ObjectExpression > Property[key.name=/^(${KEPT_IN_SETTINGS.join("|")})$/]`,
      `CallExpression[callee.property.name="saveSettings"] > ObjectExpression > Property[key.name=/^(${KEPT_IN_SETTINGS.join("|")})$/]`,
    ].join(", "),
    files: [`^${R}`],
    // api.ts is the wrapper every call goes through
    allow: [...HOMES.map((home) => `^${R}lib/${home}\\.ts$`), "/api\\.ts$"],
    message:
      "An edit of something kept goes through its home in lib/ (lint/edits.mjs lists them), which puts it on the undo stack",
    bad: {
      file: "src/renderer/src/screens/PlaylistsScreen.tsx",
      code: "void tt.playlistRename(selected.id, name);",
    },
  },
  {
    id: "gold-roles",
    was: "none (0.16.0: the accent took a color of its own, and a control written in gold would read as playing)",
    // a gold color class, or the gold itself, in a string
    selector: strings(String.raw`/[a-z]-gold|--gold-rgb/`),
    files: [`^${R}`],
    allow: [
      // TastyTunes itself: the wordmarks, the "tt" mark, the update dot and the version chip
      "components/Nav\\.tsx$",
      "chrome/TtMark\\.tsx$",
      "App\\.tsx$",
      "overlays/InfoModal\\.tsx$",
      "screens/SettingsScreen\\.tsx$",
      "settings/UpdatesSection\\.tsx$",
      // what's playing: its rows, tiles and bars, a station tuning in, the connected streamer
      // and the source in use
      "screens/(Queue|History|Playlists|Favorites)Screen\\.tsx$",
      // Liner Notes while it follows the music: its follow mark and the open tab's line
      "screens/LinerNotesScreen\\.tsx$",
      "liner/ContentsTabs\\.tsx$",
      // and the album playing on its timeline
      "liner/BandChart\\.tsx$",
      // an award won, gold as a medal is: the one use that is neither (.badge-gold)
      "liner/AlbumStanding\\.tsx$",
      "queue/DiscQueue\\.tsx$",
      "library/LibraryCards\\.tsx$",
      "lenses/ArtistsLens\\.tsx$",
      // and the playing album's card on a second screen's Library
      "display/PageCard\\.tsx$",
      "media/(MediaRow|MediaTile|StationRow|Eqbars)\\.tsx$",
      "presets/PresetTiles\\.tsx$",
      "playback/TrayPanelTabs\\.tsx$",
      "device/(SourceRow|DeviceSwitcher)\\.tsx$",
      // the words being sung
      "playback/(LyricLine|DisplayMode)\\.tsx$",
      "overlays/LyricsPanel\\.tsx$",
      "liner/TrackLyrics\\.tsx$",
      // drawings: the Library's doors, the waveform, the listening stats, the scenes' palette
      "library/(DoorArt|LibraryRoot)\\.tsx$",
      "media/waveformDraw\\.ts$",
      "history/HistoryStats\\.tsx$",
      "lib/statsCard\\.ts$",
      "display/palette\\.ts$",
      // the playback bar, which belongs to the music (styles.css .music-gold), and the mini player
      // and the tray panel beside it
      "playback/(Transport|PlaybackBar|TrayPanel|VolumeCluster|VolumeDial|MiniPlayer|CurrentLyric)\\.tsx$",
      // a second screen's heart for what plays, and its shuffle and repeat, the bar's own
      "display/Page(Heart|Mode)Disc\\.tsx$",
      // and a second screen's volume ring, the window's arc made large
      "display/VolumeRing\\.tsx$",
      // the fader is the ring's level drawn along a line: the music's, as the ring's arc is
      "display/VolumeFader\\.tsx$",
    ],
    message:
      "Gold is TastyTunes and what's playing; what you click, select or are shown arriving takes the accent (styles.css, two colors, two meanings)",
    bad: {
      file: `${R}components/controls/Switch.tsx`,
      code: 'const c = on ? "bg-gold" : "bg-veil2";',
    },
  },
  {
    id: "color-conversions",
    was: "lib/artAccent and components/display/palette (0.16.0's hygiene: each had its own rgbToHsl and hslToRgb)",
    // a function by either name, declared or assigned, outside lib/color
    selector:
      "FunctionDeclaration[id.name=/^(rgbToHsl|hslToRgb)$/], VariableDeclarator[id.name=/^(rgbToHsl|hslToRgb)$/]",
    files: [`^${R}`],
    allow: ["lib/color\\.ts$"],
    message:
      "Color conversions have one home, lib/color (rgbToHsl, hslToRgb, roundRgb): import them",
    bad: {
      file: `${R}components/display/scenes/tide/colors.ts`,
      code: "function hslToRgb(h, s, l) { return [h, s, l]; }",
    },
  },
  {
    id: "accessibility-never-asks",
    was: "app/mediaKeys (0.16.0-rc.9: the media keys' permission is checked, and Settings opens the pane)",
    // the prompting form shows a system dialog, which no launch (and no test run) may raise
    selector:
      "CallExpression[callee.property.name='isTrustedAccessibilityClient']:not([arguments.0.value=false])",
    message:
      "isTrustedAccessibilityClient only checks (false): asking shows a system dialog; Settings opens the Accessibility pane instead",
    bad: {
      file: "src/main/app/mediaKeys.ts",
      code: "systemPreferences.isTrustedAccessibilityClient(true);",
    },
  },
  {
    id: "edge-tip-start",
    was: "none (0.17.0: an album card's play button, pinned to the card's bottom-left, centered its tip under it, so on a card in the first column the tip ran past the scrollport's left edge and was cut off)",
    // a class string with a tip above or below its control, the control pinned near a left edge,
    // and no tip-start: the centered tip reaches left of the control by half its own width
    selector: strings(
      String.raw`/^(?=.*(?:^|\s)tip-(?:bottom|top)(?:\s|$))(?=.*(?:^|\s)left-(?:0|0\.5|1|1\.5|2|2\.5|3)(?:\s|$))(?!.*(?:^|\s)tip-start(?:\s|$))/`,
    ),
    files: [`^${R}`],
    message:
      "A control pinned near a left edge with its tip above or below takes tip-start, so the tip runs right from the control instead of past the edge (its scrollport would cut it off)",
    bad: {
      file: `${R}components/library/LibraryCards.tsx`,
      code: "const x = <button className='tip-bottom absolute bottom-1.5 left-1.5' />;",
    },
  },
  {
    id: "new-secret-confirmed",
    was: "S106's New token clause (respelled twice: the secrets store, then its error line), converted (0.17.0, with New address joining it)",
    // a new agents' token or a new second-screen address ends every agent's setup or every
    // screen's address at once, with no undo: it is made only from its confirm's onConfirm
    selector:
      "CallExpression[callee.object.name='tt'][callee.property.name=/^(mcpTokenNew|displayNewAddress)$/]:not(Property[key.name='onConfirm'] CallExpression)",
    files: [`^${R}`],
    message:
      "A new agents' token or second-screen address is made only from its confirm (onConfirm): it ends every agent's setup or every screen's address, with no undo (decisions/0011)",
    bad: {
      file: `${R}components/settings/McpSection.tsx`,
      code: "const x = () => void tt.mcpTokenNew();",
    },
  },
  {
    id: "list-screen-icons",
    was: "none (0.17.0: the second screen's list tabs and the menu bar panel each imported the Queue, Presets and Playlists icons, and the panel's No playlists drew the Queue's)",
    // the second screen and the menu bar panel draw the Queue, Presets and Playlists as the app's
    // navigation panel does, from the screen registry, never from an icon import of their own
    selector:
      "ImportDeclaration[source.value='lucide-react'] > ImportSpecifier[imported.name=/^(ListMusic|ListOrdered|Bookmark)$/]",
    files: [`^${R}display/`, "playback/TrayPanel(Tabs)?\\.tsx$"],
    message:
      "The second screen and the menu bar panel take the Queue, Presets and Playlists icons from screenIcon (lib/screens.ts), the app's own",
    bad: {
      file: `${R}display/PageTransport.tsx`,
      code: 'import { ListMusic } from "lucide-react";',
    },
  },
  {
    id: "notes-ask",
    was: "none (0.18.0: the Liner Notes screen shows the notes Now Playing's panel shows, and each asked main its own way)",
    // a track's and an album's notes are asked in one home, components/notes/useNotes, and an
    // artist's in theirs, lib/artistAnswers (read through ArtistAbout's useArtistAbout), so the panel
    // and the screen read one saved answer the same way
    selector:
      "CallExpression[callee.property.name=/^fetch(Track|Album|Artist)Info$/][callee.object.name='tt']",
    files: [`^${R}`],
    allow: ["components/notes/useNotes\\.ts$", "lib/artistAnswers\\.ts$"],
    message:
      "A track's and an album's notes are asked through useTrackNotes and useAlbumNotes (components/notes/useNotes), an artist's through useArtistAbout",
    bad: {
      file: `${R}screens/LinerNotesScreen.tsx`,
      code: "void tt.fetchTrackInfo(q, false);",
    },
  },
  {
    id: "service-asked",
    was: "archive-paused (0.18.0: the Cover Art Archive's refusal read as no picture), widened to every service (0.20.0: five kept no pause when asked to slow down)",
    // a service on the internet is asked under its rules (lookups/askService: its pause, how many
    // at once, how far apart), so one caller's refusal holds them all; the bare fetch is for the
    // local network's, and for a picture by its address (lookups/artFetch, under the same rules)
    selector:
      "CallExpression[callee.name='loggedFetch'][arguments.0.value!=/^(upnp|ssdp|demo|art|media-.+)$/]",
    files: ["^src/main/"],
    allow: ["^src/main/lookups/askService\\.ts$", "^src/main/lookups/audioBlocks\\.ts$"],
    message:
      "A service on the internet is asked through askService (lookups/askService), under its rules, never by a bare loggedFetch",
    bad: {
      file: "src/main/lookups/lyrics.ts",
      code: 'const res = await loggedFetch("lrclib", url, {});',
    },
  },
  {
    id: "store-selector-identity",
    was: "none (0.18.0: the controls bar over the second screen's screens read what plays as deriveNowPlaying's object, a new one each read; zustand 5 compares a selection by identity, so the subscription looped until React gave up, and the screens over the page went blank)",
    // a selection handed back new each read loops the store's subscription: select a value, or
    // several selections, never a fresh object or array (or deriveNowPlaying's whole answer)
    selector:
      "CallExpression[callee.name='useStore'] > ArrowFunctionExpression:matches([body.type='ObjectExpression'], [body.type='ArrayExpression'], [body.type='CallExpression'][body.callee.name='deriveNowPlaying'])",
    files: [`^${R}`],
    message:
      "A store selector hands back a value, never a new object or array each read (zustand 5 compares by identity, and the subscription loops): select its parts one by one",
    bad: {
      file: `${R}display/PageSheetBar.tsx`,
      code: "const now = useStore((s) => deriveNowPlaying(s.playState, s.nowPlaying));",
    },
  },
  {
    id: "page-lift",
    was: "S295's shadow clause (converted at its second break, then broken a third time when Liner Notes' pictures took the Library's lift; deleted for this rule, 0.18.0)",
    // the second screen's Library lifts its covers and pictures by the one home it shares with
    // Liner Notes' pictures (styles.css, page-lift-card), never a shadow of its own
    selector: strings(String.raw`/(^|\s)shadow-\[/`),
    files: [`^${R}display/Page(Library|Card|Releases)\\.tsx$`],
    message:
      "The second screen's Library lifts its pictures by page-lift-card (styles.css), the shadow Liner Notes' pictures share, never a shadow of its own",
    bad: {
      file: `${R}display/PageLibrary.tsx`,
      code: 'const s = "rounded-xl shadow-[0_8px_22px_rgb(0_0_0/0.32)]";',
    },
  },
];
