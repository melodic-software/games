import { make, say } from "../dom/element.ts";
import { word } from "../strings.ts";
import { withinTime } from "../timeout.ts";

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
  let waiting: { content: Content } | undefined;
  let timer = 0;
  let isBusy = false;

  function show(next: SavingState): void {
    state = next;
    node.dataset["state"] = next;
    say(text, words[next]);
    told?.(next);
  }
  async function run(): Promise<void> {
    if (isBusy || !waiting) {
      return;
    }
    const { content } = waiting;
    waiting = undefined;
    isBusy = true;
    if (state !== "failed") {
      show("saving");
    }
    try {
      await Promise.all([
        withinTime({ milliseconds: longestWait }, (signal) => send(content, signal)),
        new Promise((done) => setTimeout(done, shortestSaving)),
      ]);
      isBusy = false;
      if (waiting) {
        void run();
      } else {
        show("saved");
      }
    } catch {
      isBusy = false;
      waiting ??= { content };
      show("failed");
      if (!over.signal.aborted) {
        timer = window.setTimeout(run, again);
      }
    }
  }
  const over = new AbortController();
  addEventListener(
    "beforeunload",
    (event) => {
      if (waiting || isBusy) {
        event.preventDefault();
      }
    },
    { signal: over.signal },
  );
  show("empty");
  return {
    node,
    get state() {
      return state;
    },
    give(content, wait = 0) {
      waiting = { content };
      clearTimeout(timer);
      timer = window.setTimeout(run, wait);
    },
    dispose() {
      over.abort();
      waiting = undefined;
      clearTimeout(timer);
    },
  };
}
