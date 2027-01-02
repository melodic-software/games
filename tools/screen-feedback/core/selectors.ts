import { namespace } from "./annotation.ts";
import type { Target } from "./generated/feedback-log.ts";
import { type Shape, shapeOf, svgOf } from "./shapes.ts";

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
const objectName = `${namespace}object`;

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

interface ObjectNamed {
  readonly name: string;
  readonly anchor?: string | undefined;
  readonly was?: Shape | undefined;
}
export const objectNamed = ({
  name,
  anchor,
  was,
}: ObjectNamed): { readonly selector: Selectors } => ({
  selector: [
    {
      type: "FragmentSelector",
      conformsTo: objectName,
      value: name,
      ...(was && { refinedBy: { type: "SvgSelector", value: svgOf(was) } }),
      ...(anchor !== undefined && { "sf:anchor": anchor }),
    },
  ],
});
const isNamedByPage = (one: Selectors[number]): one is FragmentSelector =>
  one.type === "FragmentSelector" && one.conformsTo === objectName;

export function coveredBy(target: Pick<Target, "sf:covers">) {
  const covers: readonly (string | { readonly selector: Selectors })[] = target["sf:covers"] ?? [];
  const selectors = covers.flatMap((one) => (typeof one === "string" ? [] : [one.selector]));
  const objects = selectors
    .flatMap((one) => one.filter(isNamedByPage))
    .map(({ value, "sf:anchor": anchor, refinedBy }) => ({
      name: value,
      anchor,
      was: refinedBy && shapeOf(refinedBy.value),
    }));
  const elements = selectors.filter((one) => !one.some(isNamedByPage));
  const isDrawnOn = (one: Selectors): boolean => readSelectors(one).shape !== undefined;
  return {
    callouts: covers.filter((one) => typeof one === "string"),
    objects,
    namesOfObjects: [...new Set(objects.map(({ name }) => name))],
    parts: elements
      .filter((one) => !isDrawnOn(one))
      .flatMap((one) => readSelectors(one).path ?? []),
    things: elements.filter(isDrawnOn),
  };
}
export function thingsOf(target: Pick<Target, "selector" | "sf:covers">): readonly Selectors[] {
  const { things } = coveredBy(target);
  return things.length === 0 && target.selector ? [target.selector] : things;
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
