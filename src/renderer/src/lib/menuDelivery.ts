/**
 * A menu click or a link sent to a window still loading comes twice with one delivery mark
 * (main/app/windows): the second copy is the first again, never a second click. The marks only go
 * up, so with several waiting (0.20.0) each one's second copy is known, not only the last's.
 */
let lastDelivery = 0;

export function seenDelivery(delivery: number | undefined): boolean {
  if (delivery == null) return false;
  if (delivery <= lastDelivery) return true;
  lastDelivery = delivery;
  return false;
}
