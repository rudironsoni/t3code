import { resolveThreadRequest } from "@t3tools/client-runtime/state/thread-status";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { useGT } from "gt-react-native";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppBar } from "../../components/ui/AppBar";
import { AppText as Text } from "../../components/ui/AppText";
import { ListRow } from "../../components/ui/ListRow";
import { Menu } from "../../components/ui/Menu";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { SheetPane } from "../../components/ui/SheetPane";
import { useThreadListActions } from "../home/useThreadListActions";

/**
 * The phone's Side chats tab. Each opens as a normal thread, so its approvals and questions can be
 * answered from the phone; a long press deletes one.
 */
export function ThreadSideChatsPane(props: {
  readonly sideChats: ReadonlyArray<EnvironmentThreadShell>;
  readonly onOpen: (sideChat: EnvironmentThreadShell) => void;
}) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const { confirmDeleteThread } = useThreadListActions();
  return (
    <SheetPane surface="screen">
      <AppBar title={gt`Side chats`} />
      <ScreenContent>
        <ScrollView
          className="flex-1"
          contentInsetAdjustmentBehavior="automatic"
          contentContainerClassName="px-4 pt-2"
          contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 8 }}
        >
          {props.sideChats.length === 0 ? (
            <Text className="pt-6 text-center text-sm text-foreground-muted">
              {gt`No side chats yet.`}
            </Text>
          ) : (
            <View className="overflow-hidden rounded-xl">
              {props.sideChats.map((sideChat) => {
                const needs = resolveThreadRequest(sideChat);
                return (
                  <Menu
                    key={sideChat.id}
                    shouldOpenOnLongPress
                    title={sideChat.title}
                    actions={[
                      {
                        id: "delete",
                        title: gt`Delete side chat`,
                        image: "trash",
                        attributes: { destructive: true },
                      },
                    ]}
                    onPressAction={({ nativeEvent }) => {
                      if (nativeEvent.event === "delete") confirmDeleteThread(sideChat);
                    }}
                  >
                    <ListRow
                      icon="bubble.left.and.bubble.right"
                      label={sideChat.title}
                      {...(needs === null
                        ? {}
                        : {
                            description:
                              needs === "approval" ? gt`Needs approval` : gt`Needs your input`,
                          })}
                      onPress={() => props.onOpen(sideChat)}
                    />
                  </Menu>
                );
              })}
            </View>
          )}
        </ScrollView>
      </ScreenContent>
    </SheetPane>
  );
}
