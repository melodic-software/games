import { make, openScreen, reasonOf } from "@melodic-software/design-system";

import { askedAbout, hashOf, type Review, type Scheme } from "../core/review.ts";
import { openBar, wordsOf } from "./bar.ts";
import { handOver, lendColors } from "./hand-over.ts";
import { pairIn, pictureIn } from "./place.ts";
import { word } from "./strings.ts";
import { openViewer } from "./viewer.ts";

const screen = openScreen({
  name: "visual-review",
  styles: [new URL("./page.css", import.meta.url).href],
});
const isLight = matchMedia("(prefers-color-scheme: light)");
const isForced = matchMedia("(forced-colors: active)");

interface Now {
  readonly index: number;
  readonly picture: string;
  readonly scheme?: Scheme | undefined;
}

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
      openAgain();
    },
  });
  let wanted: Scheme | undefined;
  let now: Now = { index: -1, picture: "" };

  function go(index: number): void {
    const change = changes[index];
    if (change) {
      location.hash = hashOf(change.picture);
    }
  }
  async function open(name: string | undefined): Promise<void> {
    const index = Math.max(
      0,
      changes.findIndex(({ picture }) => picture === name),
    );
    const change = changes[index];
    if (!change) {
      return;
    }
    const pair = pairIn(change, wanted, schemeOfComputer());
    const { picture } = change;
    const { scheme } = pair;
    const look = index === now.index ? viewer.looking.goal : undefined;
    now = { index, picture, scheme };
    if (location.hash !== hashOf(picture)) {
      history.replaceState(null, "", hashOf(picture));
    }
    document.title = `${change.title} - ${title}`;
    await viewer.show({
      key: `${picture} ${scheme}`,
      name: isCompared ? undefined : change.title,
      pair,
      area: change.area,
    });
    if (look) {
      viewer.looking.put(look);
    }
    bar.show({ change, number: index + 1, scheme });
  }
  const show = (picture: string | undefined): void => void open(picture).catch(showProblem);
  const openAgain = (): void => show(now.picture);
  const follow = (): void => show(pictureIn(location.hash));
  function followQuestion(): void {
    const asked = document.documentElement.getAttribute(askedAbout);
    bar.showSteps(asked === null);
    if (asked !== null) {
      go(Number(asked) - 1);
    }
  }
  const pictures = make("slot", { name: "pictures" });
  const main = make("main", { class: "review" }, viewer.names, pictures, bar.node);
  screen.add(main);
  lendColors(main);
  screen.listen(bar.keys);
  const questions = new MutationObserver(followQuestion);
  questions.observe(document.documentElement, { attributeFilter: [askedAbout] });
  addEventListener("hashchange", follow);
  addEventListener(
    "pagehide",
    () => {
      viewer.stop();
      questions.disconnect();
    },
    { once: true },
  );
  for (const query of [isLight, isForced]) {
    query.addEventListener("change", () => {
      lendColors(main);
      openAgain();
    });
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
      now: {
        picture: now.picture,
        scheme: now.scheme,
        showing: viewer.showing,
        look: viewer.looking.goal,
      },
    }),
    async restore({ look, picture, scheme, showing }) {
      wanted = scheme;
      await open(picture);
      bar.showOnly(showing);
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
