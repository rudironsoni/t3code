import { useAtomValue } from "@effect/atom-react";
import {
  threadLinkCandidates,
  threadLinkMatcher,
  threadLinkPickerNotice,
} from "@t3tools/client-runtime/thread-link-picker";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { msg, select } from "gt-i18n";
import { useState } from "react";
import { useRoute } from "nitro-ui-navigation";
import { View } from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import type { DetailRoutes } from "../../routes.ts";
import { forgeEnvironmentsAtom, pullRequests } from "../../state/forge.ts";
import { useThreadSearch } from "../../state/threadList.ts";
import { environmentProjects, environmentThreadShells } from "../../state/threads.ts";
import { NavigationBar } from "../../ui/NavigationBar.tsx";
import { ScrollPage } from "../../ui/ScrollPage.tsx";
import { useTheme } from "../../ui/theme.ts";
import { ListMessage } from "../forge/ForgeUI.tsx";
import { changeRequestTerm, changeRequestTermKind } from "./pullRequestActions.ts";
import { pullRequestTarget } from "./pullRequestDiff.ts";
import { SelectionRow } from "./PullRequestLabelsScreen.tsx";
import { usePullRequestThreadLinks } from "./pullRequestThreadLinks.ts";

/** Links the pull request to threads and unlinks it, like desktop's ThreadLinkPicker. */
export function PullRequestLinkThreadScreen() {
  const theme = useTheme();
  const m = useMessages();
  const params = useRoute().params as DetailRoutes["PullRequestLinkThread"];
  const pr = AsyncResult.getOrElse(
    useAtomValue(pullRequests.detail(pullRequestTarget(params))),
    () => null,
  );
  const links = usePullRequestThreadLinks(params, pr?.url ?? null);
  const { environmentId } = links;
  const threads = useAtomValue(environmentThreadShells.visibleThreadShellsAtom);
  const projects = useAtomValue(environmentProjects.projectsAtom);
  const environment =
    useAtomValue(forgeEnvironmentsAtom, (environments) =>
      environments.find((candidate) => candidate.environmentId === environmentId),
    )?.label ?? m(msg("this environment"));
  const [query, setQuery] = useState("");
  const search = useThreadSearch([environmentId], query, { titlesOnly: true });
  const projectTitles = new Map<string, string>(
    projects.flatMap((project) =>
      project.environmentId === environmentId ? [[project.id, project.title] as const] : [],
    ),
  );
  const matches = threadLinkMatcher(query);
  const { candidates, matchesElsewhere } = threadLinkCandidates(threads, environmentId, (thread) =>
    matches(`${thread.title} ${projectTitles.get(thread.projectId) ?? ""}`),
  );
  const notice = threadLinkPickerNotice({
    localPending: search.isPending,
    localFailed: search.failed,
    otherPending: false,
    matchesElsewhere,
  });
  const term = changeRequestTermKind(changeRequestTerm(pr?.provider));

  return (
    <View layout={{ flex: 1 }} style={{ background: theme.screen }}>
      <NavigationBar
        title={{
          text: m(
            msg`Link ${select({ term }, { mr: "merge request", cr: "change request", other: "pull request" })} to a thread`,
          ),
          subtitle: `#${params.number} · ${params.repository}`,
        }}
        search={{
          placeholder: m(msg("Search threads or projects...")),
          onChange: setQuery,
          debounceMs: 150,
        }}
      />
      <ScrollPage lazy paddingTop={8} paddingBottom={24}>
        {candidates.length === 0 ? (
          <ListMessage
            key="empty"
            icon="bubble.left"
            title={
              notice === "searching"
                ? m(msg("Searching…"))
                : notice === "failed"
                  ? m(msg("Search failed"))
                  : notice === "elsewhere"
                    ? query.trim() === ""
                      ? m(
                          msg`No active threads on ${{ environment }}. Threads on other environments can't be linked here.`,
                        )
                      : m(
                          msg`No matching active threads on ${{ environment }}. Threads on other environments can't be linked here.`,
                        )
                    : m(msg("No active threads found."))
            }
          />
        ) : (
          candidates.map((thread) => {
            const linked = links.isLinked(thread);
            const project = projectTitles.get(thread.projectId);
            return (
              <SelectionRow
                key={thread.id}
                title={thread.title || m(msg("Untitled thread"))}
                {...(project === undefined ? {} : { subtitle: project })}
                selected={linked}
                disabled={!links.available || links.busy}
                onPress={() => void links.setLinked(thread.id, !linked)}
              />
            );
          })
        )}
      </ScrollPage>
    </View>
  );
}
