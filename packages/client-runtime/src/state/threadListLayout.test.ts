import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { mSource, type M } from "gt-i18n";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import {
  draftIconColor,
  editedThreadGroup,
  groupDraft,
  threadGroupEdits,
} from "../threadGroupEditor.ts";
import { previewThreads } from "../threadRowPreviewThreads.ts";
import { threadGroupEditTargets } from "./threadGroups.ts";
import {
  computeThreadMoveAvailability,
  createPendingThreadOrder,
  createThreadMovePlanner,
} from "./threadOrder.ts";
import { sortActiveThreadsByOrderKey } from "./threadSort.ts";
// Import through the same entry as the apps so threadList.ts initializes before threadListLayout.ts.
import {
  buildThreadListItems,
  buildThreadListRowItems,
  changeThreadSwipe,
  DEFAULT_THREAD_SWIPES,
  getThreadListOrderedSection,
  partitionThreadList,
  resolveThreadGroupHeadingAction,
  resolveThreadSwipeButtons,
  threadGroupHeadingsEqual,
  threadListRowsAreEqual,
  threadTitleActions,
  type ThreadListItem,
} from "./threadList.ts";

const NOW = "2026-06-02T00:00:00.000Z";
const [pinned, active, working, settledOpen, settledOther] = previewThreads({
  environmentId: EnvironmentId.make("environment-1"),
  providerInstanceId: ProviderInstanceId.make("codex"),
  now: Date.parse(NOW),
  random: null,
}).map((sample) => ({ ...sample.thread, pinnedAt: null, settledOverride: null }));

it("offers the matching pin action in the title menu only for eligible threads", () => {
  const thread = active!;
  expect(threadTitleActions(thread, NOW)?.pin).toBe("pinThread");
  expect(threadTitleActions({ ...thread, pinnedAt: NOW }, NOW)?.pin).toBe("unpinThread");
  expect(threadTitleActions({ ...thread, archivedAt: NOW }, NOW)).toBeNull();
});

it("keeps flat project-folder rows in send order when threads share a hidden group", () => {
  const group = { id: "group-a", name: "Alpha" };
  const at = (minute: number) => `2026-06-01T00:0${minute}:00.000Z`;
  const thread = (id: string, sentAt: string, inGroup: boolean) => ({
    ...active!,
    id: ThreadId.make(id),
    createdAt: at(0),
    latestUserAuthoredMessageAt: sentAt,
    group: inGroup ? group : null,
  });
  const { activeThreads } = partitionThreadList({
    threads: [
      thread("older-grouped", at(1), true),
      thread("latest", at(3), false),
      thread("middle-grouped", at(2), true),
    ],
    now: NOW,
    sortActiveBySend: true,
    isWorking: () => false,
  });
  expect(activeThreads.map((row) => row.id)).toEqual(["latest", "middle-grouped", "older-grouped"]);
});

it("lists a thread group under a heading in each project folder that holds its threads", () => {
  const thread = (id: string, project: string, minute: number, grouped = true) => ({
    ...active!,
    id: ThreadId.make(id),
    projectId: ProjectId.make(project),
    createdAt: "2026-06-01T00:00:00.000Z",
    latestUserAuthoredMessageAt: `2026-06-01T00:0${minute}:00.000Z`,
    group: grouped ? { id: "shared", name: "Shared" } : null,
  });
  const threads = [
    thread("a-late", "a", 5),
    // Sent between the group's threads: it must not split them.
    thread("a-alone", "a", 4, false),
    thread("a-early", "a", 3),
    thread("b", "b", 2),
  ];
  const rows = (toggledGroupKeys: ReadonlySet<string> = new Set(), listed = threads) => {
    const layout = buildThreadListItems({
      threads: listed,
      environmentId: null,
      searchQuery: "",
      now: NOW,
      isWorking: () => false,
      toggledGroupKeys,
      selectedThreadKey: `${active!.environmentId}:b`,
      projectFolders: {
        groups: ["a", "b"].map((key) => ({
          key,
          memberProjectRefs: [
            { environmentId: active!.environmentId, projectId: ProjectId.make(key) },
          ],
        })),
        collapsedKeys: new Set(),
        showAllKeys: new Set(),
      },
    });
    return buildThreadListRowItems({ ...layout, pendingTasks: [] });
  };
  const labels = (items: ReturnType<typeof rows>) =>
    items.map((row) =>
      row.type === "list-thread"
        ? `${row.item.thread.id}${row.item.groupEnd ? ":end" : ""}`
        : row.type === "list-group"
          ? `group:${row.heading.count}`
          : row.type,
    );
  const folder = "list-project-folder";
  const open = rows();
  expect(labels(open)).toEqual([
    folder,
    "group:2",
    "a-late",
    "a-early:end",
    "a-alone",
    folder,
    "group:1",
    "b:end",
  ]);
  expect(new Set(open.map((row) => row.key)).size).toBe(open.length);
  expect(labels(rows(new Set(["shared"])))).toEqual([
    folder,
    "group:2",
    "a-alone",
    folder,
    "group:1",
    "b:end",
  ]);
  // A captain brings its group to the top of its folder, however long ago it got a message.
  const captain = { ...thread("a-captain", "a", 1), captain: { promotedAt: NOW } };
  const alone = thread("a-latest", "a", 6, false);
  expect(labels(rows(new Set(), [...threads, captain, alone])).slice(0, 7)).toEqual([
    folder,
    "group:3",
    "a-captain",
    "a-late",
    "a-early:end",
    "a-latest",
    "a-alone",
  ]);
});

it("swaps Snooze into full swipe without promoting the second button when snooze is gated", () => {
  const swipes = changeThreadSwipe(DEFAULT_THREAD_SWIPES, "full", "snooze");
  expect(swipes).toEqual({ full: "snooze", secondary: "settle" });
  const defaults = { primary: "settle", secondary: "snooze" } as const;
  expect(resolveThreadSwipeButtons(defaults, swipes, active!, true, true)).toEqual({
    primary: "snooze",
    secondary: "settle",
  });
  const copy = changeThreadSwipe(swipes, "secondary", "copy-thread");
  const gated = { primary: "settle", secondary: null } as const;
  expect(resolveThreadSwipeButtons(gated, copy, active!, true, true)).toEqual({
    primary: null,
    secondary: "copy-thread",
  });
  expect(resolveThreadSwipeButtons(gated, copy, active!, false, true)).toEqual({
    primary: null,
    secondary: null,
  });
  const wake = { primary: "unsnooze", secondary: null } as const;
  expect(resolveThreadSwipeButtons(wake, swipes, active!, true, true)).toEqual(wake);
});

describe("buildThreadListItems", () => {
  it("starts each shelf where its rows begin and keeps the open thread under a collapsed one", () => {
    const threads = [
      { ...settledOther!, settledOverride: "settled" as const },
      working!,
      active!,
      { ...settledOpen!, settledOverride: "settled" as const },
      { ...pinned!, pinnedAt: "2026-06-01T00:00:00.000Z" },
    ];
    const layout = buildThreadListItems({
      threads,
      environmentId: null,
      searchQuery: "",
      now: NOW,
      workingShelfEnabled: true,
      isWorking: (thread) => thread.id === working!.id,
      workingShelfExpanded: true,
      settledShelfExpanded: false,
      selectedThreadKey: `${settledOpen!.environmentId}:${settledOpen!.id}`,
    });

    expect(layout.items.map((item) => [item.thread.id, item.variant, item.pinned])).toEqual([
      [pinned!.id, "card", true],
      [active!.id, "card", false],
      [working!.id, "card", false],
      [settledOpen!.id, "slim", false],
    ]);
    expect(layout).toMatchObject({
      workingCount: 1,
      workingShelfHeaderIndex: 2,
      snoozedShelfHeaderIndex: null,
      settledCount: 2,
      settledShelfHeaderIndex: 3,
    });

    const rows = buildThreadListRowItems({
      ...layout,
      pendingTasks: [],
      workingShelfExpanded: true,
      settledShelfExpanded: false,
    });
    expect(rows.map((row) => (row.type === "list-thread" ? row.item.thread.id : row.type))).toEqual(
      [
        pinned!.id,
        active!.id,
        "list-working-shelf",
        working!.id,
        "list-settled-shelf",
        settledOpen!.id,
      ],
    );
  });

  it("lays out collapsible group headings and shares snooze wake labels", () => {
    const groupA = { id: "group-a", name: "Alpha" };
    const icon = { kind: "lucide", name: "bug", color: "red" } as const;
    const groupB = { id: "group-b", name: "Beta" };
    const wakeAt = "2026-06-03T09:00:00.000Z";
    const threads = [
      {
        ...settledOther!,
        id: ThreadId.make("archived"),
        archivedAt: NOW,
        group: { ...groupA, icon: { ...icon, name: "star" } },
      },
      {
        ...settledOther!,
        id: ThreadId.make("hidden"),
        environmentId: EnvironmentId.make("hidden"),
        group: { ...groupA, icon },
      },
      { ...active!, group: groupA, pullRequests: working!.pullRequests },
      {
        ...working!,
        group: groupA,
        pullRequests: [...working!.pullRequests, ...pinned!.pullRequests],
      },
      { ...pinned!, pinnedAt: null, group: null },
      {
        ...settledOther!,
        id: settledOpen!.id,
        snoozedUntil: wakeAt,
        group: groupB,
      },
      {
        ...settledOther!,
        snoozedUntil: wakeAt,
        group: groupB,
      },
    ];
    const selectedKey = `${settledOpen!.environmentId}:${settledOpen!.id}`;
    const layout = buildThreadListItems({
      threads,
      environmentId: active!.environmentId,
      searchQuery: "",
      now: NOW,
      snoozedShelfExpanded: true,
      selectedThreadKey: selectedKey,
      toggledGroupKeys: new Set([groupA.id]),
    });

    const rows = buildThreadListRowItems({
      ...layout,
      pendingTasks: [],
      snoozedShelfExpanded: true,
      snoozeLabelNow: NOW,
    });

    const heading = layout.groupHeadings![0]!.heading;

    expect(heading.group.icon).toEqual(icon);
    expect(threadGroupEditTargets(threads, groupA.id).map((thread) => thread.id)).toEqual([
      "hidden",
      active!.id,
      working!.id,
    ]);
    const draft = groupDraft(groupA, threads);
    expect(editedThreadGroup({ ...draft, name: "Renamed" })?.icon).toEqual(icon);
    expect(editedThreadGroup({ ...draft, iconName: undefined })).toEqual(groupA);
    const live = { ...groupA, name: "Remote", icon: { ...icon, name: "star" } };
    const members = [{ ...active!, group: live }];
    expect(threadGroupEdits({ ...draft, name: "Local" }, members)[0]?.group).toEqual({
      ...live,
      name: "Local",
    });
    expect(threadGroupEdits({ ...draft, iconName: undefined }, members)[0]?.group).toEqual({
      id: groupA.id,
      name: live.name,
    });
    expect(threadGroupHeadingsEqual(heading, { ...heading, group: groupA })).toBe(false);
    expect(rows[0]).toMatchObject({ heading: { pullRequestCount: 2 } });
    // Active groupA is toggled collapsed (no selected thread -> 0 rows under its heading).
    // Snoozed groupB starts collapsed, keeping only the selected thread with groupEnd/groupActive.
    expect(
      rows.map((row) =>
        row.type === "list-group"
          ? `group:${row.heading.section}:${row.heading.group.id}:${row.heading.collapsed}:${row.sharedWakeLabelText !== undefined}`
          : row.type === "list-thread"
            ? `${row.item.thread.id}:end=${row.item.groupEnd === true}:active=${row.item.groupActive === true}:wake=${row.snoozeWakeLabelText !== undefined}:div=${row.showTrailingDivider}`
            : row.type,
      ),
    ).toEqual([
      "group:active:group-a:true:false",
      `${pinned!.id}:end=false:active=false:wake=false:div=false`,
      "list-snoozed-shelf",
      "group:snoozed:group-b:true:true",
      `${settledOpen!.id}:end=true:active=true:wake=false:div=false`,
    ]);
  });

  it("sorts pinned and active threads once per shell update for move order and layout", () => {
    const at = (minute: number) => `2026-06-01T${String(minute).padStart(2, "0")}:00:00.000Z`;
    // Only the section sorts read order keys here, so key reads count sort passes.
    const keyReads = { pinned: 0, active: 0 };
    const threads = Array.from({ length: 12 }, (_, index) =>
      Object.defineProperties(
        {
          ...active!,
          id: ThreadId.make(`thread-${index}`),
          createdAt: at(index),
          updatedAt: at(index),
          pinnedAt: index < 4 ? at(index) : null,
          settledOverride: index >= 9 ? ("settled" as const) : null,
        },
        {
          pinOrderKey: { get: () => (keyReads.pinned++, null) },
          activeOrderKey: { get: () => (keyReads.active++, null) },
        },
      ),
    );
    const shellUpdate = (input: typeof threads) => {
      keyReads.pinned = 0;
      keyReads.active = 0;
      const order = [
        ...getThreadListOrderedSection({ threads: input, section: "pinned", now: NOW }),
        ...getThreadListOrderedSection({ threads: input, section: "active", now: NOW }),
      ];
      const layout = buildThreadListItems({
        threads: input,
        environmentId: null,
        searchQuery: "",
        now: NOW,
      });
      return { order, layout, reads: { ...keyReads } };
    };
    shellUpdate(threads);
    const updated = threads.map((thread) =>
      thread.id === "thread-6" ? { ...thread, title: "Renamed" } : thread,
    );
    const { order, layout, reads } = shellUpdate(updated);
    keyReads.active = 0;
    sortActiveThreadsByOrderKey(updated.slice(4, 9), undefined, updated);
    expect(
      [reads.pinned, reads.active],
      "order key reads by pinned and active sorts for one shell update",
    ).toEqual([0, keyReads.active]);
    expect(layout.items.slice(0, order.length).map((item) => item.thread)).toEqual(order);
  });
});

it("selects a group color only while the draft has a colored icon", () => {
  const draft = groupDraft({ id: "group-a", name: "Alpha" }, []);
  expect(draftIconColor(draft)).toBeUndefined();
  expect(draftIconColor({ ...draft, iconName: "star" })).toBe(draft.color);
  expect(draftIconColor({ ...draft, mode: "monogram" })).toBe(draft.color);
  expect(draftIconColor({ ...draft, mode: "emoji", iconName: "star" })).toBeUndefined();
});

it.each(["pinned", "active"] as const)("moves a whole group within %s", (section) => {
  const { environmentId } = active!;
  const row = (id: string, orderKey: string | null, groupId?: string) => ({
    ...active!,
    id: ThreadId.make(id),
    pinnedAt: section === "pinned" ? NOW : null,
    pinOrderKey: orderKey,
    activeOrderKey: orderKey,
    group: groupId ? { id: groupId, name: groupId } : null,
  });
  type Rows = ReadonlyArray<ReturnType<typeof row>>;
  const listed = (threads: Rows) =>
    getThreadListOrderedSection({ threads, section, now: NOW }).map(({ id }) => String(id));
  const move = (threads: Rows, groupId: string, direction: "up" | "down") => {
    const ordered = getThreadListOrderedSection({ threads, section, now: NOW });
    const movedId = `${environmentId}:${ordered.find(({ group }) => group?.id === groupId)!.id}`;
    const assignments = createThreadMovePlanner({
      ordered,
      section,
      reorderableEnvironmentIds: new Set([environmentId]),
    })(movedId, direction, groupId);
    if (!assignments) return null;
    // Threads outside the group keep their keys: a rewrite would send a command for each.
    if (ordered.every((thread) => thread.pinOrderKey ?? thread.activeOrderKey))
      expect(assignments).toHaveLength(ordered.filter(({ group }) => group?.id === groupId).length);
    const keys = new Map(assignments.map(({ id, orderKey }) => [id, orderKey]));
    const saved = threads.map((thread) => {
      const orderKey = keys.get(`${environmentId}:${thread.id}`);
      return orderKey ? { ...thread, pinOrderKey: orderKey, activeOrderKey: orderKey } : thread;
    });
    const pending = createPendingThreadOrder({
      ordered,
      section,
      movedId,
      direction,
      groupId,
      assignments,
    });
    // The held order must match the saved one, or the rows jump when the moves arrive.
    expect(pending.orderedIds.map((id) => id.split(":")[1])).toEqual(listed(saved));
    return saved;
  };
  const moves = (threads: Rows, writable = [environmentId]) => {
    const layout = buildThreadListItems({
      threads,
      environmentId: null,
      searchQuery: "",
      now: NOW,
      isWorking: () => false,
    });
    const moveAvailability = computeThreadMoveAvailability({
      ordered: getThreadListOrderedSection({ threads, section, now: NOW }),
      section,
      reorderableEnvironmentIds: new Set(writable),
    });
    return buildThreadListRowItems({ ...layout, pendingTasks: [], moveAvailability }).flatMap(
      (item) =>
        item.type === "list-group"
          ? [[item.heading.group.id, item.move?.canMoveUp, item.move?.canMoveDown]]
          : [],
    );
  };

  const threads = [
    row("a", "b", "g1"),
    row("b", "c", "g1"),
    row("c", "d", "g2"),
    row("d", section === "pinned" ? "e" : "ab"),
  ];
  const down = move(threads, "g1", "down")!;
  expect(listed(down)).toEqual(["c", "a", "b", "d"]);
  expect(listed(move(down, "g1", "up")!)).toEqual(["a", "b", "c", "d"]);
  expect(move(threads, "g1", "up")).toBeNull();
  // Active keeps groups above ungrouped threads, so only Pinned has a step past the last one.
  const last = move(down, "g1", "down");
  expect(last && listed(last)).toEqual(section === "pinned" ? ["c", "d", "a", "b"] : null);
  expect(moves(down)).toEqual([
    ["g2", false, true],
    ["g1", true, section === "pinned"],
  ]);
  expect(moves(down, [])).toEqual([
    ["g2", false, false],
    ["g1", false, false],
  ]);
  const unarranged = threads.map((thread) => ({
    ...thread,
    pinOrderKey: null,
    activeOrderKey: null,
  }));
  const first = getThreadListOrderedSection({ threads: unarranged, section, now: NOW }).find(
    (thread) => thread.group,
  );
  const swapped = listed(move(unarranged, first!.group!.id, "down")!);
  expect(swapped).not.toEqual(listed(unarranged));
});

it("keeps a captain's group above the others and moves groups among their own kind", () => {
  const { environmentId } = active!;
  const row = (id: string, key: string, groupId: string | null, captain = false) => ({
    ...active!,
    id: ThreadId.make(id),
    activeOrderKey: key,
    group: groupId ? { id: groupId, name: groupId } : null,
    ...(captain ? { captain: { promotedAt: NOW } } : {}),
  });
  const threads = [
    row("plain", "b", "g1"),
    row("member", "c", "led"),
    row("lead", "d", "led", true),
    row("plain-2", "e", "g2"),
    row("loose", "f", null),
    row("loose-captain", "g", null, true),
    // A thread the captain runs keeps its group, but lists under the captain only.
    {
      ...row("worker", "a", "led"),
      lineage: {
        ...active!.lineage,
        parentThreadId: ThreadId.make("lead"),
        relationshipToParent: "subagent" as const,
      },
    },
  ];
  const ordered = getThreadListOrderedSection({ threads, section: "active", now: NOW });
  const order = {
    ordered,
    section: "active",
    reorderableEnvironmentIds: new Set([environmentId]),
  } as const;
  const rows = (pendingOrder: ReturnType<typeof createPendingThreadOrder> | null = null) => {
    const layout = buildThreadListItems({
      threads,
      environmentId: null,
      searchQuery: "",
      now: NOW,
      isWorking: () => false,
      pendingOrder,
    });
    return buildThreadListRowItems({
      ...layout,
      pendingTasks: [],
      moveAvailability: computeThreadMoveAvailability(order),
    }).map((item) =>
      item.type === "list-group"
        ? [item.heading.group.id, item.heading.count, item.move?.canMoveUp, item.move?.canMoveDown]
        : item.type === "list-thread"
          ? String(item.item.thread.id)
          : item.type,
    );
  };
  const captains = [["led", 2, false, false], "member", "lead", "loose-captain"];
  expect(rows()).toEqual([
    ...captains,
    ["g1", 1, false, true],
    "plain",
    ["g2", 1, true, false],
    "plain-2",
    "loose",
  ]);
  const move = { movedId: `${environmentId}:plain`, direction: "down", groupId: "g1" } as const;
  const assignments = createThreadMovePlanner(order)(move.movedId, "down", "g1")!;
  expect(assignments.map(({ id }) => id)).toEqual([move.movedId]);
  const held = rows(createPendingThreadOrder({ ...order, ...move, assignments }));
  expect(held.filter((item) => typeof item === "string")).toEqual([
    "member",
    "lead",
    "loose-captain",
    "plain-2",
    "plain",
    "loose",
  ]);
});

it("runs a group heading's Pin and Snooze on the group's current threads", () => {
  const group = { id: "group-a", name: "Alpha" };
  const pinnedAt = "2026-06-01T00:00:00.000Z";
  const threads = [
    { ...pinned!, pinnedAt, group },
    { ...active!, group },
    // Pinned on a machine the list filters out: it would keep the group in Pinned.
    { ...settledOther!, environmentId: EnvironmentId.make("hidden"), pinnedAt, group },
  ];
  const headingIn = (environmentId: EnvironmentId | null, list = threads) =>
    buildThreadListItems({ threads: list, environmentId, searchQuery: "", now: NOW })
      .groupHeadings![0]!.heading;
  const ids = (plan: ReturnType<typeof resolveThreadGroupHeadingAction>) =>
    "threads" in plan ? [plan.kind, plan.threads.map((thread) => thread.id)] : [plan.kind];

  const pinnedHeading = headingIn(active!.environmentId);
  expect(pinnedHeading.section).toBe("pinned");
  expect(
    ids(
      resolveThreadGroupHeadingAction({ heading: pinnedHeading, action: "pin", threads, now: NOW }),
    ),
  ).toEqual(["unpin", [pinned!.id, settledOther!.id]]);

  const unpinned = threads.slice(0, 2).map((thread) => ({ ...thread, pinnedAt: null }));
  const activeHeading = headingIn(null, unpinned);
  expect(
    ids(
      resolveThreadGroupHeadingAction({
        heading: activeHeading,
        action: "pin",
        threads: unpinned,
        now: NOW,
      }),
    ),
  ).toEqual(["pin", activeHeading.threadKeys.map((key) => key.split(":")[1])]);
  // A thread that left the group since the heading rendered is not changed.
  expect(
    ids(
      resolveThreadGroupHeadingAction({
        heading: activeHeading,
        action: "settle",
        threads: [unpinned[0]!, { ...unpinned[1]!, group: null }],
        now: NOW,
      }),
    ),
  ).toEqual(["settle", [unpinned[0]!.id]]);
  // The first snooze has expired, but the second thread moved to Snoozed while the picker was open.
  expect(
    ids(
      resolveThreadGroupHeadingAction({
        heading: activeHeading,
        action: "snooze",
        threads: [
          { ...unpinned[0]!, snoozedUntil: NOW },
          { ...unpinned[1]!, snoozedAt: NOW, snoozedUntil: "2026-06-03T00:00:00.000Z" },
        ],
        now: NOW,
      }),
    ),
  ).toEqual(["snooze", [unpinned[0]!.id]]);
  expect(
    resolveThreadGroupHeadingAction({
      heading: activeHeading,
      action: "snooze",
      threads: [unpinned[0]!, { ...unpinned[1]!, hasPendingApprovals: true }],
      now: NOW,
    }),
  ).toMatchObject({ kind: "cannot-snooze", thread: { id: active!.id } });
  expect(
    resolveThreadGroupHeadingAction({
      heading: activeHeading,
      action: "snooze",
      threads: [unpinned[0]!, { ...unpinned[1]!, pendingGuestMessageCount: 1 }],
      now: NOW,
    }),
  ).toMatchObject({
    kind: "cannot-snooze",
    reason: "A guest sent this thread a message. Review it before snoozing the thread.",
  });
});

describe("buildThreadListRowItems time labels", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reads the clock and the shell's status on every build", () => {
    vi.useFakeTimers({ now: Date.parse(NOW) });
    const ago = (clock: string) => `2026-06-01T${clock}:00.000Z`;
    const thread = {
      ...settledOther!,
      latestRun: null,
      runtime: null,
      settledAt: ago("22:30"),
      latestUserMessageAt: null,
      updatedAt: ago("23:55"),
    };
    const row = (
      shell: ThreadListItem["thread"],
      extra: Partial<ThreadListItem> = {},
    ): ThreadListItem => ({
      thread: shell,
      variant: "card",
      snoozed: false,
      pinned: false,
      wokeAt: null,
      isLast: false,
      ...extra,
    });
    const labels = (items: ReadonlyArray<ThreadListItem>, resolve: M = mSource) =>
      buildThreadListRowItems({ items, pendingTasks: [], resolve }).map((entry) =>
        entry.type === "list-thread" ? entry.timeLabel : entry.type,
      );

    expect(
      labels([
        row(thread),
        row(thread, { variant: "slim" }),
        row(thread, { variant: "slim", snoozed: true }),
        row(thread, { wokeAt: ago("23:59") }),
        row({ ...thread, updatedAt: "", createdAt: "bad" }),
      ]),
    ).toEqual(["5m", "1h", "5m", "", ""]);

    vi.setSystemTime(Date.parse(NOW) + 60_000);
    expect(labels([row(thread)])).toEqual(["6m"]);
    expect(labels([row(thread)], ((message) => `x${mSource(message)}`) as M)).toEqual(["x6m"]);
    expect(labels([row({ ...thread, hasPendingApprovals: true })])).toEqual([""]);
  });

  const tickRows = (minute: number, threads: ReadonlyArray<ThreadListItem["thread"]>) => {
    const now = `2026-06-02T00:${String(minute).padStart(2, "0")}:00.000Z`;
    vi.setSystemTime(Date.parse(now));
    const items = threads.map((thread): ThreadListItem => ({
      thread,
      variant: thread.settledAt === null ? "card" : "slim",
      snoozed: thread.snoozedUntil != null,
      pinned: false,
      wokeAt: null,
      isLast: false,
    }));
    return buildThreadListRowItems({
      items,
      pendingTasks: [],
      snoozeLabelNow: now,
    });
  };
  const invalidatedRows = (
    before: ReturnType<typeof tickRows>,
    after: ReturnType<typeof tickRows>,
  ) => after.filter((row, index) => !threadListRowsAreEqual(before[index]!, row)).length;

  it("keeps snoozable rows with unchanged labels equal across minute ticks", () => {
    vi.useFakeTimers({ now: Date.parse(NOW) });
    const hoursAgo = (hours: number) =>
      `2026-06-01T${String(24 - hours).padStart(2, "0")}:00:00.000Z`;
    const quiet = { ...settledOther!, latestRun: null, runtime: null, latestUserMessageAt: null };
    const threads = Array.from({ length: 6 }, (_, index) => ({
      ...quiet,
      id: ThreadId.make(`quiet-${index}`),
      updatedAt: hoursAgo(2 + index),
      settledAt: index % 2 === 0 ? null : hoursAgo(3 + index),
    }));
    let previous = tickRows(0, threads);
    let invalidated = 0;
    for (let minute = 1; minute <= 10; minute += 1) {
      const next = tickRows(minute, threads);
      invalidated += invalidatedRows(previous, next);
      previous = next;
    }
    expect(invalidated, "rows invalidated by minute ticks with unchanged labels").toBe(0);
  });

  it("still invalidates rows whose time or wake label changes on a minute tick", () => {
    vi.useFakeTimers({ now: Date.parse(NOW) });
    const quiet = { ...settledOther!, latestRun: null, runtime: null, latestUserMessageAt: null };
    const threads = [
      {
        ...quiet,
        id: ThreadId.make("recent"),
        settledAt: null,
        updatedAt: "2026-06-01T23:55:00.000Z",
      },
      {
        ...quiet,
        id: ThreadId.make("waking"),
        settledAt: null,
        updatedAt: "2026-06-01T20:00:00.000Z",
        snoozedUntil: "2026-06-02T00:05:00.000Z",
      },
    ];
    const before = tickRows(0, threads);
    const after = tickRows(1, threads);
    expect(
      after.map((row) =>
        row.type === "list-thread" ? [row.timeLabel, row.snoozeWakeLabelText] : [],
      ),
    ).toEqual([
      ["6m", undefined],
      ["", "4m"],
    ]);
    expect(
      before.map((row) => (row.type === "list-thread" ? row.snoozeWakeLabelText : "")),
    ).toEqual([undefined, "5m"]);
    expect(invalidatedRows(before, after)).toBe(2);
  });
});
