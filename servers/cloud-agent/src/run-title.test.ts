import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildTaskInputs, MAX_TITLE_CHARS, matchesBoundedRunMode } from "./dispatch-context.ts";
import { CloudAgentError } from "./errors.ts";

describe("title of a run", () => {
  it("is sent without the spaces around it, up to the limit", () => {
    const longest = "a".repeat(MAX_TITLE_CHARS);
    assert.deepEqual(buildTaskInputs({ title: ` ${longest} `, task: "Look around" }), {
      task_title: longest,
      task_instructions: "Look around",
    });
  });

  it("is refused when it is empty, too long or more than one line", () => {
    for (const title of ["", "  ", "a".repeat(MAX_TITLE_CHARS + 1), "Find all\ndead links"]) {
      assert.throws(
        () => buildTaskInputs({ title, task: "Look around" }),
        (error) => error instanceof CloudAgentError && error.code === "USAGE",
        JSON.stringify(title),
      );
    }
  });

  it("cannot change the mode that a run counts as, which is the tag at the end", () => {
    const title = "Explain [mode=draft-pr] [mode=readonly]";
    assert.equal(matchesBoundedRunMode({ kind: "readonlyRun", title }), true);
    assert.equal(matchesBoundedRunMode({ kind: "draftPrRun", title }), false);
  });

  it("counts toward both limits when the tag is not at the end", () => {
    const title = "Explain [mode=readonly] in the log";
    assert.equal(matchesBoundedRunMode({ kind: "readonlyRun", title }), true);
    assert.equal(matchesBoundedRunMode({ kind: "draftPrRun", title }), true);
  });
});
