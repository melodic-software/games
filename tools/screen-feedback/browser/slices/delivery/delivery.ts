import { cap, make, say } from "@melodic-software/design-system";

import type { Deliveries } from "#core/deliver.ts";

import type { PanelSlice, View } from "../../slice.ts";
import { type DeliveryNow, iconOfDelivery } from "../../state-icons.ts";
import { word } from "../../strings.ts";

const timeOf = (time: string): string =>
  new Intl.DateTimeFormat("en", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(
    new Date(time),
  );

/** Says who reads the comments, and how far they have come. The notice is that of the page. */
export function delivery(notice = word("delivery.ready")) {
  const picture = make("span", { class: "presence-icon" });
  const head = make("span", {});
  const more = make("span", { class: "presence-more" });
  const node = make(
    "div",
    { class: "presence", role: "status" },
    picture,
    make("span", { class: "presence-says whole" }, head, more),
  );
  let now: Deliveries = { isSending: false, refused: [] };
  let isKept = true;
  let view: View | undefined;
  let again: HTMLElement | undefined;

  function numbersOfRefused(): string {
    const comments = now.refused.flatMap((id) => [
      ...(view?.state.batches.get(id)?.comments ?? []),
    ]);
    return comments.flatMap((id) => view?.comments.get(id)?.number ?? []).join(", ");
  }
  function shownNow(): DeliveryNow {
    if (now.isSending) {
      return "sending";
    }
    if (now.trouble) {
      return now.trouble.is;
    }
    if (now.refused.length > 0) {
      return "refused";
    }
    return isKept ? "ready" : "notKept";
  }
  function wordsOf(shown: DeliveryNow): readonly [string, string] {
    switch (shown) {
      case "ready":
        return [notice, ""];
      case "sending":
        return [word("delivery.sending"), notice];
      case "refused":
        return [
          word("delivery.refused", { numbers: numbersOfRefused() }),
          word("delivery.refused.more"),
        ];
      case "full": {
        const until = now.trouble?.is === "full" ? now.trouble.until : undefined;
        const when = until
          ? word("delivery.full.until", { time: timeOf(until) })
          : word("delivery.full.more");
        return [word("delivery.full"), when];
      }
      default:
        return [word(`delivery.${shown}`), word(`delivery.${shown}.more`)];
    }
  }
  function draw(): void {
    const shown = shownNow();
    if (node.dataset.is !== shown) {
      node.dataset.is = shown;
      picture.replaceChildren(iconOfDelivery(shown));
    }
    const [words, about] = wordsOf(shown);
    say(head, words);
    say(more, about);
    if (again) {
      again.hidden = now.isSending || !(now.trouble || now.refused.length > 0);
    }
  }
  return {
    tell(next: Deliveries): void {
      now = next;
      draw();
    },
    keepsNothing(): void {
      isKept = false;
      draw();
    },
    slice:
      (tryAgain: () => void): PanelSlice =>
      () => {
        const key = cap({ words: word("delivery.again") }, tryAgain, "small");
        again = key;
        const show = (next: View): void => {
          view = next;
          draw();
        };
        return [
          { node, place: "header", show },
          // Why: a panel that is folded shows only its head, and there the way out has to be.
          { node: key, place: "header", show: () => undefined },
        ];
      },
  };
}
