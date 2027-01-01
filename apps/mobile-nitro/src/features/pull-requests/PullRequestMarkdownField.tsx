import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { PullRequestDetail } from "@t3tools/contracts/pullRequest";
import { msg } from "gt-i18n";
import { useState } from "react";
import { Text, TextInput, View } from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import { SegmentedControl } from "../../ui/SegmentedControl.tsx";
import { useTheme } from "../../ui/theme.ts";
import type { useInputSaveLock } from "../../ui/useInputSaveLock.ts";
import { ForgeChangeRequest, ForgeMarkdown } from "../forge/ForgeMarkdown.tsx";
import { useShortWindow } from "./useShortWindow.ts";
import {
  DictationButtons,
  DictationStatus,
  useTextFieldDictation,
} from "../voice/TextFieldDictation.tsx";
import {
  PullRequestCompletionSuggestions,
  usePullRequestCompletions,
} from "./PullRequestCompletions.tsx";

/**
 * The state behind a PullRequestMarkdownField. It belongs to the screen because a lazy page drops
 * the state of cells that scroll away.
 */
export function usePullRequestMarkdownField(input: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly pr: PullRequestDetail | null;
  /** Identifies the draft among every field that takes dictation. */
  readonly ownerKey: string;
  readonly label: string;
  /** False until the saved draft or the host's copy is read. */
  readonly ready: boolean;
  readonly busy: boolean;
  /** Holds the input while a save that closes the screen runs. */
  readonly lock?: ReturnType<typeof useInputSaveLock>;
  readonly text: string;
  readonly onChangeText: (text: string) => void;
}) {
  const [previewing, setPreviewing] = useState(false);
  const completions = usePullRequestCompletions({
    environmentId: input.environmentId,
    projectId: input.projectId,
    support: input.pr?.capabilities ?? null,
    onChangeText: input.onChangeText,
  });
  const { inputProps } = completions;
  const dictation = useTextFieldDictation({
    ownerKey: input.ownerKey,
    label: input.label,
    inputRef: inputProps.ref,
    text: input.text,
    onChangeText: input.onChangeText,
    disabled: !input.ready || input.busy,
  });
  return {
    pr: input.pr,
    text: input.text,
    ready: input.ready,
    busy: input.busy,
    previewing,
    setPreviewing,
    completions,
    dictation,
    inputProps: {
      ...inputProps,
      ...input.lock?.inputProps,
      onTextChanged: (change: Parameters<typeof inputProps.onTextChanged>[0]) => {
        dictation.trackSelection(change);
        inputProps.onTextChanged(change);
      },
      onSelectionChanged: (change: Parameters<typeof inputProps.onSelectionChanged>[0]) => {
        dictation.trackSelection(change);
        inputProps.onSelectionChanged(change);
      },
    },
    /** Dictation still owes the draft its words. */
    blocksSubmission: dictation.blocksSubmission,
  };
}

/** Markdown with completions, a preview and dictation, like desktop's PullRequestMarkdownEditor. */
export function PullRequestMarkdownField(props: {
  readonly field: ReturnType<typeof usePullRequestMarkdownField>;
  readonly placeholder: string;
  readonly minHeight: number;
  readonly maxHeight: number;
}) {
  const theme = useTheme();
  const m = useMessages();
  const { field } = props;
  // What is left between the title bar and the keyboard of a phone on its side.
  const short = useShortWindow();
  const minHeight = short ? 56 : props.minHeight;
  const maxHeight = short ? 88 : props.maxHeight;
  return (
    <View layout={{ gap: 8 }}>
      <View layout={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 40 }}>
        <View layout={{ width: 180 }}>
          <SegmentedControl
            compact
            options={[
              {
                value: "write",
                label: m(msg({ context: "verb, markdown editor mode" })`Write`),
              },
              { value: "preview", label: m(msg({ context: "markdown editor mode" })`Preview`) },
            ]}
            selected={field.previewing ? "preview" : "write"}
            onSelect={(mode) => field.setPreviewing(mode === "preview")}
          />
        </View>
        <View layout={{ flex: 1, flexDirection: "row", justifyContent: "flex-end" }}>
          <DictationStatus dictation={field.dictation} />
        </View>
        <DictationButtons dictation={field.dictation} />
      </View>
      {field.previewing ? null : (
        <PullRequestCompletionSuggestions completions={field.completions} disabled={field.busy} />
      )}
      <View
        style={{ background: theme.groupedCard, cornerRadius: 20 }}
        layout={{ paddingLeft: 16, paddingRight: 16, paddingTop: 8, paddingBottom: 8 }}
      >
        {field.previewing ? (
          <View layout={{ minHeight, paddingTop: 4, paddingBottom: 4 }}>
            {field.text.trim() === "" ? (
              <Text fontSize={14} color={theme.secondary}>
                {m(msg("Nothing to preview."))}
              </Text>
            ) : (
              <ForgeChangeRequest changeRequest={field.pr}>
                <ForgeMarkdown text={field.text} />
              </ForgeChangeRequest>
            )}
          </View>
        ) : (
          <TextInput
            // Remounts with the text once it is read.
            key={field.ready ? "ready" : "loading"}
            {...(field.ready ? field.inputProps : { isUserInteractionEnabled: false })}
            multiline
            defaultValue={field.text}
            placeholder={props.placeholder}
            layout={{ height: undefined, minHeight, maxHeight }}
          />
        )}
      </View>
    </View>
  );
}
