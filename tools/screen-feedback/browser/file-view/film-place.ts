import { make } from "@melodic-software/design-system";

import { quietKey } from "../keys.ts";
import { word } from "../strings.ts";

export function filmPlace() {
  const film = make("video", { onclick: () => turn() });
  const begin = quietKey({ words: "", icon: "play", name: word("film.play") }, () => turn());
  const halt = quietKey({ words: "", icon: "still", name: word("film.pause") }, () => turn());
  const place = make("input", {
    type: "range",
    min: 0,
    step: "any",
    value: 0,
    "aria-label": word("film.place"),
    oninput: () => {
      film.currentTime = place.valueAsNumber;
    },
  });
  const turn = (): void => {
    if (film.paused) {
      void film.play().catch(() => undefined);
    } else {
      film.pause();
    }
  };
  function draw(): void {
    begin.hidden = !film.paused;
    halt.hidden = film.paused;
    place.max = String(film.duration);
    place.valueAsNumber = film.currentTime;
  }
  for (const type of ["play", "pause", "timeupdate", "durationchange"]) {
    film.addEventListener(type, draw);
  }
  return {
    node: make(
      "div",
      { class: "film" },
      film,
      make("div", { class: "film-keys" }, begin, halt, place),
    ),
    show(address: string): Promise<void> {
      const { promise, resolve, reject } = Promise.withResolvers<void>();
      film.onloadedmetadata = () => resolve();
      film.onerror = () => reject(film.error);
      film.src = address;
      draw();
      return promise;
    },
    stop(): void {
      film.pause();
      film.removeAttribute("src");
      film.load();
    },
  };
}
