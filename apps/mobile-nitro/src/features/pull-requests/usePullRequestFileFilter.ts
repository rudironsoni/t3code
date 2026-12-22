import { useAtomValue } from "@effect/atom-react";
import { pullRequestFileFilter } from "@t3tools/client-runtime/pull-request-file-filter";
import { msg, part, plural } from "gt-i18n";
import { useMemo } from "react";

import { type MessageResolver, useMessages } from "../../i18n/messages.ts";
import { preferencesAtom, savePreferences } from "../../state/preferences.ts";
import type { ReviewParsedDiff } from "../review/reviewModel.ts";
import { keepFiles, type usePullRequestFilesViewed } from "./pullRequestDiff.ts";

const PATH_SEPARATOR = "\0";
const NO_PATHS: ReadonlyArray<string> = [];

function showAllFiles() {
  void savePreferences({ pullRequestHideTestFiles: false, pullRequestHideViewedFiles: false });
}

/**
 * apps/mobile's usePullRequestFileFilter: the change without the test files and the files already
 * viewed, as the reader's saved choices say.
 */
export function usePullRequestFileFilter(
  source: ReviewParsedDiff,
  viewed: ReturnType<typeof usePullRequestFilesViewed>,
  openedPath: string | null = null,
  keptPaths: ReadonlyArray<string> = NO_PATHS,
) {
  const m = useMessages();
  const hideTests = useAtomValue(preferencesAtom, (saved) => saved.pullRequestHideTestFiles);
  const hidesViewed = useAtomValue(preferencesAtom, (saved) => saved.pullRequestHideViewedFiles);
  const hideViewed = viewed.supported && hidesViewed;
  const { hidden, hiddenTests, hiddenViewed, ...counts } = pullRequestFileFilter({
    paths: source.kind === "files" ? source.files.map((file) => file.path) : NO_PATHS,
    hideTests,
    hideViewed,
    isViewed: (path) => viewed.supported && viewed.isViewed(path),
    openedPath,
    // Files marked here stay until the screen closes, so marking one never pulls it away.
    keepsViewed: (path) => keptPaths.includes(path) || viewed.toggledHere(path),
  });
  // A string key keeps the same diff object while the hidden set holds, so native rows aren't rebuilt.
  const hiddenKey = [...hidden].join(PATH_SEPARATOR);
  const parsed = useMemo(() => {
    if (hiddenKey === "") return source;
    const paths = new Set(hiddenKey.split(PATH_SEPARATOR));
    return keepFiles(source, (path) => !paths.has(path));
  }, [source, hiddenKey]);
  const canHideViewed = viewed.supported && (counts.viewed > 0 || hideViewed);
  const menuItems = [
    {
      id: "hide-tests",
      title: m(msg("Hide test files")),
      group: m(msg("Files")),
      on: hideTests,
    },
    ...(canHideViewed
      ? [
          {
            id: "hide-viewed",
            title: m(msg("Hide viewed files")),
            group: m(msg("Files")),
            on: hideViewed,
          },
        ]
      : []),
  ];
  return {
    parsed,
    hiddenTests,
    hiddenViewed,
    viewedCount: counts.viewed,
    /** Changes with each choice, for a native list that starts over with other rows. */
    key: `${hideTests}:${hideViewed}`,
    menuItems,
    onSelect: (id: string) => {
      if (id === "hide-tests") void savePreferences({ pullRequestHideTestFiles: !hideTests });
      if (id === "hide-viewed") void savePreferences({ pullRequestHideViewedFiles: !hideViewed });
    },
    showAll: showAllFiles,
  };
}

export type PullRequestFileFilter = ReturnType<typeof usePullRequestFileFilter>;

/** "3 test files hidden", for a summary line. */
export function hiddenFilesLabels(
  filter: Pick<PullRequestFileFilter, "hiddenTests" | "hiddenViewed">,
  resolve: MessageResolver,
): ReadonlyArray<string> {
  const { hiddenTests, hiddenViewed } = filter;
  return [
    ...(hiddenTests === 0
      ? []
      : [
          resolve(
            msg`${plural({ count: hiddenTests }, { one: part`${{ count: hiddenTests }} test file hidden`, other: part`${{ count: hiddenTests }} test files hidden` })}`,
          ),
        ]),
    ...(hiddenViewed === 0
      ? []
      : [
          resolve(
            msg`${plural({ count: hiddenViewed }, { one: part`${{ count: hiddenViewed }} viewed file hidden`, other: part`${{ count: hiddenViewed }} viewed files hidden` })}`,
          ),
        ]),
  ];
}
