import { quietKey } from "../keys.ts";
import type { Tool } from "../slice.ts";
import { word } from "../strings.ts";

export function offeredTools(panel: HTMLElement) {
  const keys = [...panel.querySelectorAll<HTMLElement>("[data-tool]")];
  let offered: readonly Tool["name"][] = [];
  let isOpen = false;
  const all = quietKey(
    {
      words: word("panel.allTools"),
      icon: "down",
      class: "fold all-tools",
      help: word("panel.allToolsHelp"),
    },
    () => setOpen(!isOpen),
  );
  keys.at(-1)?.after(all);
  const isOffered = ({ dataset }: HTMLElement): boolean => offered.includes(dataset.tool ?? "");

  function setOpen(next: boolean): void {
    isOpen = next;
    const isLimited = keys.some(isOffered) && !keys.every(isOffered);
    const { activeElement } = panel.getRootNode() as ShadowRoot;
    for (const key of keys) {
      key.hidden = isLimited && !isOpen && !isOffered(key);
      if (key.hidden && key === activeElement) {
        all.focus();
      }
    }
    all.hidden = !isLimited;
    all.ariaExpanded = String(isOpen);
  }
  setOpen(false);
  return {
    offer(names: readonly Tool["name"][] = []): void {
      if (names.join() === offered.join()) {
        return;
      }
      offered = names;
      const place = (key: HTMLElement): number =>
        isOffered(key) ? names.indexOf(key.dataset.tool ?? "") : names.length;
      all.before(...keys.toSorted((one, other) => place(one) - place(other)));
      setOpen(false);
    },
    show(tool: Tool["name"] | undefined): void {
      if (keys.some((key) => key.hidden && key.dataset.tool === tool)) {
        setOpen(true);
      }
    },
  };
}
