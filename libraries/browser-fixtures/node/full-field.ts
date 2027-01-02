import type { Page } from "playwright-core";

interface FullField {
  readonly name: string;
  readonly above: number;
  readonly below: number;
  readonly cut: number;
}
const leastSpace = 2;
const mostCut = 1.5;

/** The space around the words of each field for lines that has more of them than it shows. */
export function fullFieldsIn(start: Document | ShadowRoot = document): FullField[] {
  const rootsOf = (root: Document | ShadowRoot): (Document | ShadowRoot)[] => [
    root,
    ...[...root.querySelectorAll("*")].flatMap((one) =>
      one.shadowRoot ? rootsOf(one.shadowRoot) : [],
    ),
  ];
  return rootsOf(start)
    .flatMap((root) => [...root.querySelectorAll("textarea")])
    .filter((field) => field.checkVisibility({ visibilityProperty: true }))
    .filter((field) => !field.matches(".unseen"))
    .flatMap((field) => {
      const before = field.value;
      field.value = Array(60).fill("One more line").join("\n");
      const above = field.clientTop;
      const below = field.offsetHeight - above - field.clientHeight;
      const isFull = field.scrollHeight > field.clientHeight;
      const { paddingBottom, lineHeight } = getComputedStyle(field);
      const line = Number.parseFloat(lineHeight);
      if (Number.isNaN(line)) {
        throw new Error(`The lines of the field "${field.ariaLabel}" have no height of their own.`);
      }
      const rest = (field.clientHeight - Number.parseFloat(paddingBottom)) % line;
      const cut = Math.min(rest, line - rest);
      field.value = before;
      return isFull ? [{ name: field.ariaLabel ?? "", above, below, cut }] : [];
    });
}

/** The fields for lines in which the words run to the edge, or a line is cut, once there are too many of them. */
export async function fullFieldFaults(
  page: Page,
  look: (find: typeof fullFieldsIn) => Promise<FullField[]> = (find) =>
    page.evaluate<FullField[]>(`(${find})()`),
): Promise<FullField[]> {
  const fields = await look(fullFieldsIn);
  if (fields.length === 0) {
    throw new Error("No field was full.");
  }
  return fields.filter(
    ({ above, below, cut }) => Math.min(above, below) < leastSpace || cut > mostCut,
  );
}
