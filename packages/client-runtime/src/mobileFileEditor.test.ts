import { describe, expect, it } from "vite-plus/test";

import {
  type ProjectReadFileResult,
  ProjectWriteFileError,
  type ProjectWriteFileInput,
} from "@t3tools/contracts/project";
import { fileContentRevision } from "@t3tools/shared/fileContentRevision";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import {
  canEditWorkspaceFile,
  canEditWorkspacePath,
  fileEditorDocument,
  saveWorkspaceFileEdit,
} from "./mobileFileEditor.ts";

const file = (patch: Partial<ProjectReadFileResult> = {}): ProjectReadFileResult => ({
  relativePath: "src/a.ts",
  contents: "a\n",
  byteLength: 2,
  truncated: false,
  ...patch,
});

describe("canEditWorkspaceFile", () => {
  it.each([
    ["a complete file", file(), true],
    ["a missing optional file", file({ exists: false }), false],
    ["a truncated preview", file({ truncated: true }), false],
    ["a link outside the workspace root", file({ readOnly: true }), false],
    ["a file too large for the editor", file({ byteLength: 256 * 1024 + 1 }), false],
    ["no file", null, false],
  ])("%s", (_name, input, expected) => {
    expect(canEditWorkspaceFile(input)).toBe(expected);
  });
});

describe("canEditWorkspacePath", () => {
  it.each([
    ["src/a.ts", true],
    ["/etc/hosts", false],
    ["C:\\repo\\a.ts", false],
    ["~/notes.md", false],
  ])("%s", (path, expected) => {
    expect(canEditWorkspacePath(path)).toBe(expected);
  });
});

describe("fileEditorDocument", () => {
  it("edits a CRLF file as LF text and saves it back as CRLF", () => {
    const document = fileEditorDocument("a\r\nb\r\n");
    expect(document.text).toBe("a\nb\n");
    expect(document.contents("a\nb\nc\n")).toBe("a\r\nb\r\nc\r\n");
  });

  it("keeps mixed line endings byte for byte", () => {
    const document = fileEditorDocument("a\r\nb\n");
    expect(document.text).toBe("a\r\nb\n");
    expect(document.contents(document.text)).toBe("a\r\nb\n");
  });
});

describe("saveWorkspaceFileEdit", () => {
  type Edit = Pick<ProjectWriteFileInput, "contents" | "ifRevisions">;
  const written: Edit[] = [];
  const write = (edit: Edit) => {
    written.push(edit);
    return Promise.resolve(AsyncResult.success<void, string>(undefined));
  };

  it.each([
    ["the contents the edit started from", file()],
    ["an earlier edit, from a save whose answer got lost", file({ contents: "sent\n" })],
    ["this edit already", file({ contents: "b\n" })],
  ])("writes when the host has %s", async (_name, current) => {
    written.length = 0;
    const result = await saveWorkspaceFileEdit({
      replaces: ["a\n", "sent\n"],
      contents: "b\n",
      readCurrent: () => Promise.resolve(AsyncResult.success(current)),
      write,
    });
    expect(result._tag).toBe("Saved");
    expect(written).toEqual([
      { contents: "b\n", ifRevisions: ["a\n", "sent\n"].map(fileContentRevision) },
    ]);
  });

  it("does not write over a file that changed on the host", async () => {
    written.length = 0;
    const result = await saveWorkspaceFileEdit({
      replaces: ["a\n"],
      contents: "b\n",
      readCurrent: () => Promise.resolve(AsyncResult.success(file({ contents: "host\n" }))),
      write,
    });
    expect(result._tag).toBe("Conflict");
    expect(written).toEqual([]);
  });

  it("reports a change the server found while writing as a conflict", async () => {
    const changed = new ProjectWriteFileError({
      cwd: "/repo",
      relativePath: "src/a.ts",
      failure: "changed_on_disk",
    });
    const result = await saveWorkspaceFileEdit({
      replaces: ["a\n"],
      contents: "b\n",
      readCurrent: () => Promise.resolve(AsyncResult.success(file())),
      write: () => Promise.resolve(AsyncResult.failure(Cause.fail(changed))),
    });
    expect(result._tag).toBe("Conflict");
  });

  it("returns the failed read or write", async () => {
    const readFailure = AsyncResult.failure<ProjectReadFileResult, string>(Cause.fail("offline"));
    expect(
      await saveWorkspaceFileEdit({
        replaces: ["a\n"],
        contents: "b\n",
        readCurrent: () => Promise.resolve(readFailure),
        write,
      }),
    ).toEqual({ _tag: "Failure", result: readFailure });

    const writeFailure = AsyncResult.failure<void, string>(Cause.fail("denied"));
    expect(
      await saveWorkspaceFileEdit({
        replaces: ["a\n"],
        contents: "b\n",
        readCurrent: () => Promise.resolve(AsyncResult.success(file())),
        write: () => Promise.resolve(writeFailure),
      }),
    ).toEqual({ _tag: "Failure", result: writeFailure });
  });
});
