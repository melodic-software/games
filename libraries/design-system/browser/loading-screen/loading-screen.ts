import { make, say } from "../dom/element.ts";

interface Given {
  readonly title: string;
  readonly still?: string;
}
export interface Curtain {
  readonly node: HTMLElement;
  /** Says what goes on behind it and how much is done, from 0 to 1. Waits until that is on the screen. */
  tell(words: string, done: number): Promise<void>;
  /** Shows the page, and gives it the keys that were pressed meanwhile. */
  rise(): void;
}

const framesUntilSeen = 2;

/** Waits for so many frames, so that the browser and the graphics card really do their work. */
export async function frames(count = framesUntilSeen): Promise<void> {
  for (let one = 0; one < count; one += 1) {
    await new Promise((done) => requestAnimationFrame(done));
  }
}

function keepPresses(curtain: HTMLElement): () => void {
  const kept: KeyboardEvent[] = [];
  const keep = (event: KeyboardEvent): void => {
    const isShortcut = event.ctrlKey || event.metaKey || event.altKey;
    if (curtain.isConnected && event.isTrusted && !isShortcut) {
      event.stopImmediatePropagation();
      if (!event.repeat) {
        kept.push(event);
      }
    }
  };
  addEventListener("keydown", keep, { capture: true });
  return () => {
    removeEventListener("keydown", keep, { capture: true });
    for (const { key, code, shiftKey } of kept) {
      for (const kind of ["keydown", "keyup"]) {
        const again = { key, code, shiftKey, bubbles: true, composed: true };
        document.body.dispatchEvent(new KeyboardEvent(kind, again));
      }
    }
  };
}

/**
 * Hides the first pictures of a scene, which are slow and jump, and says how far it is. While it is
 * on the page, it keeps the keys. When it is taken off without having risen, they are free again.
 */
export function curtain({ title, still }: Given): Curtain {
  const words = make("p", { role: "status" });
  const progress = make("div", { class: "progress" }, make("i"));
  const node = make(
    "div",
    { class: `curtain takes-hands${still ? " with-still" : ""}` },
    still ? make("img", { src: still, alt: "" }) : undefined,
    make("div", { class: "curtain-words" }, make("h2", { class: "title" }, title), progress, words),
  );
  const giveBack = keepPresses(node);
  return {
    node,
    async tell(now, done) {
      say(words, now);
      progress.style.setProperty("--done", String(done));
      await frames();
    },
    rise() {
      if (!node.classList.contains("up")) {
        node.classList.add("up");
        giveBack();
      }
    },
  };
}
