import { useAtomValue } from "@effect/atom-react";
import {
  executeAtomQuery,
  runAtomCommand,
  settlePromise,
} from "@t3tools/client-runtime/state/runtime";
import { AuthFilesystemReadScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  WorkflowDefinitionFile,
  WorkflowDefinitionFiles,
  WorkflowDefinitionProblem,
} from "@t3tools/contracts/workflow";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { msg } from "gt-i18n";
import { Platform } from "nitro-ui-core";
import { useLayoutEffect, useRef, useState } from "react";
import { type StackNavigationProp, useNavigation, useRoute } from "nitro-ui-navigation";
import { Text, TextInput, type TextInputRef, View } from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import type { SheetSplitNavigationOptions } from "../../navigation/createSheetSplitNavigator.tsx";
import { openAppLink } from "../../navigation/rootNavigation.ts";
import type { DetailRoutes } from "../../routes.ts";
import { environmentPresentations } from "../../state/environments.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { serverEnvironment, useEnvironmentScope } from "../../state/server.ts";
import { Button } from "../../ui/Button.tsx";
import { GroupedRow, GroupedSection } from "../../ui/Grouped.tsx";
import { NavigationBar } from "../../ui/NavigationBar.tsx";
import { ScrollPage } from "../../ui/ScrollPage.tsx";
import { useTheme } from "../../ui/theme.ts";
import { dismissKeyboard, showAlert } from "../../ui/uikit.ts";
import { useHardwareKeyboardCommand } from "../keyboard/hardwareKeyboardCommands.ts";
import { Note, SettingsPage } from "../settings/controls.tsx";
import { NoWorkflowHost, useWorkflowHost, WorkflowHostPicker } from "./WorkflowHostPicker.tsx";
import {
  definitionDraftState,
  definitionFileName,
  NEW_WORKFLOW_FILE,
  plainCodeText,
} from "./workflows.logic.ts";
import { workflowQueryError } from "./WorkflowStepCard.tsx";

const NO_DEFINITION = Atom.make(AsyncResult.initial<WorkflowDefinitionFiles>());

// Module-level, so the field is focused when it mounts and not again on each render.
function focusOnMount(input: TextInputRef | null) {
  input?.focus();
}

function readDefinitionFile(files: WorkflowDefinitionFiles, name: string) {
  return files.files.find((file) => file.name === name);
}

function Problems(props: { readonly problems: ReadonlyArray<WorkflowDefinitionProblem> }) {
  const theme = useTheme();
  const m = useMessages();
  if (props.problems.length === 0) return null;
  return (
    <View layout={{ gap: 4 }}>
      {props.problems.map(({ file, line, message }) => (
        <Text
          key={JSON.stringify([file, line, message])}
          fontSize={14}
          color={theme.danger}
          numberOfLines={0}
        >
          {[file, line === undefined ? undefined : m(msg`Line ${{ line }}`), message]
            .filter(Boolean)
            .join(": ")}
        </Text>
      ))}
    </View>
  );
}

/** apps/mobile's WorkflowDefinitionsScreen: the workflow files of one host. */
export function WorkflowDefinitionsScreen() {
  const navigation = useNavigation<StackNavigationProp<DetailRoutes, "WorkflowDefinitions">>();
  const params = useRoute().params as DetailRoutes["WorkflowDefinitions"];
  const { hosts, host } = useWorkflowHost(params?.environmentId);
  return (
    <SettingsPage>
      <WorkflowHostPicker
        key="hosts"
        hosts={hosts}
        selected={host?.environmentId}
        onSelect={(environmentId) => navigation.setParams({ environmentId })}
      />
      {host === undefined ? (
        <NoWorkflowHost key="none" />
      ) : (
        <DefinitionList
          key={host.environmentId}
          environmentId={host.environmentId}
          connected={host.connected}
        />
      )}
    </SettingsPage>
  );
}

function DefinitionList(props: {
  readonly environmentId: EnvironmentId;
  readonly connected: boolean;
}) {
  const { environmentId, connected } = props;
  const m = useMessages();
  const theme = useTheme();
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const canRead = useEnvironmentScope(environmentId, AuthFilesystemReadScope);
  const canSave = useAtomValue(
    serverEnvironment.saveWorkflowDefinition.permissionAtom(environmentId),
  );
  const enabled = useAtomValue(
    serverEnvironment.configValueAtom(environmentId),
    (config) => config?.settings.workflowsEnabled,
  );
  const result = useAtomValue(
    canRead && enabled !== false
      ? serverEnvironment.workflowDefinition({ environmentId, input: {} })
      : NO_DEFINITION,
  );
  const data = AsyncResult.getOrElse(result, () => null);
  const error = result._tag === "Failure" ? workflowQueryError(result.cause, m) : null;
  const [naming, setNaming] = useState<string | null>(null);
  const open = (name: string, create: boolean) =>
    navigation.push("WorkflowDefinition", {
      environmentId,
      name,
      ...(create ? { create: true as const } : {}),
    });
  const filename = definitionFileName(naming ?? "");
  const alreadyExists = data?.files.some((file) => file.name === filename) === true;
  const create = () => {
    if (filename === null || alreadyExists || !canSave || !connected) return;
    dismissKeyboard();
    open(filename, true);
    setNaming(null);
  };
  if (!canRead || enabled === false || data === null) {
    return (
      <View layout={{ gap: 12 }}>
        <Note>
          {!canRead
            ? m(msg("This connection cannot read workflow files."))
            : enabled === false
              ? m(msg("Turn on Workflows for this environment to access its definitions."))
              : (error ?? m(msg("Loading the workflow files…")))}
        </Note>
        {enabled === false ? (
          <Button
            label={m(msg("Workflow settings"))}
            onPress={() =>
              openAppLink({ kind: "settings", screen: { name: "Labs", focus: "workflows" } })
            }
          />
        ) : null}
      </View>
    );
  }
  const { directory, files, problems, single } = data;
  return (
    <View layout={{ gap: 16 }}>
      <Text fontSize={13} color={theme.muted} numberOfLines={0} layout={{ paddingLeft: 4 }}>
        {directory}
      </Text>
      <Problems problems={error === null ? problems : [...problems, { message: error }]} />
      {files.length === 0 ? (
        <Note>{m(msg("No workflow files"))}</Note>
      ) : (
        <GroupedSection>
          {files.map((file) => (
            <GroupedRow
              key={file.name}
              icon={file.problems.length === 0 ? "doc.text" : "exclamationmark.triangle"}
              title={file.name}
              subtitle={file.problems[0]?.message ?? file.workflows.join(", ")}
              chevron
              onPress={() => open(file.name, false)}
            />
          ))}
        </GroupedSection>
      )}
      {single || !canSave || !connected ? null : naming === null ? (
        <Button label={m(msg("New file"))} icon="plus" onPress={() => setNaming("")} />
      ) : (
        <View layout={{ gap: 8 }}>
          <View
            style={{ background: theme.groupedCard, cornerRadius: 20 }}
            layout={{ paddingLeft: 16, paddingRight: 16 }}
          >
            <TextInput
              ref={focusOnMount}
              placeholder={m(msg("File name"))}
              onTextChanged={(change) => setNaming(change.text)}
            />
          </View>
          {alreadyExists ? (
            <Text fontSize={14} color={theme.danger} numberOfLines={0}>
              {m(msg("A file with this name already exists."))}
            </Text>
          ) : null}
          <View layout={{ flexDirection: "row", gap: 8 }}>
            <Button
              label={m(msg("Continue"))}
              disabled={filename === null || alreadyExists}
              onPress={create}
            />
            <Button label={m(msg("Cancel"))} tone="text" onPress={() => setNaming(null)} />
          </View>
        </View>
      )}
    </View>
  );
}

/** apps/mobile's WorkflowDefinitionEditorScreen: one definitions file, read and edited whole. */
export function WorkflowDefinitionScreen() {
  const params = useRoute().params as DetailRoutes["WorkflowDefinition"];
  const { environmentId, name } = params;
  const m = useMessages();
  const canRead = useEnvironmentScope(environmentId, AuthFilesystemReadScope);
  const result = useAtomValue(
    canRead ? serverEnvironment.workflowDefinition({ environmentId, input: {} }) : NO_DEFINITION,
  );
  const data = AsyncResult.getOrElse(result, () => null);
  if (data === null) {
    return (
      <SettingsPage>
        <Note>
          {!canRead
            ? m(msg("This connection cannot read workflow files."))
            : result._tag === "Failure"
              ? workflowQueryError(result.cause, m)
              : m(msg("Loading the workflow files…"))}
        </Note>
      </SettingsPage>
    );
  }
  return (
    <DefinitionEditor
      key={JSON.stringify([environmentId, name])}
      target={params}
      file={readDefinitionFile(data, name)}
      single={data.single}
    />
  );
}

type Outcome = {
  readonly title: string;
  readonly problems: ReadonlyArray<WorkflowDefinitionProblem>;
};

function DefinitionEditor(props: {
  readonly target: DetailRoutes["WorkflowDefinition"];
  readonly file: WorkflowDefinitionFile | undefined;
  readonly single: boolean;
}) {
  const { target, file, single } = props;
  const { environmentId, name } = target;
  const m = useMessages();
  const theme = useTheme();
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const connected = useAtomValue(
    environmentPresentations.presentationAtom(environmentId),
    (presentation) => presentation?.connection.phase === "connected",
  );
  const enabled = useAtomValue(
    serverEnvironment.configValueAtom(environmentId),
    (config) => config?.settings.workflowsEnabled,
  );
  const canSave = useAtomValue(
    serverEnvironment.saveWorkflowDefinition.permissionAtom(environmentId),
  );
  const canDelete = useAtomValue(
    serverEnvironment.deleteWorkflowDefinition.permissionAtom(environmentId),
  );
  const query = serverEnvironment.workflowDefinition({ environmentId, input: {} });
  const [draft, setDraft] = useState<{
    readonly baseline: string | undefined;
    readonly text: string;
  } | null>(() =>
    file === undefined && target.create === true
      ? { baseline: undefined, text: NEW_WORKFLOW_FILE }
      : null,
  );
  // The text the field was mounted with; a new one remounts it, as the field keeps its own text.
  const [shown, setShown] = useState({ text: draft?.text ?? file?.source ?? "", key: 0 });
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const text = draft?.text ?? file?.source ?? "";
  if (draft === null && text !== shown.text) setShown({ text, key: shown.key + 1 });
  const { dirty, stale } = definitionDraftState(draft, file?.source);
  const writable = connected && enabled !== false;

  const change = async (action: "save" | "delete") => {
    if (
      inFlight.current ||
      !writable ||
      (action === "save" ? !canSave || !dirty : !canDelete || single)
    ) {
      return;
    }
    inFlight.current = true;
    dismissKeyboard();
    setBusy(true);
    setOutcome(null);
    const title =
      action === "save" ? m(msg("Could not save file")) : m(msg("Could not delete file"));
    const completed = await settlePromise(async () => {
      const latest = await executeAtomQuery(appAtomRegistry, query, {
        refresh: true,
        reportFailure: false,
      });
      if (latest._tag === "Failure") {
        setOutcome({ title, problems: [{ message: workflowQueryError(latest.cause, m) }] });
        return;
      }
      const current = readDefinitionFile(latest.value, name);
      const expected = dirty ? draft?.baseline : file?.source;
      if (current?.source !== expected) {
        setOutcome({
          title,
          problems: [
            {
              message: m(
                msg("The file changed on the host. Load the current file before continuing."),
              ),
            },
          ],
        });
        return;
      }
      const result =
        action === "save"
          ? await runAtomCommand(
              appAtomRegistry,
              serverEnvironment.saveWorkflowDefinition,
              { environmentId, input: { name, source: text } },
              { reportFailure: false },
            )
          : await runAtomCommand(
              appAtomRegistry,
              serverEnvironment.deleteWorkflowDefinition,
              { environmentId, input: { name } },
              { reportFailure: false },
            );
      if (result._tag === "Failure") {
        setOutcome({ title, problems: [{ message: workflowQueryError(result.cause, m) }] });
        return;
      }
      const { changed, problems } = result.value;
      if (changed && action === "delete") {
        appAtomRegistry.refresh(query);
        navigation.goBack();
        if (problems.length > 0) {
          void showAlert(
            m(msg("File deleted with workflow errors")),
            problems.map((problem) => problem.message).join("\n"),
          );
        }
      } else if (changed) {
        const loaded = await executeAtomQuery(appAtomRegistry, query, {
          refresh: true,
          reportFailure: false,
        });
        setDraft(loaded._tag === "Success" ? null : { baseline: text, text });
        setOutcome({
          title: problems.length > 0 ? m(msg("Saved, but it does not run yet.")) : m(msg("Saved")),
          problems,
        });
      } else {
        setOutcome({ title, problems });
      }
    });
    inFlight.current = false;
    setBusy(false);
    if (completed._tag === "Failure") {
      setOutcome({ title, problems: [{ message: workflowQueryError(completed.cause, m) }] });
    }
  };

  // As the file editor: a full-screen modal whose every way out asks before dropping edits.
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
  useLayoutEffect(() => {
    const request = () => void close();
    const options: Pick<SheetSplitNavigationOptions, "onAndroidBackPress" | "onCloseRequest"> = {
      onAndroidBackPress: request,
      onCloseRequest: request,
    };
    navigation.setOptions(options);
  }, [navigation, close]);
  useHardwareKeyboardCommand("back", () => void close());

  const confirmDelete = async () => {
    const choice = await showAlert(
      m(msg`Delete ${{ file: name }}?`),
      m(msg("You can no longer start the workflows in this file.")),
      [
        { title: m(msg("Cancel")), style: "cancel" },
        { title: m(msg("Delete")), style: "destructive" },
      ],
    );
    if (choice === 1) void change("delete");
  };

  const status = !connected
    ? m(msg("Not connected"))
    : !canSave
      ? m(msg("Read-only"))
      : dirty
        ? m(msg("Unsaved changes"))
        : undefined;
  return (
    <View layout={{ flex: 1 }} style={{ background: theme.screen }}>
      <NavigationBar
        title={{ text: name, ...(status === undefined ? {} : { subtitle: status }) }}
        actions={{
          // iOS gives the modal its own leading close button, which asks through onCloseRequest.
          items:
            Platform.OS === "ios"
              ? []
              : [{ id: "cancel", title: m(msg("Cancel")), systemImage: "xmark" }],
          onSelect: () => void close(),
        }}
      />
      <ScrollPage
        lazy
        gap={12}
        paddingTop={16}
        paddingBottom={24}
        paddingHorizontal={16}
        background={theme.screen}
      >
        {outcome === null ? null : (
          <Text key="outcome" fontSize={14} color={theme.foreground} numberOfLines={0}>
            {outcome.title}
          </Text>
        )}
        <Problems
          key="problems"
          problems={outcome?.problems.length ? outcome.problems : (file?.problems ?? [])}
        />
        {stale ? (
          <View key="stale" layout={{ gap: 8 }}>
            <Text fontSize={14} color={theme.danger} numberOfLines={0}>
              {m(msg("The file changed on the host."))}
            </Text>
            <Button
              label={m(msg("Discard changes"))}
              disabled={busy}
              onPress={() => {
                setDraft(null);
                setOutcome(null);
                setShown({ text: file?.source ?? "", key: shown.key + 1 });
              }}
            />
          </View>
        ) : null}
        {file === undefined && draft === null ? (
          <Note key="unavailable">{m(msg("File unavailable"))}</Note>
        ) : (
          <DefinitionSourceInput
            key={`source:${shown.key}`}
            initialText={shown.text}
            editable={canSave && !busy}
            onChange={(next) => {
              setDraft({ baseline: dirty ? draft?.baseline : file?.source, text: next });
              setOutcome(null);
            }}
          />
        )}
        {canSave ? (
          <View key="actions" layout={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Button
              tone="primary"
              label={m(msg({ context: "verb, confirm button" })`Save`)}
              disabled={!writable || !dirty || busy || stale}
              onPress={() => void change("save")}
            />
            {file !== undefined && !single && canDelete ? (
              <Button
                tone="danger"
                icon="trash"
                label={m(msg("Delete"))}
                disabled={!writable || busy}
                onPress={() => void confirmDelete()}
              />
            ) : null}
          </View>
        ) : null}
      </ScrollPage>
    </View>
  );
}

/** The definitions source field: plain multiline text with the keyboard's smart punctuation undone. */
function DefinitionSourceInput(props: {
  readonly initialText: string;
  readonly editable: boolean;
  readonly onChange: (text: string) => void;
}) {
  const theme = useTheme();
  return (
    <View
      style={{ background: theme.groupedCard, cornerRadius: 20 }}
      layout={{ paddingLeft: 12, paddingRight: 12, paddingTop: 8, paddingBottom: 8 }}
    >
      <TextInput
        multiline
        defaultValue={props.initialText}
        onBeforeTextChange={(edit) =>
          props.editable ? plainCodeText(edit.proposedText) : edit.text
        }
        onTextChanged={(change) => props.onChange(change.text)}
        layout={{ height: undefined, minHeight: 360 }}
      />
    </View>
  );
}
