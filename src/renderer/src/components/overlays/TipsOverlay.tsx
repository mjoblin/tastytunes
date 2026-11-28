import { CloseButton } from "@/components/controls/CloseButton";
import { ModalShell } from "@/components/chrome/Overlay";
import { TipText } from "@/components/chrome/TipText";
import { useStore } from "@/store";
import { TIP_GROUPS, TIPS } from "@/lib/tips";

/**
 * THE TIPS WINDOW (0.17.0): every tip at once, in the shortcut overlay's shape, under its three
 * headings, each line bulleted. Three ways in: the tip line's "All tips", the palette's Tips, and
 * Help › Tips. It moves nothing on (the tip line's place is the tip line's), has no key of its own,
 * and a place's link in it closes it and goes there. Esc closes it (the app's Escape cascade), and a
 * long list scrolls inside it.
 */
export function TipsOverlay(): React.JSX.Element | null {
  const open = useStore((s) => s.tipsOpen);
  const setTipsOpen = useStore((s) => s.setTipsOpen);
  const close = (): void => setTipsOpen(false);
  return (
    <ModalShell
      open={open}
      onClose={close}
      label="Tips"
      className="w-[540px] max-w-[calc(100%-2rem)] max-h-[calc(100%-2rem)] flex flex-col p-6"
    >
      <div className="flex items-center mb-5 shrink-0">
        <h2 className="font-display font-bold text-lg tracking-tight flex-1">Tips</h2>
        <CloseButton onClick={close} />
      </div>
      <div data-tips-list className="space-y-5 min-h-0 overflow-y-auto -mr-3 pr-3">
        {TIP_GROUPS.map((group) => (
          <div key={group.id}>
            <div className="microlabel mb-2">{group.title}</div>
            <ul className="space-y-1.5 list-disc pl-4 marker:text-faint">
              {TIPS.filter((t) => t.group === group.id).map((tip) => (
                <li
                  key={tip.id}
                  data-tips-item={tip.id}
                  className="text-[12.5px] leading-relaxed text-dim"
                >
                  <TipText tip={tip} before={close} />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </ModalShell>
  );
}
