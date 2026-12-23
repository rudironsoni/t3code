import { useGT } from "gt-react-native";
import { use, useEffect, useRef, useState } from "react";
import {
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
  type ScrollViewInstance,
} from "react-native";

import { AppText } from "../../components/ui/AppText";
import { SymbolView, type AppSymbolName } from "../../components/ui/AppSymbol";
import { Menu } from "../../components/ui/Menu";
import { HeaderItemsWidthContext } from "../../native/header-items-width";
import { useWorkspacePaneState } from "../layout/adaptive-workspace-context";
import {
  isThreadPreviewTabId,
  THREAD_SURFACE_ORDER,
  useThreadSurfaceLabels,
  type ThreadPanelTabId,
  type ThreadPreviewTabId,
  type ThreadSurfaceEntries,
  type ThreadSurfaceId,
} from "./thread-surfaces";
import { THREAD_SURFACE_ICONS, threadSurfaceMenuIcon } from "./thread-surface-icons";

/** A tab that shows one preview target rather than a kind of surface. */
export interface ThreadPreviewTab {
  readonly label: string;
  readonly icon: AppSymbolName;
  readonly onPress: () => void;
}

/**
 * The thread panel's tabs, as on desktop: one per surface or preview opened, the open one closable,
 * and a + for the rest. It takes the place of the pane's title, so the panel keeps a single bar.
 */
export function ThreadPanelTabStrip(props: {
  readonly tabs: ReadonlyArray<ThreadPanelTabId>;
  readonly active: ThreadPanelTabId;
  readonly entries: ThreadSurfaceEntries;
  readonly previews: ReadonlyMap<ThreadPreviewTabId, ThreadPreviewTab>;
  readonly onClose: (id: ThreadPanelTabId) => void;
  /** Names the open tab while it shows one thing from its list, such as a side chat. */
  readonly activeLabel?: string;
}) {
  const gt = useGT();
  const surfaceLabels = useThreadSurfaceLabels();
  const labelOf = (id: ThreadPanelTabId) =>
    isThreadPreviewTabId(id) ? (props.previews.get(id)?.label ?? "") : surfaceLabels[id];
  const iconOf = (id: ThreadPanelTabId) =>
    isThreadPreviewTabId(id)
      ? (props.previews.get(id)?.icon ?? THREAD_SURFACE_ICONS.agents)
      : THREAD_SURFACE_ICONS[id];
  const select = (id: ThreadPanelTabId) =>
    isThreadPreviewTabId(id) ? props.previews.get(id)?.onPress() : props.entries[id]?.onPress();
  const { panes } = useWorkspacePaneState();
  // UIKit sizes a custom title to its content, so it gets the bar's width less the bar's buttons
  // and the gap UIKit keeps between the title and grouped items.
  const itemsWidth = use(HeaderItemsWidthContext);
  // Beside the chat the strip spans the column; a phone's tab window spans the screen.
  const { width: windowWidth } = useWindowDimensions();
  const barWidth = panes.auxiliaryPaneVisible ? (panes.auxiliaryPaneWidth ?? 0) : windowWidth;
  const width =
    itemsWidth === null ? undefined : Math.max(0, barWidth - itemsWidth - TITLE_ITEMS_GAP);
  const [ownWidth, setOwnWidth] = useState(0);
  const [chips, setChips] = useState<ReadonlyMap<ThreadPanelTabId, TabFrame>>(new Map());
  const more = THREAD_SURFACE_ORDER.filter(
    (id) => id !== "chat" && !props.tabs.includes(id) && props.entries[id] !== undefined,
  );
  const frames = props.tabs.map((id) => chips.get(id));
  const shown = wholeTabs(
    frames.every((frame) => frame !== undefined) ? frames : [],
    props.tabs.indexOf(props.active),
    (width ?? ownWidth) - (more.length > 0 ? OPEN_TAB_WIDTH : 0),
  );
  const scroll = useRef<ScrollViewInstance>(null);
  const [viewport, setViewport] = useState(0);
  const open = frames[props.tabs.indexOf(props.active)];
  // The chips' own frames, not the scroll view's last content size, which lags a tab change.
  const contentEnd = frames.reduce(
    (end, frame) => Math.max(end, frame ? frame.x + frame.width : 0),
    0,
  );
  const visible = viewport || shown?.width || 0;
  // UIKit does not clamp a programmatic offset, so one past the content's end would leave the open
  // tab cut off at the left with empty strip after it. The open tab's start wins when it can't fit.
  const offset =
    shown === undefined || open === undefined
      ? 0
      : Math.min(
          open.x,
          Math.max(
            0,
            Math.min(Math.max(shown.x, open.x + open.width - visible), contentEnd - visible),
          ),
        );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- moves the native scroll view; it re-runs as measurements settle so a stale offset never stays
  useEffect(() => {
    if (visible > 0 && contentEnd > 0) scroll.current?.scrollTo({ x: offset, animated: true });
  }, [offset, visible, contentEnd]);
  return (
    <View
      onLayout={(event) => setOwnWidth(event.nativeEvent.layout.width)}
      className={width === undefined ? "flex-1 flex-row items-center" : "flex-row items-center"}
      style={width === undefined ? undefined : { width, minHeight: 32 }}
    >
      <View className="shrink" style={shown ? { width: shown.width } : undefined}>
        <ScrollView
          ref={scroll}
          horizontal
          onLayout={(event) => setViewport(event.nativeEvent.layout.width)}
          showsHorizontalScrollIndicator={false}
          contentContainerClassName="items-center gap-1"
          decelerationRate="fast"
          snapToOffsets={frames.flatMap((frame) => (frame ? [frame.x] : []))}
        >
          {props.tabs.map((id) => {
            const selected = id === props.active;
            return (
              <View
                // A chip that opens grows by its name and ×. A new view lays out afresh, so its
                // frame can't be the narrow one it had closed, which left the open tab cut off.
                key={selected ? `${id}:open:${props.activeLabel ?? ""}` : id}
                onLayout={({ nativeEvent }) => {
                  const { x, width: chipWidth } = nativeEvent.layout;
                  setChips((current) => new Map(current).set(id, { x, width: chipWidth }));
                }}
                className={
                  selected
                    ? "h-8 shrink-0 flex-row items-center rounded-full bg-subtle-strong pl-2.5 pr-1"
                    : "h-8 shrink-0 flex-row items-center rounded-full px-2.5"
                }
              >
                <Pressable
                  accessibilityRole="tab"
                  accessibilityLabel={(selected && props.activeLabel) || labelOf(id)}
                  accessibilityState={{ selected }}
                  className="flex-row items-center gap-1.5"
                  onPress={() => select(id)}
                >
                  <SymbolView
                    name={iconOf(id)}
                    size={15}
                    tintColorClassName={selected ? "accent-foreground" : "accent-icon"}
                    type="monochrome"
                  />
                  {/* A phone's panel is narrow, so only the open tab spells out its name. */}
                  {selected ? (
                    <AppText
                      numberOfLines={1}
                      className="max-w-28 text-sm font-t3-medium text-foreground"
                    >
                      {props.activeLabel ?? labelOf(id)}
                    </AppText>
                  ) : null}
                </Pressable>
                {selected ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={gt`Close ${{ tab: labelOf(id) }}`}
                    hitSlop={6}
                    className="ml-0.5 size-6 shrink-0 items-center justify-center rounded-full active:bg-subtle"
                    onPress={() => props.onClose(id)}
                  >
                    <SymbolView
                      name="xmark"
                      size={10}
                      tintColorClassName="accent-icon-muted"
                      type="monochrome"
                    />
                  </Pressable>
                ) : null}
              </View>
            );
          })}
        </ScrollView>
      </View>
      {more.length > 0 ? (
        <Menu
          accessibilityLabel={gt`Open a tab`}
          actions={more.map((id) => ({
            id,
            title: surfaceLabels[id],
            image: threadSurfaceMenuIcon(id),
            attributes: { disabled: props.entries[id]?.disabled === true },
          }))}
          onPressAction={({ nativeEvent }) =>
            props.entries[nativeEvent.event as ThreadSurfaceId]?.onPress()
          }
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={gt`Open a tab`}
            className="ml-1 size-8 shrink-0 items-center justify-center rounded-full active:bg-subtle"
          >
            <SymbolView name="plus" size={15} tintColorClassName="accent-icon" type="monochrome" />
          </Pressable>
        </Menu>
      ) : null}
    </View>
  );
}

const TITLE_ITEMS_GAP = 32;
/** The + button and the space before it. */
const OPEN_TAB_WIDTH = 36;

interface TabFrame {
  readonly x: number;
  readonly width: number;
}

/** The open tab and as many whole neighbours as fit, so no tab is cut off at the strip's edge. */
function wholeTabs(
  frames: ReadonlyArray<TabFrame>,
  open: number,
  room: number,
): TabFrame | undefined {
  if (frames[open] === undefined) return undefined;
  let first = open;
  let last = open;
  const spans = (from: TabFrame | undefined, to: TabFrame | undefined) =>
    from !== undefined && to !== undefined && to.x + to.width - from.x <= room;
  for (let grown = true; grown;) {
    grown = false;
    if (spans(frames[first - 1], frames[last])) {
      first -= 1;
      grown = true;
    }
    if (spans(frames[first], frames[last + 1])) {
      last += 1;
      grown = true;
    }
  }
  const { x } = frames[first]!;
  const end = frames[last]!;
  // An open tab wider than the room shortens its name rather than pushing the bar's buttons.
  return { x, width: Math.min(end.x + end.width - x, Math.max(0, room)) };
}
