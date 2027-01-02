import { T, useGT } from "gt-react-native";
import { View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";

/** Tops the composer of a thread a captain runs. What the user writes there goes to the thread. */
export function CaptainWorkerBar(props: {
  readonly captainTitle: string;
  /** Mentions this thread in the captain's composer and opens it there. */
  readonly onAskCaptain: () => void;
  /** Absent when the captain cannot give this thread back. */
  readonly onRemove?: (() => void) | undefined;
}) {
  const gt = useGT();
  return (
    <View className="mx-3.5 mb-1.5 flex-row items-center gap-2 rounded-[20px] border border-border bg-card-alt py-1.5 ps-4 pe-1.5">
      <View className="min-w-0 flex-1">
        <Text numberOfLines={1} className="font-t3-bold text-sm text-foreground">
          {props.captainTitle}
        </Text>
        <Text numberOfLines={1} className="font-sans text-xs text-foreground-secondary">
          <T>Runs this thread</T>
        </Text>
      </View>
      {props.onRemove === undefined ? null : (
        <Button
          label={gt({ context: "takes a thread back from its captain" })`Remove`}
          accessibilityLabel={gt`Remove from captain`}
          tone="text"
          size="compact"
          onPress={props.onRemove}
        />
      )}
      <Button
        label={gt`Ask the captain`}
        tone="secondary"
        size="compact"
        onPress={props.onAskCaptain}
      />
    </View>
  );
}
