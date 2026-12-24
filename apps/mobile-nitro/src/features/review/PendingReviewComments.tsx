import { useAtomValue } from "@effect/atom-react";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { isFileQuoteReviewComment } from "@t3tools/shared/reviewCommentFormat";
import { Platform } from "nitro-ui-core";
import { Text, View } from "nitro-ui-renderer";
import { msg } from "gt-i18n";
import { type ReactNode, useContext } from "react";

import { useMessages } from "../../i18n/messages.ts";
import { pendingReviewCommentsAtom, removeReviewComment } from "../../state/reviewComments.ts";
import { GlassSurface } from "../../ui/GlassSurface.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { ChipRow } from "../../ui/MenuChips.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { useTheme } from "../../ui/theme.ts";
import { ComposerFocusedContext, useIsShortWindow } from "../thread/embedWidth.ts";

/** A phone held landscape has no height for a second row, so there the chips share one. */
function Chips(props: { readonly oneRow: boolean; readonly children: ReactNode }) {
  return props.oneRow ? (
    <ChipRow inset={0}>{props.children}</ChipRow>
  ) : (
    <View layout={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{props.children}</View>
  );
}

/** apps/mobile's review comment chips in the draft: each opens review, or comes out of the draft. */
export function PendingReviewComments(props: {
  readonly threadRef: ScopedThreadRef;
  readonly onOpenReview: () => void;
}) {
  const theme = useTheme();
  const m = useMessages();
  const comments = useAtomValue(pendingReviewCommentsAtom(props.threadRef));
  const shortWindow = useIsShortWindow();
  const composerFocused = useContext(ComposerFocusedContext);
  // The keyboard leaves no height for the chips there; they return when it closes.
  if (comments.length === 0 || (shortWindow && composerFocused)) return null;
  const height = shortWindow ? 32 : 36;
  const quoteIcon = Platform.OS === "ios" ? "quote.bubble" : "text.bubble";
  return (
    <Chips oneRow={shortWindow}>
      {/* The newest leads the single row, which scrolls. */}
      {(shortWindow ? comments.toReversed() : comments).map(({ record }) => (
        <GlassSurface
          key={record.contextId}
          cornerRadius={height / 2}
          layout={{ flexDirection: "row", alignItems: "center", height }}
        >
          <Pressable
            onPress={props.onOpenReview}
            layout={{ flexDirection: "row", alignItems: "center", gap: 6, paddingLeft: 12 }}
          >
            <Icon
              name={
                record.sectionId.startsWith("pull-request:")
                  ? "arrow.triangle.pull"
                  : isFileQuoteReviewComment(record)
                    ? quoteIcon
                    : "text.bubble"
              }
              size={12}
              color={theme.foreground}
            />
            <Text
              fontSize={12}
              fontWeight="medium"
              color={theme.foreground}
              numberOfLines={1}
              iosRenderer="label"
            >
              {record.label}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => removeReviewComment(props.threadRef, record.contextId)}
            accessibilityTitle={m(msg`Remove ${{ name: record.label }}`)}
            layout={{ width: 32, height, alignItems: "center", justifyContent: "center" }}
          >
            <Icon name="xmark" size={10} color={theme.secondary} />
          </Pressable>
        </GlassSurface>
      ))}
    </Chips>
  );
}
