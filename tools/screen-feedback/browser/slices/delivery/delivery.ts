import { cap, make, say } from "@melodic-software/design-system";

import type { Deliveries } from "#core/deliver.ts";
import { waitingBatches } from "#core/query.ts";

import type { Drafts, PanelSlice, View } from "../../slice.ts";
import { type DeliveryNow, iconOfDelivery } from "../../state-icons.ts";
import { word } from "../../strings.ts";
import { warnOfLoss } from "../../warn-of-loss.ts";

const timeOf = (time: string): string =>
  new Intl.DateTimeFormat("en", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(
    new Date(time),
  );

/** Says where the comments go, and how far they have come. The notice is that of the page, or what the tool itself knows. */
export function delivery(notice: string) {
  const picture = make("span", { class: "presence-icon" });
  const head = make("span", {});
  const more = make("span", { class: "presence-more" });
  const node = make(
    "div",
    { class: "presence", role: "status" },
    picture,
    make("span", { class: "presence-says whole" }, head, more),
  );
  let now: Deliveries = { isSending: false, refused: [], incomplete: [] };
  const warn = warnOfLoss();
  let isKept = true;
  let drafts: Drafts | undefined;
  let view: View | undefined;
  let again: HTMLElement | undefined;

  function numbersOf(batches: readonly string[]): string {
    const comments = batches.flatMap((id) => [...(view?.state.batches.get(id)?.comments ?? [])]);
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
    if (now.incomplete.length > 0) {
      return "leftOut";
    }
    return isKept ? "ready" : "notKept";
  }
  function moreOfTrouble(trouble: NonNullable<Deliveries["trouble"]>): string {
    if (trouble.is === "full" && trouble.until !== undefined) {
      const given = { time: timeOf(trouble.until) };
      return isKept
        ? word("delivery.full.until", given)
        : word("delivery.full.until.notKept", given);
    }
    return word(`delivery.${trouble.is}.${isKept ? "more" : "notKept"}`);
  }
  function wordsOf(shown: DeliveryNow): readonly [string, string] {
    if (now.trouble && !now.isSending) {
      return [word(`delivery.${now.trouble.is}`), moreOfTrouble(now.trouble)];
    }
    switch (shown) {
      case "sending":
        return [word("delivery.sending"), isKept ? notice : word("delivery.notKept")];
      case "refused":
        return [
          word("delivery.refused", { numbers: numbersOf(now.refused) }),
          word("delivery.refused.more"),
        ];
      case "leftOut":
        return [
          word("delivery.leftOut", { numbers: numbersOf(now.incomplete) }),
          word("delivery.leftOut.more"),
        ];
      default:
        return [notice, isKept ? aboutPictures() : word("delivery.notKept")];
    }
  }
  const aboutPictures = (): string =>
    view?.settings.now.screenshots === "automatic"
      ? word("delivery.picture")
      : word("delivery.pictureOnRequest");
  function isAtRisk(): boolean {
    const isUnsent = view && (view.unsent.length > 0 || waitingBatches(view.state).length > 0);
    return (drafts !== undefined && drafts.trouble() !== "") || (!isKept && isUnsent === true);
  }
  function draw(): void {
    warn(isAtRisk());
    const shown = shownNow();
    if (node.dataset.is !== shown) {
      node.dataset.is = shown;
      picture.replaceChildren(iconOfDelivery(shown));
    }
    const [words, about] = wordsOf(shown);
    say(head, words);
    say(more, about);
    if (again) {
      // Why: what the service has given a time for goes out by itself.
      const goesOn = now.trouble?.is === "full" && now.trouble.until !== undefined;
      again.hidden = now.isSending || goesOn || !(now.trouble || now.refused.length > 0);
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
      (desk) => {
        ({ drafts } = desk);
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
