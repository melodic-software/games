import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

import type { Page } from "playwright-core";

import { namedControls } from "../core/control-rules.ts";
import { isLook } from "../core/look-rules.ts";
import { allRules } from "../core/settings.ts";
import { openLoop } from "./fixtures/loop.ts";
import { type Person, personAt } from "./fixtures/person.ts";
import { inBrowser } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

type Rule = (typeof allRules)[number][1];
interface Press {
  readonly value: unknown;
  readonly option?: string;
  readonly keys: readonly string[];
}

function pressesOf(rule: Rule): Press[] {
  if ("oneOf" in rule) {
    return rule.oneOf.map((one) => ({ value: one.const, option: one.title, keys: ["Enter"] }));
  }
  if ("minimum" in rule) {
    return [
      { value: rule.minimum, keys: ["Home"] },
      { value: rule.maximum, keys: ["End"] },
    ];
  }
  return [{ value: "#123456", keys: [..."#123456", "Enter"] }];
}
const defaultLast = (rule: Rule): Press[] =>
  pressesOf(rule).sort(
    (one, other) => Number(one.value === rule.default) - Number(other.value === rule.default),
  );

const goToControl = (person: Person, rule: Rule, option = ""): Promise<string | null> =>
  person.look(
    (root, { title, group, wanted }) => {
      const row = [...root.querySelectorAll(".row")].find(
        (one) =>
          one.querySelector(".row-name")?.textContent === title &&
          (one.closest(".group")?.querySelector(".group-name")?.textContent ?? "") === group,
      );
      const all = [
        ...(row?.querySelectorAll<HTMLElement>("button:not(.row-back), [role=slider]") ?? []),
      ];
      const control = all.find(({ textContent }) => textContent === wanted) ?? all[0];
      control?.focus();
      return control?.ariaHasPopup ?? null;
    },
    { title: rule.title, group: rule["x-group"] ?? "", wanted: option },
  );

async function pressIn(page: Page, person: Person, rule: Rule, { option, keys }: Press) {
  const opens = await goToControl(person, rule, option);
  if (opens === "menu") {
    await page.keyboard.press("Enter");
    await person.look((root, wanted) => {
      const all = [...root.querySelectorAll<HTMLElement>("[role=menuitem]")];
      all.find(({ textContent }) => textContent === wanted)?.focus();
    }, option);
  }
  for (const key of keys) {
    await page.keyboard.press(key);
  }
}

for (const [window, way, isInside] of [
  [
    "Settings",
    ["Settings", "Technical details", "Controls"],
    (name: string) => !isLook(name) && name !== "theme",
  ],
  ["Themes", ["Settings", "Themes", "Customize theme"], isLook],
] as const) {
  test(`each choice in the window ${window} is kept as the schema has it`, inBrowser, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { open, personFile } = await openLoop(cleanUp);
    const page = await open("/next");
    const person = await personAt(page);
    const rules = allRules.filter(([name]) => isInside(name));
    for (const key of way) {
      await person.pressByKeyboard(key);
    }
    assert.notDeepEqual(rules, []);
    for (const [name, rule] of rules) {
      async function read(): Promise<unknown> {
        const given = existsSync(personFile) ? JSON.parse(readFileSync(personFile, "utf8")) : {};
        return { ...given, ...Object.fromEntries(namedControls(given)) }[name];
      }
      for (const press of defaultLast(rule)) {
        await pressIn(page, person, rule, press);
        const kept = await valueAtLast(read, press.value);
        assert.deepEqual({ [name]: kept }, { [name]: press.value });
      }
    }
  });
}
