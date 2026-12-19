import { createContext, useEffect, useEffectEvent, useRef, useState } from "react";
import { BackHandler, Platform, StyleSheet, View } from "react-native";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";
import { FloatingFooterContext } from "./floating-footer-context";

import { PaneContext } from "../../components/ui/Pane";
import { PaneSheet } from "../../components/ui/PaneSheet";
import { RoutedFormSheetContext } from "../../components/ui/RoutedFormSheetContext";
import { InspectorPanes, InspectorTabPanes } from "./inspector-host";
import type { InspectorContent } from "./inspector-panes";

/**
 * Closes the inspector sheet around the inspector, then runs `then` once it is gone: a route
 * presented over a sheet that isn't one of the stack's own would race its dismissal.
 */
export const InspectorSheetContext = createContext<((then?: () => void) => void) | null>(null);

/**
 * The inspector where the window has no column for it. Its panes draw their own bars. With a
 * footer (a phone thread's dock) they are tabs filling the screen in place; otherwise a sheet.
 */
export function WorkspaceInspectorSheet(props: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly content: InspectorContent | undefined;
  /** The route the content belongs to: the tabs keep their panes until it changes. */
  readonly routeKey: string | undefined;
}) {
  if (props.content?.footer) {
    return (
      <InspectorTabs
        open={props.open}
        onClose={props.onClose}
        content={props.content}
        routeKey={props.routeKey}
      />
    );
  }
  return <InspectorFormSheet open={props.open} onClose={props.onClose} content={props.content} />;
}

/**
 * The panes as tabs over the whole window, with the footer floating at the bottom. Closing hides
 * them rather than unmounting, so returning to a tab finds it as it was.
 */
function InspectorTabs(props: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly content: InspectorContent;
  readonly routeKey: string | undefined;
}) {
  const insets = useSafeAreaInsets();
  const [mountedRoute, setMountedRoute] = useState<string | undefined | null>(
    props.open ? props.routeKey : null,
  );
  if (props.open && mountedRoute !== props.routeKey) setMountedRoute(props.routeKey);
  const closeOnBack = useEffectEvent(() => props.onClose());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Android's back button returns to the conversation while a tab is open
  useEffect(() => {
    if (!props.open) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      closeOnBack();
      return true;
    });
    return () => subscription.remove();
  }, [props.open]);
  if (mountedRoute === null || mountedRoute !== props.routeKey) return null;
  // Nothing slides away, so a route opened from a tab can follow at once.
  const close = (then?: () => void) => {
    props.onClose();
    then?.();
  };
  const footer = props.content.footer;
  const footerUnder = footer !== undefined && Platform.OS === "ios";
  return (
    <View
      className="bg-screen"
      accessibilityElementsHidden={!props.open}
      accessibilityViewIsModal={props.open}
      importantForAccessibility={props.open ? "auto" : "no-hide-descendants"}
      style={[StyleSheet.absoluteFill, { zIndex: 10, display: props.open ? "flex" : "none" }]}
    >
      {/* Null while hidden, so panes that stream (Agents, Background work) can unmount. */}
      <InspectorSheetContext value={props.open ? close : null}>
        <RoutedFormSheetContext value={false}>
          {/* iOS scrolls the panes under the floating footer, like the home tabs, with the footer
              as their bottom inset; elsewhere they end above it. */}
          <View style={{ flex: 1, marginBottom: footerUnder ? 0 : (footer?.height ?? 0) }}>
            <SafeAreaInsetsContext
              value={footer ? { ...insets, bottom: footerUnder ? footer.height : 0 } : insets}
            >
              <FloatingFooterContext value={footerUnder ? footer.height : 0}>
                <PaneContext value="inspector">
                  <InspectorTabPanes content={props.content} onClose={() => close()} />
                </PaneContext>
              </FloatingFooterContext>
            </SafeAreaInsetsContext>
          </View>
          {footer?.render(close)}
        </RoutedFormSheetContext>
      </InspectorSheetContext>
    </View>
  );
}

function InspectorFormSheet(props: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly content: InspectorContent | undefined;
}) {
  const insets = useSafeAreaInsets();
  // Stays mounted until the sheet has finished closing, so it doesn't empty as it slides away.
  // Each opening gets a fresh native sheet, even one that starts while the last is closing.
  const [presented, setPresented] = useState({
    open: props.open,
    mounted: props.open,
    session: 0,
  });
  if (presented.open !== props.open) {
    setPresented({
      open: props.open,
      mounted: presented.mounted || props.open,
      session: props.open ? presented.session + 1 : presented.session,
    });
  }
  const afterClose = useRef<(() => void) | null>(null);
  const closed = () => {
    setPresented((current) => ({ ...current, mounted: false }));
    const then = afterClose.current;
    afterClose.current = null;
    then?.();
  };
  const close = (then?: () => void) => {
    afterClose.current = then ?? null;
    props.onClose();
  };
  if (!presented.mounted) return null;
  return (
    <PaneSheet
      key={presented.session}
      isOpen={props.open}
      // Opens tall: its panes are working surfaces, and the grabber and close still return.
      detents={[Platform.OS === "ios" ? 1 : 0.95]}
      // The inspector's bar holds its actions, so the Duo needs no rail inside this sheet.
      prefersHorizontalBars
      onDismiss={closed}
      onNativeDismiss={() => {
        props.onClose();
        closed();
      }}
    >
      <InspectorSheetContext value={close}>
        <RoutedFormSheetContext value={false}>
          {/* The sheet starts below the status bar. */}
          <SafeAreaInsetsContext value={{ ...insets, top: 0 }}>
            <PaneContext value="inspector">
              <InspectorPanes content={props.content} onClose={() => close()} />
            </PaneContext>
          </SafeAreaInsetsContext>
        </RoutedFormSheetContext>
      </InspectorSheetContext>
    </PaneSheet>
  );
}
