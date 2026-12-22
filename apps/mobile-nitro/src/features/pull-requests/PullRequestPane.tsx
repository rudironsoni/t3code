import {
  NavigationProvider,
  type StackNavigationProp,
  useNavigation,
  useRoute,
} from "nitro-ui-navigation";
import { View } from "nitro-ui-renderer";
import {
  Activity,
  type ComponentType,
  type Dispatch,
  memo,
  type SetStateAction,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";

import { PaneControlsContext } from "../../navigation/paneControls.ts";
import { SplitRoleContext, useInspectorPane } from "../../navigation/splitView.ts";
import { randomUUID } from "../../platform/native.ts";
import type { DetailRoutes } from "../../routes.ts";
import { PullRequestGuideStopScreen } from "./guide/PullRequestGuideStopScreen.tsx";
import { PullRequestDiffScreen } from "./PullRequestDiffScreen.tsx";
import { PullRequestDiscussionScreen } from "./PullRequestDiscussionScreen.tsx";
import { PullRequestFilesScreen } from "./PullRequestFilesScreen.tsx";
import { PullRequestScreen } from "./PullRequestScreen.tsx";

const SCREENS = {
  PullRequest: PullRequestScreen,
  PullRequestDiff: PullRequestDiffScreen,
  PullRequestFiles: PullRequestFilesScreen,
  PullRequestGuideStop: PullRequestGuideStopScreen,
  PullRequestDiscussion: PullRequestDiscussionScreen,
} satisfies Partial<Record<keyof DetailRoutes, ComponentType>>;

type PaneRouteName = keyof typeof SCREENS;
type PullRequestParams = DetailRoutes["PullRequest"];

interface PaneEntry {
  readonly key: string;
  readonly name: PaneRouteName;
  readonly params: PullRequestParams;
}
type PaneStack = readonly [PaneEntry, ...PaneEntry[]];

function pullRequestKey(params: PullRequestParams): string {
  return [
    params.environmentId,
    params.projectId,
    params.host ?? "",
    params.repository,
    params.number,
  ].join("\0");
}

function rootEntry(params: PullRequestParams): PaneEntry {
  return { key: pullRequestKey(params), name: "PullRequest", params };
}

function stepBack(stack: PaneStack): PaneStack {
  return stackBackTo(stack, Math.max(stack.length - 2, 0));
}

/** The stack down to `index`, whose entry takes `params`. */
function stackBackTo(stack: PaneStack, index: number, params: object = {}): PaneStack {
  const [root, ...rest] = stack
    .slice(0, index + 1)
    .map((entry, at) =>
      at === index ? { ...entry, params: { ...entry.params, ...params } } : entry,
    );
  return root === undefined ? stack : [root, ...rest];
}

/**
 * A pull request beside its thread's chat. Its diff, files, guide stops and discussions open inside
 * the pane; every other screen opens over the thread.
 */
export const PullRequestPane = memo(function PullRequestPane(props: {
  readonly target: PullRequestParams;
}) {
  const [shown, setShown] = useState(props.target);
  const [stack, setStack] = useState<PaneStack>(() => [rootEntry(props.target)]);
  if (shown !== props.target) {
    setShown(props.target);
    setStack([rootEntry(props.target)]);
  }
  const threadNavigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const paneActive = useInspectorPane()?.active !== false;
  const stepsBack = stack.length > 1 && paneActive;
  // Android's Back leaves the pane's screens before it leaves the thread.
  useLayoutEffect(() => {
    if (!stepsBack) return;
    threadNavigation.setOptions({ onAndroidBackPress: () => setStack(stepBack) });
    return () => threadNavigation.setOptions({ onAndroidBackPress: undefined });
  }, [stepsBack, threadNavigation]);
  return (
    <SplitRoleContext.Provider value="inspector">
      {stack.map((entry, index) => (
        <Activity key={entry.key} mode={index === stack.length - 1 ? "visible" : "hidden"}>
          <PaneScreen entry={entry} first={index === 0} setStack={setStack} />
        </Activity>
      ))}
    </SplitRoleContext.Provider>
  );
});

function PaneScreen(props: {
  readonly entry: PaneEntry;
  readonly first: boolean;
  readonly setStack: Dispatch<SetStateAction<PaneStack>>;
}) {
  const { entry, first, setStack } = props;
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const threadRoute = useRoute();
  const route = useMemo(
    () => ({ ...threadRoute, key: entry.key, name: entry.name, params: entry.params }),
    [entry, threadRoute],
  );
  const originThreadId = entry.params.originThreadId;
  const paneNavigation = useMemo(() => {
    const inPane = (name: string): name is PaneRouteName => Object.hasOwn(SCREENS, name);
    const goBack = () => setStack(stepBack);
    // The navigator's own signatures are generic per route name, which an override can't restate.
    const overrides = {
      push: (name: keyof DetailRoutes, params: PullRequestParams) => {
        if (!inPane(name)) {
          navigation.push(name as "PullRequest", params);
          return;
        }
        const next = { ...params, ...(originThreadId === undefined ? {} : { originThreadId }) };
        const key = randomUUID();
        setStack((stack) => {
          const open =
            name === "PullRequest"
              ? stack.findLastIndex(
                  (candidate) =>
                    candidate.name === name &&
                    pullRequestKey(candidate.params) === pullRequestKey(next),
                )
              : -1;
          return open < 0
            ? [...stack, { key, name, params: next }]
            : stackBackTo(stack, open, next);
        });
      },
      popTo: (name: keyof DetailRoutes, params: PullRequestParams) => {
        if (!inPane(name)) {
          navigation.popTo(name as "PullRequest", params);
          return;
        }
        const key = randomUUID();
        setStack((stack) => {
          const index = stack.findLastIndex((candidate) => candidate.name === name);
          return index < 0 ? [...stack, { key, name, params }] : stackBackTo(stack, index, params);
        });
      },
      setParams: (params: object) =>
        setStack((stack) => {
          const [root, ...rest] = stack.map((candidate) =>
            candidate.key === entry.key
              ? { ...candidate, params: { ...candidate.params, ...params } }
              : candidate,
          );
          return root === undefined ? stack : [root, ...rest];
        }),
      goBack,
      pop: goBack,
    };
    return { ...navigation, ...overrides } as unknown as typeof navigation;
  }, [entry.key, navigation, originThreadId, setStack]);

  const onMaximize = () => {
    const { navigationUrl: _url, navigationId: _id, ...followed } = entry.params;
    // The pull request's link was followed here already; a diff needs its own to scroll to it.
    navigation.push(
      entry.name as "PullRequest",
      entry.name === "PullRequest" ? followed : entry.params,
    );
  };
  const Screen = SCREENS[entry.name];
  return (
    <NavigationProvider route={route} navigation={paneNavigation}>
      <PaneControlsContext.Provider
        value={{ onBack: first ? null : () => paneNavigation.goBack(), onMaximize }}
      >
        <View layout={{ flex: 1 }}>
          <Screen />
        </View>
      </PaneControlsContext.Provider>
    </NavigationProvider>
  );
}
