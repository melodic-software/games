import type { PanelSlice, Slice, Tool } from "./slice.ts";

const isPanelSlice = (one: Slice): one is PanelSlice => typeof one === "function";

export function toolsIn(slices: readonly Slice[]): readonly [Tool, ...Tool[]] {
  const [first, ...others] = slices.flatMap((one) => (isPanelSlice(one) ? [] : one));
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
    return one.hasKeyElsewhere ? [] : keyOf(one);
  });
