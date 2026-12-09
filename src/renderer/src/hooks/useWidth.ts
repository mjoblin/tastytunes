import { useCallback, useEffect, useRef, useState } from "react";

/**
 * An element's width as it changes, by a callback ref (useColumns' pattern: measured the moment
 * the element exists, re-read on every resize). Infinity until it is measured, so a layout that
 * narrows below some width starts wide.
 */
export function useWidth(): [attach: (node: HTMLElement | null) => void, width: number] {
  return useSide("width");
}

/** Its height, the same way (a finger's A-Z rail, which shows fewer marks where it is short):
 *  Infinity until measured, so it starts with room for all. */
export function useHeight(): [attach: (node: HTMLElement | null) => void, height: number] {
  return useSide("height");
}

function useSide(
  side: "width" | "height",
): [attach: (node: HTMLElement | null) => void, size: number] {
  const [size, setSize] = useState(Number.POSITIVE_INFINITY);
  const obs = useRef<ResizeObserver | null>(null);
  const attach = useCallback(
    (node: HTMLElement | null): void => {
      obs.current?.disconnect();
      obs.current = null;
      if (!node) return;
      setSize(side === "width" ? node.clientWidth : node.clientHeight);
      const ro = new ResizeObserver((entries) => {
        for (const e of entries) setSize(e.contentRect[side]);
      });
      ro.observe(node);
      obs.current = ro;
    },
    [side],
  );
  useEffect(() => () => obs.current?.disconnect(), []);
  return [attach, size];
}
