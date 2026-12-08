import { useAtomValue } from "@effect/atom-react";
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { adjacentGroupMembers, threadGroups } from "@t3tools/client-runtime/state/thread-groups";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { AuthOrchestrationOperateScope, type ThreadGroup } from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult, Atom } from "effect/reactivity";
import { randomUUID } from "expo-crypto";
import { msg } from "gt-react-native";
import { useMemo } from "react";

import * as Dialog from "../../components/ui/Dialog";
import { m } from "../../i18n/messages";
import { scopedThreadKey } from "../../lib/scopedEntities";
import { useStableCallback } from "../../lib/useStableCallback";
import { appAtomRegistry } from "../../state/atom-registry";
import { connectedEnvironmentIdsAtom, threadListEnvironmentsAtom } from "../../state/presentation";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../state/preferences";
import { environmentServerConfigsAtom } from "../../state/server";
import { readEnvironmentScope } from "../../state/session";
import { getPendingThreadOrder, threadDropBusyAtom } from "../../state/thread-order";
import { queuedThreadKeysAtom } from "../../state/use-thread-outbox";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  environmentThreadShells,
  showLatestThreadRows,
  steadyNavigationThreadShellsAtom,
  steadyShellsHoldingAtom,
  threadEnvironment,
} from "../../state/threads";
import { getThreadListV2OrderedSection } from "./threadListV2";
import {
  createThreadBlockMovePlanner,
  threadOrderAfterBlockMove,
  type ThreadMoveAvailability,
} from "./threadOrder";

export interface ThreadGroupActions {
  /** Every group the listed threads belong to, by name. */
  readonly groups: ReadonlyArray<ThreadGroup>;
  /** Whether the group can move within its shelf, keyed by `${section}:${groupId}`. */
  readonly moveAvailability: ReadonlyMap<string, ThreadMoveAvailability>;
  /** Asks for a name, then joins a group of that name or creates one. */
  readonly addToGroup: (thread: EnvironmentThreadShell) => void;
  readonly removeFromGroup: (thread: EnvironmentThreadShell) => void;
  readonly renameGroup: (groupId: string) => void;
  readonly ungroup: (groupId: string) => void;
  readonly moveGroup: (groupId: string, direction: "up" | "down") => void;
  readonly settleGroup: (groupId: string, settled: boolean) => void;
  readonly snoozeGroup: (groupId: string, snoozedUntil: string) => void;
  readonly wakeGroup: (groupId: string) => void;
  /** Groups whose rows the list hides, saved on this device. */
  readonly collapsedGroupIds: ReadonlySet<string>;
  readonly toggleGroup: (groupId: string) => void;
}

/** The client's own row, so a rename or a move guards against what the server now holds. */
function liveRow(thread: EnvironmentThreadShell) {
  return (
    appAtomRegistry
      .get(environmentThreadShells.threadShellsAtom)
      .find((row) => row.id === thread.id && row.environmentId === thread.environmentId) ?? thread
  );
}

function groupMembers(groupId: string) {
  return appAtomRegistry
    .get(environmentThreadShells.threadShellsAtom)
    .filter((thread) => thread.group?.id === groupId);
}

function canOperate(thread: EnvironmentThreadShell) {
  return readEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope);
}

function sameGroups(left: ReadonlyArray<ThreadGroup>, right: ReadonlyArray<ThreadGroup>) {
  return (
    left.length === right.length &&
    left.every((group, index) => {
      const other = right[index]!;
      return group.id === other.id && group.name === other.name;
    })
  );
}

function sameAvailability(
  left: ReadonlyMap<string, ThreadMoveAvailability>,
  right: ReadonlyMap<string, ThreadMoveAvailability>,
) {
  if (left.size !== right.size) return false;
  for (const [id, availability] of left) {
    const other = right.get(id);
    if (
      other === undefined ||
      other.canMoveUp !== availability.canMoveUp ||
      other.canMoveDown !== availability.canMoveDown
    )
      return false;
  }
  return true;
}

// A new list or map on each thread update re-renders every row, so the atoms keep the
// previous value when nothing about the groups changed.
const threadGroupListAtom = Atom.make((get) => {
  const byId = new Map<string, ThreadGroup>();
  for (const members of threadGroups(get(steadyNavigationThreadShellsAtom)).values()) {
    const group = members[0]!.group!;
    byId.set(group.id, group);
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}).pipe(Atom.withEquality(sameGroups), Atom.withLabel("mobile:thread-groups"));

const threadGroupMoveAvailabilityAtom = Atom.make((get) => {
  const result = new Map<string, ThreadMoveAvailability>();
  const groups = get(threadGroupListAtom);
  if (groups.length === 0) return result;
  const shells = get(steadyNavigationThreadShellsAtom);
  const environments = get(threadListEnvironmentsAtom);
  const queuedThreadKeys = get(queuedThreadKeysAtom);
  const now = new Date().toISOString();
  for (const section of ["pinned", "active"] as const) {
    const ordered = adjacentGroupMembers(
      getThreadListV2OrderedSection({
        threads: shells,
        section,
        now,
        queuedThreadKeys,
        settlementEnvironmentIds: environments.settlementEnvironmentIds,
        snoozeEnvironmentIds: environments.snoozeEnvironmentIds,
      }),
    );
    const rowByKey = new Map(
      ordered.map((thread) => [scopedThreadKey(thread.environmentId, thread.id), thread]),
    );
    const blockIdOf = (id: string) => rowByKey.get(id)?.group?.id ?? id;
    const orderedKeys = ordered.map((thread) => scopedThreadKey(thread.environmentId, thread.id));
    const membersByGroup = new Map<string, Set<string>>();
    for (const thread of ordered) {
      const groupId = thread.group?.id;
      if (groupId === undefined) continue;
      const keys = membersByGroup.get(groupId) ?? new Set<string>();
      keys.add(scopedThreadKey(thread.environmentId, thread.id));
      membersByGroup.set(groupId, keys);
    }
    for (const [groupId, movedIds] of membersByGroup) {
      const canMove = (direction: "up" | "down") =>
        threadOrderAfterBlockMove({ orderedIds: orderedKeys, movedIds, direction, blockIdOf }) !==
        null;
      result.set(`${section}:${groupId}`, {
        canMoveUp: canMove("up"),
        canMoveDown: canMove("down"),
      });
    }
  }
  return result;
}).pipe(
  Atom.withEquality(sameAvailability),
  Atom.withLabel("mobile:thread-group-move-availability"),
);

/**
 * Thread group edits for the mobile lists. Desktop opens a dialog from its sidebar and its
 * thread menu; touch reaches the same commands from the group heading and a row's menu.
 */
export function useThreadGroupActions(): ThreadGroupActions {
  const groups = useAtomValue(threadGroupListAtom);
  const moveAvailability = useAtomValue(threadGroupMoveAvailabilityAtom);
  const preferencesResult = useAtomValue(mobilePreferencesAtom);
  const savePreferences = useAtomCommand(saveMobilePreferences);
  const setGroup = useAtomCommand(threadEnvironment.setGroup, { reportFailure: false });
  const reorderPinned = useAtomCommand(threadEnvironment.reorderPin, { reportFailure: false });
  const reorderActive = useAtomCommand(threadEnvironment.reorderActive, { reportFailure: false });
  const settleThread = useAtomCommand(threadEnvironment.settle, { reportFailure: false });
  const unsettleThread = useAtomCommand(threadEnvironment.unsettle, { reportFailure: false });
  const snoozeThread = useAtomCommand(threadEnvironment.snooze, { reportFailure: false });
  const unsnoozeThread = useAtomCommand(threadEnvironment.unsnooze, { reportFailure: false });

  const fail = useStableCallback((title: string, cause?: Cause.Cause<unknown>) => {
    const fallback = m(msg("The thread group could not be updated."));
    const error = cause === undefined ? null : Cause.squash(cause);
    Dialog.alert(
      title,
      error instanceof Error
        ? (errorDisplayMessage(error, m) ?? (error.message.trim() || fallback))
        : fallback,
    );
  });

  const apply = useStableCallback(
    async (
      changes: ReadonlyArray<{
        readonly thread: EnvironmentThreadShell;
        readonly group: ThreadGroup | null;
      }>,
      title: string,
    ) => {
      if (changes.length === 0) return true;
      const permitted = changes.filter(({ thread }) => canOperate(thread));
      if (permitted.length !== changes.length) {
        Dialog.alert(title, m(msg("This connection cannot change threads.")));
        return false;
      }
      const results = await Promise.all(
        permitted.map(({ thread, group }) => {
          const live = liveRow(thread);
          return setGroup({
            environmentId: live.environmentId,
            input: {
              threadId: live.id,
              group,
              expectedGroup: live.group ?? null,
            },
          });
        }),
      );
      const failed = results.find((result) => result._tag === "Failure");
      if (failed !== undefined && failed._tag === "Failure") {
        fail(title, failed.cause);
        return false;
      }
      return true;
    },
  );

  const addToGroup = useStableCallback((thread: EnvironmentThreadShell) => {
    Dialog.prompt({
      title: m(msg("Add to group")),
      message: m(msg("Type a name to join an existing group. A new name creates one.")),
      placeholder: m(msg("Group name")),
      initialValue: "",
      confirmText: m(msg("Add to group")),
      onConfirm: (value) => {
        const name = value.trim();
        if (name === "") return;
        const existing = groups.find((group) => group.name.toLowerCase() === name.toLowerCase());
        void apply(
          [{ thread, group: existing ?? { id: randomUUID(), name } }],
          m(msg("Could not add to group")),
        );
      },
    });
  });

  const removeFromGroup = useStableCallback((thread: EnvironmentThreadShell) => {
    void apply([{ thread, group: null }], m(msg("Could not remove from group")));
  });

  const renameGroup = useStableCallback((groupId: string) => {
    const members = groupMembers(groupId);
    const group = members[0]?.group;
    if (group == null) return;
    Dialog.prompt({
      title: m(msg("Rename group")),
      placeholder: m(msg("Group name")),
      initialValue: group.name,
      confirmText: m(msg("Save")),
      onConfirm: (value) => {
        const name = value.trim();
        if (name === "") return;
        void apply(
          members.map((thread) => ({ thread, group: { id: group.id, name } })),
          m(msg("Could not rename group")),
        );
      },
    });
  });

  const ungroup = useStableCallback((groupId: string) => {
    const members = groupMembers(groupId);
    if (members.length === 0) return;
    Dialog.confirm({
      title: m(msg("Ungroup threads?")),
      message: m(msg("Threads stay in their current lists.")),
      confirmText: m(msg("Ungroup threads")),
      onConfirm: () => {
        void apply(
          members.map((thread) => ({ thread, group: null })),
          m(msg("Could not ungroup threads")),
        );
      },
    });
  });

  const moveGroup = useStableCallback((groupId: string, direction: "up" | "down") => {
    void (async () => {
      const title = m(msg("Could not move group"));
      if (getPendingThreadOrder() !== null || appAtomRegistry.get(threadDropBusyAtom)) return;
      if (appAtomRegistry.get(steadyShellsHoldingAtom)) showLatestThreadRows();
      if (appAtomRegistry.get(steadyShellsHoldingAtom)) return;
      const threads = appAtomRegistry.get(steadyNavigationThreadShellsAtom);
      const live = threads.filter((thread) => thread.group?.id === groupId);
      if (live.length === 0) return;
      const section = live[0]!.pinnedAt != null ? "pinned" : "active";
      const configs = appAtomRegistry.get(environmentServerConfigsAtom);
      const connected = new Set(appAtomRegistry.get(connectedEnvironmentIdsAtom));
      const ordered = adjacentGroupMembers(
        getThreadListV2OrderedSection({
          threads,
          section,
          now: new Date().toISOString(),
          queuedThreadKeys: appAtomRegistry.get(queuedThreadKeysAtom),
          settlementEnvironmentIds: new Set(configs.keys()),
          snoozeEnvironmentIds: new Set(configs.keys()),
        }),
      );
      // Only the rows this shelf lists move, as the desktop heading does in Pinned.
      const members = ordered.filter((thread) => thread.group?.id === groupId);
      if (members.length === 0) return;
      if (!members.every(canOperate)) {
        Dialog.alert(title, m(msg("This connection cannot change threads.")));
        return;
      }
      if (
        !members.every(
          (thread) => configs.has(thread.environmentId) && connected.has(thread.environmentId),
        )
      ) {
        Dialog.alert(
          title,
          m(
            msg(
              "This environment's server does not support reordering these threads. Update the server to arrange them.",
            ),
          ),
        );
        return;
      }
      const byKey = new Map(
        threads.map((thread) => [scopedThreadKey(thread.environmentId, thread.id), thread]),
      );
      const planner = createThreadBlockMovePlanner({
        ordered,
        allThreads: threads,
        section,
        reorderableEnvironmentIds: new Set(
          [...configs.keys()].filter((environmentId) => connected.has(environmentId)),
        ),
        blockIdOf: (id) => byKey.get(id)?.group?.id ?? id,
      });
      const assignments = planner(
        new Set(members.map((thread) => scopedThreadKey(thread.environmentId, thread.id))),
        direction,
      );
      if (assignments === null) return;
      const reorder = section === "pinned" ? reorderPinned : reorderActive;
      appAtomRegistry.set(threadDropBusyAtom, true);
      for (const assignment of assignments) {
        const target = byKey.get(assignment.id);
        if (target === undefined) continue;
        const result = await reorder({
          environmentId: target.environmentId,
          input: { threadId: target.id, orderKey: assignment.orderKey },
        });
        if (result._tag === "Failure") {
          appAtomRegistry.set(threadDropBusyAtom, false);
          fail(title, result.cause);
          return;
        }
      }
      appAtomRegistry.set(threadDropBusyAtom, false);
    })();
  });

  const runGroup = useStableCallback(
    async (
      groupId: string,
      title: string,
      run: (
        thread: EnvironmentThreadShell,
      ) => Promise<{ _tag: string; cause?: Cause.Cause<unknown> }>,
    ) => {
      const members = groupMembers(groupId);
      if (members.length === 0) return;
      if (!members.every(canOperate)) {
        Dialog.alert(title, m(msg("This connection cannot change threads.")));
        return;
      }
      const results = await Promise.all(members.map(run));
      const failed = results.find((result) => result._tag === "Failure");
      if (failed !== undefined && failed._tag === "Failure") fail(title, failed.cause);
    },
  );

  const settleGroup = useStableCallback((groupId: string, settled: boolean) => {
    const title = settled ? m(msg("Could not reopen group")) : m(msg("Could not settle group"));
    void runGroup(groupId, title, (thread) =>
      settled
        ? unsettleThread({
            environmentId: thread.environmentId,
            input: { threadId: thread.id, reason: "user" },
          })
        : settleThread({
            environmentId: thread.environmentId,
            input: { threadId: thread.id },
          }),
    );
  });

  const snoozeGroup = useStableCallback((groupId: string, snoozedUntil: string) => {
    void runGroup(groupId, m(msg("Could not snooze group")), (thread) =>
      snoozeThread({
        environmentId: thread.environmentId,
        input: { threadId: thread.id, snoozedUntil },
      }),
    );
  });

  const wakeGroup = useStableCallback((groupId: string) => {
    void runGroup(groupId, m(msg("Could not wake group")), (thread) =>
      unsnoozeThread({
        environmentId: thread.environmentId,
        input: { threadId: thread.id, reason: "user" },
      }),
    );
  });

  const collapsedGroups = AsyncResult.isSuccess(preferencesResult)
    ? preferencesResult.value.threadListCollapsedGroups
    : undefined;
  const collapsedGroupIds = useMemo(() => new Set(collapsedGroups ?? []), [collapsedGroups]);
  const toggleGroup = useStableCallback((groupId: string) => {
    if (!AsyncResult.isSuccess(preferencesResult)) return;
    void savePreferences({
      transform: (current) => {
        const next = new Set(current.threadListCollapsedGroups ?? []);
        if (!next.delete(groupId)) next.add(groupId);
        return { threadListCollapsedGroups: [...next] };
      },
    });
  });

  return useMemo(
    () => ({
      groups,
      moveAvailability,
      addToGroup,
      removeFromGroup,
      renameGroup,
      ungroup,
      moveGroup,
      settleGroup,
      snoozeGroup,
      wakeGroup,
      collapsedGroupIds,
      toggleGroup,
    }),
    [
      groups,
      moveAvailability,
      addToGroup,
      removeFromGroup,
      renameGroup,
      ungroup,
      moveGroup,
      settleGroup,
      snoozeGroup,
      wakeGroup,
      collapsedGroupIds,
      toggleGroup,
    ],
  );
}
