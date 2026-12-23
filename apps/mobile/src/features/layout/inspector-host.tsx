import type { NativeStackNavigationOptions } from "@react-navigation/native-stack";
import { useGT } from "gt-react-native";
import { use, useSyncExternalStore, type ComponentProps, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";
import { Split, Stack } from "react-native-screens";

import { RenderErrorBoundary, RenderFailureView } from "../../components/RenderErrorBoundary";
import { PaneContext } from "../../components/ui/Pane";
import { GLASS_HEADER_OPTIONS } from "../../native/glass-header-options";
import { NativeColumnContent } from "../../native/NativeColumnContent.ios";
import { V5StackHeader } from "../../native/V5StackHeader.ios";
import { WorkspaceSlotOptionsContext } from "../../native/v5-workspace-context";
import { WORKSPACE_PANE_CSS_EASING, WORKSPACE_PANE_TIMING } from "./workspace-pane-animation";
import {
  InspectorCloseContext,
  InspectorMaximizeContext,
  InspectorStripContext,
  useInspectorBarSlot,
  useInspectorMaximizeIcon,
  type InspectorBarStore,
} from "./inspector-bar-store";
import {
  useMountedInspectorPanes,
  type InspectorContent,
  type InspectorPane,
} from "./inspector-panes";

type HeaderItems = NonNullable<NativeStackNavigationOptions["unstable_headerRightItems"]>;

// A pane without an AppBar has no bar; one with it gets the glass the workspace's screens get.
const PANE_HEADER_OPTIONS = { ...GLASS_HEADER_OPTIONS, headerShown: false };

function PaneHeader(props: { readonly store: InspectorBarStore; readonly strip: ReactNode }) {
  const gt = useGT();
  const options = useSyncExternalStore(props.store.subscribe, props.store.getSnapshot);
  const strip = props.strip;
  const panel = use(InspectorMaximizeContext);
  const maximize = useInspectorMaximizeIcon();
  const rightItems = (options as { unstable_headerRightItems?: HeaderItems } | undefined)
    ?.unstable_headerRightItems;
  // Its own search identity, so opening the inspector doesn't morph the sidebar's search into it.
  return (
    <V5StackHeader
      options={{
        ...PANE_HEADER_OPTIONS,
        ...options,
        // The strip is how the panel moves between tabs, so its bar shows from a pane's first frame
        // and stays while the pane's AppBar is unmounted (Agents and Background work while hidden),
        // instead of UIKit sliding it back in when the AppBar returns.
        ...(strip
          ? {
              headerShown: true,
              headerTitle: () => strip,
              headerTitleMenu: undefined,
              unstable_headerSubtitle: undefined,
            }
          : undefined),
        // Every tab's bar ends with the panel's Maximize, after the pane's own items. The first
        // trailing item sits at the bar's far end.
        ...(strip && panel
          ? {
              unstable_headerRightItems: (itemProps: Parameters<HeaderItems>[0]) => [
                {
                  type: "button" as const,
                  identifier: "inspector-maximize",
                  label: "",
                  accessibilityLabel: maximize.maximized ? gt`Restore panel` : gt`Maximize`,
                  icon: { type: "sfSymbol" as const, name: maximize.icon },
                  onPress: panel.toggle,
                  sharesBackground: false,
                },
                ...(rightItems?.(itemProps) ?? []),
              ],
            }
          : undefined),
      }}
      canGoBack={false}
      searchIdentifier="inspector-search"
    />
  );
}

function PaneScreenContent(props: {
  readonly pane: InspectorPane;
  readonly resetKeys: ReadonlyArray<unknown> | undefined;
  readonly strip?: ReactNode;
  readonly onClose: () => void;
  /**
   * Around the content only, as the header config has to stay the screen's own child. A host
   * passes one always or never, since adding the box would remount the pane.
   */
  readonly contentStyle?: ComponentProps<typeof Animated.View>["style"];
}) {
  const gt = useGT();
  const { store, slot } = useInspectorBarSlot();
  const content = (
    <WorkspaceSlotOptionsContext value={slot}>
      <RenderErrorBoundary
        resetKeys={props.resetKeys}
        renderFallback={(fallback) => (
          <RenderFailureView {...fallback} title={gt`The inspector couldn't be displayed`} />
        )}
      >
        {props.pane.render()}
      </RenderErrorBoundary>
    </WorkspaceSlotOptionsContext>
  );
  return (
    <InspectorCloseContext value={props.onClose}>
      <InspectorStripContext value={props.strip ?? null}>
        <PaneContext value="inspector">
          <PaneHeader store={store} strip={props.strip} />
          {props.contentStyle ? (
            <Animated.View collapsable={false} style={props.contentStyle}>
              <NativeColumnContent>{content}</NativeColumnContent>
              {/* A held pane can trail UIKit's column by a few points; the screen's color fills
                  the gap instead of the column's own background. */}
              <View
                pointerEvents="none"
                className="absolute inset-y-0 left-full w-full bg-screen"
              />
            </Animated.View>
          ) : (
            <NativeColumnContent>{content}</NativeColumnContent>
          )}
        </PaneContext>
      </InspectorStripContext>
    </InspectorCloseContext>
  );
}

/**
 * The inspector column's panes, each a screen of its stack like the detail column's routes.
 * Only the active one is attached, so UIKit sees one bar, one toolbar and one scroll view.
 * The inspector stays mounted without panes: Split.Host recreates its columns when it appears.
 */
export function InspectorColumnScreens(props: {
  readonly content: InspectorContent | undefined;
  readonly onClose: () => void;
  /** Drawn over the active pane. */
  readonly overlay?: ReactNode;
  /**
   * The panes' width while UIKit animates the column to a new one: they would take the new width
   * at once, leaving the column's own background beside them.
   */
  readonly heldWidth?: { readonly width: number; readonly animated: boolean };
}) {
  const panes = useMountedInspectorPanes(props.content);
  const { heldWidth } = props;
  const paneStyle = heldWidth
    ? {
        flex: 1,
        width: heldWidth.width,
        transitionProperty: "width",
        transitionDuration: heldWidth.animated ? WORKSPACE_PANE_TIMING.duration : 0,
        transitionTimingFunction: WORKSPACE_PANE_CSS_EASING,
      }
    : { flex: 1 };
  return (
    <Split.Inspector>
      <Stack.Host>
        {panes.map((pane) => {
          const active = pane.key === props.content?.active;
          return (
            <Stack.Screen
              key={pane.key}
              screenKey={`inspector:${pane.key}`}
              activityMode={active ? "attached" : "detached"}
            >
              <PaneScreenContent
                pane={pane}
                resetKeys={props.content?.resetKeys}
                strip={props.content?.strip}
                onClose={props.onClose}
                contentStyle={paneStyle}
              />
              {active ? props.overlay : null}
            </Stack.Screen>
          );
        })}
      </Stack.Host>
    </Split.Inspector>
  );
}

/** The inspector's panes where it has no column: a native stack with the active one attached. */
export function InspectorPanes(props: {
  readonly content: InspectorContent | undefined;
  readonly onClose: () => void;
}) {
  const panes = useMountedInspectorPanes(props.content);
  if (panes.length === 0) return null;
  return (
    <Stack.Host>
      {panes.map((pane) => (
        <Stack.Screen
          key={pane.key}
          screenKey={`inspector:${pane.key}`}
          activityMode={pane.key === props.content?.active ? "attached" : "detached"}
        >
          <PaneScreenContent
            pane={pane}
            resetKeys={props.content?.resetKeys}
            strip={props.content?.strip}
            onClose={props.onClose}
          />
        </Stack.Screen>
      ))}
    </Stack.Host>
  );
}

/**
 * The panes beside a page, each its own one-screen stack with only the active one shown, so
 * switching swaps them in place. A stack that re-attaches a pane gives it the wrong header inset
 * on a phone held sideways. A pane opened from another shows that one
 * under it, for a swipe back to reveal.
 */
export function InspectorTabPanes(props: {
  readonly content: InspectorContent | undefined;
  readonly onClose: () => void;
  readonly activeStyle?: ComponentProps<typeof Animated.View>["style"];
}) {
  const panes = useMountedInspectorPanes(props.content);
  return panes.map((pane) => {
    const active = pane.key === props.content?.active;
    const back = !active && pane.key === props.content?.back?.pane ? props.content.back : null;
    const shown = active || back !== null;
    return (
      <Animated.View
        key={pane.key}
        accessibilityElementsHidden={!active}
        importantForAccessibility={active ? "auto" : "no-hide-descendants"}
        pointerEvents={active ? "auto" : "none"}
        // `display: "none"` destroys the native views, so a diff would come back empty. The order
        // never follows the active pane: Fabric takes a view out of the window and puts it back
        // when its zIndex changes the order, and each scroll view inside then registers with the
        // bar again, the last one winning, which in a pane of several is not the one shown.
        style={[
          StyleSheet.absoluteFill,
          { opacity: shown ? 1 : 0, zIndex: pane.over ? 1 : 0 },
          active ? props.activeStyle : undefined,
        ]}
      >
        <Stack.Host>
          <Stack.Screen screenKey={`inspector-tab:${pane.key}`} activityMode="attached">
            <PaneScreenContent
              pane={pane}
              resetKeys={props.content?.resetKeys}
              strip={back?.strip ?? props.content?.strip}
              onClose={props.onClose}
            />
          </Stack.Screen>
        </Stack.Host>
      </Animated.View>
    );
  });
}
