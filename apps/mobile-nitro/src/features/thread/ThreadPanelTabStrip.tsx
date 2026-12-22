import { msg } from "gt-i18n";
import {
  List,
  ListDataSource,
  type ListRenderers,
  Text,
  View,
  type ViewRef,
} from "nitro-ui-renderer";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";

import { useMessages } from "../../i18n/messages.ts";
import { Icon } from "../../ui/Icon.tsx";
import { MenuOverlay } from "../../ui/MenuButton.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { useTheme } from "../../ui/theme.ts";
import {
  isThreadPreviewTabId,
  THREAD_SURFACES,
  type ThreadPanelTabId,
  type ThreadPreviewTabId,
  type ThreadSurfaceDockEntries,
  type ThreadSurfaceId,
} from "./ThreadSurfaceDock.tsx";

export const THREAD_PANEL_STRIP_HEIGHT = 44;

/** A tab that shows one preview target rather than a kind of surface. */
export interface ThreadPreviewTab {
  readonly label: string;
  readonly icon: string;
  readonly onPress: () => void;
}

/**
 * apps/mobile's ThreadPanelTabStrip: the side panel's tabs, as on desktop. One per surface or
 * preview opened, the open one closable, and a + for the rest. `trailing` holds the pane's own
 * buttons and close.
 */
export function ThreadPanelTabStrip(props: {
  readonly tabs: ReadonlyArray<ThreadPanelTabId>;
  readonly active: ThreadPanelTabId;
  readonly entries: ThreadSurfaceDockEntries;
  readonly previews: ReadonlyMap<ThreadPreviewTabId, ThreadPreviewTab>;
  readonly onClose: (id: ThreadPanelTabId) => void;
  readonly trailing?: ReactNode;
}) {
  const theme = useTheme();
  const m = useMessages();
  const surfaces = new Map(THREAD_SURFACES.map(([id, icon, label]) => [id, { icon, label }]));
  const tabOf = (id: ThreadPanelTabId) => {
    if (isThreadPreviewTabId(id)) return props.previews.get(id);
    const surface = surfaces.get(id);
    const entry = props.entries[id];
    return surface === undefined
      ? undefined
      : { icon: surface.icon, label: m(surface.label), onPress: () => entry?.onPress() };
  };
  const more = THREAD_SURFACES.filter(
    ([id]) => id !== "chat" && !props.tabs.includes(id) && props.entries[id] !== undefined,
  );
  return (
    <View
      layout={{
        flexDirection: "row",
        alignItems: "center",
        height: THREAD_PANEL_STRIP_HEIGHT,
        paddingRight: 8,
        gap: 4,
      }}
    >
      <TabRow tabs={props.tabs} active={props.active}>
        {(id) => {
          const surface = tabOf(id);
          if (surface === undefined) return null;
          const selected = id === props.active;
          return (
            <View
              layout={{
                flexDirection: "row",
                alignItems: "center",
                height: 32,
                paddingLeft: 10,
                paddingRight: selected ? 4 : 10,
              }}
              style={{
                cornerRadius: 16,
                ...(selected ? { background: theme.subtleStrong } : {}),
              }}
            >
              <Pressable
                onPress={surface.onPress}
                layout={{ flexDirection: "row", alignItems: "center", gap: 6, height: 32 }}
              >
                <Icon
                  name={surface.icon}
                  size={15}
                  color={selected ? theme.foreground : theme.icon}
                />
                {/* A phone's panel is narrow, so only the open tab spells out its name. */}
                {selected ? (
                  <Text
                    fontSize={14}
                    fontWeight="medium"
                    color={theme.foreground}
                    numberOfLines={1}
                  >
                    {surface.label}
                  </Text>
                ) : null}
              </Pressable>
              {selected ? (
                <Pressable
                  onPress={() => props.onClose(id)}
                  layout={{
                    width: 24,
                    height: 24,
                    marginLeft: 2,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Icon name="xmark" size={10} color={theme.iconMuted} />
                </Pressable>
              ) : null}
            </View>
          );
        }}
      </TabRow>
      {more.length > 0 ? (
        <View layout={{ width: 32, height: 32, alignItems: "center", justifyContent: "center" }}>
          <Icon name="plus" size={15} color={theme.icon} />
          <MenuOverlay
            accessibilityTitle={m(msg("Open a tab"))}
            items={more.map(([id, icon, label]) => ({
              id,
              title: m(label),
              systemImage: icon,
              group: "",
              on: false,
            }))}
            onSelect={(id) => props.entries[id as ThreadSurfaceId]?.onPress()}
          />
        </View>
      ) : null}
      {props.trailing}
    </View>
  );
}

const EDGE_INSET = 12;
// Wide enough to dim most of an icon-only tab, so a cut-off tab reads as more this way.
const EDGE_FADE = 40;
// A stepped ramp from the edge inward stands in for a gradient, which Nitro has no view for.
const FADE_STEPS = ["ff", "dd", "aa", "77", "44", "11"];

type TabRows = { tab: { readonly id: ThreadPanelTabId; readonly last: boolean } };
const TabRowContext = createContext<{
  readonly render: (id: ThreadPanelTabId) => ReactNode;
  /** Returns the release, which keeps a recycled cell from dropping its replacement. */
  readonly register: (id: ThreadPanelTabId, view: ViewRef) => () => void;
}>({ render: () => null, register: () => () => {} });

function TabCell(props: TabRows["tab"]) {
  const row = useContext(TabRowContext);
  return (
    <View
      ref={(view) => (view === null ? undefined : row.register(props.id, view))}
      // The list lays cells along its top edge, so the cell fills the strip to centre its tab.
      layout={{
        height: THREAD_PANEL_STRIP_HEIGHT,
        paddingRight: props.last ? 0 : 4,
        justifyContent: "center",
      }}
    >
      {row.render(props.id)}
    </View>
  );
}

const tabRenderers: ListRenderers<TabRows> = {
  tab: ({ item }) => <TabCell {...item.data} />,
};

/**
 * Nitro's ScrollView can't be scrolled from JS, so the tabs ride a horizontal List anchored on the
 * open tab. An edge fades only while a tab is cut off past it.
 */
function TabRow(props: {
  readonly tabs: ReadonlyArray<ThreadPanelTabId>;
  readonly active: ThreadPanelTabId;
  readonly children: (id: ThreadPanelTabId) => ReactNode;
}) {
  const [rows] = useState(
    () =>
      new ListDataSource<TabRows>({
        isContentEqualByType: {
          tab: (left, right) =>
            left.data.id === right.data.id && left.data.last === right.data.last,
        },
      }),
  );
  const strip = useRef<ViewRef | null>(null);
  const [cells] = useState(() => new Map<ThreadPanelTabId, ViewRef>());
  const [edges, setEdges] = useState({ start: false, end: false });
  const measure = () => {
    const frame = strip.current?.getFrameInWindow();
    const tabs = props.tabs;
    if (frame === undefined || tabs.length === 0) return;
    const first = cells.get(tabs[0]!)?.getFrameInWindow();
    const last = cells.get(tabs[tabs.length - 1]!)?.getFrameInWindow();
    // A recycled-away cell is off screen, so it counts as cut off; the open tab never is.
    const start =
      first === undefined ? tabs[0] !== props.active : first.x < frame.x + EDGE_INSET - 1;
    const end =
      last === undefined
        ? tabs[tabs.length - 1] !== props.active
        : last.x + last.width > frame.x + frame.width - EDGE_INSET + 1;
    setEdges((current) =>
      current.start === start && current.end === end ? current : { start, end },
    );
  };
  const signature = props.tabs.join("\0");
  useEffect(() => {
    const ids = signature === "" ? [] : (signature.split("\0") as ThreadPanelTabId[]);
    rows.replaceData(
      ids.map((id, index) => ({
        type: "tab",
        key: id,
        data: { id, last: index === ids.length - 1 },
      })),
    );
  }, [signature, rows]);
  // The list's anchor scrolls natively without an onScroll, so its result is read back from the
  // frames for a few frames after the anchor moves.
  const anchor = signature === "" ? "" : `${signature}\0${props.active}`;
  const followAnchor = useEffectEvent((key: string) => {
    if (key === "") return () => {};
    let frames = 3;
    let handle = requestAnimationFrame(function tick() {
      measure();
      if (--frames > 0) handle = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(handle);
  });
  useEffect(() => followAnchor(anchor), [anchor]);
  const theme = useTheme();
  const fade = (side: "left" | "right") => (
    <View
      isUserInteractionEnabled={false}
      layout={{
        position: "absolute",
        top: 0,
        bottom: 0,
        [side]: 0,
        width: EDGE_FADE,
        flexDirection: side === "left" ? "row" : "row-reverse",
      }}
    >
      {FADE_STEPS.map((alpha) => (
        <View key={alpha} layout={{ flex: 1 }} style={{ background: `${theme.screen}${alpha}` }} />
      ))}
    </View>
  );
  return (
    <TabRowContext.Provider
      value={{
        render: props.children,
        register: (id, view) => {
          cells.set(id, view);
          requestAnimationFrame(measure);
          return () => {
            if (cells.get(id) !== view) return;
            cells.delete(id);
            requestAnimationFrame(measure);
          };
        },
      }}
    >
      <View ref={strip} layout={{ flex: 1, height: THREAD_PANEL_STRIP_HEIGHT }}>
        <List
          horizontal
          showsHorizontalScrollIndicator={false}
          dataSource={rows}
          renderers={tabRenderers}
          estimatedItemSize={40}
          anchorItem={{ type: "tab", key: props.active, alignment: 0.5 }}
          contentPadding={{ left: EDGE_INSET, right: EDGE_INSET }}
          onScroll={measure}
          layout={{ flex: 1, height: THREAD_PANEL_STRIP_HEIGHT }}
        />
        {edges.start ? fade("left") : null}
        {edges.end ? fade("right") : null}
      </View>
    </TabRowContext.Provider>
  );
}
