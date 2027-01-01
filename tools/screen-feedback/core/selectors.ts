import { namespace } from "./annotation.ts";
import type { Target } from "./generated/feedback-log.ts";
import { shapeOf } from "./shapes.ts";

export type Selectors = NonNullable<Target["selector"]>;
type FragmentSelector = Extract<Selectors[number], { type: "FragmentSelector" }>;

export interface WrittenPlace {
  readonly selector?: string;
  readonly quote?: string;
  readonly frame?: string;
}
export function selectorsIn({ selector, quote }: WrittenPlace): Selectors {
  const words = { type: "TextQuoteSelector", exact: quote ?? "" } as const;
  if (selector === undefined) {
    return [words];
  }
  const path = { type: "CssSelector", value: selector } as const;
  return quote === undefined ? [path] : [path, words];
}

const videoTime = "http://www.w3.org/TR/media-frags/";
const roleName = `${namespace}role`;

export const atTime = (seconds: number): FragmentSelector => ({
  type: "FragmentSelector",
  conformsTo: videoTime,
  value: `t=${seconds.toFixed(2)}`,
});
export const withName = (value: string): FragmentSelector => ({
  type: "FragmentSelector",
  conformsTo: roleName,
  value,
});

export function thingsOf({
  selector,
  "sf:covers": covers,
}: Pick<Target, "selector" | "sf:covers">): readonly Selectors[] {
  const all = (covers ?? []).flatMap((one) => (typeof one === "string" ? [] : [one.selector]));
  return all.length === 0 && selector ? [selector] : all;
}

export function readSelectors(given: Selectors | undefined) {
  const selectors: readonly Selectors[number][] = given ?? [];
  const place = selectors.find((one) => one.type === "CssSelector");
  const quote = selectors.find((one) => one.type === "TextQuoteSelector");
  const role = selectors.find(
    (one): one is FragmentSelector =>
      one.type === "FragmentSelector" && one.conformsTo === roleName,
  );
  const named = quote ?? role;
  const within = place?.refinedBy;
  const [time, drawn] =
    within?.type === "FragmentSelector" ? [within, within.refinedBy] : [undefined, within];
  return {
    path: place?.value,
    quote,
    name: role?.value,
    isAmbiguous: named?.["sf:isAmbiguous"] ?? false,
    isUniqueWithoutNumbers: named?.["sf:isUniqueWithoutNumbers"] ?? false,
    seconds: time && Number(time.value.replace(/^t=/, "")),
    shape: drawn && shapeOf(drawn.value),
  };
}
