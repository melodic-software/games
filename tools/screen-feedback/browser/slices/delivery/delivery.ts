import { make, say } from "@melodic-software/design-system";

import { isWorthSending } from "#core/compose.ts";
import type { Deliveries } from "#core/deliver.ts";
import { waitingBatches } from "#core/query.ts";

import { button } from "../../keys.ts";
import type { Desk, PanelSlice, View } from "../../slice.ts";
import { type DeliveryNow, iconOfDelivery } from "../../state-icons.ts";
import { word } from "../../strings.ts";
import { timeOf } from "../../time.ts";

const lineStyles = new URL("../../presence-line.css", import.meta.url).href;
const styles = new URL("./delivery.css", import.meta.url).href;

export const destinationOf =
  (destination: string): PanelSlice =>
  ({ screen }) => {
    screen.wear(styles);
    const words = word("delivery.destination", { destination });
    return {
      node: make("p", { class: "destination" }, words),
      place: "body",
      show: () => undefined,
    };
  };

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
  let isKept = true;
  let areFilesKept = true;
  let hasArrived = false;
  let risk: Pick<Desk, "areWordsAtRisk" | "warnOfLoss"> | undefined;
  let view: View | undefined;
  let again: HTMLElement | undefined;

  function numbersOf(batches: readonly string[]): string {
    const comments = batches.flatMap((id) => [...(view?.state.batches.get(id)?.threads ?? [])]);
    return comments.flatMap((id) => view?.comments.get(id)?.number ?? []).join(", ");
  }
  const draftsNow = (): string[] => (view?.drafts ?? []).filter(isWorthSending).map(({ id }) => id);
  const leftToSend = (): number => {
    const written = view?.writing?.item.id;
    return draftsNow().filter((id) => id !== written).length;
  };
  function shownNow(): DeliveryNow {
    if (now.isSending) {
      return "sending";
    }
    if (now.trouble) {
      return now.trouble.status;
    }
    if (now.refused.length > 0) {
      return "refused";
    }
    if (leftToSend() > 0) {
      return "drafts";
    }
    if (now.incomplete.length > 0) {
      return "leftOut";
    }
    if (hasArrived) {
      return "arrived";
    }
    return isKept ? "ready" : "notKept";
  }
  function moreOfTrouble(trouble: NonNullable<Deliveries["trouble"]>): string {
    if (trouble.status === "rate-limited" && trouble.retryAfter !== undefined) {
      const given = { time: timeOf(trouble.retryAfter) };
      return isKept
        ? word("delivery.rate-limited.until", given)
        : word("delivery.rate-limited.until.notKept", given);
    }
    return word(`delivery.${trouble.status}.${isKept ? "more" : "notKept"}`);
  }
  function wordsOf(shown: DeliveryNow): readonly [string, string] {
    if (now.trouble && !now.isSending) {
      return [word(`delivery.${now.trouble.status}`), moreOfTrouble(now.trouble)];
    }
    switch (shown) {
      case "sending":
        return [word("delivery.sending"), aboutKeeping()];
      case "drafts":
        return [word("delivery.drafts", { count: String(leftToSend()) }), aboutKeeping()];
      case "arrived":
        return [word("delivery.arrived"), aboutKeeping()];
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
        return [notice, aboutKeeping() || aboutPictures()];
    }
  }
  const isAnythingHere = (): boolean =>
    view !== undefined && (view.drafts.length > 0 || waitingBatches(view.state).length > 0);
  function aboutKeeping(): string {
    if (!isKept) {
      return word("delivery.notKept");
    }
    return !areFilesKept && isAnythingHere() ? word("delivery.fileNotKept") : "";
  }
  const aboutPictures = (): string =>
    view?.settings.now.screenshots === "auto" ? word("delivery.picture") : "";
  const isAtRisk = (): boolean =>
    risk?.areWordsAtRisk() === true || (!(isKept && areFilesKept) && isAnythingHere());
  function draw(): void {
    risk?.warnOfLoss(isAtRisk());
    const shown = shownNow();
    if (node.dataset.is !== shown) {
      node.dataset.is = shown;
      picture.replaceChildren(...(shown === "ready" ? [] : [iconOfDelivery(shown)]));
    }
    const [words, about] = wordsOf(shown);
    say(head, words);
    say(more, about);
    if (again) {
      const goesOn = now.trouble?.status === "rate-limited" && now.trouble.retryAfter !== undefined;
      again.hidden = now.isSending || goesOn || !(now.trouble || now.refused.length > 0);
    }
  }
  return {
    tell(next: Deliveries): void {
      const isDone = !(next.isSending || next.trouble) && next.refused.length === 0;
      hasArrived = isDone && (hasArrived || now.isSending);
      now = next;
      draw();
    },
    tellNotKept(what: "anything" | "file"): void {
      areFilesKept = false;
      isKept &&= what === "file";
      draw();
    },
    slice:
      (tryAgain: () => void): PanelSlice =>
      (desk) => {
        risk = desk;
        desk.screen.wear(lineStyles);
        const key = button(
          { words: word("delivery.again"), help: word("delivery.againHelp") },
          tryAgain,
          "small",
        );
        again = key;
        const show = (next: View): void => {
          view = next;
          hasArrived &&= draftsNow().length === 0;
          draw();
        };
        return [
          { node, place: "header", show },
          { node: key, place: "header", show: () => undefined },
        ];
      },
  };
}
