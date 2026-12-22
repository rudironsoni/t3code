import { useAtomValue } from "@effect/atom-react";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { msg } from "gt-i18n";
import { Text } from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import { pullRequests } from "../../state/forge.ts";
import { useTheme } from "../../ui/theme.ts";
import { pullRequestTarget, type PullRequestParams } from "./pullRequestDiff.ts";

const KINDS = [
  { kind: "code", label: msg({ context: "kind of changed file" })`Code` },
  { kind: "tests", label: msg({ context: "kind of changed file" })`Tests` },
  { kind: "mocks", label: msg({ context: "kind of changed file" })`Mocks` },
  { kind: "generated", label: msg({ context: "kind of changed file" })`Generated` },
  { kind: "docs", label: msg({ context: "kind of changed file" })`Docs` },
] as const;

/** apps/mobile's ChangeBreakdownLine: the lines changed, split by kind of file. */
export function PullRequestChangeBreakdown(props: { readonly params: PullRequestParams }) {
  const theme = useTheme();
  const m = useMessages();
  const breakdown = AsyncResult.getOrElse(
    useAtomValue(pullRequests.changeBreakdown(pullRequestTarget(props.params))),
    () => null,
  );
  if (breakdown === null) return null;
  const parts = KINDS.flatMap(({ kind, label }) => {
    const { additions, deletions } = breakdown[kind];
    return additions === 0 && deletions === 0
      ? []
      : [`${m(label)} +${additions.toLocaleString()} −${deletions.toLocaleString()}`];
  });
  if (parts.length === 0) return null;
  return (
    <Text fontSize={12} color={theme.secondary} numberOfLines={2}>
      {parts.join(" · ")}
    </Text>
  );
}
