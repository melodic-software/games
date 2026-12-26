import { make } from "../screen/element.ts";
import { clamp } from "../sliders/scale.ts";

interface Tip {
  readonly name: string;
  readonly key: string;
}
interface Seen {
  readonly name: string;
  readonly words: string;
  readonly key: string;
}

const waitMilliseconds = 350;
const pixelsApart = 6;
const withTip = "[title]:not(iframe), [data-tip]";
const hidingKinds = ["pointerdown", "keydown", "focusout", "wheel"];

const plain = (words: string): string => words.replaceAll(/\s+/g, " ").trim();

/** Nothing, when the words on the control say it already. */
export function tipOf({ name, words, key }: Seen): Tip | undefined {
  return plain(name) === "" || plain(name) === plain(words)
    ? undefined
    : { name: plain(name), key: plain(key) };
}

function seenOn(control: HTMLElement): Seen {
  const words: string[] = [];
  const keys: string[] = [];
  const texts = document.createTreeWalker(control, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const { parentElement: holder, textContent } = texts.currentNode;
    if (holder?.checkVisibility()) {
      (holder.closest("kbd") ? keys : words).push(textContent ?? "");
    }
  }
  return { name: control.dataset["tip"] ?? "", words: words.join(" "), key: keys.join(" ") };
}

function takeTitle(control: HTMLElement): void {
  const { title } = control;
  if (title === "") {
    return;
  }
  control.dataset["tip"] = title;
  if (control.textContent === "" && control.ariaLabel === null) {
    control.ariaLabel = title;
  }
  control.removeAttribute("title");
}

/**
 * Says what a control does, and which key does the same, when a mouse rests on it or the keyboard
 * comes to it. It takes the words from `title`. Answers with a way to end it.
 */
export function openTips(root: ShadowRoot): () => void {
  const words = make("span");
  const key = make("kbd");
  const node = make("div", { class: "tip", popover: "manual", "aria-hidden": "true" }, words, key);
  const over = new AbortController();
  const heard = { signal: over.signal, passive: true };
  let control: HTMLElement | undefined;
  let coming = 0;
  const titles = new MutationObserver(() => {
    if (control && control.title !== "") {
      takeTitle(control);
      if (node.matches(":popover-open")) {
        show();
      }
    }
  });
  root.append(node);

  function hide(): void {
    clearTimeout(coming);
    titles.disconnect();
    control = undefined;
    if (node.matches(":popover-open")) {
      node.hidePopover();
    }
  }
  function show(): void {
    const tip = control?.checkVisibility() ? tipOf(seenOn(control)) : undefined;
    if (!control || !tip) {
      hide();
      return;
    }
    words.textContent = tip.name;
    key.textContent = tip.key;
    key.hidden = tip.key === "";
    node.showPopover();
    const { left, right, top, bottom } = control.getBoundingClientRect();
    const { offsetWidth: wide, offsetHeight: high } = node;
    const isBelow = bottom + pixelsApart + high <= innerHeight;
    const across = clamp((left + right - wide) / 2, pixelsApart, innerWidth - wide - pixelsApart);
    node.style.left = `${Math.round(across)}px`;
    node.style.top = `${Math.round(isBelow ? bottom + pixelsApart : top - high - pixelsApart)}px`;
  }
  function turnTo(target: EventTarget | null): void {
    const next = target instanceof Element ? target.closest<HTMLElement>(withTip) : null;
    if (next === (control ?? null)) {
      return;
    }
    hide();
    if (next) {
      control = next;
      takeTitle(next);
      titles.observe(next, { attributeFilter: ["title"] });
      coming = window.setTimeout(show, waitMilliseconds);
    }
  }
  root.addEventListener(
    "pointerover",
    (event) => {
      if (event instanceof PointerEvent && event.pointerType !== "touch") {
        turnTo(event.target);
      }
    },
    heard,
  );
  root.addEventListener(
    "focusin",
    ({ target }) => {
      if (target instanceof Element && target.matches(":focus-visible")) {
        turnTo(target);
      }
    },
    heard,
  );
  root.host.addEventListener("pointerleave", hide, heard);
  for (const kind of hidingKinds) {
    root.addEventListener(kind, hide, heard);
  }
  return () => {
    hide();
    over.abort();
    node.remove();
  };
}
