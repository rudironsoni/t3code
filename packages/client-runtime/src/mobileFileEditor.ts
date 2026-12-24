import {
  type ProjectReadFileResult,
  ProjectWriteFileError,
  type ProjectWriteFileInput,
} from "@t3tools/contracts/project";
import { fileContentRevision } from "@t3tools/shared/fileContentRevision";
import { isHostPath } from "@t3tools/shared/path";
import * as Schema from "effect/Schema";
import type * as AsyncResult from "effect/reactivity/AsyncResult";

import { squashAtomCommandFailure } from "./state/runtime.ts";

// A native text field stays responsive to about this size; larger files remain view-only.
const MOBILE_FILE_EDITOR_MAX_BYTES = 256 * 1024;

const isProjectWriteFileError = Schema.is(ProjectWriteFileError);

type Settled<A, E> = AsyncResult.Success<A, E> | AsyncResult.Failure<A, E>;

/** Whether the mobile editor may open this read: the whole file, writable on the host. */
export function canEditWorkspaceFile(
  file: ProjectReadFileResult | null | undefined,
): file is ProjectReadFileResult {
  return (
    file != null &&
    file.exists !== false &&
    !file.truncated &&
    file.readOnly !== true &&
    file.byteLength <= MOBILE_FILE_EDITOR_MAX_BYTES
  );
}

/** The server writes only workspace-relative paths, as desktop edits only workspace files. */
export function canEditWorkspacePath(path: string): boolean {
  return !isHostPath(path);
}

/**
 * Mobile text fields insert bare LF, so a consistently CRLF file is edited as LF and saved
 * back as CRLF. Mixed endings are edited as they are.
 */
export function fileEditorDocument(original: string) {
  const usesCrlf = original.includes("\r\n") && !original.replaceAll("\r\n", "").includes("\n");
  return {
    text: usesCrlf ? original.replaceAll("\r\n", "\n") : original,
    contents: (text: string) => (usesCrlf ? text.replace(/\r?\n/g, "\r\n") : text),
  };
}

/**
 * Writes only if the host still holds one of `replaces`: the text the edit started from, or one
 * this editor already sent, as a dropped connection may have delivered it without its answer.
 * Servers that predate `ifRevisions` ignore it and replace anything, so the read comes first.
 */
export async function saveWorkspaceFileEdit<ReadError, WriteError>(options: {
  readonly replaces: readonly string[];
  readonly contents: string;
  readonly readCurrent: () => Promise<Settled<ProjectReadFileResult, ReadError>>;
  readonly write: (
    edit: Pick<ProjectWriteFileInput, "contents" | "ifRevisions">,
  ) => Promise<Settled<unknown, WriteError>>;
}): Promise<
  | { readonly _tag: "Saved" }
  | { readonly _tag: "Conflict" }
  | {
      readonly _tag: "Failure";
      readonly result:
        | AsyncResult.Failure<ProjectReadFileResult, ReadError>
        | AsyncResult.Failure<unknown, WriteError>;
    }
> {
  const current = await options.readCurrent();
  if (current._tag === "Failure") return { _tag: "Failure", result: current };
  if (![...options.replaces, options.contents].includes(current.value.contents)) {
    return { _tag: "Conflict" };
  }
  const written = await options.write({
    contents: options.contents,
    ifRevisions: options.replaces.map(fileContentRevision),
  });
  if (written._tag === "Success") return { _tag: "Saved" };
  const error = squashAtomCommandFailure(written);
  return isProjectWriteFileError(error) && error.failure === "changed_on_disk"
    ? { _tag: "Conflict" }
    : { _tag: "Failure", result: written };
}
