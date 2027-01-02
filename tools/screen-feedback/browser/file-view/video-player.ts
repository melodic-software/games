import { make } from "@melodic-software/design-system";

import { quietButton } from "../keys.ts";
import { word } from "../strings.ts";

export function videoPlayer() {
  const video = make("video", { onclick: () => turn() });
  const begin = quietButton({ words: "", icon: "play", name: word("video.play") }, () => turn());
  const halt = quietButton({ words: "", icon: "still", name: word("video.pause") }, () => turn());
  const seek = make("input", {
    type: "range",
    min: 0,
    step: "any",
    value: 0,
    "aria-label": word("video.seek"),
    oninput: () => {
      video.currentTime = seek.valueAsNumber;
    },
  });
  const turn = (): void => {
    if (video.paused) {
      void video.play().catch(() => undefined);
    } else {
      video.pause();
    }
  };
  function draw(): void {
    begin.hidden = !video.paused;
    halt.hidden = video.paused;
    seek.max = String(video.duration);
    seek.valueAsNumber = video.currentTime;
  }
  for (const type of ["play", "pause", "timeupdate", "durationchange"]) {
    video.addEventListener(type, draw);
  }
  return {
    node: make(
      "div",
      { class: "video" },
      video,
      make("div", { class: "video-keys" }, begin, halt, seek),
    ),
    show(address: string): Promise<void> {
      const { promise, resolve, reject } = Promise.withResolvers<void>();
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(video.error);
      video.src = address;
      draw();
      return promise;
    },
    stop(): void {
      video.pause();
      video.removeAttribute("src");
      video.load();
    },
  };
}
