import assert from "node:assert/strict";
import test from "node:test";

import { aboutOf, pageOf } from "./about.ts";
import { newComment } from "./annotation.ts";
import { newCallout } from "./callout.ts";
import { at, claim, page } from "./fixtures/conversation.ts";
import { aboutCallout, aboutTool } from "./own-targets.ts";

test("a comment on a callout says what the callout claimed, whatever is shown later", () => {
  const callout = newCallout(claim("Too small.\nMake it 44 px high."), page, at(1));
  const comment = newComment(aboutCallout(callout, page));
  assert.equal(aboutOf(comment), 'your callout "[Too small.\nMake it 44 px high.]"');
  assert.equal(pageOf(comment), page);
});

test("a comment on the tool says which part of it", () => {
  const comment = newComment(aboutTool('button "Send all"', page));
  assert.equal(aboutOf(comment), 'the feedback tool, button "Send all"');
  assert.equal(pageOf(comment), page);
});
