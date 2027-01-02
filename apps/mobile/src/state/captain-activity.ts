import { useAtomValue } from "@effect/atom-react";
import * as Atom from "effect/reactivity/Atom";

import { appAtomRegistry } from "./atom-registry";

/** Captains whose hidden work the user asked to see. For this visit only, so a captain opens clean. */
const shownCaptainActivityAtom = Atom.make<ReadonlySet<string>>(new Set<string>()).pipe(
  Atom.keepAlive,
  Atom.withLabel("mobile-captain-activity-shown"),
);

export const useCaptainActivityShown = (threadKey: string) =>
  useAtomValue(shownCaptainActivityAtom, (shown) => shown.has(threadKey));

export function setCaptainActivityShown(threadKey: string, shown: boolean) {
  const next = new Set(appAtomRegistry.get(shownCaptainActivityAtom));
  if (shown) next.add(threadKey);
  else next.delete(threadKey);
  appAtomRegistry.set(shownCaptainActivityAtom, next);
}
