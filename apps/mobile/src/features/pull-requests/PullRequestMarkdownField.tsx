import { useFocusEffect } from "@react-navigation/native";
import type { PullRequestDetail } from "@t3tools/contracts/pullRequest";
import { T, useGT, useMessages } from "gt-react-native";
import { useCallback, useState } from "react";
import { View } from "react-native";

import { AppText as Text, AppTextInput as TextInput } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";
import { SegmentedControl } from "../../components/ui/SegmentedControl";
import {
  ComposerDictationButton,
  ComposerDictationError,
  ComposerDictationLevelPill,
  VoiceWaveform,
} from "../voice-input/ComposerDictationControl";
import { useVoiceInputController } from "../voice-input/useVoiceInputController";
import { resolveVoiceComposerPresentation } from "../voice-input/voiceInputPresentation";
import { PullRequestCompletionSuggestions } from "./PullRequestCompletionSuggestions";
import { PullRequestMarkdown, PullRequestMarkdownRepository } from "./PullRequestMarkdown";
import { usePullRequestSheetIsShort } from "./PullRequestSheetContent";
import { usePullRequestCompletions } from "./usePullRequestCompletions";
import type { PullRequestParams } from "./usePullRequestDiff";

const FIRST_LINE_HEIGHT = 24;

/** A Markdown text of a change request being written: its completions and its dictation. */
export function usePullRequestMarkdownDraft(input: {
  readonly params: PullRequestParams;
  readonly pr: PullRequestDetail | null;
  /** Names this text among all that can be dictated into. */
  readonly ownerKey: string;
  /** What the recording is shown as while another screen is open. */
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly disabled: boolean;
}) {
  const { value, onChange } = input;
  const completions = usePullRequestCompletions({
    environmentId: input.params.environmentId,
    projectId: input.params.projectId,
    value,
    onChangeValue: onChange,
    support: input.pr?.capabilities ?? null,
  });
  const voice = useVoiceInputController({
    ownerKey: input.ownerKey,
    label: input.label,
    readDraftMessage: () => value,
    selection: completions.caret ?? { start: value.length, end: value.length },
    onChangeDraftMessage: onChange,
    onChangeSelection: completions.place,
    disabled: input.disabled,
  });
  const { discard } = voice;
  // The shared recorder must let go of this text when its screen is left.
  useFocusEffect(useCallback(() => () => void discard(), [discard]));
  return {
    value,
    onChange,
    disabled: input.disabled,
    completions,
    voice,
    /** The transcript is still on its way, so the text is not what the reader means to send. */
    blocksSubmission: voice.blocksSubmission,
  };
}

export type PullRequestMarkdownDraft = ReturnType<typeof usePullRequestMarkdownDraft>;

/** The microphone of a draft, and the bars that cover an empty one while it records. */
export function usePullRequestDictation(draft: PullRequestMarkdownDraft) {
  const m = useMessages();
  const { voice } = draft;
  const { phase } = voice.state;
  const recording = phase === "recording" || phase === "transcribing";
  return {
    coversText: !voice.draftHadText && (recording || phase === "post-processing"),
    levelFloats: voice.draftHadText && recording,
    button: (
      <ComposerDictationButton
        state={voice.state}
        statusLabel={resolveVoiceComposerPresentation(voice.state, m).statusLabel}
        isAvailable={voice.isAvailable}
        disabled={draft.disabled}
        onStart={voice.start}
        onStop={voice.stop}
        onCancel={voice.cancel}
      />
    ),
    error: (
      <ComposerDictationError
        error={phase === "error" ? voice.state.error : null}
        code={voice.state.errorCode}
        onDismiss={voice.cancel}
      />
    ),
  };
}

/** A Markdown text box with a preview, completions and dictation. */
export function PullRequestMarkdownField(props: {
  readonly draft: PullRequestMarkdownDraft;
  readonly params: PullRequestParams;
  readonly pr: PullRequestDetail | null;
  readonly label: string;
  readonly accessibilityLabel: string;
  readonly placeholder: string;
  readonly autoFocus?: boolean;
}) {
  const gt = useGT();
  const { draft } = props;
  const { completions, voice } = draft;
  const short = usePullRequestSheetIsShort();
  const dictation = usePullRequestDictation(draft);
  const [mode, setMode] = useState<"write" | "preview">("write");
  // Previewing would unmount the input the transcript is about to land in.
  const previewing = mode === "preview" && !voice.isBusy;
  return (
    <View className="gap-2">
      <View className="flex-row items-center gap-3">
        <Text className="min-w-0 flex-1 pl-4 text-xs text-foreground-muted" numberOfLines={1}>
          {props.label}
        </Text>
        <SegmentedControl
          className="w-48"
          size="compact"
          options={[
            { value: "write", label: gt({ context: "verb, markdown editor mode" })`Write` },
            { value: "preview", label: gt({ context: "markdown editor mode" })`Preview` },
          ]}
          selected={previewing ? "preview" : "write"}
          onSelect={(next) => {
            if (!voice.isBusy) setMode(next);
          }}
        />
      </View>
      {previewing ? (
        <View className="min-h-36 rounded-[20px] bg-grouped-card p-4">
          {draft.value.trim() ? (
            <PullRequestMarkdownRepository params={props.params} changeRequest={props.pr}>
              <PullRequestMarkdown markdown={draft.value} />
            </PullRequestMarkdownRepository>
          ) : (
            <Text className="text-sm text-foreground-muted">
              <T>Nothing to preview.</T>
            </Text>
          )}
        </View>
      ) : (
        <>
          {voice.isBusy ? null : <PullRequestCompletionSuggestions completions={completions} />}
          <View className="flex-row items-end rounded-[20px] bg-grouped-card pr-1 pb-1">
            {dictation.levelFloats ? (
              <View pointerEvents="none" className="absolute inset-x-0 bottom-full z-10 pb-1">
                <ComposerDictationLevelPill audioLevels={voice.audioLevels} />
              </View>
            ) : null}
            <View className="min-w-0 flex-1">
              {/* Kept mounted at opacity 0 so the text keeps its height, caret and focus. */}
              <TextInput
                multiline
                autoFocus={props.autoFocus === true && mode === "write"}
                accessibilityLabel={props.accessibilityLabel}
                accessibilityElementsHidden={dictation.coversText}
                importantForAccessibility={dictation.coversText ? "no-hide-descendants" : "auto"}
                placeholder={props.placeholder}
                placeholderTextColorClassName="accent-foreground-muted"
                readOnly={draft.disabled || voice.freezesEditor}
                maxLength={65536}
                value={draft.value}
                onChangeText={draft.onChange}
                selection={completions.selection}
                onSelectionChange={completions.onSelectionChange}
                onBlur={completions.onBlur}
                className={cn(
                  "border-0 bg-transparent p-4 text-base text-foreground",
                  short ? "min-h-20" : "min-h-36",
                )}
                style={{ textAlignVertical: "top", opacity: dictation.coversText ? 0 : 1 }}
              />
              {dictation.coversText ? (
                <View
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                  pointerEvents="none"
                  className="absolute inset-x-4 top-4 flex-row items-center"
                  style={{ height: FIRST_LINE_HEIGHT }}
                >
                  <VoiceWaveform audioLevels={voice.audioLevels} height={FIRST_LINE_HEIGHT} />
                </View>
              ) : null}
            </View>
            {dictation.button}
          </View>
          {dictation.error}
        </>
      )}
    </View>
  );
}
