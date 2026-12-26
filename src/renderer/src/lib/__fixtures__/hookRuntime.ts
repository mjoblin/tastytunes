// A HOOK RUN WITHOUT A DOM: the tests run in plain Node, where react-dom/server draws a hook once
// and never again, so what a hook answers as its inputs change can't be seen. This holds one
// hook's slots between draws, runs its effects after each and draws again while a state changed,
// as React does. A test puts it in React's place (vi.mock("react", ...)) and draws with `hookOf`.

interface Slot {
  value?: unknown;
  deps?: readonly unknown[];
  clean?: void | (() => void);
}
interface Hook {
  slots: Slot[];
  at: number;
  effects: (() => void)[];
  dirty: boolean;
}
let drawing: Hook | null = null;

const here = (): Hook => {
  if (!drawing) throw new Error("a hook called outside a draw");
  return drawing;
};
const slot = (make: () => Slot): Slot => {
  const hook = here();
  return (hook.slots[hook.at++] ??= make());
};
const same = (a: readonly unknown[] | undefined, b: readonly unknown[] | undefined): boolean =>
  a != null && b != null && a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
const called = (v: unknown, ...args: unknown[]): unknown =>
  typeof v === "function" ? (v as (...a: unknown[]) => unknown)(...args) : v;

function useState(first: unknown): [unknown, (next: unknown) => void] {
  const hook = here();
  const s = slot(() => ({ value: called(first) }));
  return [
    s.value,
    (next) => {
      const v = called(next, s.value);
      if (Object.is(v, s.value)) return;
      s.value = v;
      hook.dirty = true;
    },
  ];
}
function useEffect(run: () => void | (() => void), deps?: readonly unknown[]): void {
  const s = slot(() => ({}));
  if (same(s.deps, deps)) return;
  s.deps = deps;
  here().effects.push(() => {
    s.clean?.();
    s.clean = run();
  });
}
function memo(make: () => unknown, deps: readonly unknown[]): unknown {
  const s = slot(() => ({}));
  if (!same(s.deps, deps)) {
    s.value = make();
    s.deps = deps;
  }
  return s.value;
}
const useCallback = (fn: unknown, deps: readonly unknown[]): unknown => memo(() => fn, deps);
const useRef = (first: unknown): unknown => slot(() => ({ value: { current: first } })).value;
const useSyncExternalStore = (_listen: unknown, read: () => unknown): unknown => read();

const hooks = {
  useState,
  useEffect,
  useLayoutEffect: useEffect,
  useMemo: memo,
  useCallback,
  useRef,
  useSyncExternalStore,
};
/** What stands in for the react module. */
export const fakeReact = { ...hooks, default: hooks };

/** One mounted hook: each call draws it with what the test holds now, its effects run and drawn
 *  again until nothing changes. `frames` hears every draw, the ones between included. */
export function hookOf<T>(use: () => T, frames?: (drawn: T) => void): () => T {
  const hook: Hook = { slots: [], at: 0, effects: [], dirty: false };
  return () => {
    for (let n = 0; n < 50; n++) {
      hook.at = 0;
      hook.dirty = false;
      hook.effects = [];
      drawing = hook;
      const drawn = use();
      drawing = null;
      frames?.(drawn);
      for (const run of hook.effects) run();
      if (!hook.dirty) return drawn;
    }
    throw new Error("the hook never settles");
  };
}
