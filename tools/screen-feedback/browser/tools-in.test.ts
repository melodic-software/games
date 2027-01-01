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
  const panelSlices = panelSlicesIn(slices, {
    ofTool({ name }) {
      asked.push(name);
      return keyOfTool;
    },
    ofGroup: () => assert.fail("there is no group"),
  });
  assert.deepEqual(panelSlices, [none, keyOfTool, keyOfTool]);
  assert.deepEqual(asked, ["spot", "line"]);
  assert.deepEqual(
    toolsIn(slices).map(({ name }) => name),
    ["spot", "inside", "line"],
  );
});

test("the tools of a group have one key, where the first of them stands", () => {
  const group = { title: "Shapes", others: "Other shapes" };
  const [spot, line] = [toolNamed("spot"), toolNamed("line")];
  const [box, round] = [
    { ...toolNamed("box"), group },
    { ...toolNamed("round"), group },
  ];
  const [keyOfTool, keyOfGroup]: PanelSlice[] = [() => [], () => []];
  assert.ok(keyOfTool && keyOfGroup);
  const grouped: string[][] = [];
  const panelSlices = panelSlicesIn([spot, box, line, round], {
    ofTool: () => keyOfTool,
    ofGroup({ tools }) {
      grouped.push(tools.map(({ name }) => name));
      return keyOfGroup;
    },
  });
  assert.deepEqual(panelSlices, [keyOfTool, keyOfGroup, keyOfTool]);
  assert.deepEqual(grouped, [["box", "round"]]);
});

test("the agent reads the name of each tool that has a key in the panel, and no other", () => {
  const withKey = toolsIn(slicesWithAgent).filter((tool) => !tool.hasKeyElsewhere);
  const names = withKey.map(({ name }) => name).join(", ");
  assert.match(schema.properties.tools.description, new RegExp(` in this order: ${names}\\. `));
});

test("a list without a tool, or with two of one name, is a mistake", () => {
  assert.throws(() => toolsIn([none]), /has no tool/);
  assert.throws(() => toolsIn([toolNamed("a"), toolNamed("b"), toolNamed("a")]), /name "a"/);
});
