import type { CalloutSlice, PanelSlice, Slice, Tool } from "./slice.ts";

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

export const panelSlicesIn = (
  slices: readonly Slice[],
  keyOf: (tool: Tool) => PanelSlice,
): readonly PanelSlice[] =>
  slices.flatMap((one) => {
    if (isPanelSlice(one)) {
      return one;
    }
    return !isTool(one) || one.hasKeyElsewhere ? [] : keyOf(one);
  });
