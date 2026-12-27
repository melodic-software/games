import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import type { Doors } from "../generation/provider.ts";

export const drawingOf = (id: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="20" id="${id}"></svg>`;

/** Signed in with a subscription, and draws the same thing every time. */
export const claudeDraws = (words: readonly string[]): string =>
  words[0] === "auth"
    ? '{"authMethod":"claude.ai"}'
    : JSON.stringify({
        result:
          '```svg\n<svg xmlns="http://www.w3.org/2000/svg" width="30" height="20" id="one"></svg>\n```',
        modelUsage: { pretend: {} },
      });

/** Its photographs are the drawings themselves, and one that is called broken does not load. */
export const photographing: Doors = {
  async call(tool, { url, folder }) {
    assert.equal(tool, "capture");
    const page = String(url);
    assert.match(await (await fetch(page)).text(), /src="drawing.svg"/);
    const svg = await (await fetch(new URL("drawing.svg", page))).text();
    const file = join(String(folder), "photograph.png");
    writeFileSync(file, svg);
    return { pictures: [{ file }], errors: svg.includes("broken") ? ["It does not load."] : [] };
  },
};
