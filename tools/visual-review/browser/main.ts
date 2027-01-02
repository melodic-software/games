import { make, openScreen, reasonOf } from "@melodic-software/design-system";

import type { Review, Scheme } from "../core/review.ts";
import { openBar, wordsOf } from "./bar.ts";
import { handOver } from "./hand-over.ts";
import { hashOf, type Place, pairIn, placeIn } from "./place.ts";
import { word } from "./strings.ts";
import { openViewer } from "./viewer.ts";

const screen = openScreen({
  name: "visual-review",
  styles: [new URL("./page.css", import.meta.url).href],
});
const isLight = matchMedia("(prefers-color-scheme: light)");
const isForced = matchMedia("(forced-colors: active)");

function schemeOfComputer(): Scheme {
  if (isForced.matches) {
    return "forced";
  }
  return isLight.matches ? "light" : "dark";
}
const message = (title: string, words: string): HTMLElement =>
  make(
    "main",
    { class: "message", role: "alert" },
    make("h1", { class: "title" }, title),
    make("p", {}, words),
  );

function showReview({ title, isCompared, changes }: Review): void {
  const viewer = openViewer({ screen, changed: (percent) => bar.showZoom(percent) });
  const bar = openBar({
    viewer,
    count: changes.length,
    step: (by) => go(now.index + by),
    chooseScheme(scheme) {
      wanted = scheme;
      go(now.index);
    },
  });
  let wanted: Scheme | undefined;
  let now: { index: number } & Place = { index: -1, picture: "" };

  function go(index: number): void {
    const change = changes[index];
    if (change) {
      const { scheme } = pairIn(change, wanted, schemeOfComputer());
      location.hash = hashOf({ picture: change.picture, scheme });
    }
  }
  async function open(place: Partial<Place>): Promise<void> {
    const index = Math.max(
      0,
      changes.findIndex(({ picture }) => picture === place.picture),
    );
    const change = changes[index];
    if (!change) {
      return;
    }
    const pair = pairIn(change, place.scheme, wanted, schemeOfComputer());
    const { picture } = change;
    const { scheme } = pair;
    const hash = hashOf({ picture, scheme });
    const look = index === now.index ? viewer.looking.goal : undefined;
    now = { index, picture, scheme };
    if (location.hash !== hash) {
      history.replaceState(null, "", hash);
    }
    document.title = `${change.title} - ${title}`;
    await viewer.show({
      key: hash,
      name: isCompared ? undefined : change.title,
      pair,
      area: change.area,
    });
    if (look) {
      viewer.looking.put(look);
    }
    bar.show({ change, number: index + 1, scheme });
  }
  const follow = (): void => void open(placeIn(location.hash)).catch(showProblem);
  const pictures = make("slot", { name: "pictures" });
  screen.add(make("main", { class: "review" }, viewer.names, pictures, bar.node));
  screen.listen(bar.keys);
  addEventListener("hashchange", follow);
  addEventListener("pagehide", viewer.stop, { once: true });
  for (const query of [isLight, isForced]) {
    query.addEventListener("change", () => go(now.index));
  }
  follow();
  handOver({
    bar: bar.content,
    read: () => ({
      description: word("state.now", {
        place: word("change.place", { number: now.index + 1, count: changes.length }),
        title: changes[now.index]?.title ?? "",
        scheme: wordsOf(now.scheme),
        percent: viewer.percent,
      }),
      now: { picture: now.picture, scheme: now.scheme, look: viewer.looking.goal },
    }),
    async restore({ look, ...place }) {
      await open(place);
      viewer.looking.put(look);
    },
  });
}
function showProblem(error: unknown): void {
  screen.add(message(word("page.notOpened"), reasonOf(error)));
}

async function start(): Promise<void> {
  const answer = await fetch("./review");
  const review = (await answer.json()) as Review;
  await screen.ready;
  if (review.changes.length === 0) {
    screen.add(message(word("page.nothing"), word("page.nothing.why")));
  } else {
    showReview(review);
  }
}
start().catch(showProblem);
