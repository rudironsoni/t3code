import { part, plural, useGT } from "gt-react-native";
import { Platform, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "../../components/ui/Button";
import { IconButton } from "../../components/ui/IconButton";
import { Toolbar } from "../../components/ui/Toolbar";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import { pullRequestToolbarGap } from "./usePullRequestToolbarHeight";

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
    readonly onHeightChange: (height: number) => void;
  },
) {
  const { verticalControls } = props;
  const labels = usePullRequestSelectionLabels(props.lineCount);
  const insets = useSafeAreaInsets();
  const { themeVariables: colors } = useAppearancePreferences();
  if (Platform.OS === "android")
    return (
      <View
        pointerEvents="box-none"
        className="absolute inset-x-0 bottom-0 z-10 items-center px-4 pt-2"
        style={{ paddingBottom: pullRequestToolbarGap(insets.bottom) }}
        onLayout={(event) => props.onHeightChange(event.nativeEvent.layout.height)}
      >
        <Toolbar>
          <View className="flex-row items-center gap-2">
            <IconButton icon="xmark" accessibilityLabel={labels.clear} onPress={props.onClear} />
            <View className="min-w-0 shrink">
              <Button
                label={labels.ask}
                tone="primary"
                disabled={!props.onAskAgent}
                onPress={() => props.onAskAgent?.()}
              />
            </View>
            {props.onComment ? (
              <IconButton
                icon="plus.bubble"
                accessibilityLabel={labels.comment}
                onPress={props.onComment}
              />
            ) : null}
          </View>
        </Toolbar>
      </View>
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
      {verticalControls ? null : <Toolbar.Spacer flexible />}
      <Toolbar.Button
        identifier="pull-request-ask-selection"
        label={labels.ask}
        accessibilityLabel={labels.ask}
        variant="prominent"
        icon={verticalControls ? "ellipsis.bubble" : undefined}
        tintColor={colors["--color-prominent-action"]}
        disabled={!props.onAskAgent}
        onPress={() => props.onAskAgent?.()}
        separateBackground
      />
      {verticalControls ? null : <Toolbar.Spacer flexible />}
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
