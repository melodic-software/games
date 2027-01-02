import type { Values } from "./generated/values.ts";
import { word } from "./strings.ts";

export type { Values };
export type Value = Values["values"][string];
export type Setting = Value["now"];

const automatic = "auto";
export const colorOf = ({ auto = "" }: Value, setting: Setting): string =>
  (setting === automatic ? asHex(auto) : undefined) ?? String(setting);

/** How a setting is written out: 25 % of leg, On, #1f3f8f. */
export function readSetting(value: Value, setting: Setting): string {
  if (typeof setting === "boolean") {
    return word(setting ? "value.on" : "value.off");
  }
  if (value.kind === "number") {
    return withUnit(digits(value.step ?? 1, Number(setting)), value.unit);
  }
  return value.kind === "choice" ? wordOfOption(value, setting) : colorOf(value, setting);
}

function wordOfOption({ options, optionWords }: Value, setting: Setting): string {
  const place = options?.indexOf(String(setting)) ?? -1;
  return optionWords?.[place] ?? String(setting);
}

const hex = /^#?(?:(?<short>[0-9a-f]{3})|(?<full>[0-9a-f]{6}))$/i;

/** A written color as the values format has it: #fc0 is #ffcc00. */
export function asHex(text: string): string | undefined {
  const { short = "", full = "" } = hex.exec(text.trim())?.groups ?? {};
  const digits = full || [...short].map((digit) => digit + digit).join("");
  return digits ? `#${digits.toLowerCase()}` : undefined;
}

/**
 * A setting from elsewhere, such as an old file, as far as this value can have it. A number stops at
 * the end of its range. Undefined when it means nothing here.
 */
export function fitting(
  {
    kind,
    min = Number.NEGATIVE_INFINITY,
    max = Number.POSITIVE_INFINITY,
    options,
    auto = "",
  }: Pick<Value, "kind" | "min" | "max" | "options" | "auto">,
  setting: unknown,
): Setting | undefined {
  if (kind === "number") {
    return Number.isFinite(setting) ? Math.min(max, Math.max(min, Number(setting))) : undefined;
  }
  if (kind === "switch") {
    return typeof setting === "boolean" ? setting : undefined;
  }
  if (typeof setting !== "string") {
    return undefined;
  }
  if (kind === "color") {
    const isAutomatic = setting === automatic && asHex(auto) !== undefined;
    return isAutomatic ? automatic : asHex(setting);
  }
  return options?.find((option) => option === setting);
}

export const withUnit = (number: string, unit = ""): string =>
  unit === "" || unit.startsWith("°") ? `${number}${unit}` : `${number} ${unit}`;

const mostPlaces = 2;
const placesIn = (number: number): number => String(number).split(".")[1]?.length ?? 0;

/** As many digits as one step has. A setting from a file may be finer, and then shows more. */
export function digits(step: number, number: number): string {
  const places = Math.max(placesIn(step), Math.min(mostPlaces, placesIn(number)));
  return number.toFixed(places);
}

const signs: Readonly<Record<string, string>> = { degrees: "°", "per minute": "/min" };
const shareOf = /^(\W )?of /;

/** Whether the unit is longer than its sign, because it also says what this is a share of. */
export const isShare = ({ unit = "", sign }: Value): boolean =>
  sign === undefined ? shareOf.test(unit) : unit !== sign && unit.includes(sign);

/** The unit as it fits in a row. The group or the help line says the rest. */
export const shortUnit = (unit: string): string =>
  signs[unit] ?? (shareOf.test(unit) ? unit.replace(/ ?of .*/, "") : unit);
export const signOf = ({ unit = "", sign }: Value): string => sign ?? shortUnit(unit);

/** The same, as short as in a row: 25 % instead of 25 % of height. */
export const readShort = (value: Value, setting: Setting): string =>
  readSetting({ ...value, unit: signOf(value) }, setting);

/** What a person should know about one value before changing it. */
export function helpOf(value: Value): string {
  const { kind, help, min, max, restart } = value;
  const range =
    kind === "number" && min !== undefined && max !== undefined
      ? word("value.range", {
          least: digits(1, min),
          most: readSetting({ ...value, step: 1 }, max),
        })
      : "";
  const waits = restart ? word("value.waits") : "";
  return [help, range, waits].filter(Boolean).join(" ");
}
