import { readFileSync } from "node:fs";

import { colorRule } from "./look/colors.ts";
import { letterRules } from "./look/letters.ts";
import { partStyles } from "./styles.ts";

interface Given {
  readonly hasFigures: boolean;
}

/**
 * The look and the parts as one text of styles with the letters in it, for a program that writes a
 * page into a single file. All of it lies in layers, so the page's own styles win.
 */
export function lookText({ hasFigures }: Given): string {
  const faces = letterRules(
    (file) => `data:font/woff2;base64,${readFileSync(file, "base64")}`,
    hasFigures ? ["Screen Words", "Screen Figures"] : ["Screen Words"],
  );
  const [look = "", ...parts] = partStyles.map((file) => readFileSync(file, "utf8"));
  const onPage = look.replaceAll(":host", ":root");
  return [colorRule(":root"), faces, "@layer parts {", onPage, ...parts, "}"].join("\n");
}
