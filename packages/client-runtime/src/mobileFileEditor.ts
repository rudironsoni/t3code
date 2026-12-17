import type { ProjectReadFileResult } from "@t3tools/contracts";
import { isHostPath } from "@t3tools/shared/path";
import type { AsyncResult } from "effect/reactivity";

// A native text field stays responsive to about this size; larger files remain view-only.
const MOBILE_FILE_EDITOR_MAX_BYTES = 256 * 1024;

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
 * Re-reads the file and writes only if the host still holds `original`, so an edit never
 * overwrites a change made since the editor opened.
 */
export async function saveWorkspaceFileEdit<ReadError, WriteError>(options: {
  readonly original: string;
  readonly contents: string;
  readonly readCurrent: () => Promise<Settled<ProjectReadFileResult, ReadError>>;
  readonly write: (contents: string) => Promise<Settled<unknown, WriteError>>;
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
  if (!canEditWorkspaceFile(current.value) || current.value.contents !== options.original) {
    return { _tag: "Conflict" };
  }
  const written = await options.write(options.contents);
  return written._tag === "Failure" ? { _tag: "Failure", result: written } : { _tag: "Saved" };
}
