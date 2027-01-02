export const passiveEvents: readonly string[] = ["wheel", "touchstart", "touchmove", "touchend"];

export function stopDefault(event: Event): void {
  if (event.cancelable && !passiveEvents.includes(event.type)) {
    event.preventDefault();
  }
}
