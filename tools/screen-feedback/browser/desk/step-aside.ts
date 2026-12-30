import { make } from "@melodic-software/design-system";

import type { Hiding } from "../../core/wire.ts";

const patienceMilliseconds = 100;
// Why: hardly anybody sees a gray dot, and hardly any page has this very gray in its corner.
const gray = [127, 131, 126] as const;

/**
 * Takes the tool out of sight for a picture, and brings it back by itself after a moment. Waiting for
 * the picture would take ten times as long, and the person would see that. When it comes back, a sign
 * in the corner says so: a picture with the sign came too late.
 */
export function openStepAside(root: ShadowRoot, marks: HTMLElement) {
  const sign = make("div", { class: "sign", hidden: true });
  sign.style.backgroundColor = `rgb(${gray.join(" ")})`;
  root.append(sign);
  let comeBack = (): void => undefined;
  return {
    async hide({ withMarks, milliseconds }: Hiding): Promise<void> {
      const isFrame = window !== top;
      if (isFrame && marks.childElementCount === 0) {
        return;
      }
      const parts = [...root.children].filter((one) => !(withMarks && one === marks));
      const setOpacity = (value: string): void => {
        // Why: an element that is hidden in another way loses the focus, and the words with it.
        for (const { style } of parts as HTMLElement[]) {
          style.opacity = value;
        }
      };
      setOpacity("0");
      const soon = setTimeout(() => {
        setOpacity("");
        sign.hidden = isFrame;
      }, milliseconds);
      // Why: the picture of a small window is there before that.
      comeBack = () => {
        clearTimeout(soon);
        setOpacity("");
        sign.hidden = true;
      };
      if (isFrame) {
        // Why: the picture is asked for from the page around, which does not wait for a frame.
        await new Promise((seen) => {
          requestAnimationFrame(() => requestAnimationFrame(seen));
          setTimeout(seen, patienceMilliseconds);
        });
      }
    },
    isIn(picture: ImageBitmap): boolean {
      const pen = new OffscreenCanvas(1, 1).getContext("2d");
      pen?.drawImage(picture, -1, -1);
      const seen = pen?.getImageData(0, 0, 1, 1).data;
      return gray.every((one, at) => seen?.[at] === one);
    },
    comeBack: (): void => comeBack(),
  };
}
export type StepAside = ReturnType<typeof openStepAside>;
