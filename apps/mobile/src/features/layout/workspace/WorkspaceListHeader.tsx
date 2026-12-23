import { useGT, useMessages } from "gt-react-native";
import { useEffect, useRef } from "react";
import type { SearchBarCommands } from "react-native-screens";

import { NativeStackScreenOptions } from "../../../native/StackHeader";
import { useHardwareKeyboardCommand } from "../../keyboard/hardwareKeyboardCommands";
import { useAdaptiveWorkspaceLayout } from "../adaptive-workspace-context";
import { getConnectionAwareBrandHeaderOptions } from "./brand-header-options";
import { createWorkspaceListHeaderItems } from "./workspace-list-header-items";
import { useRememberThreadSearch } from "../../home/useThreadSearchHistory";
import {
  workspaceListFilterIcon,
  type WorkspaceListHeaderProps,
} from "./WorkspaceListHeader.types";

export function WorkspaceListHeader(props: WorkspaceListHeaderProps) {
  return props.sidebar ? <SidebarColumnHeader {...props} sidebar={props.sidebar} /> : null;
}

function SidebarColumnHeader(
  props: WorkspaceListHeaderProps & {
    readonly sidebar: NonNullable<WorkspaceListHeaderProps["sidebar"]>;
  },
) {
  const gt = useGT();
  const m = useMessages();
  const { search, sidebar } = props;
  const { layout } = useAdaptiveWorkspaceLayout();
  const searchBarRef = useRef<SearchBarCommands>(null);
  const lastNativeQueryRef = useRef(search.value);
  const rememberSearch = useRememberThreadSearch();
  const { value: searchValue, onActiveChange: onSearchActiveChange } = search;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- pushes a recent search, or one changed on Home before a rotation, into the native UISearchBar
  useEffect(() => {
    // A hidden sidebar has no search of its own; keep the field's text for when it returns.
    if (!sidebar.visible || searchValue === lastNativeQueryRef.current) return;
    lastNativeQueryRef.current = searchValue;
    if (searchValue !== "") {
      searchBarRef.current?.setText(searchValue);
      return;
    }
    // Emptying the text alone leaves the field active, with its cancel button showing.
    searchBarRef.current?.cancelSearch();
    onSearchActiveChange?.(false);
  }, [searchValue, sidebar.visible, onSearchActiveChange]);
  useHardwareKeyboardCommand("focusSearch", () => {
    // An iPhone in portrait keeps this sidebar mounted off screen; Home has the search there.
    if (!layout.usesSplitView && !sidebar.visible) return false;
    const focus = () => searchBarRef.current?.focus();
    if (!sidebar.visible) {
      sidebar.onRequestVisibility();
      // Focus once the revealed sidebar has slid in.
      setTimeout(focus, 240);
    } else {
      focus();
    }
    return true;
  });
  const items = createWorkspaceListHeaderItems({
    filter: {
      accessibilityLabel: gt`Filter threads`,
      icon: workspaceListFilterIcon(props.filter.customized),
      title: gt`Thread list options`,
      items: props.filter.items,
    },
    onOpenSettings: props.onOpenSettings,
    resolve: m,
  });

  return (
    <NativeStackScreenOptions
      optionsVersion={[items, sidebar.width]}
      options={{
        ...getConnectionAwareBrandHeaderOptions({
          headerWidth: sidebar.width,
          trailingItemCount: items.length,
          onOpenEnvironments: props.onOpenEnvironments,
          fallbackTitleStyle: { fontSize: 18, fontWeight: "800" },
          resolve: m,
        }),
        headerSearchBarOptions: {
          ref: searchBarRef,
          autoCapitalize: "none",
          hideNavigationBar: false,
          hideWhenScrolling: false,
          obscureBackground: false,
          placeholder: search.placeholder,
          placement: "stacked",
          onFocus: () => search.onActiveChange?.(true),
          onBlur: () => {
            if (lastNativeQueryRef.current.trim().length === 0) search.onActiveChange?.(false);
          },
          onCancelButtonPress: () => {
            rememberSearch(search.value);
            lastNativeQueryRef.current = "";
            search.onChangeText("");
            search.onActiveChange?.(false);
          },
          onChangeText: (event) => {
            lastNativeQueryRef.current = event.nativeEvent.text;
            search.onChangeText(event.nativeEvent.text);
          },
          onSearchButtonPress: () => rememberSearch(search.value),
        },
        unstable_headerRightItems: () => items,
      }}
    />
  );
}
