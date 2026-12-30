import { colorRule, make, partStyles } from "@melodic-software/design-system";
import { openWritingBox } from "@melodic-software/message-composer";

const host = make("div");
const root = host.attachShadow({ mode: "closed" });
const colors = new CSSStyleSheet();
colors.replaceSync(colorRule(":host"));
root.adoptedStyleSheets = [colors];
const worn: Promise<Event>[] = [];
const wear = (href: string): void => {
  const link = make("link", { rel: "stylesheet", href });
  worn.push(new Promise((resolve) => link.addEventListener("load", resolve)));
  root.append(link);
};
for (const { href } of partStyles) {
  wear(href);
}
const box = openWritingBox({
  screen: { wear },
  name: "Your note",
  letters: 400,
  pasteOn: root,
  pictures: {
    most: 3,
    mostBytes: 300_000,
    longestSide: 100,
    otherFiles: { kinds: ["application/pdf"], mostBytes: 1000 },
  },
});
root.append(box.node);
document.body.append(host);
await Promise.all(worn);
Object.assign(globalThis, { box });
