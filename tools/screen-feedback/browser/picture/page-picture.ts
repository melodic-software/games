import html2canvas from "html2canvas-pro";

import type { NoScreenshot } from "../../core/files.ts";
import { columns, rootsIn, secret, type WasPassword, whatShows } from "../surface/private.ts";
import { drawMarks } from "./draw-marks.ts";

export interface PictureWanted {
  readonly root: ShadowRoot;
  readonly withMarks: boolean;
  readonly wasPassword: WasPassword;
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
  { root, withMarks, wasPassword }: PictureWanted,
  limit: AbortSignal,
): Promise<Blob | null> {
  const { innerWidth: width, innerHeight: height, devicePixelRatio: scale } = globalThis;
  const seen = visualViewport;
  const marks = withMarks ? drawMarks(root) : undefined;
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
  const outsideEverySlot = "";
  const isSeen = (one: Element): boolean => {
    const opacity = copy.defaultView?.getComputedStyle(one).opacity;
    return opacity !== "0" && opacity !== outsideEverySlot;
  };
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
    ...[...root.querySelectorAll("*")]
      .filter(isOrdinaryHost)
      .map((one) => [one, openRoot] as const),
  ]);
  for (const [one, change] of changed) {
    const { cloneNode } = one;
    one.cloneNode = () => change(cloneNode.call(one) as Element);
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
const isOrdinaryHost = (one: Element): boolean =>
  one.shadowRoot !== null && !one.localName.includes("-");
function openRoot(copy: Element): Element {
  const root = copy.shadowRoot ?? copy.attachShadow({ mode: "open" });
  root.replaceChildren();
  return copy;
}

function nonceHere(): { readonly cspNonce?: string } {
  const nonce = document.querySelector<HTMLScriptElement>("script[nonce], style[nonce]")?.nonce;
  return nonce ? { cspNonce: nonce } : {};
}
