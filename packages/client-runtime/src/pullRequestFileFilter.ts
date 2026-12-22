import { isTestChangedFile } from "@t3tools/shared/changedFileKind";

/** Which of a change request's `paths` the reader's saved filters take off the screen. */
export function pullRequestFileFilter(input: {
  readonly paths: ReadonlyArray<string>;
  readonly hideTests: boolean;
  readonly hideViewed: boolean;
  readonly isViewed: (path: string) => boolean;
  /** The file the reader opened, which stays whatever the filters say. */
  readonly openedPath: string | null;
  /** Viewed files that stay, such as one marked a moment ago or one with a draft comment. */
  readonly keepsViewed: (path: string) => boolean;
}) {
  const hidden = new Set<string>();
  let hiddenTests = 0;
  let hiddenViewed = 0;
  let viewed = 0;
  for (const path of input.paths) {
    const opened = path === input.openedPath;
    if (input.hideTests && !opened && isTestChangedFile(path)) {
      hidden.add(path);
      hiddenTests += 1;
      continue;
    }
    if (!input.isViewed(path)) continue;
    viewed += 1;
    if (!input.hideViewed || opened || input.keepsViewed(path)) continue;
    hidden.add(path);
    hiddenViewed += 1;
  }
  return { hidden, hiddenTests, hiddenViewed, viewed };
}
