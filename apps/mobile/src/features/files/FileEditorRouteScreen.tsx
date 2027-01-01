import { useAtomValue } from "@effect/atom-react";
import {
  canEditWorkspaceFile,
  fileEditorDocument,
  saveWorkspaceFileEdit,
} from "@t3tools/client-runtime/mobile-file-editor";
import { projectEntryPath } from "@t3tools/client-runtime/project-entry-path";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProjectWriteFileInput } from "@t3tools/contracts/project";
import { useNavigation, usePreventRemove, type StaticScreenProps } from "@react-navigation/native";
import { useGT, useMessages } from "gt-react-native";
import { useRef, useState } from "react";
import { View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { SafeAreaView } from "react-native-safe-area-context";
import { LoadingScreen } from "../../components/LoadingScreen";
import { AppBar } from "../../components/ui/AppBar";
import * as Dialog from "../../components/ui/Dialog";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { useBarOverlap } from "../../components/ui/useBarInset";
import { environmentPresentations } from "../../state/presentation";
import { projectEnvironment } from "../../state/projects";
import { formatEnvironmentQueryError, useEnvironmentQuery } from "../../state/query";
import { useAtomCommand } from "../../state/use-atom-command";
import { FileEditorInput } from "./FileEditorInput";
import { basename } from "./filePath";
import { FilePreviewNotice } from "./FilePreviewFeedback";

type FileEditorParams = { readonly environmentId: EnvironmentId } & Pick<
  ProjectWriteFileInput,
  "cwd" | "relativePath"
>;

export function FileEditorRouteScreen({ route }: StaticScreenProps<FileEditorParams>) {
  const navigation = useNavigation();
  const gt = useGT();
  const resolve = useMessages();
  const topInset = useBarOverlap();
  const { environmentId, cwd, relativePath } = route.params;
  const phase = useAtomValue(environmentPresentations.connectionPhaseAtom(environmentId));
  const canWrite = useAtomValue(projectEnvironment.writeFile.permissionAtom(environmentId));
  const target = { environmentId, input: { cwd, relativePath } };
  const file = useEnvironmentQuery(projectEnvironment.readFile(target));
  const read = useAtomCommand(projectEnvironment.readFileNow, { reportFailure: false });
  const write = useAtomCommand(projectEnvironment.writeFile, { reportFailure: false });
  const [draft, setDraft] = useState<{ original: string; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const sent = useRef<string[]>([]);
  const saved = useRef(false);
  const original = draft?.original ?? (canEditWorkspaceFile(file.data) ? file.data.contents : null);
  const document = original === null ? null : fileEditorDocument(original);
  const initialText = document?.text ?? null;
  const text = draft?.text ?? initialText;
  const dirty = draft !== null && draft.text !== initialText;
  const canSave = phase === "connected" && canWrite && dirty;

  usePreventRemove(dirty || saving, ({ data }) => {
    if (saved.current) {
      navigation.dispatch(data.action);
    } else if (!inFlight.current) {
      Dialog.alert(gt`Discard changes?`, gt`Your unsaved changes will be lost.`, [
        { text: gt`Keep editing`, style: "cancel" },
        {
          text: gt`Discard changes`,
          style: "destructive",
          onPress: () => navigation.dispatch(data.action),
        },
      ]);
    }
  });

  const save = async () => {
    if (!canSave || draft === null || document === null || inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    const outcome = await saveWorkspaceFileEdit({
      replaces: [draft.original, ...sent.current],
      contents: document.contents(draft.text),
      readCurrent: () => read(target),
      write: (edit) => {
        sent.current.push(edit.contents);
        return write({ environmentId, input: { cwd, relativePath, ...edit } });
      },
    }).finally(() => {
      inFlight.current = false;
      setSaving(false);
    });
    // The viewer under this screen shows the same read.
    if (outcome._tag !== "Failure") file.refresh();
    const failure =
      outcome._tag === "Saved"
        ? null
        : outcome._tag === "Conflict"
          ? gt`The file changed on the host. Copy your edits before reopening the file.`
          : formatEnvironmentQueryError(outcome.result.cause, resolve);
    if (failure !== null) {
      Dialog.alert(gt`Could not save file`, failure);
      return;
    }
    saved.current = true;
    navigation.goBack();
  };

  return (
    <View className="flex-1 bg-sheet">
      <AppBar
        title={basename(relativePath)}
        subtitle={projectEntryPath(relativePath)}
        onClose={() => navigation.goBack()}
        closeAccessibilityLabel={gt`Cancel`}
        confirm={{
          label: gt({ context: "verb, confirm button" })`Save`,
          disabled: !canSave,
          loading: saving,
          onPress: () => void save(),
        }}
      />
      <ScreenContent>
        <KeyboardAvoidingView
          automaticOffset
          behavior="padding"
          className="flex-1"
          style={{ paddingTop: topInset + 8 }}
        >
          <SafeAreaView edges={["bottom", "left", "right"]} style={{ flex: 1 }}>
            {text !== null && original !== null ? (
              <FileEditorInput
                value={text}
                editable={!saving}
                onChangeText={(text) => setDraft({ original, text })}
              />
            ) : file.isPending ? (
              <LoadingScreen message={gt`Opening file...`} messagePlacement="above-spinner" />
            ) : (
              <FilePreviewNotice>{file.error ?? gt`File unavailable`}</FilePreviewNotice>
            )}
          </SafeAreaView>
        </KeyboardAvoidingView>
      </ScreenContent>
    </View>
  );
}
