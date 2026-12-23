import type { NavigationAction, NavigationFilter, NavigationMenuItem } from "app-t3uikit";
import { msg } from "gt-i18n";
import { TextInput, type TextInputRef, View } from "nitro-ui-renderer";
import { createContext, useEffect, useRef, useState, type ReactNode } from "react";

import { useMessages } from "../i18n/messages.ts";
import { Icon } from "./Icon.tsx";
import { MenuOverlay } from "./MenuButton.tsx";
import { Pressable } from "./Pressable.tsx";
import { useTheme } from "./theme.ts";

/**
 * Set where a pane sits in a thread's in-screen side panel, which has no native bar of its own:
 * the pane's NavigationBar draws this row instead, with the panel's tabs in the title's place.
 */
export const PanelBarContext = createContext<{ readonly strip: ReactNode } | null>(null);

/** The action drawn before the tabs, for a pane that shows one screen over another. */
const PANE_BACK_ACTION = "pane-back";

const SEARCH_ROW_HEIGHT = 36;

const BUTTON = 32;
const INLINE_MENU = "__menu__:";

// Module-level: an inline ref would focus the field again on each render, and keep the keyboard up.
function focusOnMount(input: TextInputRef | null) {
  input?.focus();
}

function toFilter(item: NavigationMenuItem, id = item.id): NavigationFilter {
  return { id, title: item.title, systemImage: item.systemImage, group: "", on: item.on };
}

function BarButton(props: {
  readonly icon: string | undefined;
  readonly onPress?: () => void;
  readonly menu?: { readonly items: ReadonlyArray<NavigationFilter>; readonly title?: string };
  readonly onSelect?: (id: string) => void;
}) {
  const theme = useTheme();
  const icon = <Icon name={props.icon ?? "ellipsis"} size={16} color={theme.icon} />;
  const layout = {
    width: BUTTON,
    height: BUTTON,
    alignItems: "center" as const,
    justifyContent: "center" as const,
  };
  if (props.menu !== undefined) {
    return (
      <View layout={layout}>
        {icon}
        <MenuOverlay
          items={props.menu.items}
          onSelect={(id) => props.onSelect?.(id)}
          {...(props.menu.title === undefined ? {} : { accessibilityTitle: props.menu.title })}
        />
      </View>
    );
  }
  return (
    <Pressable onPress={() => props.onPress?.()} layout={layout}>
      {icon}
    </Pressable>
  );
}

/** NavigationBar's buttons, menus and search as a JS row under the panel's tabs. */
export function PanelBar(props: {
  readonly strip: ReactNode;
  readonly actions: ReadonlyArray<NavigationAction>;
  readonly menuItems: ReadonlyArray<NavigationMenuItem>;
  readonly menuTitle: string | undefined;
  readonly filters: ReadonlyArray<NavigationFilter>;
  readonly search:
    | {
        readonly placeholder: string;
        readonly onChange: (text: string) => void;
        readonly debounceMs: number | undefined;
        readonly onActiveChange: ((active: boolean) => void) | undefined;
        readonly onSubmit: ((text: string) => void) | undefined;
        readonly text: string;
      }
    | undefined;
  readonly onAction: (id: string) => void;
  readonly onFilter: ((id: string) => void) | undefined;
}) {
  const theme = useTheme();
  const m = useMessages();
  // The field shows as a row once its button is tapped, so it never takes the tabs' room.
  const [searching, setSearching] = useState(() => Boolean(props.search?.text));
  // Kept for when the field returns after the pane's own buttons, such as a selection's, replaced it.
  const [text, setText] = useState(props.search?.text ?? "");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Drops a pending search when the pane leaves.
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );
  const search = (text: string) => {
    setText(text);
    const field = props.search;
    if (field === undefined) return;
    if (timer.current !== null) clearTimeout(timer.current);
    if (field.debounceMs === undefined) field.onChange(text);
    else timer.current = setTimeout(() => field.onChange(text), field.debounceMs);
  };
  const toggleSearch = () => {
    const next = !searching;
    setSearching(next);
    props.search?.onActiveChange?.(next);
    if (!next) search("");
  };
  const plainMenu = props.menuItems.filter((item) => !item.id.startsWith(INLINE_MENU));
  return (
    <View style={{ background: theme.screen }}>
      <View layout={{ flexDirection: "row", alignItems: "center", paddingRight: 8 }}>
        {props.actions.some((action) => action.id === PANE_BACK_ACTION) ? (
          <BarButton icon="chevron.left" onPress={() => props.onAction(PANE_BACK_ACTION)} />
        ) : null}
        <View layout={{ flex: 1 }}>{props.strip}</View>
        {props.search === undefined ? null : (
          <BarButton icon={searching ? "xmark.circle" : "magnifyingglass"} onPress={toggleSearch} />
        )}
        {props.filters.length === 0 ? null : (
          <BarButton
            icon="line.3.horizontal.decrease"
            menu={{ items: props.filters }}
            onSelect={(id) => props.onFilter?.(id)}
          />
        )}
        {props.actions.map((action) => {
          if (action.id === PANE_BACK_ACTION) return null;
          if (!action.id.startsWith(INLINE_MENU)) {
            return (
              <BarButton
                key={action.id}
                icon={action.systemImage}
                onPress={() => props.onAction(action.id)}
              />
            );
          }
          const prefix = `${action.id}:`;
          return (
            <BarButton
              key={action.id}
              icon={action.systemImage}
              menu={{
                title: action.title,
                items: props.menuItems
                  .filter((item) => item.id.startsWith(prefix))
                  .map((item) => toFilter(item)),
              }}
              onSelect={(id) => props.onAction(id.slice(prefix.length))}
            />
          );
        })}
        {plainMenu.length === 0 ? null : (
          <BarButton
            icon="ellipsis"
            menu={{
              items: plainMenu.map((item) => toFilter(item)),
              ...(props.menuTitle === undefined ? {} : { title: props.menuTitle }),
            }}
            onSelect={props.onAction}
          />
        )}
      </View>
      {searching && props.search !== undefined ? (
        <View layout={{ paddingLeft: 12, paddingRight: 12, paddingBottom: 6 }}>
          <View
            layout={{
              height: SEARCH_ROW_HEIGHT,
              paddingLeft: 10,
              paddingRight: 10,
              justifyContent: "center",
            }}
            style={{ background: theme.subtle, cornerRadius: 10 }}
          >
            <TextInput
              placeholder={
                props.search.placeholder || m(msg({ context: "search field placeholder" })`Search`)
              }
              defaultValue={text}
              {...(text === "" ? { ref: focusOnMount } : {})}
              autoCorrect={false}
              returnKeyType="search"
              onTextChanged={(change) => search(change.text)}
              blurOnSubmit
              onSubmitEditing={(change) => props.search?.onSubmit?.(change.text)}
              layout={{ height: SEARCH_ROW_HEIGHT }}
            />
          </View>
        </View>
      ) : null}
    </View>
  );
}
