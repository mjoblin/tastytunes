import { useCallback, useState } from "react";
import { openOnOutNow } from "@/lib/newReleases";
import { useStore } from "@/store";
import { isPageSheet, layerAfter, type PageLayer, type PageLayers, type PageSheet } from "./layers";

/** What is open over the page, kept (display/layers): the layer here, the screen in the store. */
export function usePageLayers(): PageLayers {
  const [layer, setLayerState] = useState<PageLayer | null>(null);
  const sheet = useStore((s) => (isPageSheet(s.screen) ? s.screen : null));
  const setLayer = useCallback((which: PageLayer, open: boolean): void => {
    setLayerState((was) => layerAfter(was, which, open));
  }, []);
  const closeLayers = useCallback((): void => setLayerState(null), []);
  const openSheet = useCallback((s: PageSheet): void => {
    // the Library's New releases, where it was left on them, opens on what is out
    if (s === "library") openOnOutNow();
    useStore.getState().setScreen(s);
    setLayerState(null);
  }, []);
  const closeSheet = useCallback((): void => useStore.getState().setScreen("now-playing"), []);
  const closeAll = useCallback((): void => {
    setLayerState(null);
    if (useStore.getState().screen !== "now-playing") useStore.getState().setScreen("now-playing");
  }, []);
  return {
    layer,
    sheet,
    any: layer != null || sheet != null,
    arrowsFree: sheet == null && (layer == null || layer === "panel"),
    setLayer,
    closeLayers,
    openSheet,
    closeSheet,
    closeAll,
  };
}
