const isShadow = (root: Node): root is ShadowRoot => root instanceof ShadowRoot;

/** The shadow root these parts live in. A game's own page never sees what is inside. */
export function rootOf(node: Node): ShadowRoot {
  const root = node.getRootNode();
  if (isShadow(root)) {
    return root;
  }
  throw new Error("Add this to a screen from openScreen first.");
}

/** What has the keyboard, seen from inside the screen. */
export function focusedIn(node: Node): Element | null {
  const root = node.getRootNode();
  return isShadow(root) ? root.activeElement : null;
}

/** The host of a screen, asked from a part inside it or from the host itself. */
export function hostOf(node: Node): Element {
  const root = node.getRootNode();
  return isShadow(root) ? root.host : (node as Element);
}
