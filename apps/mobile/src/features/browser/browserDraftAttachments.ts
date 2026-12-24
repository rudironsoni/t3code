import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { PROVIDER_SEND_TURN_MAX_IMAGE_BYTES } from "@t3tools/contracts/chatAttachment";
import { ComposerContextId, type ElementContextDetails } from "@t3tools/contracts/composerContext";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { formatComposerContextReference } from "@t3tools/shared/composerContextReferences";
import { type M, msg } from "gt-react-native";

import * as Dialog from "../../components/ui/Dialog";
import { estimateBase64ByteSize } from "../../lib/base64";
import { uuidv4 } from "../../lib/uuid";
import {
  appendComposerDraftAttachments,
  getComposerDraftSnapshot,
  insertComposerDraftContext,
} from "../../state/use-composer-drafts";

const JPEG_DATA_URL_PREFIX = "data:image/jpeg;base64,";

/** Adds an inspected element to the thread's draft as a chip. False after telling the user why not. */
export function attachElementToDraft(
  ref: ScopedThreadRef,
  element: ElementContextDetails,
  resolveMessage: M,
): boolean {
  const draftKey = scopedThreadKey(ref);
  const record = {
    ...element,
    version: 1 as const,
    kind: "element" as const,
    contextId: ComposerContextId.make(uuidv4()),
    label: element.tagName.slice(0, 200),
  };
  const { text } = getComposerDraftSnapshot(draftKey);
  const inserted = insertComposerDraftContext(
    draftKey,
    {
      text: formatComposerContextReference(record),
      context: { version: 1, records: [record] },
    },
    { text, start: text.length, end: text.length },
  );
  if (inserted) return true;
  Dialog.alert(
    resolveMessage(msg("Too many context items")),
    resolveMessage(msg("Remove some context from the draft and try again.")),
  );
  return false;
}

/** Adds the browser's current frame to the thread's draft. False after telling the user why not. */
export function attachScreenshotToDraft(
  ref: ScopedThreadRef,
  dataUrl: string | null,
  resolveMessage: M,
): boolean {
  const sizeBytes = dataUrl?.startsWith(JPEG_DATA_URL_PREFIX)
    ? estimateBase64ByteSize(dataUrl.slice(JPEG_DATA_URL_PREFIX.length))
    : 0;
  if (dataUrl === null || sizeBytes <= 0 || sizeBytes > PROVIDER_SEND_TURN_MAX_IMAGE_BYTES) {
    Dialog.alert(resolveMessage(msg("Could not capture screenshot")));
    return false;
  }
  const draftKey = scopedThreadKey(ref);
  const { text } = getComposerDraftSnapshot(draftKey);
  const rejected = appendComposerDraftAttachments(
    draftKey,
    [
      {
        id: uuidv4(),
        type: "image",
        name: "browser-screenshot.jpg",
        mimeType: "image/jpeg",
        sizeBytes,
        dataUrl,
        previewUri: dataUrl,
      },
    ],
    { appendReference: true, insertion: { text, start: text.length, end: text.length } },
  );
  if (rejected === 0) return true;
  Dialog.alert(resolveMessage(msg("Too many attachments")));
  return false;
}
