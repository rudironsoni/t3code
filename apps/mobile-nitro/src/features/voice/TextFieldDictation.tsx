import { voiceInputBlocksSubmission } from "@t3tools/client-runtime/voice-input";
import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { Text, type TextInputRef, View } from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import { Icon } from "../../ui/Icon.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { useTheme } from "../../ui/theme.ts";
import { setFocusedTextSelection } from "../../ui/uikit.ts";
import { useDictation } from "../thread/dictation.ts";
import { resolveVoiceComposerPresentation } from "./voiceInputPresentation.ts";
import { globalVoiceSession } from "./voiceSession.ts";

const BUTTON_SIZE = 40;

/**
 * The composer's dictation for a plain text input. Pass `onSelectionChanged` to the input so the
 * transcript lands at the caret. Leaving the field's screen discards the recording.
 */
export function useTextFieldDictation(field: {
  readonly ownerKey: string;
  /** Names the draft in the pill shown while another screen covers it. */
  readonly label: string;
  readonly inputRef: RefObject<TextInputRef | null>;
  readonly text: string;
  readonly onChangeText: (text: string) => void;
  readonly disabled: boolean;
}) {
  const { ownerKey, inputRef } = field;
  const latest = useRef(field);
  useLayoutEffect(() => {
    latest.current = field;
  });
  const selection = useRef<{ readonly start: number; readonly end: number } | null>(null);
  const dictation = useDictation({
    ownerKey,
    label: field.label,
    disabled: field.disabled,
    recordingHandler: null,
    readDraft: () => {
      const { text } = latest.current;
      const at = selection.current ?? { start: text.length, end: text.length };
      return {
        ownerKey,
        text,
        selection: {
          start: Math.min(at.start, text.length),
          end: Math.min(at.end, text.length),
        },
      };
    },
    commitDraft: (text, next) => {
      selection.current = next;
      latest.current.onChangeText(text);
      if (inputRef.current === null) return;
      inputRef.current.setText(text);
      setFocusedTextSelection(next.start, next.end);
    },
  });
  // The draft leaves with its screen, so a recording for it has nowhere to go.
  useEffect(() => () => globalVoiceSession.cancel(ownerKey), [ownerKey]);
  return {
    ...dictation,
    disabled: field.disabled,
    blocksSubmission: voiceInputBlocksSubmission(dictation.state),
    trackSelection: (change: {
      readonly selectedTextRange?: { readonly start: number; readonly end: number };
    }) => {
      if (change.selectedTextRange) selection.current = change.selectedTextRange;
    },
  };
}

export type TextFieldDictation = ReturnType<typeof useTextFieldDictation>;

/** The microphone, which becomes stop beside a cancel while it listens. */
export function DictationButtons(props: { readonly dictation: TextFieldDictation }) {
  const theme = useTheme();
  const { dictation } = props;
  if (!dictation.isAvailable && !dictation.blocksSubmission) return null;
  const recording = dictation.state.phase === "recording";
  const enabled = recording || (!dictation.blocksSubmission && !dictation.disabled);
  const layout = {
    width: BUTTON_SIZE,
    height: BUTTON_SIZE,
    justifyContent: "center",
    alignItems: "center",
  } as const;
  return (
    <View layout={{ flexDirection: "row" }}>
      {dictation.blocksSubmission ? (
        <Pressable onPress={dictation.cancel} layout={layout}>
          <Icon name="xmark" size={15} color={theme.secondary} />
        </Pressable>
      ) : null}
      <Pressable
        onPress={recording ? dictation.stop : dictation.start}
        disabled={!enabled}
        layout={layout}
      >
        <Icon
          name={recording ? "stop.fill" : "mic"}
          size={17}
          color={recording ? theme.danger : enabled ? theme.secondary : theme.tertiary}
        />
      </Pressable>
    </View>
  );
}

/** What the dictation is doing, or why it failed. */
export function DictationStatus(props: { readonly dictation: TextFieldDictation }) {
  const theme = useTheme();
  const m = useMessages();
  const { statusLabel, statusKind } = resolveVoiceComposerPresentation(props.dictation.state, m);
  if (statusLabel === null) return null;
  return (
    <Text
      fontSize={12}
      color={statusKind === "error" ? theme.danger : theme.secondary}
      numberOfLines={0}
      layout={{ flexShrink: 1 }}
    >
      {statusLabel}
    </Text>
  );
}
