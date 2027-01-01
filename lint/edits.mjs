// WHAT EVERY COMMAND A WINDOW CAN SEND IS TO UNDO. Undo takes back the last step on its stack, so an
// edit that leaves none there makes it take back the one before, which nobody asked for. So a command
// is one of these, and a new one fails edits.test.mjs until it is put among them:
//
//   STEPS    an edit of something kept: sent only from its home in lib/, which leaves its step of undo
//            (the lint rule undo-step), and tested there
//   ASKED    it can't be put back, or it takes a whole collection: it asks first
//   NO_EDIT  it plays, reads, opens or looks something up, or is a setting changed back where it was
const words = (s) => s.trim().split(/\s+/);

/** The calls on the window's api (shared/ipc IPC). */
export const API = {
  STEPS: words(`
    favoriteAdd favoriteRemove favoriteAct mediaQueueAdd queueRestore
    playlistCreate playlistRename playlistDelete playlistRestore playlistSetItems playlistAppend
    setArtistChoice takeArtistChoiceBack chooseAlbumRelease clearRecents recentsRestore`),
  // a preset saved over another asks in its picker; a playlist or an album played replaces the queue,
  // as Play does everywhere
  ASKED: words(`
    listeningClear backupRestore mediaPresetSave mediaIndexRemove
    displayNewAddress mcpTokenNew`),
  NO_EDIT: words(`
    getSnapshot connect disconnect discover demoStart command openExternal localNetworkPrivacy
    reportRenderError getSettings setSettings getLoginItem setLoginItem revealLogFile diagnosticsText
    getMediaKeys openAccessibilitySettings getDisplayStatus getDisplayScreens displayScreenAllow displayScreenRemove
    getExportFolder chooseExportFolder revealExportFolder secretsStatus keysSaved setLbToken lbValidate
    lbEmailNeeded mcpTokenReveal setFanartKey setDiscogsToken updateDownload updateInstall
    updateCheckNow toggleMini showMain showLyrics setSleep scheduleRunMissed scheduleDismissMissed
    streamerPresets undoLabelSet diagnosticsWatch displayModeReport push
    albumArt albumArtHeld radioCover fetchArt embeddedArt fetchLyrics artistFanart artistLogo
    fetchArtistInfo artistPictures artistFacts artistChoices artistImages artistCommons
    pickArtistPictureFile fetchAlbumInfo fetchTrackInfo albumRelease albumReleaseChoices albumRecord
    discogsPressing albumCredits albumPlaces albumSingles albumVersions artistInfluences soundsLike
    libraryGenres     albumOfGroup streamingPlaces artistAlbums newReleases popularReleases albumKinds artistWorkedWith artistAppearsOn similarArtists
    artistTopSongs artistReleases memberBands songCovers creditArtist libraryArtistIs albumsOfPeople
    trackLineage pictureCredit artistBackdrop albumDiscArt fetchDiscTracks
    expTrackAudio audioStreamOpen audioStreamRead audioStreamClose audioAnalysisGet audioAnalysisPut
    analyzingAlbums albumDrMap albumDrPut audioDrMany audioStatsMany audioLoudMany libraryArtByKeys
    getRecents recentCover playlistActivate playlistActivateCancel
    listeningStats listeningExport listeningYears listeningStreamers listeningYear playStats
    backupSave backupOpen statsCardSave
    lookupCacheStats clearLookupCaches artThumbsStats clearArtThumbs
    mediaServers mediaBrowse mediaSearch mediaSearchAll mediaIndexPools mediaAlbumPlay presetLastAlbum
    contentResolve mediaNodeInfo mediaIndexRebuild setRecentlyAddedList recentListCandidates
    radioSearch radioTop radioByTags`),
};

/** What is sent to the streamer (shared/ipc StreamerCommand). */
export const COMMANDS = {
  STEPS: words("queueDelete queueMove presetMove presetRename"),
  ASKED: words("queueClear presetDelete zoneSavePreset queueSavePreset"),
  NO_EDIT: words(`
    play pause stop togglePlayback nextTrack previousTrack seek playQueueId setRepeat setShuffle
    recallPreset power resumeHeld setMute setSource setVolumeStep setVolumePercent volumeStepChange
    streamRadio setUserEq setEqBandGain setEqBands setTiltEq setTiltIntensity setBalance setBrightness
    setStandbyMode setAutoPowerDown`),
};

/** The lists of small things kept among the settings, each edited as the others are. */
export const KEPT_IN_SETTINGS = words("eqPresets schedules knownDevices");

/** Where the edits are made, each with its step (lib/undoStep, or the store's own pushUndo). */
export const HOMES = words(`
  favorites playlists queueEdits presetEdits eqPresets schedules devices albumRelease artistPictures
  recents`);
