import { make } from "../dom/element.ts";
import { placeBesideButton } from "../placement/place-beside.ts";
import { quietButton } from "./button.ts";

export type Anchor = Pick<Element, "getBoundingClientRect">;
export interface NoticeAction {
  readonly words: string;
  readonly help: string;
  /** A notice goes away as soon as its action is no longer offered. */
  readonly isOffered: () => boolean;
  readonly act: () => void;
}

const millisecondsToRead = 4000;
const millisecondsToAct = 10_000;

/**
 * Says shortly what was done, at the place where it was done. One notice stands at a time. It stays
 * while the pointer or the keyboard is on it. Add `node` to the screen before the first notice.
 */
export function openNotices() {
  const node = make("div", { role: "status" });
  let offered: NoticeAction | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function close(): void {
    clearTimeout(timer);
    offered = undefined;
    node.replaceChildren();
  }
  function closeAfter(milliseconds: number): void {
    timer = setTimeout(() => {
      if (node.matches(":hover, :focus-within")) {
        closeAfter(milliseconds);
      } else {
        close();
      }
    }, milliseconds);
  }
  function keyFor({ words, help, isOffered, act }: NoticeAction): HTMLButtonElement {
    const key = quietButton({ words }, () => {
      const isStillOffered = isOffered();
      close();
      if (isStillOffered) {
        act();
      }
    });
    key.title = help;
    return key;
  }
  return {
    node,
    close,
    tell(words: string, anchor: Anchor, action?: NoticeAction): void {
      close();
      offered = action;
      const card = make(
        "div",
        { class: "notice sheet" },
        make("span", {}, words),
        action && keyFor(action),
      );
      node.append(card);
      placeBesideButton(card, anchor, {});
      closeAfter(action ? millisecondsToAct : millisecondsToRead);
    },
    check(): void {
      if (offered?.isOffered() === false) {
        close();
      }
    },
  };
}
