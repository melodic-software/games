import assert from "node:assert/strict";
import { test } from "node:test";

import { comment, id, numbered, sent, target } from "../../core/fixtures/conversation.ts";
import { forAgent } from "./for-agent.ts";

test("an agent on this computer gets the URL with its values", () => {
  const source = "http://localhost/find?q=marzipan";
  const about = comment(1, "Wider", { target: [{ ...target(31), source }] });
  const told = forAgent(
    { events: [sent(1, about)], numberedComments: numbered(1), places: {} },
    () => undefined,
  );
  assert.equal(told.comment(told.keyOf(id(1)))?.target[0]?.source, source);
});
