import assert from "node:assert/strict";
import { test } from "node:test";

import { ringFaults } from "@melodic-software/browser-fixtures/focus-ring.ts";
import { fieldFaults, heldFaults } from "@melodic-software/browser-fixtures/forced-colors.ts";
import { fullFieldFaults } from "@melodic-software/browser-fixtures/full-field.ts";
import { faintIcons, inkOn, offMiddle } from "@melodic-software/browser-fixtures/ink.ts";

import { inBrowser, openControls } from "#open-example.ts";

import { iconNames } from "./icon.ts";

const sets = ["light", "dark"] as const;
const keys = "button:not([disabled]), input, textarea, [role=slider]";

for (const set of sets) {
  for (const scale of [1, 1.25, 1.5, 2]) {
    test(`letters and drawings on ${set} controls at ${scale}`, inBrowser, async (t) => {
      const page = await openControls(t, { set, scale });
      assert.deepEqual(await offMiddle(page), []);
    });
  }
  test(`a ${set} key keeps its words in the middle while it is held`, inBrowser, async (t) => {
    const page = await openControls(t, { set });
    for (const name of ["Save", "Send"]) {
      await page.getByRole("button", { name, exact: true }).first().hover();
      await page.mouse.down();
      assert.deepEqual(await offMiddle(page), [], name);
      await page.mouse.up();
    }
  });
  test(`every ${set} control has the same ring`, inBrowser, async (t) => {
    const page = await openControls(t, { set });
    assert.deepEqual(await ringFaults(page, keys), []);
  });
}

test("The mark of a wrong field ran through its room, beside the words.", inBrowser, async (t) => {
  const page = await openControls(t, { set: "light" });
  for (const forcedColors of ["none", "active"] as const) {
    await page.emulateMedia({ forcedColors });
    const looks = await page.locator("textarea").evaluateAll((fields) =>
      fields.map((field) => {
        const { boxShadow, borderTopWidth } = getComputedStyle(field);
        return [field.ariaInvalid, boxShadow.includes("inset"), borderTopWidth] as const;
      }),
    );
    const room = looks.find(([isWrong]) => isWrong !== "true")?.[2];
    const wrong = looks.filter(([isWrong]) => isWrong === "true");
    assert.ok(wrong.length > 0);
    assert.deepEqual(new Set(wrong.map(([, ...look]) => look.join())), new Set([`false,${room}`]));
  }
});

for (const forcedColors of ["none", "active"] as const) {
  test(
    `a key looks different at rest, under the pointer and held, forced colors ${forcedColors}`,
    inBrowser,
    async (t) => {
      const page = await openControls(t, { set: "light" });
      await page.emulateMedia({ forcedColors });
      for (const name of ["Save", "Send", "Undo Z", "Large"]) {
        const [button, choice] = (["button", "radio"] as const).map((role) =>
          page.getByRole(role, { name, exact: true }),
        );
        assert.ok(button && choice);
        const key = button.or(choice).first();
        const looks = [await key.screenshot()];
        await key.hover();
        looks.push(await key.screenshot());
        await page.mouse.down();
        looks.push(await key.screenshot());
        await page.mouse.up();
        await page.mouse.move(0, 0);
        assert.equal(new Set(looks.map((look) => look.toString("base64"))).size, 3, name);
      }
    },
  );
}

test("In forced colors a wrong field looked like every other.", inBrowser, async (t) => {
  const page = await openControls(t, { set: "light" });
  await page.emulateMedia({ forcedColors: "active" });
  const [wrong, right] = await Promise.all(
    ["Wrong", "Name"].map((name) =>
      page
        .getByRole("textbox", { name })
        .first()
        .evaluate((one) => getComputedStyle(one).borderStyle),
    ),
  );
  assert.notEqual(wrong, right);
});

test("In forced colors the words of the chosen tab stood too low.", inBrowser, async (t) => {
  const page = await openControls(t, { set: "light", scale: 2 });
  await page.emulateMedia({ forcedColors: "active" });
  await page.reload();
  await page.locator("body[data-ready]").waitFor({ state: "attached" });
  const chosen = (await inkOn(page)).filter(({ name }) => name.startsWith("Medium"));
  const mean = chosen.reduce((sum, { down }) => sum + down, 0) / chosen.length;
  assert.ok(Math.abs(mean) < 0.5, `${mean}`);
  assert.deepEqual(await offMiddle(page), []);
});

test("In forced colors a held key had words nobody could read.", inBrowser, async (t) => {
  assert.deepEqual(await heldFaults(await openControls(t, { set: "light" })), []);
});

test("In forced colors a field for lines can be read.", inBrowser, async (t) => {
  for (const set of sets) {
    assert.deepEqual(await fieldFaults(await openControls(t, { set })), [], set);
  }
});

test("The words of a full field ran to its edge.", inBrowser, async (t) => {
  assert.deepEqual(await fullFieldFaults(await openControls(t)), []);
});

test("The ring went while the keyboard held a button down.", inBrowser, async (t) => {
  const page = await openControls(t);
  const save = page.getByRole("button", { name: "Save" }).first();
  await page.keyboard.press("Shift");
  await save.focus();
  await page.keyboard.down(" ");
  const held = await save.evaluate((one) => [
    one.matches(":active"),
    getComputedStyle(one).clipPath,
  ]);
  assert.deepEqual(held, [true, "none"]);
});

test("a search is cleared by a sign in the color of its words", inBrowser, async (t) => {
  const page = await openControls(t, { set: "light" });
  const search = page.getByRole("searchbox").first();
  await search.hover();
  const { x = 0, y = 0, width = 0, height = 0 } = (await search.boundingBox()) ?? {};
  const clip = { x: x + width - 36, y: y + 6, width: 30, height: height - 12 };
  const picture = (await page.screenshot({ clip })).toString("base64");
  const seen = await page.evaluate(async (data) => {
    const image = await createImageBitmap(await (await fetch(data)).blob());
    const pen = new OffscreenCanvas(image.width, image.height).getContext("2d");
    pen?.drawImage(image, 0, 0);
    const colors = pen?.getImageData(0, 0, image.width, image.height).data ?? [];
    const pixels = Array.from({ length: colors.length / 4 }, (_, at) => [
      colors[4 * at] ?? 0,
      colors[4 * at + 2] ?? 0,
    ]);
    return {
      dark: pixels.filter(([red = 0]) => red < 120).length > 10,
      blue: pixels.filter(([red = 0, blue = 0]) => blue - red > 40).length,
    };
  }, `data:image/png;base64,${picture}`);
  assert.deepEqual(seen, { dark: true, blue: 0 });
  await page.mouse.click(x + width - 21, y + height / 2);
  assert.equal(await search.inputValue(), "");
});

test("A note stood beside the words of a choice that has a drawing.", inBrowser, async (t) => {
  const page = await openControls(t, { set: "light" });
  const gap = await page.evaluate(async () => {
    const { radioGroup }: typeof import("../index.ts") = await import(
      `${location.origin}/index.ts`
    );
    const { node, note } = radioGroup({
      name: "Lamp",
      options: [
        { value: "on", words: "On", icon: "best" },
        { value: "off", words: "Off" },
      ],
      now: "off",
      choose: () => undefined,
    });
    note("on", "since noon");
    const [panel] = [...document.querySelectorAll("*")].flatMap(
      (one) => one.shadowRoot?.querySelector<HTMLElement>(".panel") ?? [],
    );
    panel?.append(node);
    const boxOf = (part: string): DOMRect | undefined =>
      node.querySelector(`button:first-of-type ${part}`)?.getBoundingClientRect();
    return (boxOf("small")?.top ?? 0) - (boxOf(".button-words")?.bottom ?? 0);
  });
  assert.ok(gap >= 0, `${gap} pixels below the words`);
});

test("each drawing stands out on a key at normal resolution", inBrowser, async (t) => {
  const page = await openControls(t, { set: "light" });
  await page.evaluate(async (names) => {
    const { quietButton }: typeof import("../index.ts") = await import(
      `${location.origin}/index.ts`
    );
    const keys = names.map((name) => quietButton({ words: "", icon: name, name }, () => undefined));
    const [panel] = [...document.querySelectorAll("*")].flatMap(
      (one) => one.shadowRoot?.querySelector<HTMLElement>(".panel") ?? [],
    );
    if (panel) {
      panel.style.cssText = "display: flex; flex-wrap: wrap";
      panel.replaceChildren(...keys);
      panel.parentElement?.replaceChildren(panel);
    }
  }, iconNames);
  const drawn = (await inkOn(page)).filter(({ kind }) => kind === "icon");
  assert.equal(drawn.length, iconNames.length, "each drawing is seen");
  assert.deepEqual(await faintIcons(page), []);
});

test("each drawing stands in the middle of its square", inBrowser, async (t) => {
  const page = await openControls(t);
  const off = await page.evaluate(async (names) => {
    const { icon }: typeof import("./icon.ts") = await import(
      `${location.origin}/controls/icon.ts`
    );
    return names.flatMap((name) => {
      const drawn = icon(name);
      document.body.append(drawn);
      const { x, y, width, height } = drawn.getBBox();
      const [across, down] = [x + width / 2 - 8, y + height / 2 - 8];
      return Math.hypot(across, down) > 0.2 ? [`${name}: ${across}, ${down}`] : [];
    });
  }, iconNames);
  assert.deepEqual(off, []);
});
