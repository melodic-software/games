import type { Page } from "playwright-core";

interface HeldFault {
  readonly name: string;
  readonly part: string;
  readonly words: string;
  readonly ground: string;
}
interface Keys {
  readonly middles: readonly (readonly [x: number, y: number])[];
  readonly held: number;
  readonly faults: readonly HeldFault[];
}

/** Where each key stands, and which parts of the held one do not have the two colors of a selection. */
export function keysIn(start: Document | ShadowRoot = document): Keys {
  const rootsOf = (root: Document | ShadowRoot): (Document | ShadowRoot)[] => [
    root,
    ...[...root.querySelectorAll("*")].flatMap((one) =>
      one.shadowRoot ? rootsOf(one.shadowRoot) : [],
    ),
  ];
  const keys = rootsOf(start)
    .flatMap((root) => [...root.querySelectorAll("button")])
    .filter((key) => key.matches(':not(:disabled, [aria-disabled="true"], [aria-checked="true"])'));
  const middles = keys.flatMap((key) => {
    const { left, top, width, height } = key.getBoundingClientRect();
    const [x, y] = [left + width / 2, top + height / 2] as const;
    const front = (key.getRootNode() as Document | ShadowRoot).elementFromPoint(x, y);
    return front && key.contains(front) ? [[x, y] as const] : [];
  });
  const colorsOf = (one: Element) => {
    const { color: words, backgroundColor: ground } = getComputedStyle(one);
    return { words, ground };
  };
  const probe = document.createElement("i");
  probe.style.cssText =
    "forced-color-adjust: none; color: HighlightText; background-color: Highlight";
  document.documentElement.append(probe);
  const asked = colorsOf(probe);
  probe.remove();
  const isClear = (color: string): boolean => /^rgba\(.*, 0\)$/.test(color);
  const held = keys.filter((key) => key.matches(":active"));
  const faults = held.flatMap((key) =>
    [key, ...key.querySelectorAll("*")].flatMap((part) => {
      const { words, ground } = colorsOf(part);
      const isOnKey = ground === asked.ground || (part !== key && isClear(ground));
      const name = key.ariaLabel ?? key.textContent?.trim() ?? "";
      return (words === asked.words && isOnKey) || part.closest(".sample")
        ? []
        : [{ name, part: part.getAttribute("class") || part.localName, words, ground }];
    }),
  );
  return { middles, held: held.length, faults };
}

/** What a person can hardly read in forced colors on a key that is held down. */
export async function heldFaults(
  page: Page,
  look: (find: typeof keysIn) => Promise<Keys> = (find) => page.evaluate<Keys>(`(${find})()`),
): Promise<HeldFault[]> {
  await page.emulateMedia({ forcedColors: "active" });
  const faults: HeldFault[] = [];
  let count = 0;
  for (const [x, y] of (await look(keysIn)).middles) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    const now = await look(keysIn);
    count += now.held;
    faults.push(...now.faults);
    await page.mouse.move(0, 0);
    await page.mouse.up();
  }
  if (count === 0) {
    throw new Error("No key was held down.");
  }
  return faults;
}
