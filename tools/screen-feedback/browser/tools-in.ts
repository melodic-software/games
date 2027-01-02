import type { CalloutSlice, PanelSlice, Slice, Tool } from "./slice.ts";
import type { Grouped } from "./tool-key.ts";

const isPanelSlice = (one: Slice): one is PanelSlice => typeof one === "function";
const showsCallouts = (one: Slice): one is CalloutSlice => "openCallouts" in one;
const isTool = (one: Slice): one is Tool => !(isPanelSlice(one) || showsCallouts(one));

export const calloutSliceIn = (slices: readonly Slice[]): CalloutSlice | undefined =>
  slices.find(showsCallouts);

export function toolsIn(slices: readonly Slice[]): readonly [Tool, ...Tool[]] {
  const [first, ...others] = slices.filter(isTool);
  if (!first) {
    throw new Error("The list of slices has no tool to mark with.");
  }
  const names = [first, ...others].map(({ name }) => name);
  const twice = names.find((name, at) => names.indexOf(name) !== at);
  if (twice !== undefined) {
    throw new Error(`Two tools have the name "${twice}".`);
  }
  return [first, ...others];
}

export const toolNamesIn = (slices: readonly Slice[]): string[] =>
  toolsIn(slices)
    .filter((tool) => !tool.hasKeyElsewhere)
    .map(({ name }) => name);

interface Keys {
  readonly ofTool: (tool: Tool) => PanelSlice;
  readonly ofGroup: (group: Grouped) => PanelSlice;
}
export const panelSlicesIn = (
  slices: readonly Slice[],
  { ofTool, ofGroup }: Keys,
): readonly PanelSlice[] =>
  slices.flatMap((one) => {
    if (isPanelSlice(one)) {
      return one;
    }
    if (!isTool(one) || one.hasKeyElsewhere) {
      return [];
    }
    const { group } = one;
    if (!group) {
      return ofTool(one);
    }
    const tools = slices.filter(isTool).filter((tool) => tool.group === group);
    return tools[0] === one ? ofGroup({ ...group, tools }) : [];
  });
