import { controlUnder } from "./tooltip-text.ts";

interface HoveredTooltip {
  readonly node: HTMLElement;
  readonly control: HTMLElement | undefined;
  openSoon(control: HTMLElement): void;
  cancelOpening(control: HTMLElement): void;
  closeSoon(): void;
  stay(): void;
}
interface Hover {
  readonly root: ShadowRoot;
  readonly tooltip: HoveredTooltip;
  readonly signal: AbortSignal;
}

export function followMouse({ root, tooltip, signal }: Hover) {
  let place: Element | undefined;
  let under: HTMLElement | undefined;
  let pressed: HTMLElement | undefined;

  function holdsOpen(): boolean {
    const isOnTooltip = place !== undefined && tooltip.node.contains(place);
    return tooltip.control !== undefined && (isOnTooltip || under === tooltip.control);
  }
  function arriveAt(control: HTMLElement | undefined): void {
    if (under) {
      tooltip.cancelOpening(under);
    }
    under = control;
    pressed = undefined;
    if (control && control !== tooltip.control) {
      tooltip.openSoon(control);
    }
  }
  function moveTo(target: Element | undefined): void {
    const heldOpen = holdsOpen();
    const control = controlUnder(target);
    place = target;
    if (control !== under) {
      arriveAt(control);
    }
    if (holdsOpen()) {
      tooltip.stay();
    } else if (heldOpen) {
      tooltip.closeSoon();
    }
  }
  function hear(
    node: EventTarget,
    kind: "pointermove" | "pointerleave" | "pointerdown",
    act: (event: PointerEvent) => void,
  ): void {
    const actForMouse = (event: Event): void => {
      if (event instanceof PointerEvent && event.pointerType !== "touch") {
        act(event);
      }
    };
    node.addEventListener(kind, actForMouse, { signal, capture: kind === "pointerdown" });
  }
  hear(root, "pointermove", ({ target }) => moveTo(target instanceof Element ? target : undefined));
  for (const edge of [root.host, root]) {
    hear(edge, "pointerleave", () => moveTo(undefined));
  }
  hear(root, "pointerdown", () => {
    pressed = under;
  });
  return { isStillOnPressed: (control: HTMLElement): boolean => control === pressed };
}
