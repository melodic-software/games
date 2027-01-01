import schema from "../schemas/feedback-settings.schema.json" with { type: "json" };
import type { FeedbackSettings } from "./generated/feedback-settings.ts";

type Controls = Required<NonNullable<FeedbackSettings["controls"]>>;
type ControlName = keyof Controls;
export type ControlValues = {
  readonly [Name in ControlName as `controls.${Name}`]: Controls[Name];
};

const names = schema.properties.controls.properties;

export const isControl = (name: string): name is ControlName => Object.hasOwn(names, name);
export const stateOfControl = (now: ControlValues, name: string): Controls[ControlName] =>
  isControl(name) ? now[`controls.${name}`] : "shown";
