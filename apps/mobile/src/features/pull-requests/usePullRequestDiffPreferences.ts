import { useAtomValue } from "@effect/atom-react";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useState } from "react";

import { diffIgnoreWhitespaceAtom } from "../../state/diff-preferences";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../state/preferences";
import { useAtomCommand } from "../../state/use-atom-command";
import { supportsNativeReviewDiffTools } from "../diffs/nativeReviewDiffSurface";

const MIN_SPLIT_WIDTH = 640;

/** How every change request's diff is drawn on this device. */
export function usePullRequestDiffPreferences() {
  const preferences = useAtomValue(mobilePreferencesAtom);
  const savePreferences = useAtomCommand(saveMobilePreferences);
  const saved = AsyncResult.isSuccess(preferences) ? preferences.value : null;
  const ignoreWhitespace = useAtomValue(diffIgnoreWhitespaceAtom);
  const [supportsSplit] = useState(supportsNativeReviewDiffTools);
  /** Null until the diff's space is measured. */
  const [splitFits, setSplitFits] = useState<boolean | null>(null);
  const wantsSplit =
    supportsSplit && (saved?.diffLayout ?? DEFAULT_CLIENT_SETTINGS.diffLayout) === "split";
  return {
    ignoreWhitespace,
    toggleIgnoreWhitespace: () => {
      void savePreferences({ diffIgnoreWhitespace: !ignoreWhitespace });
    },
    layout: wantsSplit && splitFits ? ("split" as const) : ("stacked" as const),
    layoutReady: !wantsSplit || splitFits !== null,
    canSplit: supportsSplit && splitFits === true,
    chooseLayout: (diffLayout: "stacked" | "split") => {
      void savePreferences({ diffLayout });
    },
    /** Takes the diff's width; `beforeChange` runs when a new width swaps the layout. */
    measure: (width: number, beforeChange: () => void) => {
      const fits = width >= MIN_SPLIT_WIDTH;
      if (fits === splitFits) return;
      if (wantsSplit && splitFits !== null) beforeChange();
      setSplitFits(fits);
    },
  };
}
