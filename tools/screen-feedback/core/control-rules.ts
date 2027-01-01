import schema from "../schemas/feedback-settings.schema.json" with { type: "json" };
import type { ControlValues } from "./controls.ts";
import type { Rule } from "./look-rules.ts";
import { type Given, isRecord } from "./window-placements.ts";

const { title: group, properties } = schema.properties.controls;
const { partState, toolState } = schema.$defs;

export const rulesOfControls = Object.fromEntries(
  Object.entries(properties).map(([control, { title, $ref }]): [string, Rule] => {
    const states = $ref === "#/$defs/partState" ? partState : toolState;
    return [`controls.${control}`, { title, "x-group": group, default: "shown", ...states }];
  }),
) as Readonly<Record<keyof ControlValues, Rule>>;

export const controlIn = (name: string): string | undefined => /^controls\.(.+)$/.exec(name)?.[1];
export const namedControls = ({ controls = {} }: Given): [string, unknown][] =>
  isRecord(controls)
    ? Object.entries(controls).map(([control, state]) => [`controls.${control}`, state])
    : [["controls", controls]];
export function withControl(given: Given, control: string, state: unknown): Given {
  const { [control]: _before, ...others } = isRecord(given.controls) ? given.controls : {};
  return { ...given, controls: state === undefined ? others : { ...others, [control]: state } };
}
