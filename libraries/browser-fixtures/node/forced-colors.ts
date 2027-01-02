import type { Page } from "playwright-core";

import { contrast } from "./contrast.ts";

interface HeldFault {
  readonly name: string;
  readonly part: string;
  readonly words: string;
  readonly ground: string;
}
interface Keys {
  readonly middles: readonly (readonly [x: number, y: number, isPressed: boolean])[];
  readonly held: number;
  readonly faults: readonly HeldFault[];
  readonly pressed: readonly HeldFault[];
}

/**
 * Where each key stands, which parts of the held one do not have the two colors of a selection, and
 * the colors of every pressed one.
 */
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
    const isPressed = key.ariaPressed === "true";
    return front && key.contains(front) ? [[x, y, isPressed] as const] : [];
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
  const pressed = keys
    .filter((key) => key.ariaPressed === "true" && key.checkVisibility())
    .flatMap((key) =>
      [key, ...key.querySelectorAll("*")].flatMap((part) => {
        const own = colorsOf(part);
        const ground = isClear(own.ground) ? colorsOf(key).ground : own.ground;
        const name = key.ariaLabel ?? key.textContent?.trim() ?? "";
        return isClear(ground) || part.closest(".sample")
          ? []
          : [
              {
                name,
                part: part.getAttribute("class") || part.localName,
                words: own.words,
                ground,
              },
            ];
      }),
    );
  return { middles, held: held.length, faults, pressed };
}

interface FieldColors {
  readonly name: string;
  readonly ground: string;
  readonly words: string;
  readonly hint: string;
}
export function fieldsIn(start: Document | ShadowRoot = document): FieldColors[] {
  const rootsOf = (root: Document | ShadowRoot): (Document | ShadowRoot)[] => [
    root,
    ...[...root.querySelectorAll("*")].flatMap((one) =>
      one.shadowRoot ? rootsOf(one.shadowRoot) : [],
    ),
  ];
  return rootsOf(start)
    .flatMap((root) => [...root.querySelectorAll("textarea")])
    .filter((field) => field.checkVisibility({ visibilityProperty: true }))
    .filter((field) => !field.matches(".unseen, :disabled"))
    .map((field) => ({
      name: field.ariaLabel ?? "",
      ground: getComputedStyle(field).backgroundColor,
      words: getComputedStyle(field).color,
      hint: getComputedStyle(field, "::placeholder").color,
    }));
}
const leastOfWords = 4.5;
const channelsOf = (color: string) => {
  const [red = 0, green = 0, blue = 0] = color.match(/[\d.]+/g)?.map(Number) ?? [];
  return [red, green, blue] as const;
};
const canBeRead = (words: string, ground: string): boolean =>
  contrast(channelsOf(words), channelsOf(ground)) >= leastOfWords;

/** The fields for lines whose words or hint a person can hardly read in forced colors. */
export async function fieldFaults(
  page: Page,
  look: (find: typeof fieldsIn) => Promise<FieldColors[]> = (find) =>
    page.evaluate<FieldColors[]>(`(${find})()`),
): Promise<FieldColors[]> {
  await page.emulateMedia({ forcedColors: "active" });
  const fields = await look(fieldsIn);
  if (fields.length === 0) {
    throw new Error("No field is seen.");
  }
  return fields.filter(({ ground, words, hint }) =>
    [words, hint].some((color) => !canBeRead(color, ground)),
  );
}

/**
 * What a person can hardly read in forced colors on a key that is held down or stays pressed, also
 * while the mouse is on it.
 */
export async function heldFaults(
  page: Page,
  look: (find: typeof keysIn) => Promise<Keys> = (find) => page.evaluate<Keys>(`(${find})()`),
): Promise<HeldFault[]> {
  await page.emulateMedia({ forcedColors: "active" });
  const unreadable = async (): Promise<HeldFault[]> => {
    await page.waitForTimeout(300);
    const { pressed } = await look(keysIn);
    return pressed.filter(({ words, ground }) => !canBeRead(words, ground));
  };
  const faults = await unreadable();
  const { middles } = await look(keysIn);
  let count = 0;
  for (const [x, y, isPressed] of middles) {
    await page.mouse.move(x, y);
    if (isPressed) {
      faults.push(...(await unreadable()));
    }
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
