import assert from "node:assert/strict";
import test from "node:test";

import { aboutOf, pageOf } from "./about.ts";
import { newComment } from "./annotation.ts";
import { newCallout } from "./callout.ts";
import { at, claim, id, page, target } from "./fixtures/conversation.ts";
import { aboutCallout, aboutTool } from "./own-targets.ts";

test("a comment on a callout says what the callout claimed, whatever is shown later", () => {
  const callout = newCallout(claim("Too small."), page, at(1));
  const comment = newComment(aboutCallout(callout, page));
  assert.equal(aboutOf(comment, new Map()), 'your callout "[Too small.\nMake it larger.]"');
  assert.equal(pageOf(comment), page);
});

test("a comment on the tool says which part of it", () => {
  const comment = newComment(aboutTool('button "Send all"', page));
  assert.equal(aboutOf(comment, new Map()), 'the feedback tool, button "Send all"');
  assert.equal(pageOf(comment), page);
});

test("a mark says which things and which callouts lie under it", () => {
  const claims = new Map([[id(7), "Too small."]]);
  const drawnOver = (...covers: [string, ...string[]]): string =>
    aboutOf(
      newComment({
        ...target(1),
        selector: [{ type: "CssSelector", value: "#bays" }],
        "sf:covers": covers,
      }),
      claims,
    );
  assert.equal(drawnOver("#bay-1", id(7)), '#bays around #bay-1 over your callout "Too small."');
  assert.equal(drawnOver(id(7)), '#bays over your callout "Too small."');
});

test("a callout under a mark does not make its target a part of a text", () => {
  const drawnOver = (...covers: [string, ...string[]]): string =>
    aboutOf(
      newComment({
        ...target(1),
        selector: [
          { type: "CssSelector", value: "#save" },
          { type: "TextQuoteSelector", exact: "Save" },
        ],
        "sf:covers": covers,
      }),
      new Map([[id(7), "Too small."]]),
    );
  assert.equal(drawnOver(id(7)), '#save, "[Save]" over your callout "Too small."');
  assert.equal(
    drawnOver("#icon", id(7)),
    '#save, "Save" around #icon over your callout "Too small."',
  );
});
