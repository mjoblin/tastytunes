/**
 * WHETHER THIS IS THE PAGE A SCREEN ON THE NETWORK OPENS (display/page), not the app's window: the
 * page marks its document so before its first render (0.17.0). One home for the question: Display
 * mode leaves the window's corner controls out there, and the Liner Notes screen (0.18.0, step 6)
 * leaves out what would act on the app (play, the heart, a playlist, a preset, the release chooser,
 * the Library's pages), a second screen only looking (decision 0018).
 */
export const onDisplayPage = (): boolean =>
  typeof document !== "undefined" && document.documentElement.classList.contains("display-page");
