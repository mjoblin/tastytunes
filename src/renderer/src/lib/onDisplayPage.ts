/**
 * WHETHER THIS IS THE PAGE A SCREEN ON THE NETWORK OPENS (display/page), not the app's window: the
 * page marks its document so before its first render (0.17.0). One home for the question: Display
 * mode leaves the window's corner controls out there, and the Liner Notes screen (0.18.0, step 6)
 * leaves out what would act on the app (play, a playlist, a preset, the release chooser, the
 * Library's pages): a second screen plays, steers and gives hearts through its own controls, where
 * the app lets it (decision 0018).
 * How large a thing is drawn there is the other question, touchSized.
 */
export const onDisplayPage = (): boolean =>
  typeof document !== "undefined" && document.documentElement.classList.contains("display-page");

/**
 * WHETHER A SURFACE IS SIZED FOR A FINGER AND FOR READING FROM FURTHER AWAY: its marks, rows, text
 * and gutters. True on a second screen's page and nowhere else today, but asked by its own name, so
 * a reader can tell what is left out there (onDisplayPage) from what is only larger.
 */
export const touchSized = (): boolean => onDisplayPage();
