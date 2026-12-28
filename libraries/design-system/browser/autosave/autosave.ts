import { make, say } from "../dom/element.ts";
import { word } from "../strings.ts";
import { withinTime } from "../timeout.ts";
import { saveQueue } from "./save-queue.ts";

type SavingState = "empty" | "saving" | "saved" | "failed";
interface Given<Content> {
  readonly send: (content: Content, signal: AbortSignal) => Promise<unknown>;
  readonly told?: (state: SavingState) => void;
}
export interface Saving<Content> {
  readonly node: HTMLElement;
  readonly state: SavingState;
  /** Saves this soon. A newer one replaces an older one that is still waiting. */
  give(content: Content, wait?: number): void;
  /** Drops what waits, and no longer holds the page back. */
  dispose(): void;
}

const again = 2500;
const longestWait = 10_000;
const shortestSaving = 260;
const words: Readonly<Record<SavingState, string>> = {
  empty: "",
  saving: word("saving.saving"),
  saved: word("saving.saved"),
  failed: word("saving.failed"),
};

/** Keeps saving by itself, and shows on a small lamp how that goes. */
export function saving<Content>({ send, told }: Given<Content>): Saving<Content> {
  const text = make("span");
  const node = make(
    "p",
    { class: "saving", role: "status" },
    make("span", { class: "lamp" }),
    text,
  );
  let state: SavingState = "empty";

  function show(next: SavingState): void {
    state = next;
    node.dataset.state = next;
    say(text, words[next]);
    told?.(next);
  }
  const queue = saveQueue<Content>({
    retryMilliseconds: again,
    retrying: () => show("failed"),
    drained: () => show("saved"),
    async send([content]) {
      if (state !== "failed") {
        show("saving");
      }
      await Promise.all([
        withinTime({ milliseconds: longestWait }, (signal) => send(content, signal)),
        new Promise((done) => setTimeout(done, shortestSaving)),
      ]);
      return "saved";
    },
  });
  addEventListener(
    "beforeunload",
    (event) => {
      if (queue.pending) {
        event.preventDefault();
      }
    },
    { signal: queue.signal },
  );
  show("empty");
  return {
    node,
    get state() {
      return state;
    },
    give: (content, wait = 0) => queue.give(content, wait),
    dispose: queue.dispose,
  };
}
