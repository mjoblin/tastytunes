import { useState } from "react";
import { ChevronLeft, ChevronRight, Maximize2, Settings2 } from "lucide-react";
import { useStore } from "@/store";
import { LinerHint } from "./LinerHint";
import { useKeySaved } from "./useKeySaved";
import { onDisplayPage } from "@/lib/onDisplayPage";
import { HeaderChip } from "@/components/chrome/Chrome";
import { PopoverCard } from "@/components/chrome/Overlay";
import { SyncRow } from "@/components/display/ScenePicker";
import { SceneCanvas } from "@/components/display/SceneCanvas";
import { useSceneFeed } from "@/components/display/feed";

/**
 * THE GALLERY TAB (0.18.0, Liner Notes step 5): the Gallery scene in the window, the same drawing
 * full-screen display mode shows, with the previous and next moment by hand and a Full screen
 * button that opens display mode on it (the way display mode gets found). A gear on the picture
 * (0.18.0, the architecture calls) opens display mode's own look settings (the finish and its
 * flicker, what the corners show, the drops, the sync), shared with it, so Full screen looks
 * as set here.
 */
export function GalleryTab(): React.JSX.Element {
  const feed = useSceneFeed(true, true);
  const saveSettings = useStore((s) => s.saveSettings);
  const setDisplayMode = useStore((s) => s.setDisplayMode);
  const round = "grid h-9 w-9 place-items-center motion-safe:active:scale-90";
  const [lookAt, setLookAt] = useState<{ x: number; y: number } | null>(null);
  const page = onDisplayPage();
  const notesOn = useStore((s) => s.settings.artistInfo);
  const fanart = useKeySaved("fanartKey");
  return (
    <div className="flex-1 min-h-0 px-8 pb-8 flex flex-col gap-3" data-liner-gallery>
      <div
        className="relative flex-1 min-h-0 rounded-2xl overflow-hidden border border-edge"
        data-liner-panel
      >
        {/* drawn while Liner Notes covers a second screen's own scene, which that holds */}
        <SceneCanvas
          scene="gallery"
          feed={feed}
          restsWithPage={false}
          className="absolute inset-0"
        />
        {/* a second screen keeps its own look in its own panel, and is full screen already */}
        {!page && (
          <HeaderChip
            shape="full"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setLookAt({ x: r.right - 380, y: r.bottom + 8 });
            }}
            aria-label="The look"
            data-tip="The look"
            className={`tip-bottom absolute top-3 right-3 ${round}`}
            data-gallery-look-open
          >
            <Settings2 size={15} />
          </HeaderChip>
        )}
      </div>
      {lookAt && (
        <PopoverCard
          at={lookAt}
          width="w-[380px]"
          onClose={() => setLookAt(null)}
          className="p-3.5 flex flex-col gap-3"
          data-gallery-look
        >
          <div className="microlabel text-dim">The look, shared with full-screen display mode</div>
          <SyncRow host="display" sleeve={false} />
        </PopoverCard>
      )}
      <div className="flex items-center justify-center gap-2">
        <HeaderChip
          shape="full"
          onClick={() => (feed.galleryStep -= 1)}
          aria-label="The moment before"
          data-tip="The moment before"
          className={`tip-top ${round}`}
          data-gallery-step="back"
        >
          <ChevronLeft size={16} />
        </HeaderChip>
        <HeaderChip
          shape="full"
          onClick={() => (feed.galleryStep += 1)}
          aria-label="The next moment"
          data-tip="The next moment"
          className={`tip-top ${round}`}
          data-gallery-step="on"
        >
          <ChevronRight size={16} />
        </HeaderChip>
        {!page && (
          <HeaderChip
            onClick={() => {
              void saveSettings({ displayScene: "gallery" });
              setDisplayMode(true);
            }}
            className="microlabel flex items-center gap-1.5 px-3 py-2 ml-2 motion-safe:active:scale-95"
            data-gallery-full
          >
            <Maximize2 size={11} /> Full screen
          </HeaderChip>
        )}
      </div>
      {/* under the controls, what the Gallery could show and where to turn it on (LinerHint):
          Liner notes off, else no fanart.tv key for its backdrops */}
      {!notesOn ? <LinerHint id="notes-off" /> : fanart === false && <LinerHint id="fanart" />}
    </div>
  );
}
