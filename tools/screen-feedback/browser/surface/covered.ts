import type { Box } from "../../core/contracts.ts";

// Why: what lies in a private part can stand outside of its box, so it is looked at by itself.
const secret = [
  'input[type="password" i]',
  '[autocomplete~="current-password" i]',
  '[autocomplete~="new-password" i]',
  '[autocomplete~="one-time-code" i]',
  '[autocomplete*="cc-" i]',
  "[data-private]",
  "[data-private] *",
].join();
const patienceMilliseconds = 200;

function secretsIn(root: Document | ShadowRoot): Element[] {
  const inside = [...root.querySelectorAll("*")].flatMap(({ shadowRoot }) =>
    shadowRoot ? secretsIn(shadowRoot) : [],
  );
  return [...root.querySelectorAll(secret), ...inside];
}
const boxOf = ({ x, y, width, height }: DOMRectReadOnly): Box => ({ x, y, width, height });

/** Where fields for passwords, payment and codes, and all that a page calls private, can be seen now. */
export async function coveredHere(): Promise<Box[]> {
  const elements = secretsIn(document);
  if (elements.length === 0) {
    return [];
  }
  const found = Promise.withResolvers<Box[]>();
  const sights = new IntersectionObserver((entries) =>
    found.resolve(
      entries
        .filter(({ isIntersecting }) => isIntersecting)
        .map(({ intersectionRect }) => boxOf(intersectionRect)),
    ),
  );
  for (const element of elements) {
    sights.observe(element);
  }
  // Why: the browser does not look into a frame that nobody sees.
  const patience = setTimeout(() => {
    const boxes = elements.map((element) => boxOf(element.getBoundingClientRect()));
    found.resolve(boxes.filter(({ width, height }) => width > 0 && height > 0));
  }, patienceMilliseconds);
  const boxes = await found.promise;
  clearTimeout(patience);
  sights.disconnect();
  return boxes;
}
