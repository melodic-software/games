import { make, unitOf } from "@melodic-software/design-system";

import type { Form } from "#core/docking.ts";

import { quietKey } from "../../keys.ts";
import type { PanelSlice } from "../../slice.ts";
import { word } from "../../strings.ts";

const step = 3;
const asWideAsTheWindow: readonly Form[] = ["bottom", "sheet"];
const asHighAsTheWindow: readonly Form[] = ["left", "right"];

export const layout: PanelSlice<"set"> = ({ session, panelForm, resizePanel }) => {
  let ofUser: readonly string[] = [];
  const reset = quietKey(
    { words: word("layout.reset"), icon: "undo", help: word("layout.resetHelp") },
    () => {
      for (const window of ofUser) {
        void session.set(`windows.${window}`, undefined).catch(() => undefined);
      }
    },
  );
  const node = make("div", { class: "layout" });
  function sizeRow(
    title: string,
    [less, more]: readonly [string, string],
    { across, down }: { readonly across: number; readonly down: number },
  ) {
    const keyFor = (sign: string, name: string, steps: number): HTMLButtonElement =>
      quietKey({ words: sign, name, help: name }, () => {
        const by = steps * unitOf(node);
        resizePanel(across * by, down * by);
      });
    const keys = [keyFor("−", less, -step), keyFor("+", more, step)];
    const row = make("div", { class: "layout-row" }, make("span", {}, title), ...keys);
    return {
      row,
      show(why: string | undefined): void {
        for (const key of keys) {
          key.disabled = why !== undefined;
          key.title = why ?? key.ariaLabel ?? "";
        }
      },
    };
  }
  const width = sizeRow(word("layout.width"), [word("layout.narrower"), word("layout.wider")], {
    across: 1,
    down: 0,
  });
  const height = sizeRow(word("layout.height"), [word("layout.lower"), word("layout.higher")], {
    across: 0,
    down: 1,
  });
  node.append(width.row, height.row, reset);
  return {
    node,
    place: "body",
    show({ settings }) {
      ofUser = settings.windowsOfUser;
      reset.disabled = ofUser.length === 0;
      const form = panelForm();
      width.show(asWideAsTheWindow.includes(form) ? word("layout.asWide") : undefined);
      height.show(asHighAsTheWindow.includes(form) ? word("layout.asHigh") : undefined);
    },
  };
};
