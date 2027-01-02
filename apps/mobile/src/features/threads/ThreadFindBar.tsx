import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type {
  OrchestrationV2SearchThreadInput,
  OrchestrationV2SearchThreadResult,
} from "@t3tools/contracts/orchestrationV2";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { useGT } from "gt-react-native";
import { useRef, useState } from "react";
import { View, type TextInputInstance } from "react-native";

import { AppText } from "../../components/ui/AppText";
import { IconButton } from "../../components/ui/IconButton";
import { SearchField } from "../../components/ui/SearchField";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import { orchestrationEnvironment } from "../../state/orchestration";
import { useEnvironmentQuery } from "../../state/query";
import { useDebouncedValue } from "../../state/queries";

const emptySearch = { query: "", navigation: null, match: null };
const FIND_CONTROL_SIZE = 44;

/** Skill labels and theme shape the text the server searches, so it matches what the feed renders. */
export function useThreadFind(
  thread: ScopedThreadRef | null,
  options: {
    readonly serverSkills: boolean;
    readonly providerInstanceId: ProviderInstanceId;
    readonly skills: ReadonlyArray<{ readonly name: string; readonly displayName?: string }>;
    /** Leaves out the work a captain's chat hides. */
    readonly skipCaptainWork: boolean;
  },
) {
  const { themeAppearance } = useAppearancePreferences();
  const [search, setSearch] = useState<{
    query: string;
    navigation: Pick<OrchestrationV2SearchThreadInput, "start" | "offset"> | null;
    /** The match last shown for this query. */
    match: OrchestrationV2SearchThreadResult["match"];
  }>(emptySearch);
  if (thread === null && search !== emptySearch) setSearch(emptySearch);
  const { skipCaptainWork } = options;
  const [searchedSkipping, setSearchedSkipping] = useState(skipCaptainWork);
  if (searchedSkipping !== skipCaptainWork) {
    // Showing or hiding a captain's work renumbers the matches, so find stays on the one it is on.
    setSearchedSkipping(skipCaptainWork);
    if (search.match !== null) {
      const { entryId, occurrence } = search.match;
      setSearch({ ...search, navigation: { start: { entryId, occurrence } } });
    }
  }

  const query = search.query.trim();
  const debounced = useDebouncedValue(query, 180);
  const atom =
    thread !== null && query === debounced && query.length > 0
      ? orchestrationEnvironment.threadFind({
          environmentId: thread.environmentId,
          input: {
            threadId: thread.threadId,
            query,
            theme: themeAppearance,
            findSentMessages: true,
            ...(skipCaptainWork ? { skipCaptainWork } : {}),
            ...(options.serverSkills
              ? { providerInstanceId: options.providerInstanceId }
              : {
                  skills: options.skills.map(({ name, displayName }) => ({
                    name,
                    ...(displayName === undefined ? {} : { displayName }),
                  })),
                }),
            ...search.navigation,
          },
        })
      : null;
  const response = useEnvironmentQuery(atom);
  const result = response.successResult?.value ?? null;
  if (result !== null && result.match !== search.match && searchedSkipping === skipCaptainWork) {
    setSearch({ ...search, match: result.match });
  }
  return {
    query: search.query,
    pending: query.length > 0 && result === null && response.error === null,
    error: response.error,
    result,
    setQuery: (value: string) =>
      setSearch({ query: value.slice(0, 200), navigation: null, match: null }),
    step: (offset: number) => {
      if (!result?.match || result.totalMatches < 2) return;
      const { entryId, occurrence } = result.match;
      setSearch({ ...search, navigation: { start: { entryId, occurrence }, offset } });
    },
  };
}

export function ThreadFindBar({
  find,
  onClose,
  onFocusChange,
}: {
  readonly find: ReturnType<typeof useThreadFind>;
  readonly onClose: () => void;
  readonly onFocusChange: (focused: boolean) => void;
}) {
  const gt = useGT();
  const inputRef = useRef<TextInputInstance | null>(null);
  const canStep = (find.result?.totalMatches ?? 0) > 1;
  const status = find.pending
    ? gt`Searching…`
    : find.error
      ? find.error
      : find.result === null
        ? null
        : find.result.totalMatches === 0
          ? gt`No matches`
          : gt`${{ current: find.result.activeIndex + 1 }} of ${{ total: find.result.totalMatches }}`;

  return (
    <View className="border-b border-border bg-screen px-2 py-1">
      <View className="flex-row items-center">
        <SearchField
          inputRef={inputRef}
          accessibilityLabel={gt`Find in thread`}
          placeholder={gt`Find in thread`}
          clearAccessibilityLabel={gt`Clear search`}
          clearButtonMinimumSize={FIND_CONTROL_SIZE}
          value={find.query}
          onChangeText={find.setQuery}
          onFocusChange={onFocusChange}
        />
        <IconButton
          icon="chevron.up"
          accessibilityLabel={gt`Previous match`}
          minimumSize={FIND_CONTROL_SIZE}
          disabled={!canStep}
          onPress={() => find.step(-1)}
        />
        <IconButton
          icon="chevron.down"
          accessibilityLabel={gt`Next match`}
          minimumSize={FIND_CONTROL_SIZE}
          disabled={!canStep}
          onPress={() => find.step(1)}
        />
        <IconButton
          icon="xmark"
          accessibilityLabel={gt`Close search`}
          minimumSize={FIND_CONTROL_SIZE}
          onPress={onClose}
        />
      </View>
      {status !== null ? (
        <AppText
          accessibilityLiveRegion="polite"
          className="px-2 pb-1 text-sm text-foreground-secondary"
        >
          {status}
        </AppText>
      ) : null}
    </View>
  );
}
