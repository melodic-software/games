import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

import type { Page } from "playwright-core";

import { textOfTheme } from "#core/theme-file.ts";
import { keptSettings } from "#node/fixtures/kept-settings.ts";
import { pressInSettings } from "#node/fixtures/stage.ts";
import { valueAtLast } from "#node/fixtures/value-at-last.ts";
import type { Journey } from "#node/journey.ts";

async function pickFile(page: Page, press: () => Promise<void>, name: string, text: string) {
  const asked = page.waitForEvent("filechooser");
  await press();
  await (await asked).setFiles({ name, mimeType: "application/json", buffer: Buffer.from(text) });
}

function filesIn(personFile: string): Record<string, unknown> {
  const themes = join(dirname(personFile), "themes");
  const own = existsSync(themes) ? readdirSync(themes) : [];
  const ofThemes = own.map((one): [string, unknown] => [
    `themes/${one}`,
    JSON.parse(readFileSync(join(themes, one), "utf8")),
  ]);
  return Object.fromEntries([["settings.json", keptSettings(personFile)], ...ofThemes]);
}

const head = { format: "feedback-theme", version: 1 };

export const themesJourney: Journey = {
  name: "a person chooses, changes, saves, renames, deletes and imports a theme",
  isSameEverywhere: true,
  async go({ page, person, personFile }) {
    const keeps = async (wanted: Record<string, unknown>): Promise<void> => {
      assert.deepEqual(await valueAtLast(async () => filesIn(personFile), wanted), wanted);
    };
    await pressInSettings(person, "Themes");
    await person.sees("Neutral: built-in · Contrast: AA");
    await person.pressByKeyboard("Use the theme Light");
    await person.sees("Light: built-in");
    await keeps({ "settings.json": { theme: "Light" } });

    await person.pressByKeyboard("Customize theme");
    await person.goToKey("Shadow");
    await page.keyboard.press("ArrowRight");
    await person.sees("modified by you: 1");
    await person.pressByKeyboard("Save as");
    assert.equal(await person.words("Name of the theme"), "My light");
    await page.keyboard.press("Enter");
    await person.sees("Saved: My light");
    const values = { palette: "own", colorScheme: "light", shadow: 110 };
    await keeps({
      "settings.json": { theme: "My light" },
      "themes/my-light.json": { ...head, name: "My light", values },
    });

    await person.pressByKeyboard("More for My light");
    await person.pressByKeyboard("Rename");
    await person.write("Night");
    await page.keyboard.press("Enter");
    await person.sees("Night: yours");
    const saved = {
      "settings.json": { theme: "Night" },
      "themes/night.json": { ...head, name: "Night", values },
    };
    await keeps(saved);

    await person.pressByKeyboard("More for Night");
    await person.pressByKeyboard("Delete");
    await person.sees("Deleted: Night");
    await keeps({ "settings.json": {} });
    await person.pressByKeyboard("Undo");
    await person.sees("Night: yours");
    await keeps(saved);

    const importFile = (name: string, text: string): Promise<void> =>
      pickFile(page, () => person.pressByKeyboard("Import"), name, text);
    await importFile("later.json", JSON.stringify({ ...head, version: 2, name: "Neon" }));
    await person.sees('later.json: "version" cannot be 2. This tool reads 1.');
    await importFile("broken.json", textOfTheme({ name: "Neon", values: { radius: 99 } }));
    await person.sees('broken.json: "radius" cannot be 99. It can be: 0 to 20 in steps of 1.');
    await keeps(saved);
    const faint = { surface: "#ffffff", onSurface: "#eeeeee" } as const;
    await importFile("neon.json", textOfTheme({ name: "Neon", values: faint }));
    await person.sees("Imported: Neon");
    await person.pressByKeyboard("Use the theme Neon");
    await person.sees("Contrast too low");
    await person.sees("Text on Panel: contrast 1.1, AA asks for 4.5");
  },
};
