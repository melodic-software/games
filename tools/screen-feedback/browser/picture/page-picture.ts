import html2canvas from "html2canvas-pro";

import type { NoScreenshot } from "../../core/files.ts";
import { columns, rootsIn, secret, type WasPassword, whatShows } from "../surface/private.ts";
import { drawMarks } from "./draw-marks.ts";

export interface PictureWanted {
  readonly root: ShadowRoot;
  readonly withMarks: boolean;
  readonly wasPassword: WasPassword;
  readonly missingGraphics: string;
}
const patienceMilliseconds = 10_000;
const patienceForImageMilliseconds = 3000;
const patienceForFrameMilliseconds = 100;
const sideOfSample = 64;
const lacksGraphics = "data-lacks-graphics";
const alive = "iframe, frame, object, embed, audio, [autofocus]";
const life = ["src", "srcdoc", "data", "autoplay", "autofocus"];

export async function takePicture(wanted: PictureWanted): Promise<Blob | NoScreenshot> {
  const limit = AbortSignal.timeout(patienceMilliseconds);
  try {
    return (await drawPage(wanted, limit)) ?? "failed";
  } catch (error) {
    if (error instanceof StillSeen) {
      return "private";
    }
    return limit.aborted ? "late-capturing" : "failed";
  }
}
class StillSeen extends Error {}

async function drawPage(
  { root, withMarks, wasPassword, missingGraphics }: PictureWanted,
  limit: AbortSignal,
): Promise<Blob | null> {
  const { innerWidth: width, innerHeight: height, devicePixelRatio: scale } = globalThis;
  const seen = visualViewport;
  const marks = withMarks ? drawMarks(root) : undefined;
  if (rootsIn(document).some((one) => one.querySelector("canvas"))) {
    await nextFrame();
  }
  const canvas = await whileCopied(wasPassword, () =>
    html2canvas(document.documentElement, {
      scale,
      width,
      height,
      x: scrollX,
      y: scrollY,
      windowWidth: seen ? Math.round(seen.width * seen.scale) : width,
      windowHeight: height,
      useCORS: true,
      logging: false,
      imageTimeout: patienceForImageMilliseconds,
      signal: limit,
      ...nonceHere(),
      iframeContainer: root,
      ignoreElements: isLeftOut,
      onclone(copy) {
        hideSecrets(copy);
        sayWhatIsMissing(copy, missingGraphics);
      },
    }),
  );
  const pen = canvas.getContext("2d");
  if (pen && marks) {
    pen.setTransform(scale, 0, 0, scale, 0, 0);
    marks(pen);
  }
  return new Promise((resolve) => canvas.toBlob(resolve));
}

const nextFrame = (): Promise<void> =>
  new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
    setTimeout(resolve, patienceForFrameMilliseconds);
  });
function isEmptied(canvas: HTMLCanvasElement): boolean {
  const pen = new OffscreenCanvas(sideOfSample, sideOfSample).getContext("2d");
  if (!pen || canvas.width === 0 || canvas.height === 0 || canvas.getContext("2d")) {
    return false;
  }
  pen.imageSmoothingQuality = "high";
  pen.drawImage(canvas, 0, 0, sideOfSample, sideOfSample);
  const { data } = pen.getImageData(0, 0, sideOfSample, sideOfSample);
  return data.every((one, at) => one === 0 || at % 4 === 3);
}
function sayWhatIsMissing(copy: Document, words: string): void {
  const emptied = rootsIn(copy).flatMap((root) => [
    ...root.querySelectorAll<HTMLCanvasElement>(`canvas[${lacksGraphics}]`),
  ]);
  for (const canvas of emptied) {
    const pen = canvas.getContext("2d");
    if (pen) {
      const { width, height } = canvas;
      const size = (14 * width) / (canvas.getBoundingClientRect().width || width);
      pen.font = `${size}px sans-serif`;
      pen.textAlign = "center";
      pen.textBaseline = "middle";
      const long = pen.measureText(words).width + 2 * size;
      pen.fillStyle = "#333333";
      pen.fillRect((width - long) / 2, height / 2 - size, long, 2 * size);
      pen.fillStyle = "#ffffff";
      pen.fillText(words, width / 2, height / 2);
    }
  }
}

const isLeftOut = (one: Element): boolean =>
  one.matches(`[data-screen-feedback], meta, video:is(${secret})`);

function hideSecrets(copy: Document): void {
  const hidden = rootsIn(copy)
    .flatMap((root) => [...root.querySelectorAll(secret)])
    .flatMap((one) => whatShows(one, columns)) as (HTMLElement | SVGElement)[];
  for (const { style } of hidden) {
    style.setProperty("transition", "none", "important");
    style.setProperty("animation", "none", "important");
    style.setProperty("opacity", "0", "important");
  }
  const isSeen = (one: Element): boolean => copy.defaultView?.getComputedStyle(one).opacity !== "0";
  if (hidden.some(isSeen)) {
    throw new StillSeen();
  }
}

function whileCopied<Result>(wasPassword: WasPassword, copyPage: () => Result): Result {
  const changed = rootsIn(document).flatMap((root) => [
    ...[...root.querySelectorAll(alive)].map((one) => [one, takeLife] as const),
    ...[...root.querySelectorAll("input")]
      .filter(wasPassword)
      .map((one) => [one, callPrivate] as const),
    ...[...root.querySelectorAll("canvas")]
      .filter(isEmptied)
      .map((one) => [one, callEmptied] as const),
  ]);
  for (const [one, change] of changed) {
    one.cloneNode = () => change(Element.prototype.cloneNode.call(one) as Element);
  }
  try {
    return copyPage();
  } finally {
    for (const [one] of changed) {
      Reflect.deleteProperty(one, "cloneNode");
    }
  }
}
function takeLife(copy: Element): Element {
  for (const name of life) {
    copy.removeAttribute(name);
  }
  return copy;
}
function callEmptied(copy: Element): Element {
  copy.setAttribute(lacksGraphics, "");
  return copy;
}
function callPrivate(copy: Element): Element {
  copy.setAttribute("data-private", "");
  return takeLife(copy);
}

function nonceHere(): { readonly cspNonce?: string } {
  const nonce = document.querySelector<HTMLScriptElement>("script[nonce], style[nonce]")?.nonce;
  return nonce ? { cspNonce: nonce } : {};
}
