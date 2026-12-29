import { useEffect, useRef } from "react";
import { whenBack, type Service } from "@/lib/backAgain";

/**
 * A view that says its service didn't answer goes on asking while it says so (lib/backAgain): `ask`
 * is made whenever its turn comes or the service is heard from, until `failed` goes. It asks
 * quietly, leaving what is said as it is until there is an answer.
 */
export function useWhenBack(service: Service, failed: boolean, ask: () => void): void {
  const latest = useRef(ask);
  useEffect(() => {
    latest.current = ask;
  });
  useEffect(() => {
    if (!failed) return;
    let leave = (): void => {};
    const wait = (): void => {
      leave = whenBack(service, () => {
        wait();
        latest.current();
      });
    };
    wait();
    return () => leave();
  }, [service, failed]);
}
