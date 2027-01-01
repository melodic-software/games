import schema from "../schemas/feedback-settings.schema.json" with { type: "json" };
import complementaryColors from "../themes/complementary-colors.json" with { type: "json" };
import darkGreen from "../themes/dark-green.json" with { type: "json" };
import highContrast from "../themes/high-contrast.json" with { type: "json" };
import light from "../themes/light.json" with { type: "json" };
import pageColors from "../themes/page-colors.json" with { type: "json" };
import type { FeedbackTheme } from "./generated/feedback-theme.ts";

export type OnlyNamed<Type> = {
  [Name in keyof Type as string extends Name ? never : Name]: Type[Name];
};
export type LookValues = Readonly<OnlyNamed<FeedbackTheme["values"]>>;
export interface Theme {
  readonly name: string;
  readonly values: LookValues;
}

const files = [darkGreen, light, pageColors, complementaryColors, highContrast];
export const readyMade: readonly Theme[] = [
  { name: schema.properties.theme.default, values: {} },
  ...files.map(({ name, values }) => ({ name, values: values as LookValues })),
];
