import html2canvas from "html2canvas-pro";

import type { NoScreenshot } from "../../core/files.ts";
import { columns, rootsIn, secret, type WasPassword, whatShows } from "../surface/private.ts";
import { drawMarks } from "./draw-marks.ts";

export interface PictureWanted {
  readonly root: ShadowRoot;
  readonly withMarks: boolean;
  readonly wasPassword: WasPassword;
  readonly fromPage: () => Promise<Blob | undefined>;
}
const patienceMilliseconds = 10_000;
const patienceForImageMilliseconds = 3000;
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
  { root, withMarks, wasPassword, fromPage }: PictureWanted,
  limit: AbortSignal,
): Promise<Blob | null> {
  const { innerWidth: width, innerHeight: height, devicePixelRatio: scale } = globalThis;
  const seen = visualViewport;
  const marks = withMarks ? drawMarks(root) : undefined;
  const own = await Promise.race([fromPage(), endOf(limit)]);
  const canvas = own
    ? await canvasOf(own, scale)
    : await whileCopied(wasPassword, () =>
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
          onclone: hideSecrets,
        }),
      );
  const pen = canvas.getContext("2d");
  if (pen && marks) {
    pen.setTransform(scale, 0, 0, scale, 0, 0);
    marks(pen);
  }
  return new Promise((resolve) => canvas.toBlob(resolve));
}

const endOf = (limit: AbortSignal): Promise<never> =>
  new Promise((_, reject) => limit.addEventListener("abort", () => reject(limit.reason)));

async function canvasOf(picture: Blob, scale: number): Promise<HTMLCanvasElement> {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(innerWidth * scale);
  canvas.height = Math.round(innerHeight * scale);
  const image = await createImageBitmap(picture);
  canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return canvas;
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
function callPrivate(copy: Element): Element {
  copy.setAttribute("data-private", "");
  return takeLife(copy);
}

function nonceHere(): { readonly cspNonce?: string } {
  const nonce = document.querySelector<HTMLScriptElement>("script[nonce], style[nonce]")?.nonce;
  return nonce ? { cspNonce: nonce } : {};
}
