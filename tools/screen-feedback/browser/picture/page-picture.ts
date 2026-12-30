import html2canvas from "html2canvas-pro";

import { Refused } from "../../core/refused.ts";
import { rootsIn, secret } from "../surface/hide.ts";
import { drawMarks } from "./draw-marks.ts";

export interface PictureWanted {
  /** The closed root of the tool. The copy of the page stands in it, where the page cannot find it. */
  readonly root: ShadowRoot;
  readonly withMarks: boolean;
}
const patienceMilliseconds = 10_000;
const patienceForImageMilliseconds = 3000;
// Why: in a copy of the page these would load, play or take the focus once more.
const alive = "iframe, frame, object, embed, audio, [autofocus]";
const life = ["src", "srcdoc", "data", "autoplay", "autofocus"];

/** Draws what the window shows, as far as a page can read that. Nothing private is in it, or there is no picture. */
export async function takePicture({ root, withMarks }: PictureWanted): Promise<Blob> {
  const { innerWidth: width, innerHeight: height, devicePixelRatio: scale } = globalThis;
  const seen = visualViewport;
  const marks = withMarks ? drawMarks(root) : undefined;
  const drawing = whileLifeless(() =>
    html2canvas(document.documentElement, {
      scale,
      width,
      height,
      x: scrollX,
      y: scrollY,
      // Why: the copy has no scroll bars, so it must be narrower to break its lines in the same places.
      windowWidth: seen ? Math.round(seen.width * seen.scale) : width,
      windowHeight: height,
      useCORS: true,
      logging: false,
      imageTimeout: patienceForImageMilliseconds,
      signal: AbortSignal.timeout(patienceMilliseconds),
      ...nonceHere(),
      iframeContainer: root,
      ignoreElements: isLeftOut,
      onclone: hideSecrets,
    }),
  );
  const canvas = await drawing.catch((error: unknown) => {
    throw error instanceof Refused ? error : new Refused("no-picture", String(error));
  });
  const pen = canvas.getContext("2d");
  if (pen && marks) {
    pen.setTransform(scale, 0, 0, scale, 0, 0);
    marks(pen);
  }
  return new Promise((resolve, reject) => {
    canvas.toBlob((content) =>
      content ? resolve(content) : reject(new Refused("no-picture", "")),
    );
  });
}

// Why: a copy of a video has none of its attributes, so nobody could find it there.
const isLeftOut = (one: Element): boolean =>
  one.matches(`[data-screen-feedback], meta, video:is(${secret})`);

function hideSecrets(copy: Document): void {
  const hidden = rootsIn(copy).flatMap((root) => [
    ...root.querySelectorAll<HTMLElement | SVGElement>(secret),
  ]);
  for (const { style } of hidden) {
    style.setProperty("transition", "none", "important");
    style.setProperty("animation", "none", "important");
    style.setProperty("opacity", "0", "important");
  }
  const isSeen = (one: Element): boolean => copy.defaultView?.getComputedStyle(one).opacity !== "0";
  if (hidden.some(isSeen)) {
    // Why: the page shows something private in spite of its own mark.
    throw new Refused("no-picture", "");
  }
}

// Why: the library copies the page before it returns, so the page never meets the changed way to copy.
function whileLifeless<Result>(copyPage: () => Result): Result {
  const found = rootsIn(document).flatMap((root) => [...root.querySelectorAll<HTMLElement>(alive)]);
  for (const one of found) {
    one.cloneNode = () => {
      const copy = Element.prototype.cloneNode.call(one) as HTMLElement;
      for (const name of life) {
        copy.removeAttribute(name);
      }
      return copy;
    };
  }
  try {
    return copyPage();
  } finally {
    for (const one of found) {
      Reflect.deleteProperty(one, "cloneNode");
    }
  }
}

// Why: a strict page lets in only styles that carry the nonce of its own.
function nonceHere(): { readonly cspNonce?: string } {
  const nonce = document.querySelector<HTMLScriptElement>("script[nonce], style[nonce]")?.nonce;
  return nonce ? { cspNonce: nonce } : {};
}
