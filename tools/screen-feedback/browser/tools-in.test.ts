import assert from "node:assert/strict";
import { test } from "node:test";

import schema from "../schemas/feedback-request.schema.json" with { type: "json" };
import type { PanelSlice, Tool } from "./slice.ts";
import { slicesWithAgent } from "./slices.ts";
import { panelSlicesIn, toolsIn } from "./tools-in.ts";

const toolNamed = (name: string): Tool => ({
  name,
  icon: "spot",
  title: name,
  help: name,
  takesClick: true,
  makesBox: true,
  draw: () => "",
  mark: () => undefined,
});
const none: PanelSlice = () => [];

test("the keys stand in the order of the list, without those that stand elsewhere", () => {
  const keyOfTool: PanelSlice = () => [];
  const [spot, line] = [toolNamed("spot"), toolNamed("line")];
  const slices = [none, spot, { ...toolNamed("inside"), hasKeyElsewhere: true }, line] as const;
  const asked: string[] = [];
  const panelSlices = panelSlicesIn(slices, ({ name }) => {
    asked.push(name);
    return keyOfTool;
  });
  assert.deepEqual(panelSlices, [none, keyOfTool, keyOfTool]);
  assert.deepEqual(asked, ["spot", "line"]);
  assert.deepEqual(
    toolsIn(slices).map(({ name }) => name),
    ["spot", "inside", "line"],
  );
});

test("a request can name each tool that has a key in the panel, and no other", () => {
  const withKey = toolsIn(slicesWithAgent).filter((tool) => !tool.hasKeyElsewhere);
  assert.deepEqual(
    schema.properties.tools.items.enum,
    withKey.map(({ name }) => name),
  );
});

test("a list without a tool, or with two of one name, is a mistake", () => {
  assert.throws(() => toolsIn([none]), /has no tool/);
  assert.throws(() => toolsIn([toolNamed("a"), toolNamed("b"), toolNamed("a")]), /name "a"/);
});
