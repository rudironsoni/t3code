import { useAtomValue } from "@effect/atom-react";
import {
  canEditWorkspaceFile,
  fileEditorDocument,
  saveWorkspaceFileEdit,
} from "@t3tools/client-runtime/mobile-file-editor";
import { projectEntryPath } from "@t3tools/client-runtime/project-entry-path";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { fileBasename } from "@t3tools/shared/path";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { msg } from "gt-i18n";
import { Platform } from "nitro-ui-core";
import { useLayoutEffect, useRef, useState } from "react";
import { type StackNavigationProp, useNavigation, useRoute } from "nitro-ui-navigation";
import { TextInput, useKeyboardInset, View } from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import type { SheetSplitNavigationOptions } from "../../navigation/createSheetSplitNavigator.tsx";
import type { DetailRoutes } from "../../routes.ts";
import { commandError, formatQueryError } from "../../state/forge.ts";
import { projectEnvironment } from "../../state/projects.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { NavigationBar } from "../../ui/NavigationBar.tsx";
import { useBottomInset } from "../../ui/bottomInsets.ts";
import { useSafeArea } from "../../ui/safeArea.ts";
import { useTheme } from "../../ui/theme.ts";
import { alert, dismissKeyboard, makePlainTextInput, showAlert } from "../../ui/uikit.ts";
import { ListMessage } from "../forge/ForgeUI.tsx";
import { useHardwareKeyboardCommand } from "../keyboard/hardwareKeyboardCommands.ts";

/**
 * apps/mobile's FileEditor: edits a workspace text file and saves it only if the host still has
 * the contents the edit started from. A full-screen modal, so no swipe can drop unsaved edits.
 */
export function ThreadFileEditorScreen() {
  const theme = useTheme();
  const m = useMessages();
  const navigation = useNavigation<StackNavigationProp<DetailRoutes, "ThreadFileEditor">>();
  const { environmentId, cwd, path } = useRoute().params as DetailRoutes["ThreadFileEditor"];
  const insets = useSafeArea("top", "left", "right");
  const bottomInset = useBottomInset();
  const keyboardInset = useKeyboardInset();
  const canWrite = useAtomValue(projectEnvironment.writeFile.permissionAtom(environmentId));
  const target = { environmentId, input: { cwd, relativePath: path } };
  const fileAtom = projectEnvironment.readFile(target);
  const fileResult = useAtomValue(fileAtom);
  const file = AsyncResult.getOrElse(fileResult, () => null);
  const [draft, setDraft] = useState<{ original: string; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const sent = useRef<string[]>([]);
  const original = draft?.original ?? (canEditWorkspaceFile(file) ? file.contents : null);
  const document = original === null ? null : fileEditorDocument(original);
  const dirty = draft !== null && document !== null && draft.text !== document.text;

  const close = async () => {
    if (inFlight.current) return;
    if (dirty) {
      const choice = await showAlert(
        m(msg("Discard changes?")),
        m(msg("Your unsaved changes will be lost.")),
        [
          { title: m(msg("Keep editing")), style: "cancel" },
          { title: m(msg("Discard changes")), style: "destructive" },
        ],
      );
      if (choice !== 1) return;
    }
    navigation.goBack();
  };
  // Nitro has no usePreventRemove: each way out of the editor asks before dropping edits.
  useLayoutEffect(() => {
    const request = () => void close();
    const options: Pick<SheetSplitNavigationOptions, "onAndroidBackPress" | "onCloseRequest"> = {
      onAndroidBackPress: request,
      onCloseRequest: request,
    };
    navigation.setOptions(options);
  }, [navigation, close]);
  useHardwareKeyboardCommand("back", () => void close());

  const save = async () => {
    if (!canWrite || !dirty || draft === null || document === null || inFlight.current) return;
    inFlight.current = true;
    dismissKeyboard();
    setSaving(true);
    const outcome = await saveWorkspaceFileEdit({
      replaces: [draft.original, ...sent.current],
      contents: document.contents(draft.text),
      readCurrent: () =>
        runAtomCommand(appAtomRegistry, projectEnvironment.readFileNow, target, {
          reportFailure: false,
        }),
      write: (edit) => {
        sent.current.push(edit.contents);
        return runAtomCommand(
          appAtomRegistry,
          projectEnvironment.writeFile,
          { environmentId, input: { cwd, relativePath: path, ...edit } },
          { reportFailure: false },
        );
      },
    }).finally(() => {
      inFlight.current = false;
      setSaving(false);
    });
    // The viewer under this screen shows the same read.
    if (outcome._tag !== "Failure") appAtomRegistry.refresh(fileAtom);
    if (outcome._tag !== "Saved") {
      alert(
        m(msg("Could not save file")),
        outcome._tag === "Conflict"
          ? m(msg("The file changed on the host. Copy your edits before reopening the file."))
          : (commandError(outcome.result, m) ?? ""),
      );
      return;
    }
    navigation.goBack();
  };

  const body =
    document !== null && original !== null ? (
      <View
        layout={{
          flex: 1,
          paddingLeft: insets.left + 16,
          paddingRight: insets.right + 16,
          paddingTop: insets.top + 8,
          paddingBottom: bottomInset + keyboardInset,
        }}
      >
        {/* Keyed by its starting contents: a refetch before the first edit shows the new copy. */}
        <TextInput
          key={original}
          ref={makePlainTextInput}
          multiline
          defaultValue={draft?.text ?? document.text}
          onTextChanged={(change) => setDraft({ original, text: change.text })}
          onBeforeTextChange={(edit) => (saving ? edit.text : edit.proposedText)}
          layout={{ flex: 1 }}
        />
      </View>
    ) : fileResult._tag === "Failure" && file === null ? (
      <ListMessage
        icon="exclamationmark.triangle"
        title={m(msg("File unavailable"))}
        detail={formatQueryError(fileResult.cause, m)}
      />
    ) : file === null ? (
      <ListMessage icon="ellipsis" title={m(msg("Opening file..."))} />
    ) : (
      <ListMessage icon="lock" title={m(msg("File unavailable"))} />
    );

  return (
    <View layout={{ flex: 1 }} style={{ background: theme.screen }}>
      <NavigationBar
        title={{ text: fileBasename(path), subtitle: projectEntryPath(path) }}
        actions={{
          items: [
            // iOS gives the modal its own leading close button, which asks through onCloseRequest.
            ...(Platform.OS === "ios"
              ? []
              : [{ id: "cancel", title: m(msg("Cancel")), systemImage: "xmark" }]),
            ...(canWrite && dirty
              ? [
                  {
                    id: "save",
                    title: m(msg({ context: "verb, confirm button" })`Save`),
                    systemImage: "checkmark",
                  },
                ]
              : []),
          ],
          onSelect: (id) => void (id === "save" ? save() : close()),
        }}
      />
      {body}
    </View>
  );
}
