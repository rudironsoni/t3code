import { resolveThreadRequest } from "@t3tools/client-runtime/state/thread-status";
import { useAtomValue } from "@effect/atom-react";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { msg } from "gt-i18n";
import { type StackNavigationProp, useNavigation } from "nitro-ui-navigation";
import { Text, View } from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import { environmentThreadShells } from "../../state/threads.ts";
import type { DetailRoutes } from "../../routes.ts";
import { ContextMenu } from "../../ui/ContextMenu.tsx";
import { GroupedRow, GroupedSection } from "../../ui/Grouped.tsx";
import { NavigationBar } from "../../ui/NavigationBar.tsx";
import { ScrollPage } from "../../ui/ScrollPage.tsx";
import { useTheme } from "../../ui/theme.ts";
import { confirmDeleteThread } from "../home/threadListActions.ts";

/** apps/mobile's ThreadSideChatsPane: the Side chats tab. A long press deletes one. */
export function ThreadSideChatsPane(props: { readonly threadRef: ScopedThreadRef }) {
  // Read here, not passed in: the inspector column re-renders a pane only when its revision changes.
  const sideChats = useAtomValue(environmentThreadShells.sideChatsAtom(props.threadRef));
  const theme = useTheme();
  const m = useMessages();
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  return (
    <View layout={{ flex: 1 }} style={{ background: theme.screen }}>
      <NavigationBar title={{ text: m(msg("Side chats")) }} />
      <ScrollPage paddingHorizontal={16} paddingTop={8} paddingBottom={24} lazy>
        {sideChats.length === 0 ? (
          <Text key="empty" fontSize={15} color={theme.muted} layout={{ paddingTop: 24 }}>
            {m(msg("No side chats yet."))}
          </Text>
        ) : (
          <GroupedSection key="list">
            {sideChats.map((sideChat) => {
              const needs = resolveThreadRequest(sideChat);
              return (
                <ContextMenu
                  key={sideChat.id}
                  items={[
                    {
                      id: "delete",
                      title: m(msg("Delete side chat")),
                      systemImage: "trash",
                      destructive: true,
                    },
                  ]}
                  onSelect={(id) => {
                    if (id === "delete") void confirmDeleteThread(sideChat);
                  }}
                >
                  <GroupedRow
                    icon="bubble.left.and.bubble.right"
                    title={sideChat.title}
                    {...(needs === null
                      ? {}
                      : {
                          subtitle:
                            needs === "approval"
                              ? m(msg("Needs approval"))
                              : m(msg("Needs your input")),
                        })}
                    chevron
                    onPress={() =>
                      navigation.push("Thread", {
                        environmentId: sideChat.environmentId,
                        threadId: sideChat.id,
                        title: sideChat.title,
                        subtitle: "",
                      })
                    }
                  />
                </ContextMenu>
              );
            })}
          </GroupedSection>
        )}
      </ScrollPage>
    </View>
  );
}
