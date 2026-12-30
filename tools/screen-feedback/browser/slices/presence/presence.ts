import { make, say } from "@melodic-software/design-system";

import { type AgentNow, agentNow, minuteMilliseconds, type Step } from "#core/agent-now.ts";

import type { PanelSlice, View } from "../../slice.ts";
import { iconOfAgent } from "../../state-icons.ts";
import { word } from "../../strings.ts";
import { isHere } from "../../surface/describe.ts";

const minutesInHour = 60;
const hoursInDay = 24;

type Shown = AgentNow | { readonly is: "lost" };
// Why: an agent that listens in rounds would be announced with each one. The list of the comments announces the answers.
const isAnnounced = ({ is }: Shown): boolean => is === "read" || is === "works" || is === "lost";

const inUnit = (count: number, unit: "minute" | "hour" | "day"): string =>
  new Intl.NumberFormat("en", { style: "unit", unit }).format(Math.floor(count));
function ageOf(minutes: number): string {
  const hours = minutes / minutesInHour;
  if (hours < 1) {
    return inUnit(minutes, "minute");
  }
  return hours < hoursInDay ? inUnit(hours, "hour") : inUnit(hours / hoursInDay, "day");
}

const lastActive = (minutes: number): string =>
  minutes === 0 ? word("presence.activeNow") : word("presence.lastActive", { age: ageOf(minutes) });

/** What the agent does now, or when it was last active. */
export const presence: PanelSlice = ({ session }) => {
  const picture = make("span", { class: "presence-icon" });
  const head = make("span", {});
  const age = make("span", { class: "presence-age" });
  const more = make("span", { class: "presence-more" });
  const news = make("p", { class: "unseen", role: "status" });
  const node = make(
    "div",
    { class: "presence" },
    picture,
    make("span", { class: "presence-says" }, make("span", {}, head, age), more),
    news,
  );
  // Why: no event tells the page that the program is gone, whatever way it joined the browser. Who looks here asks at once, and otherwise the clock asks within a minute.
  node.addEventListener("pointerenter", () => session.used());
  let view: View | undefined;
  let clock: ReturnType<typeof setTimeout> | undefined;

  function nameOf({ words, comment }: Step): string {
    const known = comment === undefined ? undefined : view?.comments.get(comment);
    if (!known || !isHere(known.page)) {
      return words;
    }
    const { number } = known;
    return words === ""
      ? word("presence.comment", { number })
      : word("presence.step", { number, words });
  }
  function aboutOf(shown: Shown): string {
    switch (shown.is) {
      case "lost":
        return word("presence.openAgain");
      case "works":
        return nameOf(shown.step);
      case "silent":
        return shown.step ? word("presence.lastStep", { step: nameOf(shown.step) }) : "";
      default:
        return "";
    }
  }
  function drawTimes(shown: Shown, about: string): void {
    const now = Date.now();
    const minutesSince = (time: string): number =>
      Math.max(0, Math.floor((now - Date.parse(time)) / minuteMilliseconds));
    const minutes = "since" in shown ? minutesSince(shown.since) : 0;
    const idle = "lastActive" in shown ? minutesSince(shown.lastActive) : undefined;
    say(age, minutes === 0 ? "" : ` · ${ageOf(minutes)}`);
    say(more, idle === undefined ? about : lastActive(idle));
    more.title = more.textContent;
  }
  function tick(): void {
    clock = undefined;
    if (!node.isConnected) {
      return;
    }
    if (!view?.isLost) {
      session.check();
    }
    draw();
  }
  function draw(): void {
    // Why: a page that moves draws often, and must not put off the next check with it.
    if (clock === undefined) {
      clock = setTimeout(tick, minuteMilliseconds);
    }
    if (!view) {
      return;
    }
    const shown: Shown = view.isLost ? { is: "lost" } : agentNow(view, Date.now());
    const words = word(`presence.${shown.is}`);
    const about = aboutOf(shown);
    if (node.dataset.is !== shown.is) {
      node.dataset.is = shown.is;
      picture.replaceChildren(iconOfAgent(shown.is));
      const announcement = about ? `${words}. ${about}` : words;
      say(news, isAnnounced(shown) ? announcement : "");
    }
    say(head, words);
    drawTimes(shown, about);
  }
  return {
    node,
    place: "header",
    show(next) {
      view = next;
      draw();
    },
  };
};
