import { leadingBoundary } from "@t3tools/client-runtime/composer-editor/inline-context-references";
import {
  ComposerContextId,
  type ComposerContextRecord,
  type ElementContextDetails,
} from "@t3tools/contracts/composerContext";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { formatComposerContextReference } from "@t3tools/shared/composerContextReferences";
import { msg } from "gt-i18n";

import { m } from "../../i18n/messages.ts";
import { randomUUID } from "../../platform/native.ts";
import { addBrowserScreenshot } from "../../state/composerAttachments.ts";
import { addComposerDraftRecord, readComposerDraft } from "../../state/composerDrafts.ts";
import { alert } from "../../ui/uikit.ts";
import { queueComposerDraft } from "../thread/Composer.tsx";

const draftKeyOf = (ref: ScopedThreadRef) => `${ref.environmentId}:${ref.threadId}`;

/** Adds an inspected element to the thread's draft as a chip. False after telling the user why not. */
export function attachElementToDraft(
  ref: ScopedThreadRef,
  element: ElementContextDetails,
): boolean {
  const key = draftKeyOf(ref);
  const record: ComposerContextRecord = {
    ...element,
    version: 1,
    kind: "element",
    contextId: ComposerContextId.make(randomUUID()),
    label: element.tagName.slice(0, 200),
  };
  if (!addComposerDraftRecord(key, record)) {
    alert(
      m(msg("Too many context items")),
      m(msg("Remove some context from the draft and try again.")),
    );
    return false;
  }
  const draft = readComposerDraft(key).text;
  const separator = leadingBoundary(draft, draft.length);
  queueComposerDraft(
    ref,
    `${draft}${separator}${formatComposerContextReference(record)} `,
    "append",
  );
  return true;
}

/** Adds the browser's current frame to the thread's draft. False after telling the user why not. */
export function attachScreenshotToDraft(
  ref: ScopedThreadRef,
  dataUrl: string | null,
): Promise<boolean> {
  return addBrowserScreenshot({
    key: draftKeyOf(ref),
    environmentId: ref.environmentId,
    dataUrl,
  });
}
