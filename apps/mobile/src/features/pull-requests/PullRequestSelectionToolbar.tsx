import { part, plural, useGT } from "gt-react-native";

import { Button } from "../../components/ui/Button";
import { IconButton } from "../../components/ui/IconButton";
import { Toolbar } from "../../components/ui/Toolbar";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import { PullRequestBottomBar } from "./PullRequestBottomBar";

export interface PullRequestSelectionActions {
  readonly lineCount: number;
  readonly onClear: () => void;
  readonly onAskAgent: (() => void) | undefined;
  readonly onComment: (() => void) | undefined;
}

export function usePullRequestSelectionLabels(lineCount: number) {
  const gt = useGT();
  return {
    ask: gt`${plural(
      { count: lineCount },
      {
        one: part`Ask agent · ${{ count: lineCount }} line`,
        other: part`Ask agent · ${{ count: lineCount }} lines`,
      },
    )}`,
    clear: gt`Clear selection`,
    comment: gt`Add review comment`,
  };
}

/** Stands in for the change request's toolbar while diff lines are selected. */
export function PullRequestSelectionToolbar(
  props: PullRequestSelectionActions & {
    readonly verticalControls: boolean;
  },
) {
  const labels = usePullRequestSelectionLabels(props.lineCount);
  const { themeVariables: colors } = useAppearancePreferences();
  if (!props.verticalControls)
    return (
      <PullRequestBottomBar
        leading={
          <IconButton icon="xmark" accessibilityLabel={labels.clear} onPress={props.onClear} />
        }
        primary={
          <Button
            fullWidth
            label={labels.ask}
            tone="primary"
            disabled={!props.onAskAgent}
            onPress={() => props.onAskAgent?.()}
          />
        }
        trailing={
          props.onComment ? (
            <IconButton
              icon="plus.bubble"
              accessibilityLabel={labels.comment}
              onPress={props.onComment}
            />
          ) : null
        }
      />
    );
  return (
    <Toolbar placement="bottom">
      <Toolbar.Button
        identifier="pull-request-clear-selection"
        icon="xmark"
        accessibilityLabel={labels.clear}
        onPress={props.onClear}
        separateBackground
      />
      <Toolbar.Button
        identifier="pull-request-ask-selection"
        label={labels.ask}
        accessibilityLabel={labels.ask}
        variant="prominent"
        icon="ellipsis.bubble"
        tintColor={colors["--color-prominent-action"]}
        disabled={!props.onAskAgent}
        onPress={() => props.onAskAgent?.()}
        separateBackground
      />
      {props.onComment ? (
        <Toolbar.Button
          identifier="pull-request-comment-selection"
          icon="plus.bubble"
          accessibilityLabel={labels.comment}
          onPress={props.onComment}
          separateBackground
        />
      ) : null}
    </Toolbar>
  );
}
