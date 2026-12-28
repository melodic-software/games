type Child = Node | string | undefined;
type Handler = (event: never) => void;
type Given = Readonly<Record<string, string | number | boolean | Handler | undefined>>;

const listens = "on";

/** Makes one element. A property that starts with "on" listens; undefined and false are left out. */
export function make<Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  given: Given = {},
  ...children: readonly Child[]
): HTMLElementTagNameMap[Tag] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(given)) {
    if (typeof value === "function") {
      node.addEventListener(name.slice(listens.length), value as unknown as EventListener);
    } else if (typeof value === "boolean") {
      node.toggleAttribute(name, value);
    } else if (value !== undefined) {
      node.setAttribute(name, String(value));
    }
  }
  node.append(...children.filter((child) => child !== undefined));
  return node;
}

/** Changes the page only when the words differ, so nothing is laid out again for nothing. */
export function say(node: Element, words: string): void {
  if (node.textContent !== words) {
    node.textContent = words;
  }
}
