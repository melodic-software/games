import { make, say } from "@melodic-software/design-system";

import { type AgentNow, agentNow, minuteMilliseconds, type Step } from "#core/agent-now.ts";

import type { Connection, PanelSlice, View } from "../../slice.ts";
import { iconOfAgent } from "../../state-icons.ts";
import { word } from "../../strings.ts";
import { isHere } from "../../surface/describe.ts";

const styles = new URL("../../presence-line.css", import.meta.url).href;
const minutesInHour = 60;
const hoursInDay = 24;

type Shown =
  AgentNow | { readonly is: "disconnected"; readonly connection: Exclude<Connection, "connected"> };
const isAnnounced = ({ is }: Shown): boolean =>
  is === "read" || is === "working" || is === "disconnected";

function subjectOf({ is }: Shown): "ofAgent" | "ofComments" | "ofTool" {
  if (is === "disconnected") {
    return "ofTool";
  }
  return is === "sent" || is === "read" ? "ofComments" : "ofAgent";
}

const helpOf = ({ is }: Shown): string => (is === "sent" ? word("presence.sentHelp") : "");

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

export const presence: PanelSlice<"used"> = ({ screen, session, areWordsAtRisk, warnOfLoss }) => {
  screen.wear(styles);
  const picture = make("span", { class: "presence-icon" });
  const head = make("span", {});
  const age = make("span", { class: "presence-age" });
  const more = make("span", { class: "presence-more" });
  const news = make("p", { class: "unseen", role: "status" });
  const node = make(
    "div",
    { class: "presence", role: "group" },
    picture,
    make("span", { class: "presence-says" }, make("span", {}, head, age), more),
    news,
  );
  node.addEventListener("pointerenter", () => session.used());
  let view: View | undefined;
  let clock: ReturnType<typeof setTimeout> | undefined;

  function nameOf({ text: words, comment }: Step): string {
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
      case "disconnected":
        return word(
          shown.connection === "reconnecting" ? "presence.reconnecting" : "presence.openAgain",
        );
      case "working":
        return nameOf(shown.step);
      case "not-responding":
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
    const idle =
      "lastActive" in shown && shown.lastActive ? minutesSince(shown.lastActive) : undefined;
    say(age, minutes === 0 ? "" : ` · ${ageOf(minutes)}`);
    say(more, idle === undefined ? about : lastActive(idle));
  }
  function tick(): void {
    clock = undefined;
    if (node.isConnected) {
      draw();
    }
  }
  function draw(): void {
    if (clock === undefined) {
      clock = setTimeout(tick, minuteMilliseconds);
    }
    if (!view) {
      return;
    }
    const { connection } = view;
    const shown: Shown =
      connection === "connected" ? agentNow(view, Date.now()) : { is: "disconnected", connection };
    const state = word(`presence.${shown.is}`);
    const words = word(`presence.${subjectOf(shown)}`, { state });
    const about = aboutOf(shown);
    if (node.dataset.is !== shown.is) {
      node.dataset.is = shown.is;
      picture.replaceChildren(iconOfAgent(shown.is));
      const announcement = about ? `${words}. ${about}` : words;
      say(news, isAnnounced(shown) ? announcement : "");
    }
    say(head, state);
    drawTimes(shown, about);
    node.ariaLabel = words;
    node.title = [`${words}${age.textContent}`, more.textContent, helpOf(shown)]
      .filter(Boolean)
      .join("\n");
  }
  return {
    node,
    place: "header",
    show(next) {
      view = next;
      warnOfLoss(areWordsAtRisk());
      draw();
    },
  };
};
