import { describe, expect, it } from "vite-plus/test";

import { threadOrderAfterBlockMove } from "./threadOrder.ts";

const blockIdOf = (id: string) => (id.startsWith("group-") ? "group" : "left");

describe("threadOrderAfterBlockMove", () => {
  it("moves a group past the whole neighbouring group", () => {
    expect(
      threadOrderAfterBlockMove({
        orderedIds: ["a", "b", "group-1", "group-2"],
        movedIds: new Set(["group-1", "group-2"]),
        direction: "up",
        blockIdOf,
      }),
    ).toEqual(["group-1", "group-2", "a", "b"]);
  });

  it("refuses a block split by a row that is not moving", () => {
    expect(
      threadOrderAfterBlockMove({
        orderedIds: ["a", "b", "c"],
        movedIds: new Set(["a", "c"]),
        direction: "down",
      }),
    ).toBeNull();
  });
});
