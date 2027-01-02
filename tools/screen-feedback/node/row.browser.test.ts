import assert from "node:assert/strict";
import { test } from "node:test";

import { asked, atRow } from "./fixtures/asked.ts";

const size = { width: 390, height: 844 };
const variants = {
  asItIs: "",
  hairGap: ".request-foot { gap: var(--space-hair); }",
  narrowButton: ".request-foot > .button { min-width: 0; padding-inline: var(--space-near); }",
  tightDetails: ".request .collapse { padding-inline: var(--space-tight); }",
};
for (const name of ["approve", "choose"] as const) {
  for (const forcedColors of ["none", "active"] as const) {
    test(`${name} ${forcedColors}`, async (t) => {
      await using cleanUp = new AsyncDisposableStack();
      const { person, page } = await asked(cleanUp, name, name === "approve" ? atRow : {}, size);
      await page.emulateMedia({ forcedColors });
      await page.waitForTimeout(400);
      const found = await person.look((root, given: Record<string, string>) => {
        const footer = root.querySelector<HTMLElement>(".desk > footer");
        const tools = root.querySelector<HTMLElement>(".desk > footer .tools");
        const badge = root.querySelector<HTMLElement>(".request-foot .count-badge");
        const style = document.createElement("style");
        root.append(style);
        const lines: string[] = [];
        if (!footer || !tools || !badge) {
          return ["a part is missing"];
        }
        for (const [variant, css] of Object.entries(given)) {
          for (const count of ["", "1", "99"]) {
            badge.hidden = count === "";
            badge.textContent = count;
            style.textContent = css;
            const shown = [...footer.querySelectorAll("button")].filter((one) =>
              one.checkVisibility(),
            );
            const rows = new Set(shown.map((one) => Math.round(one.getBoundingClientRect().bottom)))
              .size;
            const widths = shown
              .map((one) => one.getBoundingClientRect().width.toFixed(1))
              .join(" ");
            style.textContent = `${css} .desk > footer, .tools { flex-wrap: nowrap !important; }`;
            const over = footer.scrollWidth - footer.clientWidth;
            const least = [...tools.children].reduce(
              (sum, one) => sum + one.getBoundingClientRect().width,
              0,
            );
            lines.push(
              `${variant} [${count}] rows ${rows}, over ${over}, row ${footer.clientWidth}, tools ${tools.getBoundingClientRect().width.toFixed(1)} (${least.toFixed(1)}), foot ${footer.querySelector(".request-foot")?.getBoundingClientRect().width.toFixed(1)}: ${widths}`,
            );
          }
        }
        return lines;
      }, variants);
      for (const line of found) {
        t.diagnostic(`${name} ${forcedColors}: ${line}`);
      }
      assert.equal(found.length, 12);
    });
  }
}
